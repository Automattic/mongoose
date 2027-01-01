'use strict';

/*!
 * Module dependencies.
 */

const DivergentArrayError = require('./error/divergentArray');
const EventEmitter = require('events').EventEmitter;
const InternalCache = require('./internal');
const Kareem = require('kareem');
const MongooseBuffer = require('./types/buffer');
const MongooseError = require('./error/index');
const ModifiedPathsSnapshot = require('./modifiedPathsSnapshot');
const ObjectExpectedError = require('./error/objectExpected');
const ObjectParameterError = require('./error/objectParameter');
const ParallelValidateError = require('./error/parallelValidate');
const PathTrie = require('./helpers/pathTrie');
const Schema = require('./schema');
const StrictModeError = require('./error/strict');
const ValidationError = require('./error/validation');
const ValidatorError = require('./error/validator');
const $__hasIncludedChildren = require('./helpers/projection/hasIncludedChildren');
const applyDefaults = require('./helpers/document/applyDefaults');
const cleanModifiedSubpaths = require('./helpers/document/cleanModifiedSubpaths');
const clone = require('./helpers/clone');
const isInPathsToSave = require('./helpers/document/isInPathsToSave');
const compile = require('./helpers/document/compile').compile;
const defineKey = require('./helpers/document/compile').defineKey;
const firstKey = require('./helpers/firstKey');
const getConstructorName = require('./helpers/getConstructorName');
const getEmbeddedDiscriminatorPath = require('./helpers/document/getEmbeddedDiscriminatorPath');
const getKeysInSchemaOrder = require('./helpers/schema/getKeysInSchemaOrder');
const getOwnProperty = require('./helpers/getOwnProperty');
const getSubdocumentStrictValue = require('./helpers/schema/getSubdocumentStrictValue');
const handleSpreadDoc = require('./helpers/document/handleSpreadDoc');
const isDefiningProjection = require('./helpers/projection/isDefiningProjection');
const isExclusive = require('./helpers/projection/isExclusive');
const isMongooseDocument = require('./helpers/isMongooseDocument');
const isPathExcluded = require('./helpers/projection/isPathExcluded');
const inspect = require('util').inspect;
const internalToObjectOptions = require('./options').internalToObjectOptions;
const markArraySubdocsPopulated = require('./helpers/populate/markArraySubdocsPopulated');
const minimize = require('./helpers/minimize');
const mpath = require('mpath');
const parentPaths = require('./helpers/path/parentPaths');
const queryhelpers = require('./queryHelpers');
const { buildMiddlewareFilter } = require('./helpers/buildMiddlewareFilter');
const utils = require('./utils');
const isPromise = require('./helpers/isPromise');

const deepEqual = utils.deepEqual;

const applyDefaultsBeforeSettersOptions = Object.freeze({ skipParentChangeTracking: true });

const arrayAtomicsBackupSymbol = require('./helpers/symbols').arrayAtomicsBackupSymbol;
const arrayAtomicsSymbol = require('./helpers/symbols').arrayAtomicsSymbol;
const documentArrayParent = require('./helpers/symbols').documentArrayParent;
const documentIsModified = require('./helpers/symbols').documentIsModified;
const documentModifiedPaths = require('./helpers/symbols').documentModifiedPaths;
const documentSchemaSymbol = require('./helpers/symbols').documentSchemaSymbol;
const getSymbol = require('./helpers/symbols').getSymbol;
const modelSymbol = require('./helpers/symbols').modelSymbol;
const populateModelSymbol = require('./helpers/symbols').populateModelSymbol;
const scopeSymbol = require('./helpers/symbols').scopeSymbol;
const schemaMixedSymbol = require('./schema/symbols').schemaMixedSymbol;
const getDeepestSubdocumentForPath = require('./helpers/document/getDeepestSubdocumentForPath');
const sessionNewDocuments = require('./helpers/symbols').sessionNewDocuments;
const toObjectRecursive = require('./helpers/document/toObjectRecursive');

let DocumentArray;
let Embedded;

const specialProperties = utils.specialProperties;

const VERSION_WHERE = 1;
const VERSION_INC = 2;
const VERSION_ALL = VERSION_WHERE | VERSION_INC;

/*!
 * Document internals that don't start with `$`. `isNew` is a getter/setter
 * for `$isNew`.
 */

const documentInternalKeys = new Set(['_doc', '__parentArray', '__index', 'isNew']);

// Schema types whose values `Document.prototype.$inc()` can add up
const incrementableTypes = new Set(['Number', 'Int32', 'Double', 'BigInt']);

/**
 * The core Mongoose document constructor. You should not call this directly,
 * the Mongoose [Model constructor](./api/model.html#Model()) calls this for you.
 *
 * @param {object} obj the values to set
 * @param {object} [fields] optional object containing the fields which were selected in the query returning this document and any populated paths data
 * @param {object} [options] various configuration options for the document
 * @param {boolean} [options.defaults=true] if `false`, skip applying default values to this document.
 * @param {boolean} [options.skipId=false] By default, Mongoose document if one is not provided and the document's schema does not override Mongoose's default `_id`. Set `skipId` to `true` to skip this generation step.
 * @inherits NodeJS EventEmitter https://nodejs.org/api/events.html#class-eventemitter
 * @event `init`: Emitted on a document after it has been retrieved from the db and fully hydrated by Mongoose.
 * @event `save`: Emitted when the document is successfully saved
 * @api private
 */

function Document(obj, fields, options) {
  if (typeof options === 'boolean') {
    throw new Error('The skipId parameter has been removed. Use { skipId: true } in the options parameter instead.');
  }
  // The constructor only reads from `options`. `$set()` gets its own copy below
  // because it may modify the options it receives.
  if (options == null) {
    options = {};
  }
  let skipId = options.skipId;

  this.$__ = new InternalCache();

  // Support `browserDocument.js` syntax
  if (this.$__schema == null) {
    const _schema = utils.isObject(fields) && !fields.instanceOfSchema ?
      new Schema(fields) :
      fields;

    this.$__setSchema(_schema);
    options = Object.assign({}, options);
    fields = options;
    skipId = options.skipId;
  }

  // Avoid setting `isNew` to `true`, because it is `true` by default
  if (options.isNew != null && options.isNew !== true) {
    this.$isNew = options.isNew;
  }

  if (options.priorDoc != null) {
    this.$__.priorDoc = options.priorDoc;
  }

  if (skipId) {
    this.$__.skipId = skipId;
  }

  if (obj != null && typeof obj !== 'object') {
    throw new ObjectParameterError(obj, 'obj', 'Document');
  }

  let defaults = true;
  if (options.defaults !== undefined) {
    this.$__.defaults = options.defaults;
    defaults = options.defaults;
  }

  const schema = this.$__schema;

  if (typeof fields === 'boolean' || fields === 'throw') {
    if (fields !== true) {
      this.$__.strictMode = fields;
    }
    fields = undefined;
  } else if (options.strict !== undefined) {
    this.$__.strictMode = options.strict;
  } else if (schema.options.strict !== true) {
    this.$__.strictMode = schema.options.strict;
  }

  const requiredPaths = schema.requiredPaths();
  for (const path of requiredPaths) {
    this.$__.activePaths.require(path);
  }

  let exclude = null;

  // determine if this doc is a result of a query with
  // excluded fields
  if (utils.isPOJO(fields) && utils.hasOwnKeys(fields)) {
    exclude = isExclusive(fields);
    this.$__.selected = fields;
    this.$__.exclude = exclude;
  }

  const hasIncludedChildren = exclude === false && fields ?
    $__hasIncludedChildren(fields) :
    null;

  let hasPostSetterDefaults = true;
  if (this._doc == null) {
    this.$__buildDoc(obj, fields, skipId, exclude, hasIncludedChildren, false);

    // By default, defaults get applied **before** setting initial values
    // Re: gh-6155
    if (defaults) {
      hasPostSetterDefaults = applyDefaults(this, fields, exclude, hasIncludedChildren, true, null, applyDefaultsBeforeSettersOptions);
    }
  }
  if (obj) {
    const setOptions = Object.assign({}, options);
    // Skip set hooks
    if (this.$__original_set) {
      this.$__original_set(obj, undefined, true, setOptions);
    } else {
      this.$set(obj, undefined, true, setOptions);
    }

    if (obj.$__ != null && obj instanceof Document) {
      this.$isNew = obj.$isNew;
    }
  }

  // Function defaults get applied **after** setting initial values so they
  // see the full doc rather than an empty one, unless they opt out.
  // Re: gh-3781, gh-6155
  if (options.willInit && defaults) {
    if (options.skipDefaults) {
      this.$__.skipDefaults = options.skipDefaults;
    }
  } else if (defaults && hasPostSetterDefaults) {
    applyDefaults(this, fields, exclude, hasIncludedChildren, false, options.skipDefaults);
  }

  if (!this.$__.strictMode && obj) {
    const _this = this;
    const keys = Object.keys(this._doc);

    keys.forEach(function(key) {
      // Avoid methods, virtuals, existing fields, and internals like `$__` or `_doc`. The latter is
      // to avoid overwriting Mongoose internals.
      if (!(key in schema.tree) && !(key in schema.methods) && !(key in schema.virtuals) && canSetAdhocKey(key)) {
        defineKey({ prop: key, subprops: null, prototype: _this });
      }
    });
  }

  applyQueue(this);
}

Document.prototype.$isMongooseDocumentPrototype = true;

/**
 * Boolean flag specifying if the document is new. If you create a document
 * using `new`, this document will be considered "new". `$isNew` is how
 * Mongoose determines whether `save()` should use `insertOne()` to create
 * a new document or `updateOne()` to update an existing document.
 *
 * #### Example:
 *
 *     const user = new User({ name: 'John Smith' });
 *     user.$isNew; // true
 *
 *     await user.save(); // Sends an `insertOne` to MongoDB
 *
 * On the other hand, if you load an existing document from the database
 * using `findOne()` or another [query operation](https://mongoosejs.com/docs/queries.html),
 * `$isNew` will be false.
 *
 * #### Example:
 *
 *     const user = await User.findOne({ name: 'John Smith' });
 *     user.$isNew; // false
 *
 * Mongoose sets `$isNew` to `false` immediately after `save()` succeeds.
 * That means Mongoose sets `$isNew` to false **before** `post('save')` hooks run.
 * In `post('save')` hooks, `$isNew` will be `false` if `save()` succeeded.
 *
 * #### Example:
 *
 *     userSchema.post('save', function() {
 *       this.$isNew; // false
 *     });
 *     await User.create({ name: 'John Smith' });
 *
 * For subdocuments, `$isNew` is true if either the parent has `$isNew` set,
 * or if you create a new subdocument.
 *
 * #### Example:
 *
 *     // Assume `Group` has a document array `users`
 *     const group = await Group.findOne();
 *     group.users[0].$isNew; // false
 *
 *     group.users.push({ name: 'John Smith' });
 *     group.users[1].$isNew; // true
 *
 * @api public
 * @property $isNew
 * @memberOf Document
 * @instance
 */

Object.defineProperty(Document.prototype, 'isNew', {
  get: function() {
    return this.$isNew;
  },
  set: function(value) {
    this.$isNew = value;
  }
});

/**
 * Hash containing current validation errors.
 *
 * @api public
 * @property errors
 * @memberOf Document
 * @instance
 */

Object.defineProperty(Document.prototype, 'errors', {
  get: function() {
    return this.$errors;
  },
  set: function(value) {
    this.$errors = value;
  }
});

/*!
 * ignore
 */

Document.prototype.$isNew = true;

/*!
 * Document exposes the NodeJS event emitter API, so you can use
 * `on`, `once`, etc.
 */
utils.each(
  ['on', 'once', 'emit', 'listeners', 'removeListener', 'setMaxListeners',
    'removeAllListeners', 'addListener'],
  function(emitterFn) {
    Document.prototype[emitterFn] = function() {
      // Delay creating emitter until necessary because emitters take up a lot of memory,
      // especially for subdocuments.
      if (!this.$__.emitter) {
        if (emitterFn === 'emit') {
          return;
        }
        this.$__.emitter = new EventEmitter();
        this.$__.emitter.setMaxListeners(0);
      }
      return this.$__.emitter[emitterFn].apply(this.$__.emitter, arguments);
    };
    Document.prototype[`$${emitterFn}`] = Document.prototype[emitterFn];
  });

Document.prototype.constructor = Document;

for (const i in EventEmitter.prototype) {
  Document[i] = EventEmitter.prototype[i];
}

/**
 * The document's internal schema.
 *
 * @api private
 * @property schema
 * @memberOf Document
 * @instance
 */

Document.prototype.$__schema;

/**
 * The document's schema.
 *
 * @api public
 * @property schema
 * @memberOf Document
 * @instance
 */

Document.prototype.schema;

/**
 * Empty object that you can use for storing properties on the document. This
 * is handy for passing data to middleware without conflicting with Mongoose
 * internals.
 *
 * #### Example:
 *
 *     schema.pre('save', function() {
 *       // Mongoose will set `isNew` to `false` if `save()` succeeds
 *       this.$locals.wasNew = this.isNew;
 *     });
 *
 *     schema.post('save', function() {
 *       // Prints true if `isNew` was set before `save()`
 *       console.log(this.$locals.wasNew);
 *     });
 *
 * @api public
 * @property $locals
 * @memberOf Document
 * @instance
 */

Object.defineProperty(Document.prototype, '$locals', {
  configurable: false,
  enumerable: false,
  get: function() {
    if (this.$__.locals == null) {
      this.$__.locals = {};
    }
    return this.$__.locals;
  },
  set: function(v) {
    this.$__.locals = v;
  }
});

/**
 * Legacy alias for `$isNew`.
 *
 * @api public
 * @property isNew
 * @memberOf Document
 * @see $isNew https://mongoosejs.com/docs/api/document.html#Document.prototype.$isNew
 * @instance
 */

Document.prototype.isNew;

/**
 * Set this property to add additional query filters when Mongoose saves this document and `isNew` is false.
 *
 * #### Example:
 *
 *     // Make sure `save()` never updates a soft deleted document.
 *     schema.pre('save', function() {
 *       this.$where = { isDeleted: false };
 *     });
 *
 * @api public
 * @property $where
 * @memberOf Document
 * @instance
 */

Object.defineProperty(Document.prototype, '$where', {
  configurable: false,
  enumerable: false,
  writable: true
});

/**
 * The string version of this documents _id.
 *
 * #### Note:
 *
 * This getter exists on all documents by default. The getter can be disabled by setting the `id` [option](https://mongoosejs.com/docs/guide.html#id) of its `Schema` to false at construction time.
 *
 *     new Schema({ name: String }, { id: false });
 *
 * @api public
 * @see Schema options https://mongoosejs.com/docs/guide.html#options
 * @property id
 * @memberOf Document
 * @instance
 */

Document.prototype.id;

/**
 * Hash containing current validation $errors.
 *
 * @api public
 * @property $errors
 * @memberOf Document
 * @instance
 */

Document.prototype.$errors;

/**
 * A string containing the current operation that Mongoose is executing
 * on this document. May be `null`, `'save'`, `'validate'`, or `'remove'`.
 *
 * #### Example:
 *
 *     const doc = new Model({ name: 'test' });
 *     doc.$op; // null
 *
 *     const promise = doc.save();
 *     doc.$op; // 'save'
 *
 *     await promise;
 *     doc.$op; // null
 *
 * @api public
 * @property $op
 * @memberOf Document
 * @instance
 */

Object.defineProperty(Document.prototype, '$op', {
  get: function() {
    return this.$__.op || null;
  },
  set: function(value) {
    this.$__.op = value;
  }
});

/*!
 * ignore
 */

function $applyDefaultsToNested(val, path, doc) {
  if (val == null) {
    return;
  }

  // Paths underneath `path` with defaults, excluding map value paths (`$*`)
  const nestedDefaults = doc.$__schema._getDefaultsCache().defaultsByNestedPath.get(path);
  if (nestedDefaults == null) {
    return;
  }
  const { paths, schemaTypes, depth: numPathPieces } = nestedDefaults;
  const plen = paths.length;

  for (let i = 0; i < plen; ++i) {
    const p = paths[i];
    const type = schemaTypes[i];
    const pieces = type.splitPath();
    const len = pieces.length;

    let cur = val;
    for (let j = numPathPieces; j < len; ++j) {
      const piece = pieces[j];

      if (j === len - 1) {
        if (cur[piece] !== void 0) {
          break;
        }

        try {
          const def = type.getDefault(doc, false);
          if (def !== void 0) {
            cur[piece] = def;
            doc.$__.activePaths.default(p);
          }
        } catch (err) {
          doc.invalidate(p, err);
        }
        break;
      }

      if (cur[piece] == null) {
        cur[piece] = {};
      } else if (typeof cur[piece] !== 'object') {
        // Don't overwrite user-specified primitives with an object
        break;
      }
      cur = cur[piece];
    }
  }
}

/**
 * Builds the default doc structure
 *
 * @param {object} obj
 * @param {object} [fields]
 * @param {boolean} [skipId]
 * @param {boolean} [exclude]
 * @param {object} [hasIncludedChildren]
 * @api private
 * @method $__buildDoc
 * @memberOf Document
 * @instance
 */

Document.prototype.$__buildDoc = function(obj, fields, skipId, exclude, hasIncludedChildren) {
  // This function only creates intermediate objects for nested paths (e.g.
  // `{ nested: {} }` for path `nested.name`), so if the schema has no nested
  // paths then `_doc` starts out empty.
  if (!utils.hasOwnKeys(this.$__schema.nested)) {
    this._doc = {};
    return;
  }

  const doc = {};

  const paths = Object.keys(this.$__schema.paths);
  const plen = paths.length;
  let ii = 0;

  for (; ii < plen; ++ii) {
    const p = paths[ii];

    // Don't build up any paths that are underneath a map, we don't know
    // what the keys will be
    if (p.includes('$*')) {
      continue;
    }

    const path = this.$__schema.paths[p].splitPath();
    const len = path.length;
    // This loop only creates intermediate objects for nested paths: it never
    // sets any leaf values, so single-segment paths are no-ops.
    if (len === 1) {
      continue;
    }
    const last = len - 1;
    let curPath = '';
    let doc_ = doc;
    let included = false;

    for (let i = 0; i < len; ++i) {
      const piece = path[i];

      if (!curPath.length) {
        curPath = piece;
      } else {
        curPath += '.' + piece;
      }

      // support excluding intermediary levels
      if (exclude === true) {
        if (curPath in fields) {
          break;
        }
      } else if (exclude === false && fields && !included) {
        if (curPath in fields) {
          included = true;
        } else if (!hasIncludedChildren[curPath]) {
          break;
        }
      }

      if (i < last) {
        doc_ = doc_[piece] || (doc_[piece] = {});
      }
    }
  }

  this._doc = doc;
};

/*!
 * Converts to POJO when you use the document for querying
 */

Document.prototype.toBSON = function() {
  return this.toObject(internalToObjectOptions);
};

/**
 * Hydrates this document with the data in `doc`. Does not run setters or mark any paths modified.
 *
 * Called internally after a document is returned from MongoDB. Normally,
 * you do **not** need to call this function on your own.
 *
 * This function triggers `init` [middleware](https://mongoosejs.com/docs/middleware.html).
 * Note that `init` hooks are [synchronous](https://mongoosejs.com/docs/middleware.html#synchronous).
 *
 * @param {object} doc raw document returned by mongo
 * @param {object} [opts]
 * @param {boolean} [opts.hydratedPopulatedDocs=false] If true, hydrate and mark as populated any paths that are populated in the raw document
 * @param {Function} [fn]
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.init = function(doc, opts, fn) {
  if (typeof opts === 'function') {
    fn = opts;
    opts = null;
  }

  if (doc == null) {
    throw new ObjectParameterError(doc, 'doc', 'init');
  }

  this.$__init(doc, opts);

  if (fn) {
    fn(null, this);
  }

  return this;
};

/**
 * Alias for [`.init`](https://mongoosejs.com/docs/api/document.html#Document.prototype.init())
 *
 * @api public
 */

Document.prototype.$init = function() {
  return this.constructor.prototype.init.apply(this, arguments);
};

/**
 * Internal "init" function
 *
 * @param {Document} doc
 * @param {object} [opts]
 * @returns {Document} this
 * @api private
 */

Document.prototype.$__init = function(doc, opts) {
  if (doc == null) {
    throw new ObjectParameterError(doc, 'doc', 'init');
  }
  this.$isNew = false;
  opts = opts || {};

  // handle docs with populated paths
  // If doc._id is not null or undefined
  if (doc._id != null && opts.populated && opts.populated.length) {
    const id = String(doc._id);
    for (const item of opts.populated) {
      if (item.isVirtual) {
        this.$populated(item.path, utils.getValue(item.path, doc), item);
      } else {
        this.$populated(item.path, item._docs[id], item);
      }

      if (item._childDocs == null) {
        continue;
      }
      for (const child of item._childDocs) {
        if (child?.$__ == null) {
          continue;
        }
        child.$__.parent = this;
      }
      item._childDocs = [];
    }
  }

  init(this, doc, this._doc, opts);

  markArraySubdocsPopulated(this, opts.populated);
  this.$emit('init', this);
  this.constructor.emit('init', this);

  const hasIncludedChildren = this.$__.exclude === false && this.$__.selected ?
    $__hasIncludedChildren(this.$__.selected) :
    null;

  applyDefaults(this, this.$__.selected, this.$__.exclude, hasIncludedChildren, false, this.$__.skipDefaults);
  return this;
};

/**
 * Init helper.
 *
 * @param {object} self document instance
 * @param {object} obj raw mongodb doc
 * @param {object} doc object we are initializing
 * @param {object} [opts] Optional Options
 * @param {boolean} [opts.setters] Call `applySetters` instead of `cast`
 * @param {string} [prefix] Prefix to add to each path
 * @api private
 */

