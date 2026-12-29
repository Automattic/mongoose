/*!
 * Module dependencies.
 */

'use strict';

const MongooseError = require('../error/mongooseError');
const Readable = require('stream').Readable;
const completeManyLean = require('../helpers/query/completeManyLean');
const eachAsync = require('../helpers/cursor/eachAsync');
const waitForInitialization = require('../helpers/cursor/waitForInitialization');
const helpers = require('../queryHelpers');
const kareem = require('kareem');
const immediate = require('../helpers/immediate');
const { once } = require('events');
const util = require('util');
const { cursorNextChannel } = require('../tracing');
const { buildMiddlewareFilter } = require('../helpers/buildMiddlewareFilter');
const { applyGlobalMaxTimeMS, applyGlobalDiskUse } = require('../helpers/query/applyGlobalOption');

/**
 * A QueryCursor is a concurrency primitive for processing query results
 * one document at a time. A QueryCursor fulfills the Node.js streams3 API,
 * in addition to several other mechanisms for loading documents from MongoDB
 * one at a time.
 *
 * QueryCursors execute the model's pre `find` hooks before loading any documents
 * from MongoDB, and the model's post `find` hooks once per document,
 * with an array containing that document.
 *
 * Unless you're an advanced user, do **not** instantiate this class directly.
 * Use [`Query#cursor()`](https://mongoosejs.com/docs/api/query.html#Query.prototype.cursor()) instead.
 *
 * @param {Query} query
 * @param {object} options query options passed to `.find()`
 * @inherits Readable https://nodejs.org/api/stream.html#class-streamreadable
 * @event `cursor`: Emitted when the cursor is created
 * @event `error`: Emitted when an error occurred
 * @event `data`: Emitted when the stream is flowing and the next doc is ready
 * @event `end`: Emitted when the stream is exhausted
 * @api public
 */

function QueryCursor(query) {
  // set autoDestroy=true because on node 12 it's by default false
  // gh-10902 need autoDestroy to destroy correctly and emit 'close' event
  Readable.call(this, { autoDestroy: true, objectMode: true });

  this.cursor = null;
  this._initializationComplete = false;
  this.skipped = false;
  this.query = query;
  this._closed = false;
  const model = query.model;
  this._mongooseOptions = {};
  this._transforms = [];
  this.model = model;
  this.options = {};
  this._postMiddlewareFilter = null;

  const onPreComplete = (err) => {
    if (err != null) {
      this._initializationComplete = true;
      if (err instanceof kareem.skipWrappedFunction) {
        const resultValue = err.args[0];
        if (resultValue != null && (!Array.isArray(resultValue) || resultValue.length)) {
          const err = new MongooseError(
            'Cannot `skipMiddlewareFunction()` with a value when using ' +
            '`.find().cursor()`, value must be nullish or empty array, got "' +
            util.inspect(resultValue) +
            '".'
          );
          this._markError(err);
          if (this.listeners('error').length > 0) {
            this._errorEmitted = true;
            this.emit('error', err);
          }
          return;
        }
        this.skipped = true;
        this.emit('cursor', null);
        return;
      }
      this._markError(err);
      if (this.listeners('error').length > 0) {
        this._errorEmitted = true;
        this.emit('error', err);
      }
      return;
    }
    applyGlobalMaxTimeMS(query.options, model.db.options, model.base.options);
    applyGlobalDiskUse(query.options, model.db.options, model.base.options);
    let optionsForExec = null;
    try {
      optionsForExec = query._optionsForExec();
    } catch (err) {
      this._markError(err);
      this.listeners('error').length > 0 && this.emit('error', err);
      return;
    }
    const { middleware, ...options } = optionsForExec;
    Object.assign(this.options, options);
    // `middleware` is a Mongoose-only option used to skip user hooks; strip it
    // so it isn't passed through to the MongoDB driver. `this.options` is public
    // and may be modified while pre hooks run, so check the target after assign.
    if (Object.hasOwn(this.options, 'middleware')) {
      delete this.options.middleware;
    }
    this._postMiddlewareFilter = buildMiddlewareFilter(query.options, 'post');
    this._transforms = this._transforms.concat(query._transforms.slice());
    if (this.options.transform) {
      this._transforms.push(this.options.transform);
    }
    // Re: gh-8039, you need to set the `cursor.batchSize` option, top-level
    // `batchSize` option doesn't work.
    if (this.options.batchSize) {
      // Max out the number of documents we'll populate in parallel at 5000.
      this.options._populateBatchSize = Math.min(this.options.batchSize, 5000);
    }
    if (query._mongooseOptions._asyncIterator) {
      this._mongooseOptions._asyncIterator = true;
    }

    if (model.collection._shouldBufferCommands() && model.collection.buffer) {
      model.collection.queue.push([
        () => _getRawCursor(query, this)
      ]);
    } else {
      _getRawCursor(query, this);
    }
  };

  const preFilter = buildMiddlewareFilter(query.options, 'pre');
  // `onPreComplete(null)` can throw, for example if `_optionsForExec()` fails to cast the projection
  model.hooks.execPre('find', query, [], { filter: preFilter }).then(() => onPreComplete(null)).catch(err => onPreComplete(err));
}

