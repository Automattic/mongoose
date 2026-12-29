/*!
 * Module dependencies.
 */

'use strict';

const MongooseError = require('../error/mongooseError');
const Readable = require('stream').Readable;
const eachAsync = require('../helpers/cursor/eachAsync');
const waitForInitialization = require('../helpers/cursor/waitForInitialization');
const immediate = require('../helpers/immediate');
const kareem = require('kareem');
const prepareDiscriminatorPipeline = require('../helpers/aggregate/prepareDiscriminatorPipeline');
const util = require('util');
const { cursorNextChannel } = require('../tracing');
const { buildMiddlewareFilter } = require('../helpers/buildMiddlewareFilter');
const { applyGlobalMaxTimeMS, applyGlobalDiskUse } = require('../helpers/query/applyGlobalOption');

/**
 * An AggregationCursor is a concurrency primitive for processing aggregation
 * results one document at a time. It is analogous to QueryCursor.
 *
 * An AggregationCursor fulfills the Node.js streams3 API,
 * in addition to several other mechanisms for loading documents from MongoDB
 * one at a time.
 *
 * Creating an AggregationCursor executes the model's pre aggregate hooks,
 * but **not** the model's post aggregate hooks.
 *
 * Unless you're an advanced user, do **not** instantiate this class directly.
 * Use [`Aggregate#cursor()`](https://mongoosejs.com/docs/api/aggregate.html#Aggregate.prototype.cursor()) instead.
 *
 * @param {Aggregate} agg
 * @inherits Readable https://nodejs.org/api/stream.html#class-streamreadable
 * @event `cursor`: Emitted when the cursor is created
 * @event `error`: Emitted when an error occurred
 * @event `data`: Emitted when the stream is flowing and the next doc is ready
 * @event `end`: Emitted when the stream is exhausted
 * @api public
 */

function AggregationCursor(agg) {
  // set autoDestroy=true because on node 12 it's by default false
  // gh-10902 need autoDestroy to destroy correctly and emit 'close' event
  Readable.call(this, { autoDestroy: true, objectMode: true });

  this.cursor = null;
  this._initializationComplete = false;
  this.agg = agg;
  this._transforms = [];
  const connection = agg._connection;
  const model = agg._model;
  delete agg.options.cursor.useMongooseAggCursor;
  this._mongooseOptions = {};

  if (connection) {
    let options = agg.options || {};
    if (Object.hasOwn(options, 'middleware')) {
      // `middleware` is a Mongoose-only option used to skip user hooks; strip
      // it from the clone passed through to the MongoDB driver.
      const { middleware, ...driverOptions } = options;
      options = driverOptions;
    }
    this.cursor = connection.db.aggregate(agg._pipeline, options);
    this._initializationComplete = true;
    setImmediate(() => this.emit('cursor', this.cursor));
  } else {
    _init(model, this, agg);
  }
}

util.inherits(AggregationCursor, Readable);

/*!
 * ignore
 */

function _init(model, c, agg) {
  prepareDiscriminatorPipeline(agg._pipeline, model.schema);
  applyGlobalMaxTimeMS(agg.options, model.db.options, model.base.options);
  applyGlobalDiskUse(agg.options, model.db.options, model.base.options);

  const preFilter = buildMiddlewareFilter(agg.options, 'pre');
  model.hooks.execPre('aggregate', agg, [], { filter: preFilter }).then(() => onPreComplete(null), err => onPreComplete(err));

  function onPreComplete(err) {
    if (err != null) {
      _handlePreHookError(c, err);
      return;
    }
    if (typeof agg.options?.cursor?.transform === 'function') {
      c._transforms.push(agg.options.cursor.transform);
    }

    if (model.collection._shouldBufferCommands() && model.collection.buffer) {
      model.collection.queue.push([
        () => _getRawCursor(model, c, agg)
      ]);
    } else {
      _getRawCursor(model, c, agg);
    }
  }
}

/*!
 * ignore
 */

