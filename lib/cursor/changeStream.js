'use strict';

/*!
 * Module dependencies.
 */

const EventEmitter = require('events').EventEmitter;
const MongooseError = require('../error/mongooseError');

/*!
 * Events that Mongoose re-emits from the MongoDB driver's change stream
 */

const driverChangeStreamEvents = ['close', 'change', 'end', 'error', 'resumeTokenChanged'];

/**
 * Wrapper around the MongoDB driver's change stream that supports creating a change stream before
 * Mongoose is connected, and hydrating `fullDocument`.
 *
 * Do **not** instantiate this class directly. Use
 * [`Model.watch()`](https://mongoosejs.com/docs/api/model.html#Model.watch()) or
 * [`Connection#watch()`](https://mongoosejs.com/docs/api/connection.html#Connection.prototype.watch()) instead.
 *
 * @inherits EventEmitter https://nodejs.org/api/events.html#class-eventemitter
 * @event `ready`: Emitted when the underlying change stream is created
 * @event `change`: Emitted when a change occurred
 * @event `resumeTokenChanged`: Emitted when the change stream's resume token changes
 * @event `error`: Emitted when an error occurred
 * @event `end`: Emitted when the underlying stream ends
 * @event `close`: Emitted when the underlying stream is closed
 * @api public
 */

class ChangeStream extends EventEmitter {
  /**
   * @param {Promise<object>} changeStreamPromise resolves to the MongoDB driver's change stream
   * @param {Array} [pipeline]
   * @param {object} [options]
   * @param {boolean} [options.hydrate=false] if true, convert `fullDocument` to a Mongoose document. Requires `options.model`.
   * @param {Model} [options.model] the model to use to hydrate `fullDocument`
   * @api private
   */

  constructor(changeStreamPromise, pipeline, options) {
    super();

    this.driverChangeStream = null;
    this.closed = false;
    this.bindedEvents = false;
    this.pipeline = pipeline;
    this.options = options;
    this.errored = false;

    if (options?.hydrate && !options.model) {
      throw new Error(
        'Cannot create change stream with `hydrate: true` ' +
        'unless calling `Model.watch()`'
      );
    }

    this.$driverChangeStreamPromise = changeStreamPromise.then(
      driverChangeStream => {
        this.driverChangeStream = driverChangeStream;
        // Use setImmediate so the stream pump (_read) has a chance to run and
        // the driver cursor initializes before 'ready' resolves. Without this,
        // changes emitted immediately after 'ready' can be missed because the
        // underlying cursor hasn't sent its initial aggregate to MongoDB yet.
        setImmediate(() => this.emit('ready'));
        return this;
      },
      err => {
        this.errored = true;
        this.emit('error', err);
        throw err;
      }
    );
  }

  /**
   * Start re-emitting the driver change stream's events on this change stream. Only called once there
   * is a listener, because listening for events puts the driver change stream in event emitter mode,
   * which means `next()` and `hasNext()` throw an error.
   *
   * @api private
   */

  _bindEvents() {
    if (this.bindedEvents) {
      return;
    }

    this.bindedEvents = true;

    if (this.driverChangeStream == null) {
      this.$driverChangeStreamPromise.then(
        () => {
          this.driverChangeStream.on('close', () => {
            this.closed = true;
          });

          driverChangeStreamEvents.forEach(ev => {
            this.driverChangeStream.on(ev, data => {
              if (data?.fullDocument != null && this.options?.hydrate) {
                data.fullDocument = this.options.model.hydrate(data.fullDocument);
              }
              this.emit(ev, data);
            });
          });
        },
        () => {} // No need to register events if opening change stream failed
      );

      return;
    }

    this.driverChangeStream.on('close', () => {
      this.closed = true;
    });

    driverChangeStreamEvents.forEach(ev => {
      this.driverChangeStream.on(ev, data => {
        if (data?.fullDocument != null && this.options?.hydrate) {
          data.fullDocument = this.options.model.hydrate(data.fullDocument);
        }
        this.emit(ev, data);
      });
    });
  }

  /**
   * Returns a promise that resolves to `true` if there is another change available. Waits for the
   * underlying change stream to open if necessary.
   *
   * @return {Promise<boolean>}
   * @api public
   */

  async hasNext() {
    if (typeof arguments[0] === 'function') {
      throw new MongooseError('ChangeStream.prototype.hasNext() no longer accepts a callback');
    }
    if (this.errored) {
      throw new MongooseError('Cannot call hasNext() on errored ChangeStream');
    }

    if (this.driverChangeStream == null) {
      await this.$driverChangeStreamPromise;
    }
    return this.driverChangeStream.hasNext();
  }

  /**
   * Returns a promise that resolves to the next change. Waits for the underlying change stream to
   * open if necessary. If the `hydrate` option is set, `fullDocument` will be a Mongoose document.
   *
   * @return {Promise<object>}
   * @api public
   */

  async next() {
    if (typeof arguments[0] === 'function') {
      throw new MongooseError('ChangeStream.prototype.next() no longer accepts a callback');
    }
    if (this.errored) {
      throw new MongooseError('Cannot call next() on errored ChangeStream');
    }

    if (this.driverChangeStream == null) {
      await this.$driverChangeStreamPromise;
    }
    const data = await this.driverChangeStream.next();
    if (data.fullDocument != null && this.options?.hydrate) {
      data.fullDocument = this.options.model.hydrate(data.fullDocument);
    }
    return data;
  }

  /**
   * Add an event listener. Alias for `on()`.
   *
   * @param {string} event
   * @param {Function} handler
   * @return {ChangeStream} this
   * @api public
   */

  addListener(event, handler) {
    if (this.errored) {
      throw new MongooseError('Cannot call addListener() on errored ChangeStream');
    }
    this._bindEvents();
    return super.addListener(event, handler);
  }

  /**
   * Add an event listener. The change stream starts listening for changes when you add the first listener.
   *
   * @param {string} event
   * @param {Function} handler
   * @return {ChangeStream} this
   * @api public
   */

  on(event, handler) {
    if (this.errored) {
      throw new MongooseError('Cannot call on() on errored ChangeStream');
    }
    this._bindEvents();
    return super.on(event, handler);
  }

  /**
   * Add an event listener that is called at most once.
   *
   * @param {string} event
   * @param {Function} handler
   * @return {ChangeStream} this
   * @api public
   */

  once(event, handler) {
    if (this.errored) {
      throw new MongooseError('Cannot call once() on errored ChangeStream');
    }
    this._bindEvents();
    return super.once(event, handler);
  }

  /**
   * Close the change stream. If the underlying change stream is still opening, waits for it to open
   * and then closes it.
   *
   * @return {Promise<void>}
   * @api public
   */

  close() {
    this.closed = true;
    if (this.driverChangeStream) {
      return this.driverChangeStream.close();
    } else {
      return this.$driverChangeStreamPromise.then(
        () => this.driverChangeStream.close(),
        () => {} // No need to close if opening the change stream failed
      );
    }
  }
}

/*!
 * Module exports.
 */

module.exports = ChangeStream;