util.inherits(QueryCursor, Readable);

/*!
 * ignore
 */

function _getRawCursor(query, queryCursor) {
  try {
    const cursor = query.model.collection.find(query._conditions, queryCursor.options);
    queryCursor.cursor = cursor;
    queryCursor._initializationComplete = true;
    queryCursor.emit('cursor', cursor);
  } catch (err) {
    queryCursor._initializationComplete = true;
    queryCursor._markError(err);
    if (queryCursor.listeners('error').length > 0) {
      queryCursor._errorEmitted = true;
      queryCursor.emit('error', queryCursor._error);
    }
  }
}

/**
 * Necessary to satisfy the Readable API
 * @method _read
 * @memberOf QueryCursor
 * @instance
 * @api private
 */

QueryCursor.prototype._read = function() {
  _next(this, (error, doc) => {
    if (error) {
      this._errorEmitted = true;
      return this.emit('error', error);
    }
    if (!doc) {
      this.push(null);
      this.cursor.close((error) => {
        if (error) {
          return this.emit('error', error);
        }
      });
      return;
    }
    this.push(doc);
  });
};

/**
 * Returns the underlying cursor from the MongoDB Node driver that this cursor uses.
 *
 * @method getDriverCursor
 * @memberOf QueryCursor
 * @returns {Cursor} MongoDB Node driver cursor instance
 * @instance
 * @api public
 */

QueryCursor.prototype.getDriverCursor = async function getDriverCursor() {
  if (this.cursor) {
    return this.cursor;
  }
  if (this._error) {
    throw this._error;
  }

  await once(this, 'cursor');
  return this.cursor;
};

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
 * @return {QueryCursor}
 * @memberOf QueryCursor
 * @api public
 * @method map
 */