function _getRawCursor(model, aggregationCursor, agg) {
  try {
    let options = agg.options;
    if (Object.hasOwn(options, 'middleware')) {
      // `middleware` is a Mongoose-only option used to skip user hooks; strip
      // it from the clone passed through to the MongoDB driver.
      const { middleware, ...driverOptions } = options;
      options = driverOptions;
    }
    const cursor = model.collection.aggregate(agg._pipeline, options);
    aggregationCursor.cursor = cursor;
    aggregationCursor._initializationComplete = true;
    aggregationCursor.emit('cursor', cursor);
  } catch (err) {
    aggregationCursor._initializationComplete = true;
    aggregationCursor._markError(err);
    if (aggregationCursor.listeners('error').length > 0) {
      aggregationCursor._errorEmitted = true;
      aggregationCursor.emit('error', aggregationCursor._error);
    }
  }
}

/**
* Handles error emitted from pre middleware. In particular, checks for `skipWrappedFunction`, which allows skipping
* the actual aggregation and overwriting the function's return value. Because aggregation cursors don't return a value,
* we need to make sure the user doesn't accidentally set a value in skipWrappedFunction.
*
* @param {QueryCursor} queryCursor
* @param {Error} err
* @returns
*/

function _handlePreHookError(queryCursor, err) {
  queryCursor._initializationComplete = true;
  if (err instanceof kareem.skipWrappedFunction) {
    const resultValue = err.args[0];
    if (resultValue != null && (!Array.isArray(resultValue) || resultValue.length)) {
      const err = new MongooseError(
        'Cannot `skipMiddlewareFunction()` with a value when using ' +
        '`.aggregate().cursor()`, value must be nullish or empty array, got "' +
        util.inspect(resultValue) +
        '".'
      );
      queryCursor._markError(err);
      if (queryCursor.listeners('error').length > 0) {
        queryCursor._errorEmitted = true;
        queryCursor.emit('error', err);
      }
      return;
    }
    queryCursor.emit('cursor', null);
    return;
  }
  queryCursor._markError(err);
  if (queryCursor.listeners('error').length > 0) {
    queryCursor._errorEmitted = true;
    queryCursor.emit('error', err);
  }
}


/**
 * Necessary to satisfy the Readable API
 * @method _read
 * @memberOf AggregationCursor
 * @instance
 * @api private
 */

AggregationCursor.prototype._read = function() {
  const _this = this;
  _next(this, function(error, doc) {
    if (error) {
      _this._errorEmitted = true;
      return _this.emit('error', error);
    }
    if (!doc) {
      _this.push(null);
      _this.cursor.close(function(error) {
        if (error) {
          return _this.emit('error', error);
        }
      });
      return;
    }
    _this.push(doc);
  });
};

if (Symbol.asyncIterator != null) {
  const msg = 'Mongoose does not support using async iterators with an ' +
    'existing aggregation cursor. See https://bit.ly/mongoose-async-iterate-aggregation';

  AggregationCursor.prototype[Symbol.asyncIterator] = function() {
    throw new MongooseError(msg);
  };
}

/**
 * Registers a transform function which subsequently maps documents retrieved
 * via the streams interface or `.next()`
 *
 * #### Example:
 *
 *     // Map documents returned by `data` events
 *     Thing.
 *       find({ name: /^hello/ }).
 *       cursor().
 *       map(function (doc) {
 *        doc.foo = "bar";
 *        return doc;
 *       })
 *       on('data', function(doc) { console.log(doc.foo); });
 *
 *     // Or map documents returned by `.next()`
 *     const cursor = Thing.find({ name: /^hello/ }).
 *       cursor().
 *       map(function (doc) {
 *         doc.foo = "bar";
 *         return doc;
 *       });
 *     cursor.next(function(error, doc) {
 *       console.log(doc.foo);
 *     });
 *
 * @param {Function} fn
 * @return {AggregationCursor}
 * @memberOf AggregationCursor
 * @api public
 * @method map
 */

Object.defineProperty(AggregationCursor.prototype, 'map', {
  value: function(fn) {
    this._transforms.push(fn);
    return this;
  },
  enumerable: true,
  configurable: true,
  writable: true
});

/**
 * Marks this cursor as errored
 * @method _markError
 * @instance
 * @memberOf AggregationCursor
 * @api private
 */

AggregationCursor.prototype._markError = function(error) {
  this._error = error;
  return this;
};