function init(self, obj, doc, opts, prefix) {
  prefix = prefix || '';

  if (typeof obj !== 'object' || Array.isArray(obj)) {
    throw new ObjectExpectedError(self.$basePath, obj);
  }

  if (isMongooseDocument(obj)) {
    obj = obj._doc;
  }
  const keys = Object.keys(obj);
  const len = keys.length;
  let schemaType;
  let path;
  let i;
  const strict = self.$__.strictMode;
  const docSchema = self.$__schema;
  const strictRead = docSchema.options.strictRead;

  for (let index = 0; index < len; ++index) {
    i = keys[index];
    // avoid prototype pollution
    if (specialProperties.has(i)) {
      continue;
    }
    path = prefix ? prefix + i : i;
    schemaType = docSchema.path(path);
    // Should still work if not a model-level discriminator, but should not be
    // necessary. This is *only* to catch the case where we queried using the
    // base model and the discriminated model has a projection
    if (docSchema.$isRootDiscriminator && !self.$__isSelected(path)) {
      continue;
    }

    const value = obj[i];
    if (!schemaType && strictRead && docSchema.pathType(path) === 'adhocOrUndefined') {
      if (strictRead === 'throw') {
        throw new StrictModeError(path, 'Field `' + path + '` is not in schema and strictRead is set to throw.');
      } else if (strictRead === true) {
        continue;
      }
    }

    if (!schemaType && utils.isPOJO(value)) {
      // assume nested object. Skip inherited properties like `Object.prototype.toString`
      // to avoid setting properties on shared objects
      if (!Object.hasOwn(doc, i) && i in doc) {
        continue;
      }
      if (!doc[i]) {
        doc[i] = {};
        if (!strict && !prefix && !(i in docSchema.tree) && !(i in docSchema.methods) && !(i in docSchema.virtuals) && canSetAdhocKey(i)) {
          self[i] = doc[i];
        } else if (opts?.virtuals && Object.hasOwn(docSchema.virtuals, i)) {
          self[i] = doc[i];
        }
      }
      init(self, value, doc[i], opts, path + '.');
    } else if (!schemaType) {
      // Handle strictRead: filter unknown fields during document hydration from DB
      if (strictRead === 'throw') {
        throw new StrictModeError(path, 'Field `' + path + '` is not in schema and strictRead is set to throw.');
      } else if (strictRead === true) {
        // Skip this field - do not store in _doc
        continue;
      }
      doc[i] = value;
      if (!strict && !prefix) {
        if (canSetAdhocKey(i)) {
          self[i] = value;
        }
      } else if (opts?.virtuals && Object.hasOwn(docSchema.virtuals, i)) {
        self[i] = value;
      } else if (opts?.strict === 'throw') {
        // Only use strict: 'throw' semantics if explicit `strict: 'throw'` option
        // passed in, like via `MyModel.hydrate(obj, null, { strict: 'throw' })`
        // This is for backwards compatibility - strict: 'throw' at the schema level
        // does not apply to documents loaded from the db.
        throw new StrictModeError(i);
      }
    } else {
      // Retain order when overwriting defaults
      if (Object.hasOwn(doc, i) && value !== void 0 && !opts.hydratedPopulatedDocs) {
        delete doc[i];
      }
      if (value === null) {
        doc[i] = schemaType._castNullish(null);
      } else if (value !== undefined) {
        const wasPopulated = isMongooseDocument(value) ? value.$__.wasPopulated : null;

        if (schemaType && !wasPopulated && !opts.hydratedPopulatedDocs) {
          try {
            if (opts?.setters) {
              // Call applySetters with `init = false` because otherwise setters are a noop
              const overrideInit = false;
              doc[i] = schemaType.applySetters(value, self, overrideInit, null, opts);
            } else {
              doc[i] = schemaType.cast(value, self, true, undefined, opts);
            }
          } catch (e) {
            self.invalidate(e.path, new ValidatorError({
              path: e.path,
              message: e.message,
              type: 'cast',
              value: e.value,
              reason: e
            }));
          }
        } else if (schemaType && opts.hydratedPopulatedDocs) {
          doc[i] = schemaType.cast(value, self, true, undefined, { hydratedPopulatedDocs: true });

          if (isMongooseDocument(doc[i]) && doc[i].$__.wasPopulated) {
            self.$populated(path, doc[i].$__.wasPopulated.value, doc[i].$__.wasPopulated.options);
          } else if (Array.isArray(doc[i]) && doc[i].length && isMongooseDocument(doc[i][0]) && doc[i][0].$__.wasPopulated) {
            self.$populated(path, doc[i].map(populatedDoc => isMongooseDocument(populatedDoc) ? populatedDoc.$__.wasPopulated?.value : null).filter(val => val != null), doc[i][0].$__.wasPopulated.options);
          }
        } else {
          doc[i] = value;
        }
      }
      // mark as hydrated. Skip `$isModified()` if no paths are modified, which
      // is the common case when loading a document from the db.
      const activePaths = self.$__.activePaths;
      if (activePaths.states.modify == null || !self.$isModified(path)) {
        activePaths.init(path);
      }
    }
  }
}

/**
 * Returns true if `key`, a field that isn't in the schema, can be set as a
 * property on a document with `strict: false`. Fields must not overwrite
 * document internals: keys that start with `$`, like `$__`, and the internals
 * in `documentInternalKeys`.
 *
 * @param {string} key
 * @return {boolean}
 * @api private
 */

function canSetAdhocKey(key) {
  return !key.startsWith('$') && !documentInternalKeys.has(key);
}

/**
 * Sends an updateOne command with this document `_id` as the query selector.
 *
 * #### Example:
 *
 *     weirdCar.updateOne({$inc: {wheels:1}}, { w: 1 });
 *
 * #### Valid options:
 *
 *  - same as in [Model.updateOne](https://mongoosejs.com/docs/api/model.html#Model.updateOne())
 *
 * @see Model.updateOne https://mongoosejs.com/docs/api/model.html#Model.updateOne()
 * @param {object} update
 * @param {object} [options] optional see [`Query.prototype.setOptions()`](https://mongoosejs.com/docs/api/query.html#Query.prototype.setOptions())
 * @param {object} [options.lean] if truthy, mongoose will return the document as a plain JavaScript object rather than a mongoose document. See [`Query.lean()`](https://mongoosejs.com/docs/api/query.html#Query.prototype.lean()) and the [Mongoose lean tutorial](https://mongoosejs.com/docs/tutorials/lean.html).
 * @param {boolean|'throw'} [options.strict] overwrites the schema's [strict mode option](https://mongoosejs.com/docs/guide.html#strict)
 * @param {boolean} [options.timestamps=null] If set to `false` and [schema-level timestamps](https://mongoosejs.com/docs/guide.html#timestamps) are enabled, skip timestamps for this update. Note that this allows you to overwrite timestamps. Does nothing if schema-level timestamps are not set.
 * @param {boolean|object} [options.middleware=true] set to `false` to skip all user-defined middleware
 * @param {boolean} [options.middleware.pre=true] set to `false` to skip only pre hooks
 * @param {boolean} [options.middleware.post=true] set to `false` to skip only post hooks
 * @return {Query}
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.updateOne = function updateOne(update, options) {
  const query = this.constructor.updateOne();
  const self = this;
  query.pre(async function queryPreUpdateOne() {
    const res = await self._execDocumentPreHooks('updateOne', options, [self, update, options]);
    // `self` is passed to pre hooks as argument for backwards compatibility, but that
    // isn't the actual arguments passed to the wrapped function.
    if (res[0] !== self || res[1] !== update || res[2] !== options) {
      throw new Error('Document updateOne pre hooks cannot overwrite arguments');
    }
    query.updateOne({ _id: self._doc._id }, update, options);
    // Apply custom where conditions _after_ document updateOne middleware for
    // consistency with save() - sharding plugin needs to set $where
    if (self.$where != null) {
      this.where(self.$where);
    }
    if (self.$session() != null) {
      if (!('session' in query.options)) {
        query.options.session = self.$session();
      }
    }
    return res;
  });
  query.post(function queryPostUpdateOne() {
    return self._execDocumentPostHooks('updateOne', options);
  });

  return query;
};

/**
 * Sends a replaceOne command with this document `_id` as the query selector.
 *
 * #### Valid options:
 *
 *  - same as in [Model.replaceOne](https://mongoosejs.com/docs/api/model.html#Model.replaceOne())
 *
 * @see Model.replaceOne https://mongoosejs.com/docs/api/model.html#Model.replaceOne()
 * @param {object} doc
 * @param {object} [options]
 * @param {Function} [callback]
 * @return {Query}
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.replaceOne = function replaceOne() {
  const args = [...arguments];
  args.unshift({ _id: this._doc._id });
  return this.constructor.replaceOne.apply(this.constructor, args);
};

/**
 * Getter/setter around the session associated with this document. Used to
 * automatically set `session` if you `save()` a doc that you got from a
 * query with an associated session.
 *
 * #### Example:
 *
 *     const session = MyModel.startSession();
 *     const doc = await MyModel.findOne().session(session);
 *     doc.$session() === session; // true
 *     doc.$session(null);
 *     doc.$session() === null; // true
 *
 * If this is a top-level document, setting the session propagates to all child
 * docs.
 *
 * @param {ClientSession} [session] overwrite the current session
 * @return {ClientSession}
 * @method $session
 * @api public
 * @memberOf Document
 */

Document.prototype.$session = function $session(session) {
  if (arguments.length === 0) {
    if (this.$__.session?.hasEnded) {
      this.$__.session = null;
      return null;
    }
    return this.$__.session;
  }

  if (session?.hasEnded) {
    throw new MongooseError('Cannot set a document\'s session to a session that has ended. Make sure you haven\'t ' +
      'called `endSession()` on the session you are passing to `$session()`.');
  }

  if (session == null && this.$__.session == null) {
    return;
  }

  this.$__.session = session;

  if (!this.$isSubdocument) {
    const subdocs = this.$getAllSubdocs();
    for (const child of subdocs) {
      child.$session(session);
    }
  }

  return session;
};

/**
 * Getter/setter around whether this document will apply timestamps by
 * default when using `save()` and `bulkSave()`.
 *
 * #### Example:
 *
 *     const TestModel = mongoose.model('Test', new Schema({ name: String }, { timestamps: true }));
 *     const doc = new TestModel({ name: 'John Smith' });
 *
 *     doc.$timestamps(); // true
 *
 *     doc.$timestamps(false);
 *     await doc.save(); // Does **not** apply timestamps
 *
 * @param {boolean} [value] overwrite the current timestamps configuration
 * @return {Document|boolean|undefined} When used as a getter (no argument), a boolean will be returned indicating the timestamps option state or if unset "undefined" will be used, otherwise will return "this"
 * @method $timestamps
 * @api public
 * @memberOf Document
 */

Document.prototype.$timestamps = function $timestamps(value) {
  if (arguments.length === 0) {
    if (this.$__.timestamps != null) {
      return this.$__.timestamps;
    }

    if (this.$__schema) {
      return this.$__schema.options.timestamps;
    }

    return undefined;
  }

  const currentValue = this.$timestamps();
  if (value !== currentValue) {
    this.$__.timestamps = value;
  }

  return this;
};

/**
 * Overwrite all values in this document with the values of `obj`, except
 * for immutable properties. Behaves similarly to `set()`, except for it
 * unsets all properties that aren't in `obj`.
 *
 * @param {object} obj the object to overwrite this document with
 * @method overwrite
 * @memberOf Document
 * @instance
 * @api public
 * @return {Document} this
 */

Document.prototype.overwrite = function overwrite(obj) {
  const keys = new Set(Object.keys(this._doc));
  for (const key of Object.keys(obj)) {
    keys.add(key);
  }

  const schemaOptions = this.$__schema.options;
  for (const key of keys) {
    if (key === '_id') {
      continue;
    }
    // Explicitly skip version key
    if (schemaOptions.versionKey && key === schemaOptions.versionKey) {
      continue;
    }
    if (schemaOptions.discriminatorKey && key === schemaOptions.discriminatorKey) {
      continue;
    }
    this.$set(key, obj[key]);
  }

  return this;
};

/**
 * Alias for `set()`, used internally to avoid conflicts
 *
 * @param {string|object} path path or object of key/vals to set
 * @param {any} val the value to set
 * @param {Schema|string|number|Buffer|any} [type] optionally specify a type for "on-the-fly" attributes
 * @param {object} [options] optionally specify options that modify the behavior of the set
 * @param {boolean} [options.merge=false] if true, setting a [nested path](https://mongoosejs.com/docs/subdocs.html#subdocuments-versus-nested-paths) will merge existing values rather than overwrite the whole object. So `doc.set('nested', { a: 1, b: 2 })` becomes `doc.set('nested.a', 1); doc.set('nested.b', 2);`
 * @return {Document} this
 * @method $set
 * @memberOf Document
 * @instance
 * @api public
 */

Document.prototype.$set = function $set(path, val, type, options) {
  if (utils.isPOJO(type)) {
    options = type;
    type = undefined;
  }

  // `type === true` means this document is being constructed. Otherwise,
  // `type` is an optional type for an "on-the-fly" path.
  const constructing = type === true;
  if (type && !constructing) {
    const adhocs = this.$__.adhocPaths || (this.$__.adhocPaths = {});
    adhocs[path] = this.$__schema.interpretAsType(path, type, this.$__schema.options);
  }

  const userSpecifiedStrict = options != null && 'strict' in options;
  let strict = userSpecifiedStrict ? options.strict : this.$__.strictMode;

  // Support legacy `doc.set(null, path)` syntax, which sets `path` to `null`
  if (path == null) {
    [path, val] = [val, path];
  }

  if (typeof path !== 'string') {
    // `doc.set(obj)`, or `doc.set(obj, prefix)` to set paths underneath `prefix`
    let obj = path;
    if (obj instanceof Document) {
      if (obj.$__isNested) {
        obj = obj.toObject();
      } else {
        // This ternary is to support gh-7898 (copying virtuals if same schema)
        // while not breaking gh-10819, which for some reason breaks if we use toObject()
        obj = obj.$__schema === this.$__schema
          ? applyVirtuals(obj, { ...obj._doc })
          : obj._doc;
      }
    }

    const prefix = val ? val + '.' : '';
    for (const key of getKeysInSchemaOrder(this.$__schema, obj)) {
      const fullPath = prefix + key;
      const value = obj[key];
      let pathType = this.$__schema.pathType(fullPath);

      // On initial set, delete any nested keys if we're going to overwrite
      // them to ensure we keep the user's key order.
      if (constructing && !prefix && value != null && pathType === 'nested' && this._doc[key] != null) {
        delete this._doc[key];
      }

      if (pathType === 'nested' && utils.isNonBuiltinObject(value)) {
        this.$set(fullPath, value, constructing, options);
        $applyDefaultsToNested(this.$get(fullPath), fullPath, this);
        continue;
      }
      if (strict) {
        // Don't overwrite defaults with undefined keys (gh-3981) (gh-9039)
        if (constructing && value === void 0 && this.$get(fullPath) !== void 0) {
          continue;
        }
        if (pathType === 'adhocOrUndefined') {
          pathType = getEmbeddedDiscriminatorPath(this, fullPath, { typeOnly: true });
        }
        if (pathType !== 'real' && pathType !== 'virtual') {
          if (strict === 'throw') {
            throw pathType === 'nested' ? new ObjectExpectedError(key, value) : new StrictModeError(key);
          }
          // Strict mode only allows setting a nested path to null or undefined
          if (pathType !== 'nested' || value != null) {
            continue;
          }
        }
      }
      this.$set(fullPath, value, constructing, options);
    }

    // Ensure all properties are in schema order. Copy values directly, because
    // `Object.assign()` onto an object that already has the keys is slow when
    // the document has many keys.
    const doc = this._doc;
    const orderedDoc = {};
    for (const key of Object.keys(this.$__schema.tree)) {
      if (Object.hasOwn(doc, key)) {
        orderedDoc[key] = doc[key];
      }
    }
    for (const key of Object.keys(doc)) {
      if (!Object.hasOwn(orderedDoc, key)) {
        orderedDoc[key] = doc[key];
      }
    }
    this._doc = orderedDoc;

    return this;
  }

  // Setting a path underneath a top-level alias, like `alias.child`, is the
  // same as setting the path underneath the aliased path (gh-7592)
  const firstDot = path.indexOf('.');
  if (firstDot !== -1) {
    const alias = this.$__schema.aliases[path.slice(0, firstDot)];
    if (typeof alias === 'string') {
      path = alias + path.slice(firstDot);
    }
  }

  // Resolving an alias keeps the `.child` suffix, so `path` still contains a '.'
  const parts = firstDot === -1 ? [path] : path.split('.');
  let pathType = this.$__schema.pathType(path);
  if (pathType === 'adhocOrUndefined') {
    pathType = getEmbeddedDiscriminatorPath(this, parts, { typeOnly: true });
  }
  if (pathType === 'adhocOrUndefined' && !userSpecifiedStrict) {
    // May be path underneath non-strict schema
    const subdocStrict = getSubdocumentStrictValue(this.$__schema, parts);
    if (subdocStrict !== undefined) {
      strict = subdocStrict;
    }
  }

  // Assume this is a Mongoose document that was copied into a POJO using
  // `Object.assign()` or `{...doc}`
  val = handleSpreadDoc(val, true);

  // if this doc is being constructed we should not trigger getters
  const priorVal = this.$__.priorDoc != null ?
    this.$__.priorDoc.$__getValue(path) :
    (constructing ? void 0 : this.$__getValue(path));

  if (pathType === 'nested' && val) {
    if (typeof val === 'object') {
      val = toObjectRecursive(val, internalToObjectOptions);
    }
    if (val == null || typeof val !== 'object') {
      this.invalidate(path, new MongooseError.CastError('Object', val, path));
      return this;
    }

    const savedState = this.$__.savedState;
    let hasInitialVal = savedState != null && Object.hasOwn(savedState, path);
    if (savedState != null && !this.$isNew && !hasInitialVal) {
      const initialVal = this.$__getValue(path);
      savedState[path] = initialVal;
      for (const key of Object.keys(initialVal || {})) {
        savedState[path + '.' + key] = initialVal[key];
      }
    }

    if (options?.merge) {
      return this.$set(val, path, constructing, options);
    }

    // Overwrite the nested path's existing value, and only mark the nested
    // path modified if the new value is different. Skip `$isModified()` if
    // there is no prior value, which is the common case in `new Model()`.
    const wasModified = priorVal != null && this.$isModified(path);
    cleanModifiedSubpaths(this, path);
    // Immutable properties keep their prior values, even if `val` does not have them.
    const immutableVals = priorVal == null || constructing || this.$isNew || options?.overwriteImmutable ?
      null :
      getImmutableVals(this, path, priorVal, val);
    if (immutableVals != null && savedState != null) {
      // Do not rely on saved state, because it can contain the immutable values that stay in the
      // document. Changing those in place, like with `push()`, also changes the saved state.
      if (!hasInitialVal) {
        delete savedState[path];
      }
      for (const key of Object.keys(priorVal)) {
        delete savedState[path + '.' + key];
      }
      hasInitialVal = false;
    }
    this.$__setValue(path, {});
    const setOptions = { ...options, _skipMarkModified: true };
    const newVal = immutableVals == null ? val : { ...immutableVals, ...val };
    for (const key of getKeysInSchemaOrder(this.$__schema, newVal, path)) {
      const fullPath = path + '.' + key;
      if (immutableVals != null && Object.hasOwn(immutableVals, key)) {
        this.$__setValue(fullPath, immutableVals[key]);
        if (!Object.hasOwn(val, key)) {
          continue;
        }
      }
      this.$set(fullPath, val[key], constructing, setOptions);
    }
    if (priorVal != null &&
        (!wasModified || hasInitialVal) &&
        utils.deepEqual(hasInitialVal ? savedState[path] : priorVal, val)) {
      this.unmarkModified(path);
    } else {
      this.markModified(path);
    }
    return this;
  }

  let schema;
  if (pathType === 'adhocOrUndefined' && strict) {
    // If path is underneath a virtual, bypass everything and just set it.
    let subpath = '';
    for (let i = 0; i < parts.length - 1; ++i) {
      subpath = i === 0 ? parts[0] : subpath + '.' + parts[i];
      if (this.$__schema.pathType(subpath) === 'virtual') {
        mpath.set(path, val, this);
        return this;
      }
    }

    // Check for embedded discriminators
    schema = this.$__schema.path(path) ?? getEmbeddedDiscriminatorPath(this, path);
    if (schema == null) {
      if (strict === 'throw') {
        throw new StrictModeError(path);
      }
      return this;
    }
  } else if (pathType === 'virtual') {
    this.$__schema.virtualpath(path).applySetters(val, this);
    return this;
  } else {
    schema = this.$__path(path);
  }

  // gh-4578, if setting a deeply nested path that doesn't exist yet, create it.
  // MongoDB can't `$set` a path underneath a null value, so if creating the
  // path didn't replace a null value, mark the null ancestor modified instead.
  let pathToMark = path;
  let cur = this._doc;
  let curPath = '';
  for (let i = 0; i < parts.length - 1; ++i) {
    cur = cur instanceof Map ? cur.get(parts[i]) : cur[parts[i]];
    curPath += (curPath.length !== 0 ? '.' : '') + parts[i];
    if (!cur) {
      this.$set(curPath, {});
      // If nested field is not selected, avoid overwriting it. Re: gh-5800.
      if (!this.$__isSelected(curPath)) {
        this.unmarkModified(curPath);
      }
      cur = this.$__getValue(curPath);
      if (cur === null) {
        pathToMark = curPath;
        break;
      }
    }
  }

  if (!schema) {
    this.$__set(pathToMark, path, options, constructing, parts, schema, val, priorVal);

    if (pathType === 'nested' && val == null) {
      cleanModifiedSubpaths(this, path);
    }
    return this;
  }

  // If overwriting a subdocument path, make sure to clear out
  // any errors _before_ setting, so new errors that happen
  // get persisted. Re: #9080
  if (schema.$isSingleNested || schema.$isMongooseArray) {
    _markValidSubpaths(this, path);
  }

  if (val != null && options?.merge && schema.$isSingleNested) {
    if (val instanceof Document) {
      val = val.toObject({ virtuals: false, transform: false });
    }
    for (const key of Object.keys(val)) {
      this.$set(path + '.' + key, val[key], constructing, options);
    }
    return this;
  }

  let shouldSet = true;
  try {
    // If the user is trying to set a ref path to a document with
    // the correct model name, treat it as populated
    let refMatches = false;
    if (val instanceof Document && schema.options != null) {
      const { modelName, baseModelName } = val.constructor;
      let ref = schema.options.ref;
      if (typeof ref === 'function' && !ref[modelSymbol]) {
        ref = ref.call(this, this);
      }
      ref = ref?.modelName || ref;

      if (ref != null && (ref === modelName || ref === baseModelName)) {
        refMatches = true;
      } else if (schema.options.refPath != null) {
        let refPath = schema.options.refPath;
        if (typeof refPath === 'function' && !refPath[modelSymbol]) {
          const fullPathWithIndexes = this.$__fullPathWithIndexes?.();
          refPath = refPath.call(this, this, fullPathWithIndexes ? fullPathWithIndexes + '.' + path : path);
        }
        if (typeof refPath !== 'string') {
          throw new MongooseError('`refPath` must be a string or a function that returns a string, got ' + inspect(refPath));
        }
        const refModelName = this.ownerDocument().get(refPath);
        refMatches = refModelName === modelName || refModelName === baseModelName;
      }
    }

    let didPopulate = false;
    if (refMatches && (!val.$__.wasPopulated || utils.deepEqual(val.$__.wasPopulated.value, val._doc._id))) {
      const unpopulatedValue = schema.$isSingleNested ? schema.cast(val, this) : val._doc._id;
      this.$populated(path, unpopulatedValue, { [populateModelSymbol]: val.constructor });
      val.$__.wasPopulated = { value: unpopulatedValue };
      didPopulate = true;
    }

    // Same for setting an array of refs to an array of documents
    const arrayType = schema.options?.[this.$__schema.options.typeKey];
    const arrayRef = Array.isArray(arrayType) ? arrayType[0]?.ref : null;
    if (arrayRef && _isManuallyPopulatedArray(val, arrayRef)) {
      this.$populated(path, val.map(v => v._doc._id), { [populateModelSymbol]: val[0].constructor });
      for (const doc of val) {
        doc.$__.wasPopulated = { value: doc._doc._id };
      }
      didPopulate = true;
    }

    if (!refMatches || !schema.$isSingleNested) {
      // If this path is underneath a single nested schema, we'll call the setter
      // later in `$__set()` because we don't take `_doc` when we iterate through
      // a single nested doc. That's to make sure we get the correct context.
      // Otherwise we would double-call the setter, see gh-7196.
      let setterContext = this;
      if (getOwnProperty(this.$__schema.singleNestedPaths, path) != null && parts.length > 1) {
        setterContext = getDeepestSubdocumentForPath(this, parts, this.schema);
      }
      const setterOptions = { path };
      if (options?.overwriteImmutable) {
        setterOptions.overwriteImmutable = true;
      }
      val = schema.applySetters(val, setterContext, false, priorVal, setterOptions);
    }

    // Track populated paths of documents in a document array
    if (schema.$isMongooseDocumentArray && Array.isArray(val) && isMongooseDocument(val[0]) && val[0].$__.populated != null) {
      const populated = val[0].$__.populated;
      for (const populatedPath of Object.keys(populated)) {
        this.$populated(path + '.' + populatedPath,
          val.map(v => v.$populated(populatedPath)),
          populated[populatedPath].options);
      }
      didPopulate = true;
    }

    if (!didPopulate && this.$__.populated) {
      // If this array partially contains populated documents, convert them
      // all to ObjectIds re: #8443
      if (Array.isArray(val) && this.$__.populated[path]) {
        for (let i = 0; i < val.length; ++i) {
          if (val[i] instanceof Document) {
            val.set(i, val[i]._doc._id, true);
          }
        }
      }
      delete this.$__.populated[path];
    }

    if (val != null && schema.$isSingleNested) {
      _checkImmutableSubpaths(val, schema, priorVal);
    }

    this.$markValid(path);
  } catch (e) {
    if (e instanceof MongooseError.StrictModeError && e.isImmutableError) {
      this.invalidate(path, e);
    } else if (e instanceof MongooseError.CastError) {
      this.invalidate(e.path, e);
    } else {
      this.invalidate(path,
        new MongooseError.CastError(schema.instance, val, path, e));
    }
    shouldSet = false;
  }

  if (shouldSet) {
    let savedState = null;
    let savedStatePath = null;
    if (!constructing) {
      const doc = this.$isSubdocument ? this.ownerDocument() : this;
      savedState = doc.$__.savedState;
      savedStatePath = this.$isSubdocument ? this.$__.fullPath + '.' + path : path;
      doc.$__saveInitialState(savedStatePath);
    }

    this.$__set(pathToMark, path, options, constructing, parts, schema, val, priorVal);

    // Setting a path back to its initial value means it isn't modified anymore,
    // unless it was already modified in the current transaction.
    if (savedState != null && Object.hasOwn(savedState, savedStatePath)) {
      const session = this.$__.session;
      const modifiedPathsInTransaction = session?.[sessionNewDocuments]?.get(this)?.modifiedPaths;
      const isModifiedWithinTransaction = modifiedPathsInTransaction != null &&
        !modifiedPathsInTransaction.has(savedStatePath);
      if ((!session?.transaction || isModifiedWithinTransaction) &&
          utils.deepEqual(val, savedState[savedStatePath])) {
        this.unmarkModified(path);
      }
    }
  }

  if ((schema.$isSingleNested && (this.isDirectModified(path) || val == null)) ||
      (schema.$isSchemaMap && val == null)) {
    cleanModifiedSubpaths(this, path);
  }

  return this;
};