Object.defineProperty(QueryCursor.prototype, 'map', {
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
 * @memberOf QueryCursor
 * @instance
 * @api private
 */

QueryCursor.prototype._markError = function(error) {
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
 * @emits close
 * @see AggregationCursor.close https://mongodb.github.io/node-mongodb-native/7.0/classes/AggregationCursor.html#close
 */

QueryCursor.prototype.close = async function close() {
  if (typeof arguments[0] === 'function') {
    throw new MongooseError('QueryCursor.prototype.close() no longer accepts a callback');
  }
  try {
    await this.cursor.close();
    this._closed = true;
    this.emit('close');
  } catch (error) {
    if (this.listeners('error').length > 0) {
      this._errorEmitted = true;
      this.emit('error', error);
    }
    throw error;
  }
};

/**
 * Marks this cursor as destroyed. Will stop streaming and subsequent calls to
 * `next()` will error.
 *
 * @return {this}
 * @api private
 * @method _destroy
 */

QueryCursor.prototype._destroy = function _destroy(error, callback) {
  let waitForCursor = null;
  if (!this._initializationComplete) {
    waitForCursor = waitForInitialization(this);
  } else {
    waitForCursor = Promise.resolve();
  }

  waitForCursor
    .then(() => {
      return this.cursor?.close();
    })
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
 * Rewind this cursor to its uninitialized state. Any options that are present on the cursor will
 * remain in effect. Iterating this cursor will cause new queries to be sent to the server, even
 * if the resultant data has already been retrieved by this cursor.
 *
 * @return {AggregationCursor} this
 * @api public
 * @method rewind
 */

QueryCursor.prototype.rewind = function() {
  _waitForCursor(this, () => {
    this.cursor.rewind();
    this._closed = false;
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

QueryCursor.prototype.next = async function next() {
  if (typeof arguments[0] === 'function') {
    throw new MongooseError('QueryCursor.prototype.next() no longer accepts a callback');
  }
  if (this._closed) {
    throw new MongooseError('Cannot call `next()` on a closed cursor');
  }
  const _this = this;
  return cursorNextChannel.trace(function maybeTracedQueryCursorNext() {
    return new Promise((resolve, reject) => {
      _next(_this, function(error, doc) {
        if (error) {
          return reject(error);
        }
        resolve(doc);
      });
    });
  }, () => ({
    operation: _this.query.op || 'find',
    collection: _this.query.mongooseCollection.name,
    database: _this.model.db?.name,
    serverAddress: _this.model.db?.host,
    serverPort: _this.model.db?.port,
    batchSize: _this.options.batchSize || _this.query.options?.batchSize,
    tailable: _this.options.tailable || _this.query.options?.tailable || false,
    args: {
      filter: _this.query.getFilter(),
      options: _this.query._mongooseOptions
    }
  }));
};

/**
 * Execute `fn` for every document in the cursor. If `fn` returns a promise,
 * will wait for the promise to resolve before iterating on to the next one.
 * Returns a promise that resolves when done.
 *
 * #### Example:
 *
 *     // Iterate over documents asynchronously
 *     Thing.
 *       find({ name: /^hello/ }).
 *       cursor().
 *       eachAsync(async function (doc, i) {
 *         doc.foo = doc.bar + i;
 *         await doc.save();
 *       })
 *
 * @param {Function} fn
 * @param {object} [options]
 * @param {number} [options.parallel] the number of promises to execute in parallel. Defaults to 1.
 * @param {number} [options.batchSize] if set, will call `fn()` with arrays of documents with length at most `batchSize`
 * @param {boolean} [options.continueOnError=false] if true, `eachAsync()` iterates through all docs even if `fn` throws an error. If false, `eachAsync()` throws an error immediately if the given function `fn()` throws an error.
 * @return {Promise}
 * @api public
 * @method eachAsync
 */

QueryCursor.prototype.eachAsync = function(fn, opts) {
  if (typeof arguments[2] === 'function') {
    throw new MongooseError('QueryCursor.prototype.eachAsync() no longer accepts a callback');
  }
  if (typeof opts === 'function') {
    opts = {};
  }
  opts = opts || {};

  return eachAsync((cb) => _next(this, cb), fn, opts);
};

/**
 * The `options` passed in to the `QueryCursor` constructor.
 *
 * @api public
 * @property options
 */

QueryCursor.prototype.options;

/**
 * Adds a [cursor flag](https://mongodb.github.io/node-mongodb-native/7.0/classes/FindCursor.html#addCursorFlag).
 * Useful for setting the `noCursorTimeout` and `tailable` flags.
 *
 * @param {'tailable'|'oplogReplay'|'noCursorTimeout'|'awaitData'|'partial'} flag
 * @param {boolean} value
 * @return {AggregationCursor} this
 * @api public
 * @method addCursorFlag
 */

QueryCursor.prototype.addCursorFlag = function(flag, value) {
  _waitForCursor(this, () => {
    this.cursor.addCursorFlag(flag, value);
  });
  return this;
};

/**
 * Returns an asyncIterator for use with [`for/await/of` loops](https://thecodebarbarian.com/getting-started-with-async-iterators-in-node-js).
 * You do not need to call this function explicitly, the JavaScript runtime
 * will call it for you.
 *
 * #### Example:
 *
 *     // Works without using `cursor()`
 *     for await (const doc of Model.find([{ $sort: { name: 1 } }])) {
 *       console.log(doc.name);
 *     }
 *
 *     // Can also use `cursor()`
 *     for await (const doc of Model.find([{ $sort: { name: 1 } }]).cursor()) {
 *       console.log(doc.name);
 *     }
 *
 * Node.js 10.x supports async iterators natively without any flags. You can
 * enable async iterators in Node.js 8.x using the [`--harmony_async_iteration` flag](https://github.com/tc39/proposal-async-iteration/issues/117#issuecomment-346695187).
 *
 * **Note:** This function is not if `Symbol.asyncIterator` is undefined. If
 * `Symbol.asyncIterator` is undefined, that means your Node.js version does not
 * support async iterators.
 *
 * @method [Symbol.asyncIterator]
 * @memberOf QueryCursor
 * @instance
 * @api public
 */

if (Symbol.asyncIterator != null) {
  QueryCursor.prototype[Symbol.asyncIterator] = function queryCursorAsyncIterator() {
    // Set so QueryCursor knows it should transform results for async iterators into `{ value, done }` syntax
    this._mongooseOptions._asyncIterator = true;
    return this;
  };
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

QueryCursor.prototype.return = async function(value) {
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

  // Create a custom callback to handle transforms, async iterator, and transformNull
  callback = function(err, doc) {
    if (err) {
      return cb(err);
    }

    // Handle null documents - if asyncIterator, we need to return `done: true`, otherwise just
    // skip. In either case, avoid transforms.
    if (doc === null) {
      if (ctx._mongooseOptions._asyncIterator) {
        return cb(null, { done: true });
      } else {
        return cb(null, null);
      }
    }

    // Apply transforms
    if (ctx._transforms.length && doc !== null) {
      try {
        doc = ctx._transforms.reduce(function(doc, fn) {
          return fn.call(ctx, doc);
        }, doc);
      } catch (err) {
        return cb(err);
      }
    }

    // This option is set in `Symbol.asyncIterator` code paths.
    // For async iterator, we need to convert to {value, done} format
    if (ctx._mongooseOptions._asyncIterator) {
      return cb(null, { value: doc, done: false });
    }

    return cb(null, doc);
  };

  if (ctx._error) {
    return immediate(function() {
      callback(ctx._error);
    });
  }
  if (ctx.skipped) {
    return immediate(() => callback(null, null));
  }

  if (ctx.cursor) {
    if (ctx.query._mongooseOptions.populate && !ctx._pop) {
      ctx._pop = helpers.preparePopulationOptionsMQ(ctx.query,
        ctx.query._mongooseOptions);
      ctx._pop.__noPromise = true;
    }
    if (ctx.query._mongooseOptions.populate && ctx.options._populateBatchSize > 1) {
      if (ctx._batchDocs && ctx._batchDocs.length) {
        // Return a cached populated doc
        return _nextDoc(ctx, ctx._batchDocs.shift(), ctx._pop, callback);
      } else if (ctx._batchExhausted) {
        // Internal cursor reported no more docs. Act the same here
        return callback(null, null);
      } else {
        // Request as many docs as batchSize, to populate them also in batch
        ctx._batchDocs = [];
        ctx.cursor.next().then(
          res => { _onNext.call({ ctx, callback }, null, res); },
          err => { _onNext.call({ ctx, callback }, err); }
        );
        return;
      }
    } else {
      return ctx.cursor.next().then(
        doc => {
          if (!doc) {
            callback(null, null);
            return;
          }

          if (!ctx.query._mongooseOptions.populate) {
            return _nextDoc(ctx, doc, null, callback);
          }

          if (ctx.query._mongooseOptions.lean) {
            // `_nextDoc()` applies the lean transform, which must run after populate
            ctx.query.model.populate(doc, ctx._pop).then(
              doc => _nextDoc(ctx, doc, ctx._pop, callback),
              err => callback(err)
            );
            return;
          }

          _nextDoc(ctx, doc, ctx._pop, (err, doc) => {
            if (err != null) {
              return callback(err);
            }
            ctx.query.model.populate(doc, ctx._pop).then(
              doc => callback(null, doc),
              err => callback(err)
            );
          });
        },
        error => {
          callback(error);
        }
      );
    }
  } else {
    ctx.once('error', cb);

    ctx.once('cursor', function(cursor) {
      ctx.removeListener('error', cb);
      if (cursor == null) {
        if (ctx.skipped) {
          return cb(null, null);
        }
        return;
      }
      _next(ctx, cb);
    });
  }
}

/*!
 * ignore
 */

function _onNext(error, doc) {
  if (error) {
    return this.callback(error);
  }
  if (!doc) {
    this.ctx._batchExhausted = true;
    return _populateBatch.call(this);
  }

  this.ctx._batchDocs.push(doc);

  if (this.ctx._batchDocs.length < this.ctx.options._populateBatchSize) {
    // If both `batchSize` and `_populateBatchSize` are huge, calling `next()` repeatedly may
    // cause a stack overflow. So make sure we clear the stack.
    immediate(() => this.ctx.cursor.next().then(
      res => { _onNext.call(this, null, res); },
      err => { _onNext.call(this, err); }
    ));
  } else {
    _populateBatch.call(this);
  }
}

/*!
 * ignore
 */

function _populateBatch() {
  if (!this.ctx._batchDocs.length) {
    return this.callback(null, null);
  }
  this.ctx.query.model.populate(this.ctx._batchDocs, this.ctx._pop).then(
    () => {
      _nextDoc(this.ctx, this.ctx._batchDocs.shift(), this.ctx._pop, this.callback);
    },
    err => {
      this.callback(err);
    }
  );
}

/*!
 * ignore
 */

function _nextDoc(ctx, doc, pop, callback) {
  const lean = ctx.query._mongooseOptions.lean;
  if (lean) {
    // Apply the `lean` options like `find()` does: after populate, but before post hooks
    // and the cursor's own transforms
    try {
      const versionKey = ctx.model.schema.options.versionKey;
      if (lean.versionKey === false && versionKey && !ctx.query._mongooseOptions.populate) {
        delete doc[versionKey];
      }
      completeManyLean(ctx.model.schema, [doc], { lean });
    } catch (err) {
      return callback(err);
    }
    return ctx.model.hooks.execPost('find', ctx.query, [[doc]], { filter: ctx._postMiddlewareFilter }).then(() => callback(null, doc), err => callback(err));
  }

  const { model, _fields, _userProvidedFields, options } = ctx.query;
  helpers.createModelAndInit(model, doc, _fields, _userProvidedFields, options, pop, (err, doc) => {
    if (err != null) {
      return callback(err);
    }
    if (options.session != null) {
      doc.$session(options.session);
    }
    ctx.model.hooks.execPost('find', ctx.query, [[doc]], { filter: ctx._postMiddlewareFilter }).then(() => callback(null, doc), err => callback(err));
  });
}

/*!
 * ignore
 */

function _waitForCursor(ctx, cb) {
  if (ctx.cursor) {
    return cb();
  }
  ctx.once('cursor', function(cursor) {
    if (cursor == null) {
      return;
    }
    cb();
  });
}

module.exports = QueryCursor;