/**
 * Marks this cursor as closed. Will stop streaming and subsequent calls to
 * `next()` will error.
 *
 * @return {Promise}
 * @api public
 * @method close
 * @emits "close"
 * @see AggregationCursor.close https://mongodb.github.io/node-mongodb-native/7.0/classes/AggregationCursor.html#close
 */

AggregationCursor.prototype.close = async function close() {
  if (typeof arguments[0] === 'function') {
    throw new MongooseError('AggregationCursor.prototype.close() no longer accepts a callback');
  }
  try {
    await this.cursor.close();
  } catch (error) {
    if (this.listeners('error').length > 0) {
      this._errorEmitted = true;
      this.emit('error', error);
    }
    throw error;
  }
  this.emit('close');
};

/**
 * Marks this cursor as destroyed. Will stop streaming and subsequent calls to
 * `next()` will error.
 *
 * @return {this}
 * @api private
 * @method _destroy
 */

AggregationCursor.prototype._destroy = function _destroy(error, callback) {
  let waitForCursor = null;
  if (!this._initializationComplete) {
    waitForCursor = waitForInitialization(this);
  } else {
    waitForCursor = Promise.resolve();
  }

  waitForCursor
    .then(() => this.cursor?.close())
    .then(() => {
      this._closed = true;
      // Skip errors Mongoose already emitted itself, because Node doesn't know those errors were
      // reported, and skip if there are no error listeners, because Node would throw.
      const shouldEmitError = !this._errorEmitted && this.listeners('error').length > 0;
      callback(shouldEmitError ? error : null);
    })
    .catch(error => {
      callback(error);
    });
  return this;
};

/**
 * Get the next document from this cursor. Will return `null` when there are
 * no documents left.
 *
 * @return {Promise}
 * @api public
 * @method next
 */

AggregationCursor.prototype.next = async function next() {
  if (typeof arguments[0] === 'function') {
    throw new MongooseError('AggregationCursor.prototype.next() no longer accepts a callback');
  }
  const _this = this;
  const model = this.agg._model;
  return cursorNextChannel.trace(function maybeTracedAggCursorNext() {
    return new Promise((resolve, reject) => {
      _next(_this, (err, res) => {
        if (err != null) {
          return reject(err);
        }
        resolve(res);
      });
    });
  }, () => ({
    operation: 'aggregate',
    collection: model?.collection?.name,
    database: model?.db?.name,
    serverAddress: model?.db?.host,
    serverPort: model?.db?.port,
    batchSize: _this.agg.options?.cursor?.batchSize,
    tailable: false,
    args: {
      pipeline: _this.agg._pipeline,
      options: _this.agg.options
    }
  }));
};

/**
 * Execute `fn` for every document in the cursor. If `fn` returns a promise,
 * will wait for the promise to resolve before iterating on to the next one.
 * Returns a promise that resolves when done.
 *
 * @param {Function} fn
 * @param {object} [options]
 * @param {number} [options.parallel] the number of promises to execute in parallel. Defaults to 1.
 * @param {number} [options.batchSize=null] if set, Mongoose will call `fn` with an array of at most `batchSize` documents, instead of a single document
 * @param {boolean} [options.continueOnError=false] if true, `eachAsync()` iterates through all docs even if `fn` throws an error. If false, `eachAsync()` throws an error immediately if the given function `fn()` throws an error.
 * @return {Promise}
 * @api public
 * @method eachAsync
 */

AggregationCursor.prototype.eachAsync = function(fn, opts) {
  if (typeof arguments[2] === 'function') {
    throw new MongooseError('AggregationCursor.prototype.eachAsync() no longer accepts a callback');
  }
  const _this = this;
  if (typeof opts === 'function') {
    opts = {};
  }
  opts = opts || {};

  return eachAsync(function(cb) { return _next(_this, cb); }, fn, opts);
};