/*!
 * ignore
 */

function _isManuallyPopulatedArray(val, ref) {
  if (!Array.isArray(val)) {
    return false;
  }
  if (val.length === 0) {
    return false;
  }

  for (const el of val) {
    if (!(el instanceof Document)) {
      return false;
    }
    const modelName = el.constructor.modelName;
    if (modelName == null) {
      return false;
    }
    if (el.constructor.modelName != ref && el.constructor.baseModelName != ref) {
      return false;
    }
  }

  return true;
}

/**
 * Sets the value of a path, or many paths.
 * Alias for [`.$set`](https://mongoosejs.com/docs/api/document.html#Document.prototype.$set()).
 *
 * #### Example:
 *
 *     // path, value
 *     doc.set(path, value)
 *
 *     // object
 *     doc.set({
 *         path  : value
 *       , path2 : {
 *            path  : value
 *         }
 *     })
 *
 *     // on-the-fly cast to number
 *     doc.set(path, value, Number)
 *
 *     // on-the-fly cast to string
 *     doc.set(path, value, String)
 *
 *     // changing strict mode behavior
 *     doc.set(path, value, { strict: false });
 *
 * @param {string|object} path path or object of key/vals to set
 * @param {any} val the value to set
 * @param {Schema|string|number|Buffer|any} [type] optionally specify a type for "on-the-fly" attributes
 * @param {object} [options] optionally specify options that modify the behavior of the set
 * @return {Document} this
 * @api public
 * @method set
 * @memberOf Document
 * @instance
 */

Document.prototype.set = Document.prototype.$set;

/**
 * Determine if we should mark this change as modified.
 *
 * @param {never} pathToMark UNUSED
 * @param {string|symbol} path
 * @param {object} options
 * @param {any} constructing
 * @param {never} parts UNUSED
 * @param {Schema} schema
 * @param {any} val
 * @param {any} priorVal
 * @return {boolean}
 * @api private
 * @method $__shouldModify
 * @memberOf Document
 * @instance
 */

Document.prototype.$__shouldModify = function(pathToMark, path, options, constructing, parts, schema, val, priorVal) {
  if (options?._skipMarkModified) {
    return false;
  }
  if (this.$isNew) {
    return true;
  }
  // Is path already modified? If so, always modify. We may unmark modified later.
  if (path in this.$__.activePaths.getStatePaths('modify')) {
    return true;
  }

  if (val === void 0 && !this.$__isSelected(path)) {
    // when a path is not selected in a query, its initial
    // value will be undefined.
    return true;
  }

  if (val === void 0 && path in this.$__.activePaths.getStatePaths('default')) {
    // we're just unsetting the default value which was never saved
    return false;
  }

  // gh-3992: if setting a populated field to a doc, don't mark modified
  // if they have the same _id
  if (this.$populated(path) &&
      val instanceof Document &&
      deepEqual(val._doc._id, priorVal)) {
    return false;
  }

  if (!deepEqual(val, priorVal !== undefined ? priorVal : utils.getValue(path, this))) {
    return true;
  }

  if (!constructing &&
      val !== null &&
      val !== undefined &&
      path in this.$__.activePaths.getStatePaths('default') &&
      deepEqual(val, schema.getDefault(this, constructing))) {
    // a path with a default was $unset on the server
    // and the user is setting it to the same value again
    return true;
  }
  return false;
};

/**
 * Handles the actual setting of the value and marking the path modified if appropriate.
 *
 * @param {string} pathToMark the path to mark modified, either `path` or a null ancestor of `path`
 * @param {string|symbol} path
 * @param {object} options
 * @param {any} constructing
 * @param {Array} parts
 * @param {Schema} schema
 * @param {any} val
 * @param {any} priorVal
 * @api private
 * @method $__set
 * @memberOf Document
 * @instance
 */

Document.prototype.$__set = function(pathToMark, path, options, constructing, parts, schema, val, priorVal) {
  Embedded = Embedded || require('./types/arraySubdocument');

  const shouldModify = this.$isNew && !options?._skipMarkModified ?
    true :
    this.$__shouldModify(pathToMark, path, options, constructing, parts, schema, val, priorVal);

  if (shouldModify) {
    if (this.$__.primitiveAtomics?.[path]) {
      delete this.$__.primitiveAtomics[path];
      if (utils.hasOwnKeys(this.$__.primitiveAtomics) === false) {
        delete this.$__.primitiveAtomics;
      }
    }
    this.markModified(pathToMark);

    // handle directly setting arrays (gh-1126)
    if (val && utils.isMongooseArray(val)) {
      val._registerAtomic('$set', val);

      // Update embedded document parent references (gh-5189)
      if (utils.isMongooseDocumentArray(val)) {
        val.forEach(function(item) {
          item && item.__parentArray && (item.__parentArray = val);
        });
      }
    }
  } else if (Array.isArray(val) && Array.isArray(priorVal) && utils.isMongooseArray(val) && utils.isMongooseArray(priorVal)) {
    val[arrayAtomicsSymbol] = priorVal[arrayAtomicsSymbol];
    val[arrayAtomicsBackupSymbol] = priorVal[arrayAtomicsBackupSymbol];
    if (utils.isMongooseDocumentArray(val)) {
      val.forEach(doc => {
        if (doc != null) {
          doc.$isNew = false;
        }
      });
    }
  }

  let obj = this._doc;
  let i = 0;
  const l = parts.length;
  let cur = '';

  for (; i < l; i++) {
    const next = i + 1;
    const last = next === l;
    cur += (cur ? '.' + parts[i] : parts[i]);
    if (specialProperties.has(parts[i])) {
      continue;
    }

    if (last) {
      if (obj instanceof Map) {
        obj.set(parts[i], val);
      } else if (obj.$isSingleNested) {
        if (!(parts[i] in obj)) {
          obj[parts[i]] = val;
          obj._doc[parts[i]] = val;
        } else {
          obj._doc[parts[i]] = val;
        }
        if (shouldModify) {
          obj.markModified(parts[i]);
        }
      } else {
        obj[parts[i]] = val;
      }
    } else {
      const isMap = obj instanceof Map;
      let value = isMap ? obj.get(parts[i]) : obj[parts[i]];
      // Skip inherited properties like `Object.prototype.toString`, document methods,
      // or document internals like `$__schema` to avoid setting properties on shared
      // objects. Document properties are getters on the prototype, so read raw values
      // from `_doc`. Nested properties have a `$__` but their `_doc` is their parent's
      // `_doc`.
      const raw = isMongooseDocument(obj) && !obj.$__isNested ? obj._doc : obj;
      if (!isMap && !Object.hasOwn(raw, parts[i]) && parts[i] in obj) {
        return;
      }
      if (utils.isPOJO(value)) {
        obj = value;
      } else if (value && value instanceof Embedded) {
        obj = value;
      } else if (value && !Array.isArray(value) && value.$isSingleNested) {
        obj = value;
      } else if (value && Array.isArray(value)) {
        obj = value;
      } else if (value == null) {
        value = {};
        if (isMap) {
          obj.set(parts[i], value);
        } else {
          obj[parts[i]] = value;
        }
        obj = value;
      } else {
        obj = value;
      }
    }
  }
};

/**
 * Gets a raw value from a path (no getters)
 *
 * @param {string} path
 * @return {any} Returns the value from the given `path`.
 * @api private
 */

Document.prototype.$__getValue = function(path) {
  if (typeof path !== 'string' && !Array.isArray(path)) {
    throw new TypeError(
      `Invalid \`path\`. Must be either string or array. Got "${path}" (type ${typeof path})`
    );
  }
  return utils.getValue(path, this._doc);
};

/**
 * Increments the numeric value at `path` by the given `val`.
 * When you call `save()` on this document, Mongoose will send a
 * [`$inc`](https://www.mongodb.com/docs/manual/reference/operator/update/inc/)
 * as opposed to a `$set`.
 *
 * #### Example:
 *
 *     const schema = new Schema({ counter: Number });
 *     const Test = db.model('Test', schema);
 *
 *     const doc = await Test.create({ counter: 0 });
 *     doc.$inc('counter', 2);
 *     await doc.save(); // Sends a `{ $inc: { counter: 2 } }` to MongoDB
 *     doc.counter; // 2
 *
 *     doc.counter += 2;
 *     await doc.save(); // Sends a `{ $set: { counter: 2 } }` to MongoDB
 *
 * @param {string|Array} path path or paths to update
 * @param {number|bigint|Double} [val=1] increment `path` by this value
 * @return {Document} this
 */

Document.prototype.$inc = function $inc(path, val) {
  if (val == null) {
    val = 1;
  }

  if (Array.isArray(path)) {
    path.forEach((p) => this.$inc(p, val));
    return this;
  }

  const schemaType = this.$__path(path);
  if (schemaType == null) {
    if (this.$__.strictMode === 'throw') {
      throw new StrictModeError(path);
    } else if (this.$__.strictMode === true) {
      return this;
    }
  } else if (!incrementableTypes.has(schemaType.instance)) {
    this.invalidate(path, new MongooseError.CastError(schemaType.instance, val, path));
    return this;
  }

  const kind = schemaType == null || schemaType.instance === 'Number' ? 'number' : schemaType.instance;
  const currentValue = this.$__getValue(path) || (kind === 'BigInt' ? 0n : 0);
  const previousInc = this.$__.primitiveAtomics?.[path]?.$inc;
  let shouldSet = false;
  let valToSet = null;
  let valToInc = val;

  try {
    val = schemaType.cast(val);
    valToSet = schemaType.applySetters(currentValue + val, this);
    valToInc = valToSet - currentValue;
    if (previousInc != null) {
      valToInc = previousInc + valToInc;
    }
    if (kind !== 'number') {
      // Send the BSON type of the path, `+` and `-` convert a `Double` to a number
      valToInc = schemaType.cast(valToInc);
    }
    shouldSet = true;
  } catch (err) {
    this.invalidate(path, new MongooseError.CastError(kind, val, path, err));
  }

  if (shouldSet) {
    // If `path` was set since the last `save()`, keep sending it as a `$set`
    if (previousInc != null || !this.isDirectModified(path)) {
      this.$__.primitiveAtomics = this.$__.primitiveAtomics || {};
      this.$__.primitiveAtomics[path] = { $inc: valToInc };
    }
    this.markModified(path);
    this.$__setValue(path, valToSet);
  }

  return this;
};

/**
 * Sets a raw value for a path (no casting, setters, transformations)
 *
 * @param {string} path
 * @param {object} value
 * @return {Document} this
 * @api private
 */

Document.prototype.$__setValue = function $__setValue(path, val) {
  if (Array.isArray(path) && path.length === 1) {
    // Fast path: if pre-split paths array of length 1, avoid all
    // setValue overhead and just set the value directly.
    this._doc[path[0]] = val;
    return this;
  }
  utils.setValue(path, val, this._doc);
  return this;
};

/**
 * Returns the value of a path.
 *
 * #### Example:
 *
 *     // path
 *     doc.get('age') // 47
 *
 *     // dynamic casting to a string
 *     doc.get('age', String) // "47"
 *
 * @param {string} path
 * @param {Schema|string|number|Buffer|any} [type] optionally specify a type for on-the-fly attributes
 * @param {object} [options]
 * @param {boolean} [options.virtuals=false] Apply virtuals before getting this path
 * @param {boolean} [options.getters=true] If false, skip applying getters and just get the raw value
 * @return {any}
 * @api public
 */

Document.prototype.get = function(path, type, options) {
  let adhoc;
  if (options == null) {
    options = {};
  }
  if (type) {
    adhoc = this.$__schema.interpretAsType(path, type, this.$__schema.options);
  }
  const noDottedPath = options.noDottedPath;

  // Fast path if we know we're just accessing top-level path on the document:
  // just get the schema path, avoid `$__path()` because that does string manipulation
  let schema = noDottedPath ?
    Object.hasOwn(this.$__schema.paths, path) ? this.$__schema.paths[path] : undefined :
    this.$__path(path);
  if (schema == null) {
    schema = this.$__schema.virtualpath(path);

    if (schema != null) {
      return schema.applyGetters(void 0, this);
    }
  }

  if (noDottedPath) {
    let obj = Object.hasOwn(this._doc, path) ? this._doc[path] : undefined;
    if (adhoc) {
      obj = adhoc.cast(obj);
    }
    if (schema != null && options.getters !== false) {
      return schema.applyGetters(obj, this);
    }
    return obj;
  }

  if (schema?.instance === 'Mixed') {
    const virtual = this.$__schema.virtualpath(path);
    if (virtual != null) {
      schema = virtual;
    }
  }

  const hasDot = path.indexOf('.') !== -1;
  let obj = this._doc;

  const pieces = hasDot ? path.split('.') : [path];
  // Might need to change path for top-level alias
  if (typeof this.$__schema.aliases[pieces[0]] === 'string') {
    pieces[0] = this.$__schema.aliases[pieces[0]];
  }

  for (let i = 0, l = pieces.length; i < l; i++) {
    if (specialProperties.has(pieces[i])) {
      return undefined;
    }

    if (obj && obj._doc) {
      obj = obj._doc;
    }

    if (obj == null) {
      obj = void 0;
    } else if (obj instanceof Map) {
      obj = obj.get(pieces[i], { getters: false });
    } else if (i === l - 1) {
      obj = utils.getValue(pieces[i], obj);
    } else {
      obj = obj[pieces[i]];
    }
  }

  if (adhoc) {
    obj = adhoc.cast(obj);
  }

  if (schema != null && options.getters !== false) {
    obj = schema.applyGetters(obj, this);
  } else if (Object.hasOwn(this.$__schema.nested, path) && options.virtuals) {
    // Might need to apply virtuals if this is a nested path
    return applyVirtuals(this, clone(obj) || {}, { path: path });
  }

  return obj;
};

/*!
 * ignore
 */

Document.prototype[getSymbol] = Document.prototype.get;
Document.prototype.$get = Document.prototype.get;

/**
 * Returns the schematype for the given `path`.
 *
 * @param {string} path
 * @return {SchemaPath}
 * @api private
 * @method $__path
 * @memberOf Document
 * @instance
 */

Document.prototype.$__path = function(path) {
  const adhocs = this.$__.adhocPaths;
  const adhocType = adhocs && Object.hasOwn(adhocs, path) ? adhocs[path] : null;

  if (adhocType) {
    return adhocType;
  }
  return this.$__schema.path(path);
};

/**
 * Marks the path as having pending changes to write to the db.
 *
 * _Very helpful when using [Mixed](https://mongoosejs.com/docs/schematypes.html#mixed) types._
 *
 * #### Example:
 *
 *     doc.mixed.type = 'changed';
 *     doc.markModified('mixed.type');
 *     doc.save() // changes to mixed.type are now persisted
 *
 * @param {string} path the path to mark modified
 * @param {Document} [scope] the scope to run validators with
 * @api public
 */

Document.prototype.markModified = function(path, scope) {
  this.$__saveInitialState(path);

  this.$__.activePaths.modify(path);
  if (scope != null && !this.$isSubdocument) {
    this.$__.pathsToScopes = this.$__pathsToScopes || {};
    this.$__.pathsToScopes[path] = scope;
  }
};

/*!
 * ignore
 */

Document.prototype.$__saveInitialState = function $__saveInitialState(path) {
  const savedState = this.$__.savedState;
  const savedStatePath = path;
  if (savedState != null) {
    const firstDot = savedStatePath.indexOf('.');
    const topLevelPath = firstDot === -1 ? savedStatePath : savedStatePath.slice(0, firstDot);
    if (!Object.hasOwn(savedState, topLevelPath)) {
      savedState[topLevelPath] = clone(this.$__getValue(topLevelPath));
    }
  }
};

/**
 * Clears the modified state on the specified path.
 *
 * #### Example:
 *
 *     doc.foo = 'bar';
 *     doc.unmarkModified('foo');
 *     doc.save(); // changes to foo will not be persisted
 *
 * @param {string} path the path to unmark modified
 * @api public
 */

Document.prototype.unmarkModified = function(path) {
  this.$__.activePaths.init(path);
  if (this.$__.pathsToScopes != null) {
    delete this.$__.pathsToScopes[path];
  }
};

/**
 * Don't run validation on this path or persist changes to this path.
 *
 * #### Example:
 *
 *     doc.foo = null;
 *     doc.$ignore('foo');
 *     doc.save(); // changes to foo will not be persisted and validators won't be run
 *
 * @memberOf Document
 * @instance
 * @method $ignore
 * @param {string} path the path to ignore
 * @api public
 */

Document.prototype.$ignore = function(path) {
  this.$__.activePaths.ignore(path);
};

/**
 * Returns the list of paths that have been directly modified. A direct
 * modified path is a path that you explicitly set, whether via `doc.foo = 'bar'`,
 * `Object.assign(doc, { foo: 'bar' })`, or `doc.set('foo', 'bar')`.
 *
 * A path `a` may be in `modifiedPaths()` but not in `directModifiedPaths()`
 * because a child of `a` was directly modified.
 *
 * #### Example:
 *
 *     const schema = new Schema({ foo: String, nested: { bar: String } });
 *     const Model = mongoose.model('Test', schema);
 *     await Model.create({ foo: 'original', nested: { bar: 'original' } });
 *
 *     const doc = await Model.findOne();
 *     doc.nested.bar = 'modified';
 *     doc.directModifiedPaths(); // ['nested.bar']
 *     doc.modifiedPaths(); // ['nested', 'nested.bar']
 *
 * @return {string[]}
 * @api public
 */

Document.prototype.directModifiedPaths = function() {
  return Object.keys(this.$__.activePaths.getStatePaths('modify'));
};

/**
 * Returns true if the given path is nullish or only contains empty objects.
 * Useful for determining whether this subdoc will get stripped out by the
 * [minimize option](https://mongoosejs.com/docs/guide.html#minimize).
 *
 * #### Example:
 *
 *     const schema = new Schema({ nested: { foo: String } });
 *     const Model = mongoose.model('Test', schema);
 *     const doc = new Model({});
 *     doc.$isEmpty('nested'); // true
 *     doc.nested.$isEmpty(); // true
 *
 *     doc.nested.foo = 'bar';
 *     doc.$isEmpty('nested'); // false
 *     doc.nested.$isEmpty(); // false
 *
 * @param {string} [path]
 * @memberOf Document
 * @instance
 * @api public
 * @method $isEmpty
 * @return {boolean}
 */

Document.prototype.$isEmpty = function(path) {
  const isEmptyOptions = {
    minimize: true,
    virtuals: false,
    getters: false,
    transform: false
  };

  if (arguments.length !== 0) {
    const v = this.$get(path);
    if (v == null) {
      return true;
    }
    if (typeof v !== 'object') {
      return false;
    }
    if (utils.isPOJO(v)) {
      return _isEmpty(v);
    }
    return Object.keys(v.toObject(isEmptyOptions)).length === 0;
  }

  return Object.keys(this.toObject(isEmptyOptions)).length === 0;
};

/*!
 * ignore
 */

function _isEmpty(v) {
  if (v == null) {
    return true;
  }
  if (typeof v !== 'object' || Array.isArray(v)) {
    return false;
  }
  for (const key of Object.keys(v)) {
    if (!_isEmpty(v[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the list of paths that have been modified.
 *
 * @param {object} [options]
 * @param {boolean} [options.includeChildren=false] if true, returns children of modified paths as well. For example, if false, the list of modified paths for `doc.colors = { primary: 'blue' };` will **not** contain `colors.primary`. If true, `modifiedPaths()` will return an array that contains `colors.primary`.
 * @return {string[]}
 * @api public
 */

Document.prototype.modifiedPaths = function(options) {
  options = options || {};

  const directModifiedPaths = Object.keys(this.$__.activePaths.getStatePaths('modify'));
  const result = new Set();

  let i = 0;
  let j = 0;
  const len = directModifiedPaths.length;

  for (i = 0; i < len; ++i) {
    const path = directModifiedPaths[i];
    const parts = parentPaths(path);
    const pLen = parts.length;

    for (j = 0; j < pLen; ++j) {
      result.add(parts[j]);
    }

    if (!options.includeChildren) {
      continue;
    }

    let ii = 0;
    let cur = this.$get(path);
    // Skip Buffers and other typed arrays: their keys are byte indexes, not paths
    if (typeof cur === 'object' && cur !== null && !ArrayBuffer.isView(cur)) {
      if (cur._doc) {
        cur = cur._doc;
      }
      const len = cur.length;
      if (Array.isArray(cur)) {
        for (ii = 0; ii < len; ++ii) {
          const subPath = path + '.' + ii;
          if (!result.has(subPath)) {
            result.add(subPath);
            if (isMongooseDocument(cur[ii])) {
              const modified = cur[ii].modifiedPaths();
              let iii = 0;
              const iiiLen = modified.length;
              for (iii = 0; iii < iiiLen; ++iii) {
                result.add(subPath + '.' + modified[iii]);
              }
            }
          }
        }
      } else {
        const keys = Object.keys(cur);
        let ii = 0;
        const len = keys.length;
        for (ii = 0; ii < len; ++ii) {
          result.add(path + '.' + keys[ii]);
        }
      }
    }
  }
  return Array.from(result);
};

Document.prototype[documentModifiedPaths] = Document.prototype.modifiedPaths;

/**
 * Returns true if any of the given paths is modified, else false. If no arguments, returns `true` if any path
 * in this document is modified.
 *
 * If `path` is given, checks if a path or any full path containing `path` as part of its path chain has been modified.
 *
 * #### Example:
 *
 *     doc.set('documents.0.title', 'changed');
 *     doc.isModified()                      // true
 *     doc.isModified('documents')           // true
 *     doc.isModified('documents.0.title')   // true
 *     doc.isModified('documents otherProp') // true
 *     doc.isDirectModified('documents')     // false
 *
 * @param {string} [path] optional
 * @param {object} [options]
 * @param {boolean} [options.ignoreAtomics=false] If true, doesn't return true if path is underneath an array that was modified with atomic operations like `push()`
 * @return {boolean}
 * @api public
 */

Document.prototype.isModified = function(paths, options, modifiedPaths) {
  if (paths) {
    const ignoreAtomics = options?.ignoreAtomics;
    const directModifiedPathsObj = this.$__.activePaths.states.modify;
    if (directModifiedPathsObj == null) {
      return false;
    }

    if (typeof paths === 'string') {
      paths = paths.indexOf(' ') === -1 ? [paths] : paths.split(' ');
    }

    for (const path of paths) {
      if (directModifiedPathsObj[path] != null) {
        return true;
      }
    }

    const modified = modifiedPaths || this[documentModifiedPaths]();
    const isModifiedChild = paths.some(function(path) {
      return !!~modified.indexOf(path);
    });

    let directModifiedPaths = Object.keys(directModifiedPathsObj);
    if (ignoreAtomics) {
      directModifiedPaths = directModifiedPaths.filter(path => {
        const value = this.$__getValue(path);
        if (value?.[arrayAtomicsSymbol] != null && value[arrayAtomicsSymbol].$set === undefined) {
          return false;
        }
        return true;
      });
    }
    return isModifiedChild || paths.some(function(path) {
      return directModifiedPaths.some(function(mod) {
        return mod === path || path.startsWith(mod + '.');
      });
    });
  }

  return this.$__.activePaths.some('modify');
};

/**
 * Alias of [`.isModified`](https://mongoosejs.com/docs/api/document.html#Document.prototype.isModified())
 *
 * @method $isModified
 * @memberOf Document
 * @api public
 */

Document.prototype.$isModified = Document.prototype.isModified;

Document.prototype[documentIsModified] = Document.prototype.isModified;

/**
 * Checks if a path is set to its default.
 *
 * #### Example:
 *
 *     MyModel = mongoose.model('test', { name: { type: String, default: 'Val '} });
 *     const m = new MyModel();
 *     m.$isDefault('name'); // true
 *
 * @memberOf Document
 * @instance
 * @method $isDefault
 * @param {string} [path]
 * @return {boolean}
 * @api public
 */

Document.prototype.$isDefault = function(path) {
  if (path == null) {
    return this.$__.activePaths.some('default');
  }

  if (typeof path === 'string' && path.indexOf(' ') === -1) {
    return Object.hasOwn(this.$__.activePaths.getStatePaths('default'), path);
  }

  let paths = path;
  if (!Array.isArray(paths)) {
    paths = paths.split(' ');
  }

  return paths.some(path => Object.hasOwn(this.$__.activePaths.getStatePaths('default'), path));
};

/**
 * Getter/setter, determines whether the document was deleted. The `Model.prototype.deleteOne()` method sets `$isDeleted` if the delete operation succeeded.
 *
 * #### Example:
 *
 *     const product = await product.deleteOne();
 *     product.$isDeleted(); // true
 *     product.deleteOne(); // no-op, doesn't send anything to the db
 *
 *     product.$isDeleted(false);
 *     product.$isDeleted(); // false
 *     product.deleteOne(); // will execute a remove against the db
 *
 *
 * @param {boolean} [val] optional, overrides whether mongoose thinks the doc is deleted
 * @return {boolean|Document} whether mongoose thinks this doc is deleted.
 * @method $isDeleted
 * @memberOf Document
 * @instance
 * @api public
 */

Document.prototype.$isDeleted = function(val) {
  if (arguments.length === 0) {
    return !!this.$__.isDeleted;
  }

  this.$__.isDeleted = !!val;
  return this;
};

/**
 * Returns true if `path` was directly set and modified, else false.
 *
 * #### Example:
 *
 *     doc.set('documents.0.title', 'changed');
 *     doc.isDirectModified('documents.0.title') // true
 *     doc.isDirectModified('documents') // false
 *
 * @param {string|string[]} [path]
 * @return {boolean}
 * @api public
 */

Document.prototype.isDirectModified = function(path) {
  if (path == null) {
    return this.$__.activePaths.some('modify');
  }

  if (typeof path === 'string' && path.indexOf(' ') === -1) {
    const res = Object.hasOwn(this.$__.activePaths.getStatePaths('modify'), path);
    if (res || path.indexOf('.') === -1) {
      return res;
    }

    // Resolve a top-level alias here rather than letting `$get()` run the
    // alias virtual, so we can skip virtuals and getters entirely below.
    const firstDot = path.indexOf('.');
    const alias = this.$__schema.aliases[path.slice(0, firstDot)];
    if (typeof alias === 'string') {
      path = alias + path.slice(firstDot);
    }

    for (let dot = path.indexOf('.'); dot !== -1; dot = path.indexOf('.', dot + 1)) {
      const subpath = path.slice(0, dot);
      if (this.$__path(subpath) == null) {
        continue;
      }
      const subdoc = this.$get(subpath, null, { getters: false });
      if (isMongooseDocument(subdoc)) {
        // Only recurse into the shallowest subdoc: it checks deeper subdocs
        // itself, relative to its own schema so nested aliases resolve.
        // Also checking deeper prefixes from here costs 2^depth lookups.
        return subdoc.isDirectModified(path.slice(dot + 1));
      }
    }

    return false;
  }

  let paths = path;
  if (typeof paths === 'string') {
    paths = paths.split(' ');
  }

  return paths.some(path => this.isDirectModified(path));
};

/**
 * Checks if `path` is in the `init` state, that is, it was set by `Document#init()` and not modified since.
 *
 * @param {string} [path]
 * @return {boolean}
 * @api public
 */

Document.prototype.isInit = function(path) {
  if (path == null) {
    return this.$__.activePaths.some('init');
  }

  if (typeof path === 'string' && path.indexOf(' ') === -1) {
    return Object.hasOwn(this.$__.activePaths.getStatePaths('init'), path);
  }

  let paths = path;
  if (!Array.isArray(paths)) {
    paths = paths.split(' ');
  }

  return paths.some(path => Object.hasOwn(this.$__.activePaths.getStatePaths('init'), path));
};

/**
 * Checks if `path` was selected in the source query which initialized this document.
 *
 * #### Example:
 *
 *     const doc = await Thing.findOne().select('name');
 *     doc.isSelected('name') // true
 *     doc.isSelected('age')  // false
 *
 * @param {string|string[]} path
 * @return {boolean}
 * @api public
 */

Document.prototype.isSelected = function isSelected(path) {
  if (this.$__.selected == null) {
    return true;
  }
  if (!path) {
    return false;
  }
  if (path === '_id') {
    return this.$__.selected._id !== 0;
  }

  if (path.indexOf(' ') !== -1) {
    path = path.split(' ');
  }
  if (Array.isArray(path)) {
    return path.some(p => this.$__isSelected(p));
  }

  const index = _getProjectionIndex(this);
  const paths = index.paths;
  const inclusive = index.inclusive;

  if (index.onlyId) {
    // only _id was selected.
    return this.$__.selected._id === 0;
  }

  if (inclusive === null) {
    return true;
  }

  if (path in this.$__.selected) {
    return inclusive;
  }

  const pathHasDot = path.indexOf('.') !== -1;

  if (!index.hasNestedKey) {
    // No projection key is nested, so no key can start with `path + '.'` and
    // only the "is an ancestor of `path` projected?" check below can match.
    // Every ancestor that matches returns the same value, so we can walk
    // `path`'s ancestors instead of scanning every projection key. This keeps
    // `isSelected()` O(depth of path) rather than O(number of projected paths),
    // which matters because `toObject({ getters: true })` calls this once per
    // schema path. Re: gh-16373
    if (pathHasDot) {
      for (let dot = path.indexOf('.'); dot !== -1; dot = path.indexOf('.', dot + 1)) {
        const ancestor = path.slice(0, dot);
        if (ancestor !== '_id' && Object.hasOwn(this.$__.selected, ancestor)) {
          return inclusive;
        }
      }
    }
    return !inclusive;
  }

  for (const cur of paths) {
    if (cur === '_id') {
      continue;
    }

    if (cur.charAt(path.length) === '.' && cur.slice(0, path.length) === path) {
      return inclusive || cur !== path + '.';
    }

    if (pathHasDot && path.charAt(cur.length) === '.' && path.slice(0, cur.length) === cur) {
      return inclusive;
    }
  }
  return !inclusive;
};

/*!
 * Computes and caches the derived properties of `doc.$__.selected` that
 * `isSelected()` and `isDirectSelected()` would otherwise recompute on every
 * call. `$__.selected` is assigned once in the Document constructor and never
 * mutated afterwards, so this can safely be cached for the document's lifetime.
 */

function _getProjectionIndex(doc) {
  if (doc.$__.selectedIndex !== undefined) {
    return doc.$__.selectedIndex;
  }

  const selected = doc.$__.selected;
  const paths = Object.keys(selected);
  let inclusive = null;
  let hasNestedKey = false;

  for (const cur of paths) {
    if (cur === '_id') {
      continue;
    }
    if (cur.indexOf('.') !== -1) {
      hasNestedKey = true;
    }
    if (inclusive === null && isDefiningProjection(selected[cur])) {
      inclusive = !!selected[cur];
    }
  }

  return (doc.$__.selectedIndex = {
    paths,
    inclusive,
    hasNestedKey,
    onlyId: paths.length === 1 && paths[0] === '_id'
  });
}

Document.prototype.$__isSelected = Document.prototype.isSelected;

/**
 * Checks if `path` was explicitly selected. If no projection, always returns
 * true.
 *
 * #### Example:
 *
 *     Thing.findOne().select('nested.name').exec(function (err, doc) {
 *        doc.isDirectSelected('nested.name') // true
 *        doc.isDirectSelected('nested.otherName') // false
 *        doc.isDirectSelected('nested')  // false
 *     })
 *
 * @param {string} path
 * @return {boolean}
 * @api public
 */

Document.prototype.isDirectSelected = function isDirectSelected(path) {
  if (this.$__.selected == null) {
    return true;
  }

  if (path === '_id') {
    return this.$__.selected._id !== 0;
  }

  if (path.indexOf(' ') !== -1) {
    path = path.split(' ');
  }
  if (Array.isArray(path)) {
    return path.some(p => this.isDirectSelected(p));
  }

  const index = _getProjectionIndex(this);

  if (index.onlyId) {
    // only _id was selected.
    return this.$__.selected._id === 0;
  }

  if (index.inclusive === null) {
    return true;
  }

  if (Object.hasOwn(this.$__.selected, path)) {
    return index.inclusive;
  }

  return !index.inclusive;
};

/**
 * Executes registered validation rules for this document.
 *
 * #### Note:
 *
 * This method is called `pre` save and if a validation rule is violated, [save](https://mongoosejs.com/docs/api/model.html#Model.prototype.save()) is aborted and the error is thrown.
 *
 * #### Example:
 *
 *     await doc.validate({ validateModifiedOnly: false, pathsToSkip: ['name', 'email']});
 *
 * @param {Array|string} [pathsToValidate] list of paths to validate. If set, Mongoose will validate only the modified paths that are in the given list.
 * @param {object} [options] internal options
 * @param {boolean} [options.validateModifiedOnly=false] if `true` mongoose validates only modified paths.
 * @param {Array|string} [options.pathsToSkip] list of paths to skip. If set, Mongoose will validate every modified path that is not in this list.
 * @param {boolean|object} [options.middleware=true] set to `false` to skip all user-defined middleware
 * @param {boolean} [options.middleware.pre=true] set to `false` to skip only pre hooks
 * @param {boolean} [options.middleware.post=true] set to `false` to skip only post hooks
 * @return {Promise} Returns a Promise.
 * @api public
 */

Document.prototype.validate = async function validate(pathsToValidate, options) {
  if (typeof pathsToValidate === 'function' || typeof options === 'function' || typeof arguments[2] === 'function') {
    throw new MongooseError('Document.prototype.validate() no longer accepts a callback');
  }
  this.$op = 'validate';

  if (arguments.length === 1) {
    if (typeof arguments[0] === 'object' && !Array.isArray(arguments[0])) {
      options = arguments[0];
      pathsToValidate = null;
    }
  }
  if (options && typeof options.pathsToSkip === 'string') {
    const isOnePathOnly = options.pathsToSkip.indexOf(' ') === -1;
    options.pathsToSkip = isOnePathOnly ? [options.pathsToSkip] : options.pathsToSkip.split(' ');
  }
  const _skipParallelValidateCheck = options?._skipParallelValidateCheck;

  if (this.$isSubdocument != null) {
    // Skip parallel validate check for subdocuments
  } else if (this.$__.validating && !_skipParallelValidateCheck) {
    throw new ParallelValidateError(this);
  } else if (!_skipParallelValidateCheck) {
    this.$__.validating = true;
  }

  const hasValidateHooks = this.$__middleware.hasHooks('validate');
  try {
    try {
      if (hasValidateHooks) {
        [options] = await this._execDocumentPreHooks('validate', options, [options]);
      } else if (!_skipParallelValidateCheck) {
        // Even with no validate hooks, preserve the async boundary that the pre
        // hook `await` used to provide so that the parallel validate check still
        // observes `$__.validating` across a tick (gh-8468). insertMany's per-doc
        // validate passes `_skipParallelValidateCheck` and stays fully synchronous.
        await Promise.resolve();
      }
    } catch (error) {
      if (hasValidateHooks) {
        // skipMiddlewareFunction() in pre('validate') skips validation, so run post hooks as if validation succeeded
        await this._execDocumentPostHooks('validate', options, error instanceof Kareem.skipWrappedFunction ? null : error);
      }
      return;
    }

    if (this.$__.saveOptions && this.$__.saveOptions.pathsToSave && !pathsToValidate) {
      pathsToValidate = [...this.$__.saveOptions.pathsToSave];
    }

    const hasValidateModifiedOnlyOption = options &&
        (typeof options === 'object') &&
        ('validateModifiedOnly' in options);

    const pathsToSkip = options?.pathsToSkip || null;

    let shouldValidateModifiedOnly;
    if (hasValidateModifiedOnlyOption) {
      shouldValidateModifiedOnly = !!options.validateModifiedOnly;
    } else {
      shouldValidateModifiedOnly = this.$__schema.options.validateModifiedOnly;
    }
    this.$__.validateModifiedOnly = shouldValidateModifiedOnly;

    const validateAllPaths = options?.validateAllPaths;
    if (validateAllPaths) {
      if (pathsToSkip) {
        throw new TypeError('Cannot set both `validateAllPaths` and `pathsToSkip`');
      }
      if (pathsToValidate) {
        throw new TypeError('Cannot set both `validateAllPaths` and `pathsToValidate`');
      }
      if (hasValidateModifiedOnlyOption && shouldValidateModifiedOnly) {
        throw new TypeError('Cannot set both `validateAllPaths` and `validateModifiedOnly`');
      }
    }

    const _this = this;

    // only validate required fields when necessary
    let paths;
    let doValidateOptionsByPath;
    if (validateAllPaths) {
      [paths, doValidateOptionsByPath] = _getAllPathsToValidate(this);
    } else {
      const pathDetails = _getPathsToValidate(this, pathsToValidate, pathsToSkip);
      paths = shouldValidateModifiedOnly ?
        pathDetails[0].filter((path) => this.$isModified(path)) :
        pathDetails[0];
      doValidateOptionsByPath = pathDetails[1];
    }

    if (typeof pathsToValidate === 'string') {
      pathsToValidate = pathsToValidate.split(' ');
    }

    if (paths.length === 0) {
      const error = _completeValidate(this);

      if (hasValidateHooks) {
        await this._execDocumentPostHooks('validate', options, error);
      } else if (error != null) {
        throw error;
      }
      return;
    }

    const validated = {};

    const pathsToSave = Array.isArray(this.$__.saveOptions?.pathsToSave) ?
      new Set(this.$__.saveOptions.pathsToSave) :
      null;
    const promises = [];
    for (let i = 0; i < paths.length; ++i) {
      const path = paths[i];
      if (pathsToSave != null && !pathsToSave.has(path)) {
        promises.push(Promise.resolve(null));
        continue;
      }
      if (path == null || validated[path]) {
        promises.push(Promise.resolve(null));
        continue;
      }

      validated[path] = true;
      const schemaType = _this.$__schema.path(path);

      if (!schemaType) {
        promises.push(Promise.resolve(null));
        continue;
      }

      // If user marked as invalid or there was a cast error, don't validate
      if (!_this.$isValid(path)) {
        promises.push(Promise.resolve(null));
        continue;
      }

      // If setting a path under a mixed path, avoid using the mixed path validator (gh-10141)
      if (schemaType[schemaMixedSymbol] != null && path !== schemaType.path) {
        promises.push(Promise.resolve(null));
        continue;
      }

      let val = _this.$__getValue(path);

      // If you `populate()` and get back a null value, required validators
      // shouldn't fail (gh-8018). We should always fall back to the populated
      // value.
      let pop;
      if ((pop = _this.$populated(path))) {
        val = pop;
      } else if (isMongooseDocument(val) && val.$__.wasPopulated) {
        // Array paths, like `somearray.1`, do not show up as populated with `$populated()`,
        // so in that case pull out the document's id
        val = val._doc._id;
      }
      const scope = _this.$__.pathsToScopes != null && path in _this.$__.pathsToScopes ?
        _this.$__.pathsToScopes[path] :
        _this;

      const doValidateOptions = {
        ...doValidateOptionsByPath[path],
        path: path,
        validateAllPaths,
        _nestedValidate: true
      };
      if (shouldValidateModifiedOnly) {
        doValidateOptions.validateModifiedOnly = true;
      }

      promises.push(
        schemaType.doValidate(val, scope, doValidateOptions).then(
          () => null,
          err => {
            const isSubdoc = schemaType.$isSingleNested ||
                schemaType.$isArraySubdocument ||
                schemaType.$isMongooseDocumentArray;
            if (isSubdoc && err instanceof ValidationError) {
              return null;
            }

            return err;
          }
        )
      );
    }
    const validationErrors = await Promise.all(promises);
    for (let i = 0; i < validationErrors.length; ++i) {
      const validationError = validationErrors[i];
      if (validationError == null) {
        continue;
      }
      if (this.$__.validationError == null) {
        this.$__.validationError = new ValidationError(this);
      }
      _this.invalidate(paths[i], validationError, undefined, true);
    }

    const error = _completeValidate(this);

    if (hasValidateHooks) {
      await this._execDocumentPostHooks('validate', options, error);
    } else if (error != null) {
      throw error;
    }
  } finally {
    // Assign rather than `delete` to avoid putting `$__` in dictionary mode
    this.$__.validateModifiedOnly = undefined;
    this.$op = null;
    this.$__.validating = null;
  }
};

/**
 * Alias of [`.validate`](https://mongoosejs.com/docs/api/document.html#Document.prototype.validate())
 *
 * @method $validate
 * @memberOf Document
 * @api public
 */

Document.prototype.$validate = Document.prototype.validate;

/*!
 * Event emitting and error persisting logic that needs to happen in both the `paths.length === 0`
 * and `paths.length > 0` cases in `Document.prototype.validate()`.
 *
 * @param {Document} doc
 * @return {Error}
 * @private
 */

function _completeValidate(doc) {
  let error = doc.$__.validationError;
  doc.$__.validationError = null;
  doc.$__.validating = null;

  if (doc.$__.validateModifiedOnly && error != null) {
    // Remove any validation errors that aren't from modified paths
    const errors = Object.keys(error.errors);
    for (const errPath of errors) {
      if (!doc.$isModified(errPath)) {
        delete error.errors[errPath];
      }
    }
    if (utils.hasOwnKeys(error.errors) === false) {
      error = void 0;
    }
  }

  doc.$__.cachedRequired = null;
  doc.$emit('validate', doc);
  doc.constructor.emit('validate', doc);

  if (error) {
    for (const key in error.errors) {
      // Make sure cast errors persist
      if (!doc[documentArrayParent] &&
          error.errors[key] instanceof MongooseError.CastError) {
        doc.invalidate(key, error.errors[key]);
      }
    }
  }

  return error;
}

/*!
 * Build the list for `validateAllPaths`. The document array path validates
 * every subdocument, but skips nullish elements. Add those elements separately
 * so their element-level validators still run.
 */

function _getAllPathsToValidate(doc) {
  const paths = Object.keys(doc.$__schema.paths).filter(path =>
    path.charAt(path.length - 1) !== '*' ||
    path.charAt(path.length - 2) !== '$' ||
    path.charAt(path.length - 3) !== '.'
  );
  const doValidateOptionsByPath = {};

  // gh-661: if a whole array is modified, make sure to run validation on all
  // the children as well
  for (let i = 0; i < paths.length; ++i) {
    const path = paths[i];
    const schemaType = doc.$__schema.path(path);
    if (schemaType == null) {
      continue;
    }
    const val = doc.$__getValue(path);
    if (!val) {
      continue;
    }
    if (schemaType.$isSchemaMap) {
      for (const key of val.keys()) {
        paths.push(path + '.' + key);
      }
    } else if (schemaType.$isMongooseDocumentArray) {
      // The document array validates each of its subdocuments, so elements only
      // need their own path listed if the element schematype has validators of
      // its own, like `required` or `[{ type: childSchema, validate: fn }]`.
      if (schemaType.embeddedSchemaType?.validators.length) {
        for (let j = 0; j < val.length; ++j) {
          const elementPath = path + '.' + j;
          paths.push(elementPath);
          doValidateOptionsByPath[elementPath] = { skipSubdocumentValidation: true, index: j };
        }
      }
    } else if (schemaType.$isMongooseArray) {
      _pushNestedArrayPaths(val, paths, path);
    }
  }

  return [paths, doValidateOptionsByPath];
}

/*!
 * ignore
 */

const STATES_TO_VALIDATE = Object.freeze(['init', 'default', 'modify']);
const STAR_CHAR_CODE = '*'.charCodeAt(0);

/*!
 * Builds the list of paths to run validation on, plus per-path options for
 * `doValidate()`.
 *
 * `activePaths` tells us which paths changed (`require`, `init`, `default`,
 * `modify`), but that is neither a complete nor a minimal list of paths to
 * validate, in four separate ways. Each phase below fixes exactly one:
 *
 *  1. Seed     Collect the changed paths, dropping ones that have nothing to
 *              run and ones a subdocument already validates for us.
 *  2. Resolve  Some entries are not schema paths at all: a modified nested
 *              object is stored as one entry (`nest`), but the paths that
 *              have validators are its children (`nest.name`).
 *  3. Cover    Replace changed descendants with their actual subdocument or
 *              document array, which owns validation below that path.
 *  4. Augment  Primitive arrays, required document array elements, and maps
 *              need concrete element or key paths listed individually.
 *
 * Validating a subdocument or document array validates everything underneath
 * it, so `arr` makes `arr.0.name` redundant. Phase 3 uses the actual
 * subdocuments and their modified paths to remove descendants seeded earlier.
 * It runs for nested documents as well, so every document selects containers
 * from its own schema without relying on `$parentSchemaDocArray`.
 *
 * If a document array element is modified, for example `arr.0.name`,
 * array-level validators on `arr` still run. This behavior dates back to gh-6818.
 *
 * `pathsToValidate` / `pathsToSkip` are applied before augment, so that asking
 * for `arr` still validates its elements. Duplicates are fine; both callers
 * skip paths they have already validated.
 */

function _getPathsToValidate(doc, pathsToValidate, pathsToSkip) {
  const schema = doc.$__schema;
  const schemaPaths = schema.paths;
  const singleNestedPaths = schema.singleNestedPaths;
  const activeStates = doc.$__.activePaths.states;
  const doValidateOptions = {};
  // Subdocument and document array paths already in `paths`, which are the
  // schema types that have a `schema` of their own. They run validation on
  // their children, so nothing below one of these should be added.
  const covered = {};
  let paths = new Set();

  // Phase 1: seed. Every path `activePaths` reports as changed, minus the ones
  // with nothing to run and the ones a subdocument validates for us.
  const requireStates = activeStates.require;
  if (requireStates != null) {
    let modifiedPaths = null;
    for (const path in requireStates) {
      const isOwnPath = Object.hasOwn(schemaPaths, path);
      const type = isOwnPath ? schemaPaths[path] : schema.path(path);

      // Evaluate function-valued `required` for every required path, before any
      // filtering, so `invalidate()` calls and `cachedRequired` entries stay
      // consistent no matter which paths end up validated.
      if (typeof type?.originalRequiredValue === 'function') {
        const cachedRequired = doc.$__.cachedRequired ?? (doc.$__.cachedRequired = {});
        try {
          cachedRequired[path] = type.originalRequiredValue.call(doc, doc);
        } catch (err) {
          doc.invalidate(path, err);
        }
      }

      if (!doc.$__isSelected(path)) {
        modifiedPaths ??= doc.modifiedPaths();
        if (!doc.$isModified(path, null, modifiedPaths)) {
          continue;
        }
      }
      // `.$*` paths represent map schemas, not actual document paths.
      if (path.charCodeAt(path.length - 1) === STAR_CHAR_CODE && path.endsWith('.$*')) {
        continue;
      }
      const cachedRequired = doc.$__.cachedRequired;
      if (cachedRequired != null && path in cachedRequired && !cachedRequired[path]) {
        continue;
      }
      if (!isOwnPath && type != null &&
          Object.hasOwn(singleNestedPaths, path)) {
        continue;
      }
      paths.add(path);
      if (type != null && type.schema != null) {
        covered[path] = true;
      }
    }
  }

  for (let i = 0; i < STATES_TO_VALIDATE.length; ++i) {
    const statePaths = activeStates[STATES_TO_VALIDATE[i]];
    if (statePaths == null) {
      continue;
    }
    for (const path in statePaths) {
      // `.$*` paths represent map schemas, not actual document paths.
      if (path.charCodeAt(path.length - 1) === STAR_CHAR_CODE && path.endsWith('.$*')) {
        continue;
      }
      const isOwnPath = Object.hasOwn(schemaPaths, path);
      const type = isOwnPath ? schemaPaths[path] : schema.path(path);
      // Paths with no schema type must still be added so a parent schema path
      // can handle them below.
      if (type != null &&
          (_hasNothingToValidate(type) ||
            (!isOwnPath &&
              Object.hasOwn(singleNestedPaths, path)))) {
        continue;
      }
      // `schema.path()` resolves a path under Mixed to the Mixed parent. A
      // modified Mixed child does not select the parent validator (gh-10141).
      if (type?.[schemaMixedSymbol] != null && path !== type.path) {
        continue;
      }
      paths.add(path);
      if (type != null && type.schema != null) {
        covered[path] = true;
      }
    }
  }

  if (paths.size === 0 && doc.$__hasOnlyPrimitiveValues()) {
    return [[], doValidateOptions];
  }

  // Phase 2: resolve. A modified nested object is a single entry in
  // `activePaths`, but it is not a schema path and has no validators of its
  // own, so replace it with its children. Children are added as we go, and a
  // Set visits entries added during iteration, so this same loop also resolves
  // nested objects several levels deep.
  for (const path of paths) {
    if (!getOwnProperty(schema.nested, path)) {
      continue;
    }
    paths.delete(path);
    const value = doc.$__getValue(path);
    if (value == null || Array.isArray(value)) {
      continue;
    }
    for (const key of Object.keys(value)) {
      const child = path + '.' + key;
      paths.add(child);
      if (Object.hasOwn(schemaPaths, child) && schemaPaths[child].schema != null) {
        covered[child] = true;
      }
    }
  }

  // Phase 3: cover. Validate modified single nested documents and document
  // arrays as units, using actual subdocuments to remove redundant descendants.
  // Only single nested and document array paths can hold subdocuments, so only
  // collect those, and only compute `modifiedPaths()` if there is one.
  let modifiedPaths = null;
  const pathsWithSchemaTypes = [];
  // Map of document arrays may have subdocuments that are not in `schemaPaths` -
  // If `team` is a map of document arrays, `team.engineering` is not a schema path
  // but may be a modified document array.
  const mapValuePathsWithSchemaTypes = [];
  for (const path of Object.keys(schemaPaths)) {
    const schemaType = schemaPaths[path];
    if (schemaType.$isSingleNested || schemaType.$isMongooseDocumentArray) {
      pathsWithSchemaTypes.push([path, schemaType]);
      continue;
    }
    if (!schemaType.$isSchemaMap || !schemaType.$__schemaType.$isMongooseDocumentArray) {
      continue;
    }
    modifiedPaths ??= doc.modifiedPaths();
    const val = doc.$get(path);
    if (val == null) {
      continue;
    }
    for (const key of val.keys()) {
      const mapValuePath = path + '.' + key;
      if (modifiedPaths.includes(mapValuePath)) {
        mapValuePathsWithSchemaTypes.push([mapValuePath, schemaType.$__schemaType]);
      }
    }
  }

  for (const [path, schemaType] of pathsWithSchemaTypes.concat(mapValuePathsWithSchemaTypes)) {
    modifiedPaths ??= doc.modifiedPaths();
    let subdocs;
    if (schemaType.$isSingleNested) {
      const subdoc = doc.$get(path);
      if (subdoc == null) {
        continue;
      }
      subdocs = [subdoc];
    } else if (schemaType.$isMongooseDocumentArray) {
      subdocs = doc.$get(path);
      if (!subdocs?.length) {
        continue;
      }
      // If a document array element is modified, for example `arr.0.name`,
      // validate the whole array so array-level validators on `arr` still run.
      // This behavior dates back to gh-6818.
      if (modifiedPaths.includes(path) &&
          (schemaType.validators.length > 0 || covered[path] === true)) {
        if (covered[path] !== true && !Object.hasOwn(activeStates.modify, path)) {
          doValidateOptions[path] = { skipSchemaValidators: true };
        }
        paths.add(path);
        covered[path] = true;
      }
    } else {
      continue;
    }

    // Validating the whole array validates every element, so element paths
    // are redundant. They can be seeded before the array is, so drop them
    // here rather than relying on the array being seen first.
    const arrayCoversElements = schemaType.$isMongooseDocumentArray && covered[path] === true;

    for (const subdoc of subdocs) {
      if (subdoc == null || !subdoc.$basePath) {
        continue;
      }
      const fullPathToSubdoc = schemaType.$isMongooseDocumentArray ?
        path + '.' + subdoc.__index :
        subdoc.$__pathRelativeToParent();
      const subdocParent = subdoc.$parent();
      if (subdocParent == null) {
        throw new Error('Cannot validate subdocument that does not have a parent');
      }
      if (arrayCoversElements) {
        paths.delete(fullPathToSubdoc);
        for (const modifiedPath of subdoc.modifiedPaths({ includeChildren: true })) {
          paths.delete(fullPathToSubdoc + '.' + modifiedPath);
        }
        if (path !== schemaType.path && Object.hasOwn(activeStates.modify, fullPathToSubdoc)) {
          doValidateOptions[fullPathToSubdoc] = { skipSchemaValidators: false };
        }
      }
      if (!doc.$isModified(fullPathToSubdoc, null, modifiedPaths) ||
          // Avoid using isDirectModified() here because that does additional checks on whether the parent path
          // is direct modified, which can cause performance issues re: gh-14897
          Object.hasOwn(subdocParent.$__.activePaths.getStatePaths('modify'), fullPathToSubdoc) ||
          subdocParent.$isDefault(fullPathToSubdoc)) {
        continue;
      }

      if (!arrayCoversElements) {
        for (const modifiedPath of subdoc.modifiedPaths()) {
          paths.delete(fullPathToSubdoc + '.' + modifiedPath);
        }
      }

      // The element's index and scope are still recorded even when the array
      // covers it: `_addArrayPathsToValidate` may list the element below.
      if (!arrayCoversElements && covered[path] !== true) {
        paths.add(fullPathToSubdoc);
      }
      covered[fullPathToSubdoc] = true;
      doc.$__.pathsToScopes ??= {};
      doc.$__.pathsToScopes[fullPathToSubdoc] = subdoc.$isDocumentArrayElement ?
        subdoc.__parentArray :
        subdoc.$parent();
      doValidateOptions[fullPathToSubdoc] ??= subdoc.$isDocumentArrayElement ?
        {} :
        { skipSchemaValidators: true };
      if (subdoc.$isDocumentArrayElement && subdoc.__index != null) {
        doValidateOptions[fullPathToSubdoc].index = subdoc.__index;
      }
    }
  }

  if (Array.isArray(pathsToValidate)) {
    paths = _handlePathsToValidate(paths, pathsToValidate);
  } else if (Array.isArray(pathsToSkip)) {
    paths = _handlePathsToSkip(paths, pathsToSkip);
  }

  // Phase 4: augment. Arrays and maps only run their own validators, so their
  // elements and keys need to be listed individually.
  // gh-661: if a whole array is modified, make sure to run validation on all
  // the children as well
  _addArrayPathsToValidate(doc, paths, doValidateOptions);

  for (const path of paths) {
    const _pathType = schema.path(path);
    if (!_pathType || !_pathType.$isSchemaMap) {
      continue;
    }
    const val = doc.$__getValue(path);
    if (val == null) {
      continue;
    }
    for (const key of val.keys()) {
      paths.add(path + '.' + key);
    }
  }

  // The callers index into the result, so hand them an array.
  return [Array.from(paths), doValidateOptions];
}

/*!
 * Optimization: skip paths that cannot produce a validation error, either a
 * primitive with no validators or an array of primitives with no validators on
 * the array or its elements.
 */

function _hasNothingToValidate(type) {
  if (!type.schema &&
      !type.embeddedSchemaType &&
      type.validators.length === 0 &&
      // gh-15957: maps can contain subdocuments that need validation even if
      // the map itself has no validators
      !type.$isSchemaMap &&
      !type.$isSchemaUnion) {
    return true;
  }
  // gh-11380
  return !!type.$isMongooseArray &&
    !type.$isMongooseDocumentArray && // Skip document arrays...
    !type.embeddedSchemaType.$isMongooseArray && // and arrays of arrays
    type.validators.length === 0 &&
    type.embeddedSchemaType.validators.length === 0;
}

function _addArrayPathsToValidate(doc, paths, doValidateOptions) {
  for (const path of paths) {
    const _pathType = doc.$__schema.path(path);
    if (!_pathType) {
      continue;
    }

    if (!_pathType.$isMongooseArray ||
        // To avoid potential performance issues, skip doc arrays whose elements
        // have no validators of their own. `getPositionalPathType()` may be
        // slow, so avoid it unless we have a case of #6364
        (!Array.isArray(_pathType) &&
          _pathType.$isMongooseDocumentArray &&
          !_pathType.embeddedSchemaType?.validators.length)) {
      continue;
    }

    // gh-11380: optimization. If the array isn't a document array and there's no validators
    // on the array type, there's no need to run validation on the individual array elements.
    if (_pathType.$isMongooseArray &&
        !_pathType.$isMongooseDocumentArray && // Skip document arrays...
        !_pathType.embeddedSchemaType.$isMongooseArray && // and arrays of arrays
        _pathType.embeddedSchemaType.validators.length === 0) {
      continue;
    }

    const val = doc.$__getValue(path);
    if (_pathType.$isMongooseDocumentArray) {
      // We only get here because the document array itself is being validated,
      // which validates every subdocument. Leave the subdocuments to it and run
      // just the element-level validators here, so nothing validates twice.
      const numElements = val?.length ?? 0;
      for (let j = 0; j < numElements; ++j) {
        const elementPath = path + '.' + j;
        paths.add(elementPath);
        doValidateOptions[elementPath] = {
          ...doValidateOptions[path],
          ...doValidateOptions[elementPath],
          skipSubdocumentValidation: true,
          index: j
        };
      }
      continue;
    }
    _pushNestedArrayPaths(val, paths, path);
  }
}

function _pushNestedArrayPaths(val, paths, path) {
  if (val != null) {
    const numElements = val.length;
    for (let j = 0; j < numElements; ++j) {
      if (Array.isArray(val[j])) {
        _pushNestedArrayPaths(val[j], paths, path + '.' + j);
      } else {
        if (Array.isArray(paths)) {
          paths.push(path + '.' + j);
        } else {
          // Set
          paths.add(path + '.' + j);
        }
      }
    }
  }
}

/*!
 * ignore
 */

Document.prototype._execDocumentPreHooks = function _execDocumentPreHooks(opName, options, argsForHooks) {
  const filter = buildMiddlewareFilter(options, 'pre');
  return this.$__middleware.execPre(opName, this, argsForHooks || [], { filter });
};

/*!
 * ignore
 */

Document.prototype._execDocumentPostHooks = function _execDocumentPostHooks(opName, options, error) {
  const filter = buildMiddlewareFilter(options, 'post');
  return this.$__middleware.execPost(opName, this, [this], { error, filter });
};

/*!
 * ignore
 */

function _handlePathsToValidate(paths, pathsToValidate) {
  const _pathsToValidate = new Set(pathsToValidate);
  const parentPaths = new Map([]);
  for (const path of pathsToValidate) {
    if (path.indexOf('.') === -1) {
      continue;
    }
    const pieces = path.split('.');
    let cur = pieces[0];
    for (let i = 1; i < pieces.length; ++i) {
      // Since we skip subpaths under single nested subdocs to
      // avoid double validation, we need to add back the
      // single nested subpath if the user asked for it (gh-8626)
      parentPaths.set(cur, path);
      cur = cur + '.' + pieces[i];
    }
  }

  // A Set: several paths can map onto the same `parentPaths` entry.
  const ret = new Set();
  for (const path of paths) {
    let isUnderPathToValidate = false;
    let index = path.length;
    // Check if parent of this path is in `pathsToValidate`, e.g. if
    // `profile` is in `pathsToValidate` then we should validate `profile.age`.
    while ((index = path.lastIndexOf('.', index - 1)) !== -1) {
      if (_pathsToValidate.has(path.slice(0, index))) {
        isUnderPathToValidate = true;
        break;
      }
    }

    if (_pathsToValidate.has(path) || isUnderPathToValidate) {
      ret.add(path);
    } else if (parentPaths.has(path)) {
      ret.add(parentPaths.get(path));
    }
  }
  return ret;
}

/*!
 * ignore
 */

function _handlePathsToSkip(paths, pathsToSkip) {
  pathsToSkip = new Set(pathsToSkip);
  for (const path of paths) {
    if (pathsToSkip.has(path)) {
      paths.delete(path);
    }
  }
  return paths;
}

/**
 * Executes registered validation rules (skipping asynchronous validators) for this document.
 *
 * **Deprecated.** Use [`validate()`](https://mongoosejs.com/docs/api/document.html#Document.prototype.validate()) instead.
 * `validateSync()` does not run validation middleware and will be removed in Mongoose 10.
 *
 * #### Note:
 *
 * This method is useful if you need synchronous validation.
 *
 * #### Example:
 *
 *     const err = doc.validateSync();
 *     if (err) {
 *       handleError(err);
 *     } else {
 *       // validation passed
 *     }
 *
 * @param {Array|string} [pathsToValidate] only validate the given paths
 * @param {object} [options] options for validation
 * @param {boolean} [options.validateModifiedOnly=false] If `true`, Mongoose will only validate modified paths, as opposed to modified paths and `required` paths.
 * @param {Array|string} [options.pathsToSkip] list of paths to skip. If set, Mongoose will validate every modified path that is not in this list.
 * @return {ValidationError|undefined} ValidationError if there are errors during validation, or undefined if there is no error.
 * @deprecated Use `validate()` instead. `validateSync()` does not run middleware and will be removed in Mongoose 10.
 * @api public
 */

Document.prototype.validateSync = function() {
  utils.warn('Mongoose: `Document.prototype.validateSync()` is deprecated and will be removed in Mongoose 10. Use `Document.prototype.validate()` instead.');
  return this.$__validateSync.apply(this, arguments);
};

/*!
 * ignore
 */

Document.prototype.$__validateSync = function(pathsToValidate, options) {
  const _this = this;

  if (arguments.length === 1 && typeof arguments[0] === 'object' && !Array.isArray(arguments[0])) {
    options = arguments[0];
    pathsToValidate = null;
  }

  const hasValidateModifiedOnlyOption = options &&
      (typeof options === 'object') &&
      ('validateModifiedOnly' in options);

  let shouldValidateModifiedOnly;
  if (hasValidateModifiedOnlyOption) {
    shouldValidateModifiedOnly = !!options.validateModifiedOnly;
  } else {
    shouldValidateModifiedOnly = this.$__schema.options.validateModifiedOnly;
  }

  let pathsToSkip = options?.pathsToSkip;

  const validateAllPaths = options?.validateAllPaths;
  if (validateAllPaths) {
    if (pathsToSkip) {
      throw new TypeError('Cannot set both `validateAllPaths` and `pathsToSkip`');
    }
    if (pathsToValidate) {
      throw new TypeError('Cannot set both `validateAllPaths` and `pathsToValidate`');
    }
  }

  if (typeof pathsToValidate === 'string') {
    const isOnePathOnly = pathsToValidate.indexOf(' ') === -1;
    pathsToValidate = isOnePathOnly ? [pathsToValidate] : pathsToValidate.split(' ');
  } else if (typeof pathsToSkip === 'string' && pathsToSkip.indexOf(' ') !== -1) {
    pathsToSkip = pathsToSkip.split(' ');
  }

  // only validate required fields when necessary
  let paths;
  let doValidateOptionsByPath;
  if (validateAllPaths) {
    [paths, doValidateOptionsByPath] = _getAllPathsToValidate(this);
  } else {
    const pathDetails = _getPathsToValidate(this, pathsToValidate, pathsToSkip);
    paths = shouldValidateModifiedOnly ?
      pathDetails[0].filter((path) => this.$isModified(path)) :
      pathDetails[0];
    doValidateOptionsByPath = pathDetails[1];
  }

  const validating = {};

  for (let i = 0, len = paths.length; i < len; ++i) {
    const path = paths[i];

    if (validating[path]) {
      continue;
    }

    validating[path] = true;

    const p = _this.$__schema.path(path);
    if (!p) {
      continue;
    }
    if (!_this.$isValid(path)) {
      continue;
    }

    const val = _this.$__getValue(path);
    const pathOptions = doValidateOptionsByPath[path];
    const err = p.doValidateSync(val, _this, {
      ...(pathOptions != null && typeof pathOptions === 'object' ? pathOptions : null),
      skipSchemaValidators: typeof pathOptions === 'object' ?
        pathOptions.skipSchemaValidators : pathOptions,
      path: path,
      validateModifiedOnly: shouldValidateModifiedOnly,
      validateAllPaths,
      _nestedValidate: true
    });
    if (err) {
      const isSubdoc = p.$isSingleNested ||
        p.$isArraySubdocument ||
        p.$isMongooseDocumentArray;
      if (isSubdoc && err instanceof ValidationError) {
        continue;
      }
      _this.invalidate(path, err, undefined, true);
    }
  }

  const err = _this.$__.validationError;
  _this.$__.validationError = undefined;
  _this.$emit('validate', _this);
  _this.constructor.emit('validate', _this);

  if (err) {
    for (const key in err.errors) {
      // Make sure cast errors persist
      if (err.errors[key] instanceof MongooseError.CastError) {
        _this.invalidate(key, err.errors[key]);
      }
    }
  }

  return err;
};

/**
 * Marks a path as invalid, causing validation to fail.
 *
 * The `errorMsg` argument will become the message of the `ValidationError`.
 *
 * The `value` argument (if passed) will be available through the `ValidationError.value` property.
 *
 *     doc.invalidate('size', 'must be less than 20', 14);
 *
 *     doc.validate(function (err) {
 *       console.log(err)
 *       // prints
 *       { message: 'Validation failed',
 *         name: 'ValidationError',
 *         errors:
 *          { size:
 *             { message: 'must be less than 20',
 *               name: 'ValidatorError',
 *               path: 'size',
 *               type: 'user defined',
 *               value: 14 } } }
 *     })
 *
 * @param {string} path the field to invalidate. For array elements, use the `array.i.field` syntax, where `i` is the 0-based index in the array.
 * @param {string|Error} err the error which states the reason `path` was invalid
 * @param {object|string|number|any} val optional invalid value
 * @param {string} [kind] optional `kind` property for the error
 * @return {ValidationError} the current ValidationError, with all currently invalidated paths
 * @api public
 */

Document.prototype.invalidate = function(path, err, val, kind) {
  if (!this.$__.validationError) {
    this.$__.validationError = new ValidationError(this);
  }

  if (this.$__.validationError.errors[path]) {
    return;
  }

  if (!err || typeof err === 'string') {
    err = new ValidatorError({
      path: path,
      message: err,
      type: kind || 'user defined',
      value: val
    });
  }

  if (this.$__.validationError === err) {
    return this.$__.validationError;
  }

  // Set the model on cast errors with a custom message so `{MODEL}` gets
  // replaced for document validation, not just query casting (gh-8300)
  if (typeof err.setModel === 'function') {
    const owner = this.ownerDocument();
    if (getConstructorName(owner) === 'model') {
      err.setModel(owner.constructor);
    }
  }

  this.$__.validationError.addError(path, err);
  return this.$__.validationError;
};

/**
 * Marks a path as valid, removing existing validation errors.
 *
 * @param {string} path the field to mark as valid
 * @api public
 * @memberOf Document
 * @instance
 * @method $markValid
 */

Document.prototype.$markValid = function(path) {
  if (!this.$__.validationError?.errors[path]) {
    return;
  }

  delete this.$__.validationError.errors[path];
  if (utils.hasOwnKeys(this.$__.validationError.errors) === false) {
    this.$__.validationError = null;
  }
};

/*!
 * ignore
 */

function _markValidSubpaths(doc, path) {
  if (!doc.$__.validationError) {
    return;
  }

  const keys = Object.keys(doc.$__.validationError.errors);
  for (const key of keys) {
    if (key.startsWith(path + '.')) {
      delete doc.$__.validationError.errors[key];
    }
  }
  if (utils.hasOwnKeys(doc.$__.validationError.errors) === false) {
    doc.$__.validationError = null;
  }
}

/*!
 * Get the prior values to keep when overwriting a nested path with `val`: immutable properties,
 * plus nested paths and subdocs that need their prior value to check their own immutable properties.
 * Returns `null` if there are none.
 */

function getImmutableVals(doc, path, priorVal, val) {
  const { nested, paths } = doc.$__schema;
  const res = {};
  for (const key of Object.keys(priorVal)) {
    const fullPath = path + '.' + key;
    const immutable = paths[fullPath]?.$immutable;
    if (immutable) {
      // If there is a new value, `$set()` checks whether the property is currently immutable
      if (Object.hasOwn(val, key) || typeof immutable !== 'function' || immutable.call(doc, doc)) {
        res[key] = priorVal[key];
        // Arrays with unsaved changes, like `push()`, must stay modified so that `save()` clears their atomics
        if (utils.isMongooseArray(priorVal[key]) && priorVal[key].hasAtomics()) {
          doc.markModified(fullPath);
        }
      }
    } else if (nested[fullPath] && priorVal[key] != null) {
      const nestedVals = getImmutableVals(doc, fullPath, priorVal[key], val[key] ?? {});
      if (nestedVals != null) {
        res[key] = Object.hasOwn(val, key) ? priorVal[key] : nestedVals;
      }
    } else if (priorVal[key]?.$isSingleNested && Object.hasOwn(val, key) && hasImmutablePaths(priorVal[key].$__schema)) {
      res[key] = priorVal[key];
    }
  }
  return utils.hasOwnKeys(res) ? res : null;
}

/*!
 * ignore
 */

function hasImmutablePaths(schema) {
  return [schema.paths, schema.singleNestedPaths].some(
    paths => Object.keys(paths).some(path => paths[path].$immutable)
  );
}

/*!
 * ignore
 */

function _checkImmutableSubpaths(subdoc, schematype, priorVal) {
  const schema = schematype.schema;
  if (schema == null) {
    return;
  }

  for (const key of Object.keys(schema.paths)) {
    const path = schema.paths[key];
    if (path.$immutableSetter == null) {
      continue;
    }
    const oldVal = priorVal == null ? void 0 : priorVal.$__getValue(key);
    // Calling immutableSetter with `oldVal` even though it expects `newVal`
    // is intentional. That's because `$immutableSetter` compares its param
    // to the current value.
    path.$immutableSetter.call(subdoc, oldVal);
  }
}

/**
 * Saves this document by inserting a new document into the database if [document.isNew](https://mongoosejs.com/docs/api/document.html#Document.prototype.isNew) is `true`,
 * or sends an [updateOne](https://mongoosejs.com/docs/api/document.html#Document.prototype.updateOne()) operation **only** with the modifications to the database, it does not replace the whole document in the latter case.
 *
 * #### Example:
 *
 *     product.sold = Date.now();
 *     product = await product.save();
 *
 * If save is successful, the returned promise will fulfill with the document
 * saved.
 *
 * #### Example:
 *
 *     const newProduct = await product.save();
 *     newProduct === product; // true
 *
 * @param {object} [options] options optional options
 * @param {Session} [options.session=null] the [session](https://www.mongodb.com/docs/manual/reference/server-sessions/) associated with this save operation. If not specified, defaults to the [document's associated session](https://mongoosejs.com/docs/api/document.html#Document.prototype.$session()).
 * @param {object} [options.safe] (DEPRECATED) overrides [schema's safe option](https://mongoosejs.com/docs/guide.html#safe). Use the `w` option instead.
 * @param {boolean} [options.validateBeforeSave] set to false to save without validating.
 * @param {boolean} [options.validateModifiedOnly=false] If `true`, Mongoose will only validate modified paths, as opposed to modified paths and `required` paths.
 * @param {number|string} [options.w] set the [write concern](https://www.mongodb.com/docs/manual/reference/write-concern/#w-option). Overrides the [schema-level `writeConcern` option](https://mongoosejs.com/docs/guide.html#writeConcern)
 * @param {boolean} [options.j] set to true for MongoDB to wait until this `save()` has been [journaled before resolving the returned promise](https://www.mongodb.com/docs/manual/reference/write-concern/#j-option). Overrides the [schema-level `writeConcern` option](https://mongoosejs.com/docs/guide.html#writeConcern)
 * @param {number} [options.wtimeout] sets a [timeout for the write concern](https://www.mongodb.com/docs/manual/reference/write-concern/#wtimeout). Overrides the [schema-level `writeConcern` option](https://mongoosejs.com/docs/guide.html#writeConcern).
 * @param {boolean} [options.checkKeys=false] if `true`, the MongoDB driver rejects keys that start with '$' or contain '.' when this `save()` inserts a new document. Leave it off when saving changes to an existing document: the driver also checks update operators like `$set`, so the update fails. See [restrictions on field names](https://www.mongodb.com/docs/manual/reference/limits/#Restrictions-on-Field-Names)
 * @param {boolean} [options.timestamps=true] if `false` and [timestamps](https://mongoosejs.com/docs/guide.html#timestamps) are enabled, skip timestamps for this `save()`.
 * @param {Array} [options.pathsToSave] An array of paths that tell mongoose to only validate and save the paths in `pathsToSave`.
 * @param {boolean|object} [options.middleware=true] set to `false` to skip all user-defined middleware
 * @param {boolean} [options.middleware.pre=true] set to `false` to skip only pre hooks
 * @param {boolean} [options.middleware.post=true] set to `false` to skip only post hooks
 * @method save
 * @memberOf Document
 * @instance
 * @throws {DocumentNotFoundError} if this [save updates an existing document](https://mongoosejs.com/docs/api/document.html#Document.prototype.isNew) but the document doesn't exist in the database. For example, you will get this error if the document is [deleted between when you retrieved the document and when you saved it](documents.html#updating).
 * @return {Promise}
 * @api public
 * @see middleware https://mongoosejs.com/docs/middleware.html
 */

/**
 * Checks if a path is invalid
 *
 * @param {string|string[]} [path] the field to check. If unset will always return "false"
 * @method $isValid
 * @memberOf Document
 * @instance
 * @api private
 */

Document.prototype.$isValid = function(path) {
  if (this.$__.validationError == null || utils.hasOwnKeys(this.$__.validationError.errors) === false) {
    return true;
  }
  if (path == null) {
    return false;
  }

  if (path.indexOf(' ') !== -1) {
    path = path.split(' ');
  }
  if (Array.isArray(path)) {
    return path.some(p => this.$__.validationError.errors[p] == null);
  }

  return this.$__.validationError.errors[path] == null;
};

/**
 * Resets the internal modified state of this document.
 *
 * @api private
 * @param {boolean} [skipBackup] If `true`, skips the backup of modified paths for performance
 * @param {boolean} [hasOnlyPrimitiveValues] Precalculate `$__hasOnlyPrimitiveValues()` for performance
 * @return {Document} this
 * @method $__reset
 * @memberOf Document
 * @instance
 */

Document.prototype.$__reset = function reset(skipBackup, hasOnlyPrimitiveValues) {
  hasOnlyPrimitiveValues = hasOnlyPrimitiveValues ?? this.$__hasOnlyPrimitiveValues();

  // Skip for subdocuments. Also skip if doc only has primitive values,
  // because primitives can't be subdocs.
  const subdocs = !this.$isSubdocument && !hasOnlyPrimitiveValues ? this.$getAllSubdocs({ useCache: true }) : null;
  if (subdocs?.length > 0) {
    for (const subdoc of subdocs) {
      subdoc.$__reset(skipBackup);
    }
  }

  // Clear atomics on dirty paths. Walk the modified and default paths
  // directly instead of calling $__dirty(), which builds intermediate
  // arrays, a Map, and does parent-path deduplication we don't need here.
  // Skip entirely if the doc only has primitive values, because only arrays
  // and maps have atomics.
  if (!hasOnlyPrimitiveValues) {
    this.$__resetAtomics();
  }

  if (!skipBackup) {
    // No need to copy the state buckets: `clearAllExcept()` below replaces
    // them rather than modifying them, so the backup holds the only reference.
    this.$__.backup = {};
    this.$__.backup.activePaths = {
      modify: this.$__.activePaths.getStatePaths('modify'),
      default: this.$__.activePaths.getStatePaths('default')
    };
    this.$__.backup.validationError = this.$__.validationError;
    this.$__.backup.errors = this.$errors;
    this.$__.backup.primitiveAtomics = this.$__.primitiveAtomics;
  }

  // Clear 'dirty' cache
  this.$__.activePaths.clearAllExcept('init');
  if (this.$__.primitiveAtomics) {
    this.$__.primitiveAtomics = undefined;
  }
  if (this.$__.validationError) {
    this.$__.validationError = undefined;
  }
  if (this.$errors) {
    this.$errors = undefined;
  }

  for (const path of this.$__schema.requiredPaths()) {
    this.$__.activePaths.require(path);
  }

  return this;
};

/*!
 * Clear atomics on all dirty (modified + default) paths. This is a lighter
 * alternative to calling `$__dirty()` when we only need to clear atomics
 * and don't need the full {path, value, schema} objects or parent-path
 * deduplication.
 */

Document.prototype.$__resetAtomics = function $__resetAtomics() {
  const activePaths = this.$__.activePaths;
  const modifyPaths = activePaths.getStatePaths('modify');
  const defaultPaths = activePaths.getStatePaths('default');

  _clearAtomicsOnPaths(this, modifyPaths);
  _clearAtomicsOnPaths(this, defaultPaths);
};

function _clearAtomicsOnPaths(doc, paths) {
  if (paths == null) {
    return;
  }
  const schemaPaths = doc.$__schema.paths;
  const keys = Object.keys(paths);
  for (let i = 0; i < keys.length; ++i) {
    // Arrays and maps have atomics, and unions and Mixed paths may hold arrays
    // or maps. Paths not in `schema.paths`, like `arr.0` or nested paths, may
    // contain them too.
    const schemaType = Object.hasOwn(schemaPaths, keys[i]) ? schemaPaths[keys[i]] : null;
    if (schemaType != null && !schemaType.$isMongooseArray && !schemaType.$isSchemaMap && !schemaType.$isSchemaUnion && schemaType.instance !== 'Mixed') {
      continue;
    }
    const type = doc.$__getValue(keys[i]);
    if (type != null) {
      if (typeof type.clearAtomics === 'function') {
        type.clearAtomics();
      } else if (type[arrayAtomicsSymbol]) {
        type[arrayAtomicsBackupSymbol] = type[arrayAtomicsSymbol];
        type[arrayAtomicsSymbol] = {};
      }
    }
  }
}

/*!
 * ignore
 */

Document.prototype.$__undoReset = function $__undoReset() {
  if (this.$__.backup?.activePaths == null) {
    return;
  }

  this.$__.activePaths.states.modify = this.$__.backup.activePaths.modify;
  this.$__.activePaths.states.default = this.$__.backup.activePaths.default;

  this.$__.validationError = this.$__.backup.validationError;
  this.$errors = this.$__.backup.errors;
  this.$__.primitiveAtomics = this.$__.backup.primitiveAtomics;

  for (const dirt of this.$__dirty()) {
    const type = dirt.value;

    if (type?.[arrayAtomicsSymbol] && type[arrayAtomicsBackupSymbol]) {
      type[arrayAtomicsSymbol] = type[arrayAtomicsBackupSymbol];
    }
  }

  if (!this.$isSubdocument) {
    for (const subdoc of this.$getAllSubdocs()) {
      subdoc.$__undoReset();
    }
  }
};

/**
 * Returns this documents dirty paths / vals.
 *
 * @return {Array}
 * @api private
 * @method $__dirty
 * @memberOf Document
 * @instance
 */

Document.prototype.$__dirty = function() {
  const _this = this;
  let all = this.$__.activePaths.map('modify', function(path) {
    return {
      path: path,
      value: _this.$__getValue(path),
      schema: _this.$__path(path)
    };
  });

  // gh-2558: if we had to set a default and the value is not undefined,
  // we have to save as well
  all = all.concat(this.$__.activePaths.map('default', function(path) {
    if (path === '_id' || _this.$__getValue(path) == null) {
      return;
    }
    return {
      path: path,
      value: _this.$__getValue(path),
      schema: _this.$__path(path)
    };
  }));

  const allPaths = new Map(all.filter((el) => el != null).map((el) => [el.path, el.value]));
  // Ignore "foo.a" if "foo" is dirty already.
  const minimal = [];

  all.forEach(function(item) {
    if (!item) {
      return;
    }

    let top = null;
    let foundParent = false;

    const array = parentPaths(item.path);
    for (let i = 0; i < array.length - 1; i++) {
      if (allPaths.has(array[i])) {
        top = allPaths.get(array[i]);
        foundParent = true;
        break;
      }
    }
    if (!foundParent) {
      minimal.push(item);
    } else if (top != null &&
        top[arrayAtomicsSymbol] != null &&
        top.hasAtomics()) {
      // special case for top level MongooseArrays
      // the `top` array itself and a sub path of `top` are being set.
      // the only way to honor all of both modifications is through a $set
      // of entire array.
      top[arrayAtomicsSymbol] = {};
      top[arrayAtomicsSymbol].$set = top;
    }
  });
  return minimal;
};

/**
 * Assigns/compiles `schema` into this documents prototype.
 *
 * @param {Schema} schema
 * @api private
 * @method $__setSchema
 * @memberOf Document
 * @instance
 */

Document.prototype.$__setSchema = function(schema) {
  compile(schema.tree, this, undefined, schema.options);

  // Apply default getters if virtual doesn't have any (gh-6262)
  for (const key of Object.keys(schema.virtuals)) {
    schema.virtuals[key]._applyDefaultGetters();
  }
  if (schema.path('schema') == null) {
    this.schema = schema;
  }
  this.$__schema = schema;
  this.$__middleware = schema._getDocumentMiddleware(this.$isSubdocument);
  this[documentSchemaSymbol] = schema;
};


/**
 * Get active path that were changed and are arrays
 *
 * @return {Array}
 * @api private
 * @method $__getArrayPathsToValidate
 * @memberOf Document
 * @instance
 */

Document.prototype.$__getArrayPathsToValidate = function() {
  DocumentArray || (DocumentArray = require('./types/documentArray'));

  // validate all document arrays.
  return this.$__.activePaths
    .map('init', 'modify', function(i) {
      return this.$__getValue(i);
    }.bind(this))
    .filter(function(val) {
      return val && Array.isArray(val) && utils.isMongooseDocumentArray(val) && val.length;
    }).reduce(function(seed, array) {
      return seed.concat(array);
    }, [])
    .filter(function(doc) {
      return doc;
    });
};


/**
 * Get all subdocs (by bfs)
 *
 * @param {object} [options] options. Currently for internal use.
 * @return {Array}
 * @api public
 * @method $getAllSubdocs
 * @memberOf Document
 * @instance
 */

Document.prototype.$getAllSubdocs = function(options) {
  if (options?.useCache && this.$__.saveOptions?.__subdocs) {
    return this.$__.saveOptions.__subdocs;
  }

  DocumentArray || (DocumentArray = require('./types/documentArray'));
  Embedded = Embedded || require('./types/arraySubdocument');

  const subDocs = [];
  function getSubdocs(doc) {
    const newSubdocs = [];

    for (const { model } of doc.$__schema.childSchemas) {
      // Avoid using `childSchemas.path` to avoid compatibility versions with pre-8.8 versions of Mongoose
      const val = doc.$__getValue(model.path);
      if (val == null) {
        continue;
      }
      if (isMongooseDocument(val)) {
        newSubdocs.push(val);
      }
      if (Array.isArray(val)) {
        for (const el of val) {
          if (isMongooseDocument(el)) {
            newSubdocs.push(el);
          }
        }
      }
      if (val instanceof Map) {
        for (const el of val.values()) {
          if (isMongooseDocument(el)) {
            newSubdocs.push(el);
          }
        }
      }
    }

    for (const subdoc of newSubdocs) {
      getSubdocs(subdoc);
    }
    subDocs.push(...newSubdocs);
  }

  getSubdocs(this);

  if (this.$__.saveOptions) {
    this.$__.saveOptions.__subdocs = subDocs;
  }

  return subDocs;
};

/*!
 * Runs queued functions
 */

function applyQueue(doc) {
  const q = doc.$__schema && doc.$__schema.callQueue;
  if (!q.length) {
    return;
  }

  for (const pair of q) {
    if (pair[0] !== 'pre' && pair[0] !== 'post' && pair[0] !== 'on') {
      doc[pair[0]].apply(doc, pair[1]);
    }
  }
}

/*!
 * ignore
 */

Document.prototype.$__handleReject = function handleReject(err) {
  // emit on the Model if listening
  if (this.$listeners('error').length) {
    this.$emit('error', err);
  } else if (this.constructor.listeners?.('error').length) {
    this.constructor.emit('error', err);
  }
};

/**
 * Internal common logic for toObject() and toJSON()
 *
 * @return {object}
 * @api private
 * @method $toObject
 * @memberOf Document
 * @instance
 */

Document.prototype.$toObject = function(options, json) {
  const defaultOptions = this.$__schema._defaultToObjectOptions(json);

  const hasOnlyPrimitiveValues = this.$__hasOnlyPrimitiveValues();

  // If options do not exist or is not an object, set it to empty object
  options = options != null && typeof options === 'object' ? { ...options } : {};
  options._calledWithOptions = options._calledWithOptions || { ...options };

  let _minimize;
  if (options._calledWithOptions.minimize != null) {
    _minimize = options.minimize;
  } else if (this.$__schemaTypeOptions?.minimize != null) {
    _minimize = this.$__schemaTypeOptions.minimize;
  } else if (defaultOptions?.minimize != null) {
    _minimize = defaultOptions.minimize;
  } else {
    _minimize = this.$__schema.options.minimize;
  }

  options.minimize = _minimize;
  if (!hasOnlyPrimitiveValues) {
    options._seen = options._seen || new Map();
  }

  const depopulate = options._calledWithOptions.depopulate
    ?? defaultOptions?.depopulate
    ?? options.depopulate
    ?? false;
  // _isNested will only be true if this is not the top level document, we
  // should never depopulate the top-level document
  if (depopulate && options._isNested && this.$__.wasPopulated) {
    return clone(this.$__.wasPopulated.value || this._doc._id, options);
  }

  // merge default options with input options.
  if (defaultOptions != null) {
    for (const key of Object.keys(defaultOptions)) {
      if (options[key] == null) {
        options[key] = defaultOptions[key];
      }
    }
  }
  options._isNested = true;
  options.json = json;

  const parentOptions = options._parentOptions;
  // Parent options should only bubble down for subdocuments, not populated docs
  options._parentOptions = this.$isSubdocument ? options : null;

  const schemaFieldsOnly = options._calledWithOptions.schemaFieldsOnly
    ?? options.schemaFieldsOnly
    ?? defaultOptions?.schemaFieldsOnly
    ?? false;

  let ret;
  if (hasOnlyPrimitiveValues && !options.flattenObjectIds && !options.flattenDecimals) {
    // Fast path: if we don't have any nested objects or arrays, we only need a
    // shallow clone. Skipped for `flattenObjectIds` and `flattenDecimals`, because
    // `$__hasOnlyPrimitiveValues()` counts ObjectIds and Decimal128s as primitives
    // and only the full `clone()` path converts them.
    ret = this.$__toObjectShallow(schemaFieldsOnly);
  } else if (schemaFieldsOnly) {
    ret = {};
    for (const path of Object.keys(this.$__schema.paths)) {
      const value = this.$__getValue(path);
      if (value === undefined) {
        continue;
      }
      let pathToSet = path;
      let objToSet = ret;
      if (path.indexOf('.') !== -1) {
        const segments = path.split('.');
        pathToSet = segments[segments.length - 1];
        for (let i = 0; i < segments.length - 1; ++i) {
          objToSet[segments[i]] = objToSet[segments[i]] ?? {};
          objToSet = objToSet[segments[i]];
        }
      }
      if (value === null) {
        objToSet[pathToSet] = null;
        continue;
      }
      objToSet[pathToSet] = clone(value, options);
    }
  } else {
    ret = clone(this._doc, options) || {};
  }

  const getters = options._calledWithOptions.getters
    ?? options.getters
    ?? defaultOptions?.getters
    ?? false;

  if (getters) {
    applyGetters(this, ret);

    if (options.minimize) {
      ret = minimize(ret) || {};
    }
  }

  const virtuals = options._calledWithOptions.virtuals
    ?? defaultOptions?.virtuals
    ?? parentOptions?.virtuals
    ?? undefined;

  if (virtuals || (getters && virtuals !== false)) {
    applyVirtuals(this, ret, options, options);
  }

  if (options.versionKey === false && this.$__schema.options.versionKey) {
    delete ret[this.$__schema.options.versionKey];
  }

  const transform = options._calledWithOptions.transform ?? true;
  let transformFunction = undefined;
  if (transform === true) {
    transformFunction = defaultOptions?.transform;
  } else if (typeof transform === 'function') {
    transformFunction = transform;
  }

  // In the case where a subdocument has its own transform function, we need to
  // check and see if the parent has a transform (options.transform) and if the
  // child schema has a transform (this.schema.options.toObject) In this case,
  // we need to adjust options.transform to be the child schema's transform and
  // not the parent schema's
  if (transform) {
    applySchemaTypeTransforms(this, ret);
  }

  if (options.useProjection) {
    omitDeselectedFields(this, ret);
  }

  if (typeof transformFunction === 'function') {
    const xformed = transformFunction(this, ret, options);
    if (typeof xformed !== 'undefined') {
      ret = xformed;
    }
  }

  return ret;
};

/*!
 * Internal shallow clone alternative to `$toObject()`: much faster, no options processing
 */

Document.prototype.$__toObjectShallow = function $__toObjectShallow(schemaFieldsOnly) {
  const ret = {};
  if (this._doc != null) {
    const keys = schemaFieldsOnly ? Object.keys(this.$__schema.paths) : Object.keys(this._doc);
    for (const key of keys) {
      // Safe to do this even in the schemaFieldsOnly case because we assume there's no nested paths
      const value = this._doc[key];
      if (value instanceof Date) {
        ret[key] = new Date(value);
      } else if (value !== undefined) {
        ret[key] = value;
      }
    }
  }

  return ret;
};

/**
 * Converts this document into a plain-old JavaScript object ([POJO](https://masteringjs.io/tutorials/fundamentals/pojo)).
 *
 * Buffers are converted to instances of [mongodb.Binary](https://mongodb.github.io/node-mongodb-native/7.0/classes/BSON.Binary.html) for proper storage.
 *
 * #### Getters/Virtuals
 *
 * Example of only applying path getters
 *
 *     doc.toObject({ getters: true, virtuals: false })
 *
 * Example of only applying virtual getters
 *
 *     doc.toObject({ virtuals: true })
 *
 * Example of applying both path and virtual getters
 *
 *     doc.toObject({ getters: true })
 *
 * To apply these options to every document of your schema by default, set your [schemas](https://mongoosejs.com/docs/api/schema.html#Schema()) `toObject` option to the same argument.
 *
 *     schema.set('toObject', { virtuals: true })
 *
 * #### Transform:
 *
 * We may need to perform a transformation of the resulting object based on some criteria, say to remove some sensitive information or return a custom object. In this case we set the optional `transform` function.
 *
 * Transform functions receive three arguments
 *
 *     function (doc, ret, options) {}
 *
 * - `doc` The mongoose document which is being converted
 * - `ret` The plain object representation which has been converted
 * - `options` The options in use (either schema options or the options passed inline)
 *
 * #### Example:
 *
 *     // specify the transform schema option
 *     if (!schema.options.toObject) schema.options.toObject = {};
 *     schema.options.toObject.transform = function (doc, ret, options) {
 *       // remove the _id of every document before returning the result
 *       delete ret._id;
 *       return ret;
 *     }
 *
 *     // without the transformation in the schema
 *     doc.toObject(); // { _id: 'anId', name: 'Wreck-it Ralph' }
 *
 *     // with the transformation
 *     doc.toObject(); // { name: 'Wreck-it Ralph' }
 *
 * With transformations we can do a lot more than remove properties. We can even return completely new customized objects:
 *
 *     if (!schema.options.toObject) schema.options.toObject = {};
 *     schema.options.toObject.transform = function (doc, ret, options) {
 *       return { movie: ret.name }
 *     }
 *
 *     // without the transformation in the schema
 *     doc.toObject(); // { _id: 'anId', name: 'Wreck-it Ralph' }
 *
 *     // with the transformation
 *     doc.toObject(); // { movie: 'Wreck-it Ralph' }
 *
 * _Note: if a transform function returns `undefined`, the return value will be ignored._
 *
 * Transformations may also be applied inline, overriding any transform set in the schema options.
 * Any transform function specified in `toObject` options also propagates to any subdocuments.
 *
 *     function deleteId(doc, ret, options) {
 *       delete ret._id;
 *       return ret;
 *     }
 *
 *     const schema = mongoose.Schema({ name: String, docArr: [{ name: String }] });
 *     const TestModel = mongoose.model('Test', schema);
 *
 *     const doc = new TestModel({ name: 'test', docArr: [{ name: 'test' }] });
 *
 *     // pass the transform as an inline option. Deletes `_id` property
 *     // from both the top-level document and the subdocument.
 *     const obj = doc.toObject({ transform: deleteId });
 *     obj._id; // undefined
 *     obj.docArr[0]._id; // undefined
 *
 * If you want to skip transformations, use `transform: false`:
 *
 *     schema.options.toObject = {
 *       hide: '_id',
 *       transform: function(doc, ret, options) {
 *         if (options.hide) {
 *           options.hide.split(' ').forEach(function(prop) {
 *             delete ret[prop];
 *           });
 *         }
 *         return ret;
 *       }
 *     };
 *
 *     const doc = new Doc({ _id: 'anId', secret: 47, name: 'Wreck-it Ralph' });
 *     doc.toObject();                                        // { secret: 47, name: 'Wreck-it Ralph' }
 *     doc.toObject({ hide: 'secret _id', transform: false });// { _id: 'anId', secret: 47, name: 'Wreck-it Ralph' }
 *     doc.toObject({ hide: 'secret _id', transform: true }); // { name: 'Wreck-it Ralph' }
 *
 * If you pass a transform in `toObject()` options, Mongoose will apply the transform
 * to [subdocuments](https://mongoosejs.com/docs/subdocs.html) in addition to the top-level document.
 * Similarly, `transform: false` skips transforms for all subdocuments.
 * Note that this behavior is different for transforms defined in the schema:
 * if you define a transform in `schema.options.toObject.transform`, that transform
 * will **not** apply to subdocuments.
 *
 *     const memberSchema = new Schema({ name: String, email: String });
 *     const groupSchema = new Schema({ members: [memberSchema], name: String, email });
 *     const Group = mongoose.model('Group', groupSchema);
 *
 *     const doc = new Group({
 *       name: 'Engineering',
 *       email: 'dev@mongoosejs.io',
 *       members: [{ name: 'Val', email: 'val@mongoosejs.io' }]
 *     });
 *
 *     // Removes `email` from both top-level document **and** array elements
 *     // { name: 'Engineering', members: [{ name: 'Val' }] }
 *     doc.toObject({ transform: (doc, ret) => { delete ret.email; return ret; } });
 *
 * Transforms, like all of these options, are also available for `toJSON`. See [this guide to `JSON.stringify()`](https://thecodebarbarian.com/the-80-20-guide-to-json-stringify-in-javascript.html) to learn why `toJSON()` and `toObject()` are separate functions.
 *
 * See [schema options](https://mongoosejs.com/docs/guide.html#toObject) for some more details.
 *
 * _During save, no custom options are applied to the document before being sent to the database._
 *
 * @param {object} [options]
 * @param {boolean} [options.getters=false] if true, apply all getters, including virtuals
 * @param {boolean|object} [options.virtuals=false] if true, apply virtuals, including aliases. Use `{ getters: true, virtuals: false }` to just apply getters, not virtuals. An object of the form `{ pathsToSkip: ['someVirtual'] }` may also be used to omit specific virtuals.
 * @param {boolean} [options.aliases=true] if `options.virtuals = true`, you can set `options.aliases = false` to skip applying aliases. This option is a no-op if `options.virtuals = false`.
 * @param {boolean} [options.minimize=true] if true, omit any empty objects from the output
 * @param {Function|null} [options.transform=null] if set, mongoose will call this function to allow you to transform the returned object
 * @param {boolean} [options.depopulate=false] if true, replace any conventionally populated paths with the original id in the output. Has no affect on virtual populated paths.
 * @param {boolean} [options.versionKey=true] if false, exclude the version key (`__v` by default) from the output
 * @param {boolean} [options.flattenMaps=false] if true, convert Maps to POJOs. Useful if you want to `JSON.stringify()` the result of `toObject()`.
 * @param {boolean} [options.flattenObjectIds=false] if true, convert any ObjectIds in the result to 24 character hex strings.
 * @param {boolean} [options.flattenUUIDs=false] if true, convert any UUIDs in the result to 36-character UUID strings in 8-4-4-4-12 format.
 * @param {boolean} [options.useProjection=false] - If true, omits fields that are excluded in this document's projection. Unless you specified a projection, this will omit any field that has `select: false` in the schema.
 * @param {boolean} [options.schemaFieldsOnly=false] - If true, the resulting object will only have fields that are defined in the document's schema. By default, `toObject()` returns all fields in the underlying document from MongoDB, including ones that are not listed in the schema.
 * @return {object} document as a plain old JavaScript object (POJO). This object may contain ObjectIds, Maps, Dates, mongodb.Binary, Buffers, and other non-POJO values.
 * @see mongodb.Binary https://mongodb.github.io/node-mongodb-native/7.0/classes/BSON.Binary.html
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.toObject = function(options) {
  return this.$toObject(options);
};

/*!
 * Applies virtuals properties to `json`.
 */

function applyVirtuals(self, json, options, toObjectOptions) {
  const schema = self.$__schema;
  const virtuals = schema.virtuals;
  const paths = Object.keys(virtuals);
  let i = paths.length;
  const numPaths = i;
  let path;
  let assignPath;
  let cur = self._doc;
  let v;
  const aliases = typeof toObjectOptions?.aliases === 'boolean'
    ? toObjectOptions.aliases
    : true;

  options = options || {};
  let virtualsToApply = null;
  if (Array.isArray(options.virtuals)) {
    virtualsToApply = new Set(options.virtuals);
  } else if (options.virtuals?.pathsToSkip) {
    virtualsToApply = new Set(paths);
    for (let i = 0; i < options.virtuals.pathsToSkip.length; i++) {
      if (virtualsToApply.has(options.virtuals.pathsToSkip[i])) {
        virtualsToApply.delete(options.virtuals.pathsToSkip[i]);
      }
    }
  }

  if (!cur) {
    return json;
  }

  for (i = 0; i < numPaths; ++i) {
    path = paths[i];

    if (virtualsToApply != null && !virtualsToApply.has(path)) {
      continue;
    }

    // Allow skipping aliases with `toObject({ virtuals: true, aliases: false })`
    if (!aliases && Object.hasOwn(schema.aliases, path)) {
      continue;
    }

    // We may be applying virtuals to a nested object, for example if calling
    // `doc.nestedProp.toJSON()`. If so, the path we assign to, `assignPath`,
    // will be a trailing substring of the `path`.
    assignPath = path;
    if (options.path != null) {
      if (!path.startsWith(options.path + '.')) {
        continue;
      }
      assignPath = path.substring(options.path.length + 1);
    }
    if (assignPath.indexOf('.') === -1 && assignPath === path) {
      v = virtuals[path].applyGetters(void 0, self);
      if (v === void 0) {
        continue;
      }
      v = clone(v, options);
      json[assignPath] = v;
      continue;
    }
    const parts = assignPath.split('.');
    v = clone(self.get(path), options);
    if (v === void 0) {
      continue;
    }
    const plen = parts.length;
    cur = json;
    for (let j = 0; j < plen - 1; ++j) {
      cur[parts[j]] = cur[parts[j]] || {};
      cur = cur[parts[j]];
    }
    cur[parts[plen - 1]] = v;
  }

  return json;
}


/**
 * Applies virtuals properties to `json`.
 *
 * @param {Document} self
 * @param {object} json
 * @return {object} `json`
 * @api private
 */

function applyGetters(self, json) {
  const schema = self.$__schema;
  const paths = Object.keys(schema.paths);
  let i = paths.length;
  let path;
  let cur = self._doc;
  let v;

  if (!cur) {
    return json;
  }

  while (i--) {
    path = paths[i];

    const schemaType = schema.paths[path];
    // Skip if no getters, including `$__isSelected()` because that can be expensive
    if (!schemaType.getters?.length && !schemaType.embeddedSchemaType?.getters?.length) {
      continue;
    }

    if (!self.$__isSelected(path)) {
      continue;
    }

    if (path.indexOf('.') === -1) {
      json[path] = schemaType.applyGetters(
        json[path],
        self
      );
      if (Array.isArray(json[path]) && schemaType.embeddedSchemaType) {
        for (let i = 0; i < json[path].length; ++i) {
          json[path][i] = schemaType.embeddedSchemaType.applyGetters(
            json[path][i],
            self
          );
        }
      }
      continue;
    }

    const parts = path.split('.');

    const plen = parts.length;
    const last = plen - 1;
    let branch = json;
    let part;
    cur = self._doc;

    for (let ii = 0; ii < plen; ++ii) {
      part = parts[ii];
      v = cur[part];
      // If we've reached a non-object part of the branch, continuing would
      // cause "Cannot create property 'foo' on string 'bar'" error.
      // Necessary for mongoose-intl plugin re: gh-14446
      if (branch != null && typeof branch !== 'object') {
        break;
      } else if (ii === last && part === '$*') {
        // `$*` is the schema path for map values, not a real key. Apply getters
        // to each map value instead. If `flattenMaps` converted the map to a POJO,
        // `MongooseMap#toObject()` already applied value getters, but not array
        // element getters.
        const isMap = branch instanceof Map;
        for (const [key, value] of isMap ? branch : Object.entries(branch)) {
          let ret = isMap ? schemaType.applyGetters(value, self) : value;
          if (Array.isArray(ret) && schemaType.embeddedSchemaType) {
            // `new Map(this)` shares the document's MongooseArrays, whose proxy applies
            // element getters on read. Copy the raw values so getters run once.
            const raw = utils.isMongooseArray(ret) ? ret.__array : ret;
            ret = Array.from(raw, el => schemaType.embeddedSchemaType.applyGetters(el, self));
          }
          if (isMap) {
            branch.set(key, ret);
          } else {
            branch[key] = ret;
          }
        }
      } else if (ii === last) {
        branch[part] = schemaType.applyGetters(
          branch[part],
          self
        );
        if (Array.isArray(branch[part]) && schemaType.embeddedSchemaType) {
          for (let i = 0; i < branch[part].length; ++i) {
            branch[part][i] = schemaType.embeddedSchemaType.applyGetters(
              branch[part][i],
              self
            );
          }
        }
      } else if (v == null) {
        if (part in cur) {
          branch[part] = v;
        }
        break;
      } else {
        branch = branch[part] || (branch[part] = {});
      }
      cur = v;
    }
  }

  return json;
}

/**
 * Applies schema type transforms to `json`.
 *
 * @param {Document} self
 * @param {object} json
 * @return {object} `json`
 * @api private
 */

function applySchemaTypeTransforms(self, json) {
  const schema = self.$__schema;
  const paths = schema.pathsWithTransforms();
  const cur = self._doc;

  if (!cur || !paths) {
    return json;
  }

  for (const path of paths) {
    const schematype = schema.paths[path];
    const topLevelTransformFunction = schematype.options.transform ?? schematype.constructor?.defaultOptions?.transform;
    const embeddedSchemaTypeTransformFunction = schematype.embeddedSchemaType?.options?.transform
      ?? schematype.embeddedSchemaType?.constructor?.defaultOptions?.transform;
    if (typeof topLevelTransformFunction === 'function') {
      const val = self.$get(path);
      if (val === undefined) {
        continue;
      }
      const transformedValue = topLevelTransformFunction.call(self, val);
      throwErrorIfPromise(path, transformedValue);
      utils.setValue(path, transformedValue, json);
    } else if (typeof embeddedSchemaTypeTransformFunction === 'function') {
      const val = self.$get(path);
      if (val === undefined) {
        continue;
      }
      const vals = [].concat(val);
      for (let i = 0; i < vals.length; ++i) {
        const transformedValue = embeddedSchemaTypeTransformFunction.call(self, vals[i]);
        vals[i] = transformedValue;
        throwErrorIfPromise(path, transformedValue);
      }

      json[path] = vals;
    }
  }

  return json;
}

function throwErrorIfPromise(path, transformedValue) {
  if (isPromise(transformedValue)) {
    throw new Error('`transform` function must be synchronous, but the transform on path `' + path + '` returned a promise.');
  }
}

/*!
 * ignore
 */

function omitDeselectedFields(self, json) {
  const schema = self.$__schema;
  const paths = Object.keys(schema.paths || {});
  const cur = self._doc;

  if (!cur) {
    return json;
  }

  let selected = self.$__.selected;
  if (selected === void 0) {
    selected = {};
    queryhelpers.applyPaths(selected, schema);
  }
  if (selected == null || utils.hasOwnKeys(selected) === false) {
    return json;
  }

  for (const path of paths) {
    if (selected[path] != null && !selected[path]) {
      delete json[path];
    }
  }

  return json;
}

/**
 * The return value of this method is used in calls to [`JSON.stringify(doc)`](https://thecodebarbarian.com/the-80-20-guide-to-json-stringify-in-javascript#the-tojson-function).
 *
 * This method accepts the same options as [Document#toObject](https://mongoosejs.com/docs/api/document.html#Document.prototype.toObject()). To apply the options to every document of your schema by default, set your [schemas](https://mongoosejs.com/docs/api/schema.html#Schema()) `toJSON` option to the same argument.
 *
 *     schema.set('toJSON', { virtuals: true });
 *
 * There is one difference between `toJSON()` and `toObject()` options.
 * When you call `toJSON()`, the [`flattenMaps` option](https://mongoosejs.com/docs/api/document.html#Document.prototype.toObject()) defaults to `true`, because `JSON.stringify()` doesn't convert maps to objects by default.
 * When you call `toObject()`, the `flattenMaps` option is `false` by default.
 *
 * See [schema options](https://mongoosejs.com/docs/guide.html#toJSON) for more information on setting `toJSON` option defaults.
 *
 * @param {object} options
 * @param {boolean} [options.flattenMaps=true] if true, convert Maps to [POJOs](https://masteringjs.io/tutorials/fundamentals/pojo). Useful if you want to `JSON.stringify()` the result.
 * @param {boolean} [options.flattenObjectIds=false] if true, convert any ObjectIds in the result to 24 character hex strings.
 * @param {boolean} [options.flattenUUIDs=false] if true, convert any UUIDs in the result to 36-character UUID strings in 8-4-4-4-12 format.
 * @param {boolean} [options.schemaFieldsOnly=false] - If true, the resulting object will only have fields that are defined in the document's schema. By default, `toJSON()` returns all fields in the underlying document from MongoDB, including ones that are not listed in the schema.
 * @return {object}
 * @see Document#toObject https://mongoosejs.com/docs/api/document.html#Document.prototype.toObject()
 * @see JSON.stringify() in JavaScript https://thecodebarbarian.com/the-80-20-guide-to-json-stringify-in-javascript.html
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.toJSON = function(options) {
  return this.$toObject(options, true);
};

/*!
 * ignore
 */

Document.prototype.ownerDocument = function() {
  return this;
};


/**
 * If this document is a subdocument or populated document, returns the document's
 * parent. Returns the original document if there is no parent.
 *
 * @return {Document}
 * @api public
 * @method parent
 * @memberOf Document
 * @instance
 */

Document.prototype.parent = function() {
  if (this.$isSubdocument || this.$__.wasPopulated) {
    return this.$__.parent;
  }
  return this;
};

/**
 * Alias for [`parent()`](https://mongoosejs.com/docs/api/document.html#Document.prototype.parent()). If this document is a subdocument or populated
 * document, returns the document's parent. Returns `undefined` otherwise.
 *
 * @return {Document}
 * @api public
 * @method $parent
 * @memberOf Document
 * @instance
 */

Document.prototype.$parent = Document.prototype.parent;

/**
 * Set the parent of this document.
 *
 * @param {Document} parent
 * @api private
 * @method $__setParent
 * @memberOf Document
 * @instance
 */

Document.prototype.$__setParent = function $__setParent(parent) {
  this.$__.parent = parent;
  this.$__parent = parent;
};

/**
 * Helper for console.log
 *
 * @return {string}
 * @api public
 * @method inspect
 * @memberOf Document
 * @instance
 */

Document.prototype.inspect = function(options) {
  let opts;
  if (options != null && typeof options === 'object') {
    opts = options;
    opts.minimize = false;
  }

  const ret = arguments.length > 0 ? this.toObject(opts) : this.toObject();

  if (ret == null) {
    // If `toObject()` returns null, `this` is still an object, so if `inspect()`
    // prints out null this can cause some serious confusion. See gh-7942.
    return 'MongooseDocument { ' + ret + ' }';
  }

  return ret;
};

if (inspect.custom) {
  // Avoid Node deprecation warning DEP0079
  Document.prototype[inspect.custom] = Document.prototype.inspect;
}

/**
 * Helper for console.log
 *
 * @return {string}
 * @api public
 * @method toString
 * @memberOf Document
 * @instance
 */

Document.prototype.toString = function() {
  const ret = this.inspect();
  if (typeof ret === 'string') {
    return ret;
  }
  return inspect(ret);
};

/**
 * Returns true if this document is equal to another document.
 *
 * Documents are considered equal when they have matching `_id`s, unless neither
 * document has an `_id`, in which case this function falls back to using
 * `deepEqual()`.
 *
 * @param {Document} [doc] a document to compare. If falsy, will always return "false".
 * @return {boolean}
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.equals = function(doc) {
  if (!doc) {
    return false;
  }

  const tid = this.$__getValue('_id');
  const docid = isMongooseDocument(doc) ? doc.$__getValue('_id') : doc;
  if (!tid && !docid) {
    return deepEqual(this, doc);
  }
  return tid && tid.equals
    ? tid.equals(docid)
    : tid === docid;
};

/**
 * Populates paths on an existing document.
 *
 * #### Example:
 *
 *     // Given a document, `populate()` lets you pull in referenced docs
 *     await doc.populate([
 *       'stories',
 *       { path: 'fans', sort: { name: -1 } }
 *     ]);
 *     doc.populated('stories'); // Array of ObjectIds
 *     doc.stories[0].title; // 'Casino Royale'
 *     doc.populated('fans'); // Array of ObjectIds
 *
 *     // If the referenced doc has been deleted, `populate()` will
 *     // remove that entry from the array.
 *     await Story.delete({ title: 'Casino Royale' });
 *     await doc.populate('stories'); // Empty array
 *
 *     // You can also pass additional query options to `populate()`,
 *     // like projections:
 *     await doc.populate('fans', '-email');
 *     doc.fans[0].email // undefined because of 2nd param `select`
 *
 * @param {string|object|Array} path either the path to populate or an object specifying all parameters, or either an array of those
 * @param {object|string} [select] Field selection for the population query
 * @param {Model} [model] The model you wish to use for population. If not specified, populate will look up the model by the name in the Schema's `ref` field.
 * @param {object} [match] Conditions for the population query
 * @param {object} [options] Options for the population query (sort, etc)
 * @param {string} [options.path=null] The path to populate.
 * @param {string|PopulateOptions} [options.populate=null] Recursively populate paths in the populated documents. See [deep populate docs](https://mongoosejs.com/docs/populate.html#deep-populate).
 * @param {boolean} [options.retainNullValues=false] by default, Mongoose removes null and undefined values from populated arrays. Use this option to make `populate()` retain `null` and `undefined` array entries.
 * @param {boolean} [options.getters=false] if true, Mongoose will call any getters defined on the `localField`. By default, Mongoose gets the raw value of `localField`. For example, you would need to set this option to `true` if you wanted to [add a `lowercase` getter to your `localField`](https://mongoosejs.com/docs/schematypes.html#schematype-options).
 * @param {boolean} [options.clone=false] When you do `BlogPost.find().populate('author')`, blog posts with the same author will share 1 copy of an `author` doc. Enable this option to make Mongoose clone populated docs before assigning them.
 * @param {object|Function} [options.match=null] Add an additional filter to the populate query. Can be a filter object containing [MongoDB query syntax](https://www.mongodb.com/docs/manual/tutorial/query-documents/), or a function that returns a filter object.
 * @param {boolean} [options.skipInvalidIds=false] By default, Mongoose throws a cast error if `localField` and `foreignField` schemas don't line up. If you enable this option, Mongoose will instead filter out any `localField` properties that cannot be casted to `foreignField`'s schema type.
 * @param {number} [options.perDocumentLimit=null] For legacy reasons, `limit` with `populate()` may give incorrect results when populating multiple parent documents because it executes a single query for all parents. If you set `perDocumentLimit`, Mongoose will execute a separate query per parent document to ensure correct per-document `limit`.
 * @param {boolean} [options.strictPopulate=true] Set to false to allow populating paths that aren't defined in the given model's schema.
 * @param {Function} [options.transform=null] Function that Mongoose will call on every populated document that allows you to transform the populated document.
 * @param {object} [options.options=null] Additional options like `limit` and `lean`.
 * @param {boolean} [options.forceRepopulate=true] Set to `false` to prevent Mongoose from repopulating paths that are already populated
 * @param {boolean} [options.ordered=false] Set to `true` to execute any populate queries one at a time, as opposed to in parallel. We recommend setting this option to `true` if using transactions, especially if also populating multiple paths or paths with multiple models. MongoDB server does **not** support multiple operations in parallel on a single transaction.
 * @param {Function} [callback] Callback
 * @see population https://mongoosejs.com/docs/populate.html
 * @see Query#select https://mongoosejs.com/docs/api/query.html#Query.prototype.select()
 * @see Model.populate https://mongoosejs.com/docs/api/model.html#Model.populate()
 * @memberOf Document
 * @instance
 * @return {Promise|null} Returns a Promise if no `callback` is given.
 * @api public
 */

Document.prototype.populate = async function populate() {
  const pop = {};
  const args = [...arguments];
  if (typeof args[args.length - 1] === 'function') {
    throw new MongooseError('Document.prototype.populate() no longer accepts a callback');
  }

  if (args.length !== 0) {
    // use hash to remove duplicate paths
    const res = utils.populate.apply(null, args);
    for (const populateOptions of res) {
      pop[populateOptions.path] = populateOptions;
    }
  }

  const paths = utils.object.vals(pop);

  let topLevelModel = this.constructor;
  if (this.$__isNested) {
    topLevelModel = this.$__[scopeSymbol].constructor;
    const nestedPath = this.$__.nestedPath;
    paths.forEach(function(populateOptions) {
      populateOptions.path = nestedPath + '.' + populateOptions.path;
    });
  }

  // Use `$session()` by default if the document has an associated session
  // See gh-6754
  if (this.$session() != null) {
    const session = this.$session();
    paths.forEach(path => {
      if (path.options == null) {
        path.options = { session: session };
        return;
      }
      if (!('session' in path.options)) {
        path.options.session = session;
      }
    });
  }

  paths.forEach(p => {
    p._localModel = topLevelModel;
  });

  return topLevelModel.populate(this, paths);
};

/**
 * Gets all populated documents associated with this document.
 *
 * @api public
 * @return {Document[]} array of populated documents. Empty array if there are no populated documents associated with this document.
 * @memberOf Document
 * @method $getPopulatedDocs
 * @instance
 */

Document.prototype.$getPopulatedDocs = function $getPopulatedDocs() {
  let keys = [];
  if (this.$__.populated != null) {
    keys = keys.concat(Object.keys(this.$__.populated));
  }
  let result = [];
  for (const key of keys) {
    const value = this.$get(key);
    if (Array.isArray(value)) {
      result = result.concat(value);
    } else if (value instanceof Document) {
      result.push(value);
    }
  }
  return result;
};

/**
 * Gets _id(s) used during population of the given `path`.
 *
 * #### Example:
 *
 *     const doc = await Model.findOne().populate('author');
 *
 *     console.log(doc.author.name); // Dr.Seuss
 *     console.log(doc.populated('author')); // '5144cf8050f071d979c118a7'
 *
 * If the path was not populated, returns `undefined`.
 *
 * @param {string} path
 * @param {any} [val]
 * @param {object} [options]
 * @return {Array|ObjectId|number|Buffer|string|undefined}
 * @memberOf Document
 * @instance
 * @api public
 */

Document.prototype.populated = function(path, val, options) {
  // val and options are internal
  if (val == null || val === true) {
    if (!this.$__.populated) {
      return undefined;
    }
    if (typeof path !== 'string') {
      return undefined;
    }

    // Map paths can be populated with either `path.$*` or just `path`
    const _path = path.endsWith('.$*') ? path.replace(/\.\$\*$/, '') : path;

    const v = this.$__.populated[_path];
    if (v) {
      return val === true ? v : v.value;
    }
    return undefined;
  }

  this.$__.populated || (this.$__.populated = {});
  this.$__.populated[path] = { value: val, options: options };

  // If this was a nested populate, make sure each populated doc knows
  // about its populated children (gh-7685)
  const pieces = path.split('.');
  for (let i = 0; i < pieces.length - 1; ++i) {
    const subpath = pieces.slice(0, i + 1).join('.');
    const subdoc = this.$get(subpath);
    if (isMongooseDocument(subdoc) && this.$populated(subpath)) {
      const rest = pieces.slice(i + 1).join('.');
      subdoc.$populated(rest, val, options);
      // No need to continue because the above recursion should take care of
      // marking the rest of the docs as populated
      break;
    }
  }

  return val;
};

/**
 * Alias of [`.populated`](https://mongoosejs.com/docs/api/document.html#Document.prototype.populated()).
 *
 * @method $populated
 * @memberOf Document
 * @api public
 */

Document.prototype.$populated = Document.prototype.populated;

/**
 * Throws an error if a given path is not populated
 *
 * #### Example:
 *
 *     const doc = await Model.findOne().populate('author');
 *
 *     doc.$assertPopulated('author'); // does not throw
 *     doc.$assertPopulated('other path'); // throws an error
 *
 *     // Manually populate and assert in one call. The following does
 *     // `doc.$set({ likes })` before asserting.
 *     doc.$assertPopulated('likes', { likes });
 *
 *
 * @param {string|string[]} path path or array of paths to check. `$assertPopulated` throws if any of the given paths is not populated.
 * @param {object} [values] optional values to `$set()`. Convenient if you want to manually populate a path and assert that the path was populated in 1 call.
 * @return {Document} this
 * @memberOf Document
 * @method $assertPopulated
 * @instance
 * @api public
 */

Document.prototype.$assertPopulated = function $assertPopulated(path, values) {
  if (Array.isArray(path)) {
    path.forEach(p => this.$assertPopulated(p, values));
    return this;
  }

  if (arguments.length > 1) {
    this.$set(values);
  }

  if (!this.$populated(path)) {
    throw new MongooseError(`Expected path "${path}" to be populated`);
  }

  return this;
};

/**
 * Takes a populated field and returns it to its unpopulated state.
 *
 * #### Example:
 *
 *     Model.findOne().populate('author').exec(function (err, doc) {
 *       console.log(doc.author.name); // Dr.Seuss
 *       console.log(doc.depopulate('author'));
 *       console.log(doc.author); // '5144cf8050f071d979c118a7'
 *     })
 *
 * If the path was not provided, then all populated fields are returned to their unpopulated state.
 *
 * @param {string|string[]} [path] Specific Path to depopulate. If unset, will depopulate all paths on the Document. Or multiple space-delimited paths.
 * @return {Document} this
 * @see Document.populate https://mongoosejs.com/docs/api/document.html#Document.prototype.populate()
 * @api public
 * @memberOf Document
 * @instance
 */

Document.prototype.depopulate = function(path) {
  if (typeof path === 'string') {
    path = path.indexOf(' ') === -1 ? [path] : path.split(' ');
  }

  let populatedIds;
  const virtualKeys = this.$$populatedVirtuals ? Object.keys(this.$$populatedVirtuals) : [];
  const populated = this.$__?.populated || {};

  if (arguments.length === 0) {
    // Depopulate all
    for (const virtualKey of virtualKeys) {
      delete this.$$populatedVirtuals[virtualKey];
      delete this._doc[virtualKey];
      delete populated[virtualKey];
    }

    const keys = Object.keys(populated);

    for (const key of keys) {
      populatedIds = this.$populated(key);
      if (!populatedIds) {
        continue;
      }
      delete populated[key];
      if (Array.isArray(populatedIds)) {
        const arr = utils.getValue(key, this._doc);
        if (arr.isMongooseArray) {
          const rawArray = arr.__array;
          for (let i = 0; i < rawArray.length; ++i) {
            const subdoc = rawArray[i];
            if (subdoc == null) {
              continue;
            }
            rawArray[i] = subdoc instanceof Document ? subdoc._doc._id : subdoc._id;
          }
        } else {
          utils.setValue(key, populatedIds, this._doc);
        }
      } else {
        utils.setValue(key, populatedIds, this._doc);
      }
    }
    return this;
  }

  for (const singlePath of path) {
    populatedIds = this.$populated(singlePath);
    delete populated[singlePath];

    if (virtualKeys.indexOf(singlePath) !== -1) {
      delete this.$$populatedVirtuals[singlePath];
      delete this._doc[singlePath];
    } else if (populatedIds) {
      if (Array.isArray(populatedIds)) {
        const arr = utils.getValue(singlePath, this._doc);
        if (arr.isMongooseArray) {
          const rawArray = arr.__array;
          for (let i = 0; i < rawArray.length; ++i) {
            const subdoc = rawArray[i];
            if (subdoc == null) {
              continue;
            }
            rawArray[i] = subdoc instanceof Document ? subdoc._doc._id : subdoc._id;
          }
        } else {
          utils.setValue(singlePath, populatedIds, this._doc);
        }
      } else {
        utils.setValue(singlePath, populatedIds, this._doc);
      }
    }
  }
  return this;
};


/**
 * Returns the full path to this document.
 *
 * @param {string} [path]
 * @return {string}
 * @api private
 * @method $__fullPath
 * @memberOf Document
 * @instance
 */

Document.prototype.$__fullPath = function(path) {
  // overridden in SubDocuments
  return path || '';
};

/**
 * Returns the changes that happened to the document
 * in the format that will be sent to MongoDB.
 *
 * #### Example:
 *
 *     const userSchema = new Schema({
 *       name: String,
 *       age: Number,
 *       country: String
 *     });
 *     const User = mongoose.model('User', userSchema);
 *     const user = await User.create({
 *       name: 'Hafez',
 *       age: 25,
 *       country: 'Egypt'
 *     });
 *
 *     // returns an empty object, no changes happened yet
 *     user.$getChanges(); // { }
 *
 *     user.country = undefined;
 *     user.age = 26;
 *
 *     user.$getChanges(); // { $set: { age: 26 }, { $unset: { country: 1 } } }
 *
 *     await user.save();
 *
 *     user.$getChanges(); // { }
 *
 * Modifying the object that `$getChanges()` returns does not affect the document's
 * change tracking state. Even if you `delete user.$getChanges().$set`, Mongoose
 * will still send a `$set` to the server.
 *
 * @return {object}
 * @api public
 * @method $getChanges
 * @memberOf Document
 * @instance
 */

Document.prototype.$getChanges = function() {
  const delta = this.$__delta();
  const changes = delta ? delta[1] : {};
  return changes;
};

/**
 * **Deprecated.** Use `$getChanges()` instead.
 *
 * Returns the changes that happened to the document
 * in the format that will be sent to MongoDB.
 *
 * @return {Object}
 * @deprecated Use `$getChanges()` instead. `getChanges` does not use the `$` prefix convention and may conflict with user-defined schema methods/properties.
 * @api public
 * @method getChanges
 * @memberOf Document
 * @instance
 */

Document.prototype.getChanges = function() {
  utils.warn('`getChanges()` is deprecated, use `$getChanges()` instead.');
  return this.$getChanges();
};

/**
 * Produces a special query document of the modified properties used in updates.
 *
 * @param {string[]|null} [pathsToSave] paths to include in delta generation
 * @param {Set<string>|null} [pathsToSaveSet] pre-built Set of pathsToSave for O(1) exact lookup
 * @api private
 * @method $__delta
 * @memberOf Document
 * @instance
 */

Document.prototype.$__delta = function $__delta(pathsToSave, pathsToSaveSet) {
  const allDirty = this.$__dirty();
  let dirty = allDirty;
  let unsavedDirty = null;
  if (pathsToSave != null) {
    dirty = [];
    unsavedDirty = [];
    for (const data of allDirty) {
      if (isInPathsToSave(data.path, pathsToSaveSet, pathsToSave)) {
        dirty.push(data);
      } else {
        unsavedDirty.push(data);
      }
    }
  }
  const optimisticConcurrency = this.$__schema.options.optimisticConcurrency;
  if (optimisticConcurrency) {
    if (Array.isArray(optimisticConcurrency)) {
      if (!this.$__schema.options._optimisticConcurrencyTrie) {
        this.$__schema.options._optimisticConcurrencyTrie = new PathTrie(optimisticConcurrency);
      }
      const optimisticConcurrencyTrie = this.$__schema.options._optimisticConcurrencyTrie;
      const modPaths = this.directModifiedPaths();
      const hasRelevantModPaths = pathsToSave == null ?
        modPaths.find(path => optimisticConcurrencyTrie.overlapsPath(path.indexOf('.') === -1 ? path : path.split('.'))) :
        modPaths.find(path => optimisticConcurrencyTrie.overlapsPath(path.indexOf('.') === -1 ? path : path.split('.')) && isInPathsToSave(path, pathsToSaveSet, pathsToSave));
      if (hasRelevantModPaths) {
        this.$__.version = dirty.length ? VERSION_ALL : VERSION_WHERE;
      }
    } else if (Array.isArray(optimisticConcurrency?.exclude)) {
      if (!this.$__schema.options._optimisticConcurrencyExcludeTrie) {
        this.$__schema.options._optimisticConcurrencyExcludeTrie = new PathTrie(optimisticConcurrency.exclude);
      }
      const optimisticConcurrencyExcludeTrie = this.$__schema.options._optimisticConcurrencyExcludeTrie;
      const modPaths = this.directModifiedPaths();
      const hasRelevantModPaths = pathsToSave == null ?
        modPaths.find(path => !optimisticConcurrencyExcludeTrie.matchesPathOrAncestor(path.indexOf('.') === -1 ? path : path.split('.'))) :
        modPaths.find(path => !optimisticConcurrencyExcludeTrie.matchesPathOrAncestor(path.indexOf('.') === -1 ? path : path.split('.')) && isInPathsToSave(path, pathsToSaveSet, pathsToSave));
      if (hasRelevantModPaths) {
        this.$__.version = dirty.length ? VERSION_ALL : VERSION_WHERE;
      }
    } else {
      this.$__.version = dirty.length ? VERSION_ALL : VERSION_WHERE;
    }
  }

  if (!dirty.length && VERSION_ALL !== this.$__.version) {
    return;
  }
  const where = {};
  const delta = {};
  const len = dirty.length;
  const divergent = [];
  let d = 0;

  where._id = this._doc._id;
  // If `_id` is an object, need to depopulate, but also need to be careful
  // because `_id` can technically be null (see gh-6406)
  if (isMongooseDocument(where?._id)) {
    where._id = where._id.toObject({ transform: false, depopulate: true });
  }
  for (; d < len; ++d) {
    const data = dirty[d];
    let value = data.value;
    const match = checkDivergentArray(this, data.path, value);
    if (match) {
      divergent.push(match);
      continue;
    }

    const pop = this.$populated(data.path, true);
    if (!pop && this.$__.selected) {
      // If any array was selected using an $elemMatch projection, we alter the path and where clause
      // NOTE: MongoDB only supports projected $elemMatch on top level array.
      const pathSplit = data.path.split('.');
      const top = pathSplit[0];
      if (this.$__.selected[top] && this.$__.selected[top].$elemMatch) {
        // If the selected array entry was modified
        if (pathSplit.length > 1 && pathSplit[1] == 0 && typeof where[top] === 'undefined') {
          where[top] = this.$__.selected[top];
          pathSplit[1] = '$';
          data.path = pathSplit.join('.');
        }
        // if the selected array was modified in any other way throw an error
        else {
          divergent.push(data.path);
          continue;
        }
      }
    }

    // If this path is set to default, and either this path or one of
    // its parents is excluded, don't treat this path as dirty.
    if (this.$isDefault(data.path) && this.$__.selected) {
      if (data.path.indexOf('.') === -1 && isPathExcluded(this.$__.selected, data.path)) {
        continue;
      }

      const pathsToCheck = parentPaths(data.path);
      if (pathsToCheck.find(path => isPathExcluded(this.$__.isSelected, path))) {
        continue;
      }
    }

    if (divergent.length) continue;
    if (value === undefined) {
      operand(this, where, delta, data, 1, '$unset');
    } else if (value === null) {
      operand(this, where, delta, data, null);
    } else if (typeof value.getAtomics === 'function') {
      // arrays and other custom container types
      handleAtomics(this, where, delta, data, value);
    } else if (value[MongooseBuffer.pathSymbol] && Buffer.isBuffer(value)) {
      // MongooseBuffer
      value = value.toObject();
      operand(this, where, delta, data, value);
    } else {
      if (this.$__.primitiveAtomics?.[data.path] != null) {
        const val = this.$__.primitiveAtomics[data.path];
        const op = firstKey(val);
        operand(this, where, delta, data, val[op], op);
      } else {
        value = clone(value, {
          depopulate: true,
          transform: false,
          virtuals: false,
          getters: false,
          omitUndefined: true,
          _isNested: true
        });
        operand(this, where, delta, data, value);
      }
    }
  }

  if (divergent.length) {
    throw new DivergentArrayError(divergent);
  }

  if (this.$__.version) {
    this.$__version(where, delta);
  }

  if (utils.hasOwnKeys(delta) === false) {
    return [where, null, unsavedDirty];
  }

  return [where, delta, unsavedDirty];
};

/**
 * Determine if array was populated with some form of filter and is now
 * being updated in a manner which could overwrite data unintentionally.
 *
 * @see https://github.com/Automattic/mongoose/issues/1334
 * @param {Document} doc
 * @param {string} path
 * @param {any} array
 * @return {string|undefined}
 * @api private
 */

function checkDivergentArray(doc, path, array) {
  // see if we populated this path
  const pop = doc.$populated(path, true);

  if (!pop && doc.$__.selected) {
    // If any array was selected using an $elemMatch projection, we deny the update.
    // NOTE: MongoDB only supports projected $elemMatch on top level array.
    const top = path.split('.')[0];
    if (doc.$__.selected[top] && doc.$__.selected[top].$slice != null && utils.isMongooseArray(array)) {
      const atomics = array[arrayAtomicsSymbol];
      if (atomics.$set) {
        return top;
      }
    }
    if (doc.$__.selected[top + '.$']) {
      return top;
    }
  }

  if (!(pop && utils.isMongooseArray(array))) return;

  // If the array was populated using options that prevented all
  // documents from being returned (match, skip, limit) or they
  // deselected the _id field, $pop and $set of the array are
  // not safe operations. If _id was deselected, we do not know
  // how to remove elements. $pop will pop off the _id from the end
  // of the array in the db which is not guaranteed to be the
  // same as the last element we have here. $set of the entire array
  // would be similarly destructive as we never received all
  // elements of the array and potentially would overwrite data.
  const check = pop.options.match ||
      pop.options.options && Object.hasOwn(pop.options.options, 'limit') || // 0 is not permitted
      pop.options.options?.skip || // 0 is permitted
      pop.options.select && // deselected _id?
      (pop.options.select._id === 0 ||
      /\s?-_id\s?/.test(pop.options.select));

  if (check) {
    const atomics = array[arrayAtomicsSymbol];
    if (utils.hasOwnKeys(atomics) === false || atomics.$set || atomics.$pop) {
      return path;
    }
  }
}

/**
 * Apply the operation to the delta (update) clause as
 * well as track versioning for our where clause.
 *
 * @param {Document} self
 * @param {object} where Unused
 * @param {object} delta
 * @param {object} data
 * @param {Mixed} val
 * @param {string} [op]
 * @api private
 */

function operand(self, where, delta, data, val, op) {
  // delta
  op || (op = '$set');
  if (!delta[op]) delta[op] = {};
  delta[op][data.path] = val;
  // disabled versioning?
  if (self.$__schema.options.versionKey === false) return;

  // path excluded from versioning?
  if (shouldSkipVersioning(self, data.path)) return;

  // already marked for versioning?
  if (VERSION_ALL === (VERSION_ALL & self.$__.version)) return;

  if (
    self.$__schema.options.optimisticConcurrency === true ||
      Array.isArray(self.$__schema.options.optimisticConcurrency) ||
      Array.isArray(self.$__schema.options.optimisticConcurrency?.exclude)
  ) {
    return;
  }

  switch (op) {
    case '$set':
    case '$unset':
    case '$pop':
    case '$pull':
    case '$pullAll':
    case '$push':
    case '$addToSet':
    case '$inc':
      break;
    default:
      // nothing to do
      return;
  }

  // ensure updates sent with positional notation are
  // editing the correct array element.
  // only increment the version if an array position changes.
  // modifying elements of an array is ok if position does not change.
  if (op === '$push' || op === '$addToSet' || op === '$pullAll' || op === '$pull') {
    if (/\.\d+\.|\.\d+$/.test(data.path)) {
      self.$__.version = VERSION_ALL;
    } else {
      self.$__.version |= VERSION_INC;
    }
  } else if (/^\$p/.test(op)) {
    // potentially changing array positions
    self.$__.version = VERSION_ALL;
  } else if (Array.isArray(val)) {
    // $set an array
    self.$__.version = VERSION_ALL;
  } else if (/\.\d+\.|\.\d+$/.test(data.path)) {
    // now handling $set, $unset
    // subpath of array
    self.$__.version |= VERSION_WHERE;
  }
}

/**
 * Compiles an update and where clause for a `val` with _atomics.
 *
 * @param {Document} self
 * @param {object} where
 * @param {object} delta
 * @param {object} data
 * @param {Array} value
 * @api private
 */

function handleAtomics(self, where, delta, data, value) {
  if (delta.$set?.[data.path]) {
    // $set has precedence over other atomics
    return;
  }

  if (typeof value.getAtomics === 'function') {
    value.getAtomics().forEach(function(atomic) {
      const op = atomic[0];
      const val = atomic[1];
      operand(self, where, delta, data, val, op);
    });
    return;
  }

  if (typeof value.$__getAtomics === 'function') {
    value.$__getAtomics().forEach(function(atomic) {
      const op = atomic[0];
      const val = atomic[1];
      operand(self, where, delta, data, val, op);
    });
    return;
  }

  // legacy support for plugins

  const atomics = value[arrayAtomicsSymbol];
  const ops = Object.keys(atomics);
  let i = ops.length;
  let val;
  let op;

  if (i === 0) {
    // $set

    if (utils.isMongooseObject(value)) {
      value = value.toObject({ depopulate: 1, _isNested: true });
    } else if (value.valueOf) {
      value = value.valueOf();
    }

    return operand(self, where, delta, data, value);
  }

  function iter(mem) {
    return utils.isMongooseObject(mem)
      ? mem.toObject({ depopulate: 1, _isNested: true })
      : mem;
  }

  while (i--) {
    op = ops[i];
    val = atomics[op];

    if (utils.isMongooseObject(val)) {
      val = val.toObject({ depopulate: true, transform: false, _isNested: true });
    } else if (Array.isArray(val)) {
      val = val.map(iter);
    } else if (val.valueOf) {
      val = val.valueOf();
    }

    if (op === '$addToSet') {
      val = { $each: val };
    }

    operand(self, where, delta, data, val, op);
  }
}

/**
 * Determines whether versioning should be skipped for the given path
 *
 * @param {Document} self
 * @param {string} path
 * @return {boolean} true if versioning should be skipped for the given path
 * @api private
 */
function shouldSkipVersioning(self, path) {
  const skipVersioning = self.$__schema.options.skipVersioning;
  if (!skipVersioning) return false;

  // Remove any array indexes from the path
  path = path.replace(/\.\d+\./, '.');

  return skipVersioning[path];
}

/**
 * Returns a copy of this document with a deep clone of `_doc` and `$__`.
 *
 * @return {Document} a copy of this document
 * @api public
 * @method $clone
 * @memberOf Document
 * @instance
 */

Document.prototype.$clone = function() {
  const Model = this.constructor;
  const clonedDoc = new Model();
  clonedDoc.$isNew = this.$isNew;
  if (this._doc) {
    clonedDoc._doc = clone(this._doc, { retainDocuments: true, parentDoc: clonedDoc });
  }
  if (this.$__) {
    const Cache = this.$__.constructor;
    const clonedCache = new Cache();
    for (const key of Object.getOwnPropertyNames(this.$__)) {
      if (key === 'activePaths') {
        continue;
      }
      clonedCache[key] = clone(this.$__[key]);
    }
    Object.assign(
      clonedCache.activePaths,
      clone({ ...this.$__.activePaths })
    );
    clonedDoc.$__ = clonedCache;
  }
  return clonedDoc;
};

/**
 * Creates a snapshot of this document's internal change tracking state. You can later
 * reset this document's change tracking state using `$restoreModifiedPathsSnapshot()`.
 *
 * #### Example:
 *
 *     const doc = await TestModel.findOne();
 *     const snapshot = doc.$createModifiedPathsSnapshot();
 *
 * @return {ModifiedPathsSnapshot} a copy of this document's internal change tracking state
 * @api public
 * @method $createModifiedPathsSnapshot
 * @memberOf Document
 * @instance
 */

Document.prototype.$createModifiedPathsSnapshot = function $createModifiedPathsSnapshot() {
  const subdocSnapshot = new WeakMap();
  if (!this.$isSubdocument) {
    const subdocs = this.$getAllSubdocs();
    for (const child of subdocs) {
      subdocSnapshot.set(child, child.$__.activePaths.clone());
    }
  }

  return new ModifiedPathsSnapshot(
    subdocSnapshot,
    this.$__.activePaths.clone(),
    this.$__.version,
    this.$__.primitiveAtomics && { ...this.$__.primitiveAtomics }
  );
};

/**
 * Restore this document's change tracking state to the given snapshot.
 * Note that `$restoreModifiedPathsSnapshot()` does **not** modify the document's
 * properties, just resets the change tracking state.
 *
 * This method is especially useful when writing [custom transaction wrappers](https://github.com/Automattic/mongoose/issues/14268#issuecomment-2100505554) that need to restore change tracking when aborting a transaction.
 *
 * #### Example:
 *
 *     const doc = await TestModel.findOne();
 *     const snapshot = doc.$createModifiedPathsSnapshot();
 *
 *     doc.name = 'test';
 *     doc.$restoreModifiedPathsSnapshot(snapshot);
 *     doc.$isModified('name'); // false because `name` was not modified when snapshot was taken
 *     doc.name; // 'test', `$restoreModifiedPathsSnapshot()` does **not** modify the document's data, only change tracking
 *
 * @param {ModifiedPathsSnapshot} snapshot of the document's internal change tracking state snapshot to restore
 * @api public
 * @method $restoreModifiedPathsSnapshot
 * @return {Document} this
 * @memberOf Document
 * @instance
 */

Document.prototype.$restoreModifiedPathsSnapshot = function $restoreModifiedPathsSnapshot(snapshot) {
  this.$__.activePaths = snapshot.activePaths.clone();
  this.$__.version = snapshot.version;
  this.$__.primitiveAtomics = snapshot.primitiveAtomics && { ...snapshot.primitiveAtomics };
  if (!this.$isSubdocument) {
    const subdocs = this.$getAllSubdocs();
    for (const child of subdocs) {
      if (snapshot.subdocSnapshot.has(child)) {
        child.$__.activePaths = snapshot.subdocSnapshot.get(child);
      }
    }
  }

  return this;
};

/**
 * Clear the document's modified paths.
 *
 * #### Example:
 *
 *     const doc = await TestModel.findOne();
 *
 *     doc.name = 'test';
 *     doc.$isModified('name'); // true
 *
 *     doc.$clearModifiedPaths();
 *     doc.name; // 'test', `$clearModifiedPaths()` does **not** modify the document's data, only change tracking
 *
 * @api public
 * @return {Document} this
 * @method $clearModifiedPaths
 * @memberOf Document
 * @instance
 */

Document.prototype.$clearModifiedPaths = function $clearModifiedPaths() {
  this.$__.activePaths.clear('modify');
  this.$__.activePaths.clear('init');
  this.$__.version = 0;
  if (!this.$isSubdocument) {
    const subdocs = this.$getAllSubdocs();
    for (const child of subdocs) {
      child.$clearModifiedPaths();
    }
  }

  return this;
};

/*!
 * Check if the given document only has primitive values
 */

Document.prototype.$__hasOnlyPrimitiveValues = function $__hasOnlyPrimitiveValues() {
  if (this.$__.populated) {
    return false;
  }
  const doc = this._doc;
  for (const key in doc) {
    const v = doc[key];
    if (v == null || typeof v !== 'object') {
      continue;
    }
    // Equivalent to `isNativeObject(v) && !Array.isArray(v)`, plus the
    // `isBsonType()` checks below, but without the helper calls or the
    // repeated `Array.isArray()`. This runs for every key of every document
    // that `toObject()` touches, so the call overhead is measurable.
    if (Array.isArray(v)) {
      return false;
    }
    if (v instanceof Date || v instanceof Boolean || v instanceof Number || v instanceof String) {
      continue;
    }
    const bsontype = v._bsontype;
    if (bsontype === 'ObjectId' || bsontype === 'Decimal128') {
      continue;
    }
    return false;
  }
  return true;
};

/*!
 * Increment this document's version if necessary.
 */

Document.prototype._applyVersionIncrement = function _applyVersionIncrement() {
  if (!this.$__.version) return;
  const doIncrement = VERSION_INC === (VERSION_INC & this.$__.version);

  this.$__.version = undefined;
  if (doIncrement) {
    const key = this.$__schema.options.versionKey;
    const version = this.$__getValue(key) || 0;
    this.$__setValue(key, version + 1); // increment version if was successful
  }
};

/*!
 * Module exports.
 */

Document.VERSION_WHERE = VERSION_WHERE;
Document.VERSION_INC = VERSION_INC;
Document.VERSION_ALL = VERSION_ALL;
Document.ValidationError = ValidationError;
module.exports = exports = Document;