/**
 * Returns an asyncIterator for use with [`for/await/of` loops](https://thecodebarbarian.com/getting-started-with-async-iterators-in-node-js)
 * You do not need to call this function explicitly, the JavaScript runtime
 * will call it for you.
 *
 * #### Example:
 *
 *     // Async iterator without explicitly calling `cursor()`. Mongoose still
 *     // creates an AggregationCursor instance internally.
 *     const agg = Model.aggregate([{ $match: { age: { $gte: 25 } } }]);
 *     for await (const doc of agg) {
 *       console.log(doc.name);
 *     }
 *
 *     // You can also use an AggregationCursor instance for async iteration
 *     const cursor = Model.aggregate([{ $match: { age: { $gte: 25 } } }]).cursor();
 *     for await (const doc of cursor) {
 *       console.log(doc.name);
 *     }
 *
 * Node.js 10.x supports async iterators natively without any flags. You can
 * enable async iterators in Node.js 8.x using the [`--harmony_async_iteration` flag](https://github.com/tc39/proposal-async-iteration/issues/117#issuecomment-346695187).
 *
 * **Note:** This function is not set if `Symbol.asyncIterator` is undefined. If
 * `Symbol.asyncIterator` is undefined, that means your Node.js version does not
 * support async iterators.
 *
 * @method [Symbol.asyncIterator]
 * @memberOf AggregationCursor
 * @instance
 * @api public
 */

if (Symbol.asyncIterator != null) {
  AggregationCursor.prototype[Symbol.asyncIterator] = function() {
    return this.transformNull()._transformForAsyncIterator();
  };
}

/*!
 * ignore
 */

AggregationCursor.prototype._transformForAsyncIterator = function() {
  if (this._transforms.indexOf(_transformForAsyncIterator) === -1) {
    this.map(_transformForAsyncIterator);
  }
  return this;
};

/*!
 * ignore
 */

AggregationCursor.prototype.transformNull = function(val) {
  if (arguments.length === 0) {
    val = true;
  }
  this._mongooseOptions.transformNull = val;
  return this;
};

/*!
 * ignore
 */

function _transformForAsyncIterator(doc) {
  return doc == null ? { done: true } : { value: doc, done: false };
}

/**
 * Adds a [cursor flag](https://mongodb.github.io/node-mongodb-native/7.0/classes/AggregationCursor.html#addCursorFlag).
 * Useful for setting the `noCursorTimeout` and `tailable` flags.
 *
 * @param {'tailable'|'oplogReplay'|'noCursorTimeout'|'awaitData'|'partial'} flag
 * @param {boolean} value
 * @return {AggregationCursor} this
 * @api public
 * @method addCursorFlag
 */

AggregationCursor.prototype.addCursorFlag = function(flag, value) {
  const _this = this;
  _waitForCursor(this, function() {
    _this.cursor.addCursorFlag(flag, value);
  });
  return this;
};

/*!
 * ignore
 */

function _waitForCursor(ctx, cb) {
  if (ctx.cursor) {
    return cb();
  }
  ctx.once('cursor', function() {
    cb();
  });
}

/**
 * Closes this cursor. The JavaScript runtime calls this function when a `for/await/of` loop
 * exits early because of `break`, `return` or an error.
 *
 * @param {any} [value]
 * @return {Promise<object>}
 * @api private
 * @method return
 */

AggregationCursor.prototype.return = async function(value) {
  await this.close();
  return { value, done: true };
};

/**
 * Get the next doc from the underlying cursor and mongooseify it
 * (populate, etc.)
 * @param {any} ctx
 * @param {Function} cb
 * @api private
 */

function _next(ctx, cb) {
  let callback = cb;
  if (ctx._transforms.length) {
    callback = function(err, doc) {
      if (err || (doc === null && !ctx._mongooseOptions.transformNull)) {
        return cb(err, doc);
      }
      try {
        doc = ctx._transforms.reduce(function(doc, fn) {
          return fn(doc);
        }, doc);
      } catch (err) {
        return cb(err);
      }
      cb(null, doc);
    };
  }

  if (ctx._error) {
    return immediate(function() {
      callback(ctx._error);
    });
  }

  if (ctx.cursor) {
    return ctx.cursor.next().then(
      doc => {
        if (!doc) {
          return callback(null, null);
        }

        callback(null, doc);
      },
      err => callback(err)
    );
  } else {
    ctx.once('error', cb);
    ctx.once('cursor', function() {
      _next(ctx, cb);
    });
  }
}

module.exports = AggregationCursor;
