'use strict';

/*!
 * Module dependencies.
 */

const $exists = require('./operators/exists');
const $type = require('./operators/type');
const MongooseError = require('../error/mongooseError');
const SchemaArrayOptions = require('../options/schemaArrayOptions');
const SchemaType = require('../schemaType');
const CastError = SchemaType.CastError;
const Mixed = require('./mixed');
const VirtualOptions = require('../options/virtualOptions');
const VirtualType = require('../virtualType');
const arrayDepth = require('../helpers/arrayDepth');
const cast = require('../cast');
const clone = require('../helpers/clone');
const getConstructorName = require('../helpers/getConstructorName');
const isOperator = require('../helpers/query/isOperator');
const util = require('util');
const utils = require('../utils');
const castToNumber = require('./operators/helpers').castToNumber;
const geospatial = require('./operators/geospatial');
const getDiscriminatorByKey = require('../helpers/discriminator/getDiscriminatorByKey');
const getDiscriminatorByValue = require('../helpers/discriminator/getDiscriminatorByValue');
const getConditionalHandler = require('../helpers/schematype/getConditionalHandler');

let MongooseArray;
let EmbeddedDoc;

const emptyOpts = Object.freeze({});

/**
 * Array SchemaType constructor
 *
 * @param {string} key
 * @param {SchemaType} cast
 * @param {object} options
 * @param {object} schemaOptions
 * @param {Schema} parentSchema
 * @inherits SchemaType
 * @api public
 */

function SchemaArray(key, cast, options, schemaOptions, parentSchema) {
  // lazy load
  EmbeddedDoc || (EmbeddedDoc = require('../types').Embedded);

  let typeKey = 'type';
  if (schemaOptions?.typeKey) {
    typeKey = schemaOptions.typeKey;
  }
  this.schemaOptions = schemaOptions;

  if (cast) {
    let castOptions = {};

    if (utils.isPOJO(cast)) {
      if (cast[typeKey]) {
        // support { type: Woot }
        castOptions = clone(cast); // do not alter user arguments
        delete castOptions[typeKey];
        cast = cast[typeKey];
      } else {
        cast = Mixed;
      }
    }

    if (options?.ref != null && castOptions.ref == null) {
      castOptions.ref = options.ref;
    }

    if (cast === Object) {
      cast = Mixed;
    }

    // support { type: 'String' }
    const name = typeof cast === 'string'
      ? cast
      : utils.getFunctionName(cast);

    const Types = require('./index.js');
    const schemaTypeDefinition = Object.hasOwn(Types, name) ? Types[name] : cast;

    if (typeof schemaTypeDefinition === 'function') {
      if (schemaTypeDefinition === SchemaArray) {
        this.embeddedSchemaType = new schemaTypeDefinition(key, castOptions, schemaOptions, null, parentSchema);
      } else {
        this.embeddedSchemaType = new schemaTypeDefinition(key, castOptions, schemaOptions, parentSchema);
      }
    } else if (schemaTypeDefinition instanceof SchemaType) {
      this.embeddedSchemaType = schemaTypeDefinition;
      if (!(this.embeddedSchemaType instanceof EmbeddedDoc)) {
        this.embeddedSchemaType.path = key;
      }
    }

  }

  this.$isMongooseArray = true;

  SchemaType.call(this, key, options, 'Array', parentSchema);

  let defaultArr;
  let fn;

  if (this.defaultValue != null) {
    defaultArr = this.defaultValue;
    fn = typeof defaultArr === 'function';
  }

  if (!('defaultValue' in this) || this.defaultValue != null) {
    const defaultFn = function() {
      // Leave it up to `cast()` to convert the array
      return fn
        ? defaultArr.call(this)
        : defaultArr != null
          ? [].concat(defaultArr)
          : [];
    };
    defaultFn.$runBeforeSetters = !fn;
    this.default(defaultFn);
  }
}

/**
 * This schema type's name, to defend against minifiers that mangle
 * function names.
 *
 * @api public
 */
SchemaArray.schemaName = 'Array';


/**
 * Options for all arrays.
 *
 * - `castNonArrays`: `true` by default. If `false`, Mongoose will throw a CastError when a value isn't an array. If `true`, Mongoose will wrap the provided value in an array before casting.
 *
 * @static
 * @api public
 */

SchemaArray.options = { castNonArrays: true };

/*!
 * ignore
 */

SchemaArray.defaultOptions = {};

/**
 * Sets a default option for all Array instances.
 *
 * #### Example:
 *
 *     // Make all Array instances have `required` of true by default.
 *     mongoose.Schema.Types.Array.set('required', true);
 *
 *     const User = mongoose.model('User', new Schema({ test: Array }));
 *     new User({ }).validateSync().errors.test.message; // Path `test` is required.
 *
 * @param {string} option The option you'd like to set the value for
 * @param {any} value value for option
 * @return {undefined}
 * @function set
 * @api public
 */
SchemaArray.set = SchemaType.set;

SchemaArray.setters = [];

/**
 * Attaches a getter for all Array instances
 *
 * @param {Function} getter
 * @return {this}
 * @function get
 * @static
 * @api public
 */

SchemaArray.get = SchemaType.get;

/*!
 * Inherits from SchemaType.
 */
SchemaArray.prototype = Object.create(SchemaType.prototype);
SchemaArray.prototype.constructor = SchemaArray;
SchemaArray.prototype.OptionsConstructor = SchemaArrayOptions;

/*!
 * ignore
 */

SchemaArray._checkRequired = SchemaType.prototype.checkRequired;

/**
 * Override the function the required validator uses to check whether an array
 * passes the `required` check.
 *
 * #### Example:
 *
 *     // Require non-empty array to pass `required` check
 *     mongoose.Schema.Types.Array.checkRequired(v => Array.isArray(v) && v.length);
 *
 *     const M = mongoose.model({ arr: { type: Array, required: true } });
 *     new M({ arr: [] }).validateSync(); // `null`, validation fails!
 *
 * @param {Function} fn
 * @return {Function}
 * @function checkRequired
 * @api public
 */

SchemaArray.checkRequired = SchemaType.checkRequired;

/*!
 * Virtuals defined on this array itself.
 */

SchemaArray.prototype.virtuals = null;

/**
 * Check if the given value satisfies the `required` validator.
 *
 * @param {any} value
 * @param {Document} doc
 * @return {boolean}
 * @api public
 */

SchemaArray.prototype.checkRequired = function checkRequired(value, doc) {
  if (typeof value === 'object' && SchemaType._isRef(this, value, doc, true)) {
    return !!value;
  }

  // `require('util').inherits()` does **not** copy static properties, and
  // plugins like mongoose-float use `inherits()` for pre-ES6.
  const _checkRequired = typeof this.constructor.checkRequired === 'function' ?
    this.constructor.checkRequired() :
    SchemaArray.checkRequired();

  return _checkRequired(value);
};

/**
 * Adds an enum validator if this is an array of strings or numbers. Equivalent to
 * `SchemaString.prototype.enum()` or `SchemaNumber.prototype.enum()`
 *
 * @param {...string|object} [args] enumeration values
 * @return {SchemaArray} this
 */

SchemaArray.prototype.enum = function() {
  let arr = this;
  while (true) {
    const instance = arr?.embeddedSchemaType?.instance;
    if (instance === 'Array') {
      arr = arr.embeddedSchemaType;
      continue;
    }
    if (instance !== 'String' && instance !== 'Number') {
      throw new Error('`enum` can only be set on an array of strings or numbers ' +
        ', not ' + instance);
    }
    break;
  }

  let enumArray = arguments;
  if (!Array.isArray(arguments) && utils.isObject(arguments)) {
    enumArray = utils.object.vals(enumArray);
  }

  arr.embeddedSchemaType.enum.apply(arr.embeddedSchemaType, enumArray);
  return this;
};

/**
 * Overrides the getters application for the population special-case
 *
 * @param {object} value
 * @param {object} scope
 * @api private
 */

SchemaArray.prototype.applyGetters = function(value, scope) {
  if (scope?.$__ != null && scope.$populated(this.path)) {
    // means the object id was populated
    return value;
  }

  const ret = SchemaType.prototype.applyGetters.call(this, value, scope);
  return ret;
};

SchemaArray.prototype._applySetters = function(value, scope, init, priorVal) {
  // No need to wrap empty arrays
  if (this.embeddedSchemaType.$isMongooseArray && value != null && value.length !== 0) {
    // This array and its nested arrays, outermost first
    const levels = [];
    let arr = this;
    while (arr != null &&
      arr.$isMongooseArray &&
      !arr.$isMongooseDocumentArray) {
      levels.push(arr);
      arr = arr.embeddedSchemaType;
    }

    // Check nesting levels and wrap in array if necessary. A value nested
    // `valueDepth.max` levels deep puts non-array values in every level from
    // `valueDepth.max` inward, so each of those levels must allow wrapping.
    const valueDepth = arrayDepth(value);
    if (valueDepth.min === valueDepth.max &&
        valueDepth.max < levels.length &&
        valueDepth.containsNonArrayItem &&
        levels.slice(valueDepth.max).every(level => level.options.castNonArrays ?? SchemaArray.options.castNonArrays)) {
      for (let i = valueDepth.max; i < levels.length; ++i) {
        value = [value];
      }
    }
  }

  return SchemaType.prototype._applySetters.call(this, value, scope, init, priorVal);
};

/**
 * Casts values for set().
 *
 * @param {object} value
 * @param {Document} doc document that triggers the casting
 * @param {boolean} init whether this is an initialization cast
 * @api private
 */

SchemaArray.prototype.cast = function(value, doc, init, prev, options) {
  // lazy load
  MongooseArray || (MongooseArray = require('../types').Array);

  let i;
  let l;

  if (Array.isArray(value)) {
    const len = value.length;
    if (!len && doc) {
      const indexes = doc.schema.indexedPaths();

      const arrayPath = this.path;
      for (i = 0, l = indexes.length; i < l; ++i) {
        const pathIndex = indexes[i][0][arrayPath];
        if (pathIndex === '2dsphere' || pathIndex === '2d') {
          return;
        }
      }

      // Special case: if this index is on the parent of what looks like
      // GeoJSON, skip setting the default to empty array re: #1668, #3233
      const arrayGeojsonPath = this.path.endsWith('.coordinates') ?
        this.path.substring(0, this.path.lastIndexOf('.')) : null;
      if (arrayGeojsonPath != null) {
        for (i = 0, l = indexes.length; i < l; ++i) {
          const pathIndex = indexes[i][0][arrayGeojsonPath];
          if (pathIndex === '2dsphere') {
            return;
          }
        }
      }
    }

    options = options || emptyOpts;

    let rawValue = utils.isMongooseArray(value) ? value.__array : value;
    let path = options.path || this.path;
    if (options.arrayPathIndex != null) {
      path += '.' + options.arrayPathIndex;
    }
    value = MongooseArray(rawValue, path, doc, this);
    rawValue = value.__array;

    if (init && doc?.$__ != null && doc.$populated(this.path)) {
      return value;
    }

    const caster = this.embeddedSchemaType;
    const isMongooseArray = caster.$isMongooseArray;
    if (caster && this.embeddedSchemaType.constructor !== Mixed) {
      try {
        const len = rawValue.length;
        for (i = 0; i < len; i++) {
          const opts = {};
          // Perf: creating `arrayPath` is expensive for large arrays.
          // We only need `arrayPath` if this is a nested array, so
          // skip if possible.
          if (isMongooseArray) {
            if (options.arrayPath != null) {
              opts.arrayPathIndex = i;
            } else if (caster._arrayParentPath != null) {
              opts.arrayPathIndex = i;
            }
          }
          if (options.hydratedPopulatedDocs) {
            opts.hydratedPopulatedDocs = options.hydratedPopulatedDocs;
          }
          if (options.virtuals) {
            opts.virtuals = options.virtuals;
          }
          if (rawValue[i] === undefined && caster.defaultValue !== undefined) {
            // No need to add _skipMarkModified to opts here (fallback for `getDefault()` opts parameter)
            // because array setters don't rely on Document.prototype.set() - subdocuments do rely on
            // Document.prototype.set() when applying setters, which is why _skipMarkModified is necessary
            // for subdocuments. But here we know that `caster` is an array not a subdocument.
            rawValue[i] = caster.getDefault(doc, init, null, opts);
          } else {
            rawValue[i] = caster.applySetters(rawValue[i], doc, init, void 0, opts);
          }
        }
      } catch (e) {
        // rethrow
        throw new CastError('[' + e.kind + ']', util.inspect(value), this.path + '.' + i, e, this);
      }
    }

    return value;
  }

  const castNonArraysOption = this.options.castNonArrays ?? SchemaArray.options.castNonArrays;
  if (init || castNonArraysOption) {
    // gh-2442: if we're loading this from the db and its not an array, mark
    // the whole array as modified.
    if (doc && init) {
      doc.markModified(this.path);
    }
    return this.cast([value], doc, init);
  }

  throw new CastError('Array', util.inspect(value), this.path, null, this);
};

/*!
 * ignore
 */

SchemaArray.prototype._castForPopulate = function _castForPopulate(value, doc) {
  // lazy load
  MongooseArray || (MongooseArray = require('../types').Array);

  if (Array.isArray(value)) {
    let i;
    const rawValue = value.__array ? value.__array : value;
    const len = rawValue.length;

    if (this.embeddedSchemaType && this.embeddedSchemaType.constructor !== Mixed) {
      try {
        for (i = 0; i < len; i++) {
          const opts = {};
          // Perf: creating `arrayPath` is expensive for large arrays.
          // We only need `arrayPath` if this is a nested array, so
          // skip if possible.
          if (this.embeddedSchemaType.$isMongooseArray && this.embeddedSchemaType._arrayParentPath != null) {
            opts.arrayPathIndex = i;
          }

          rawValue[i] = this.embeddedSchemaType.cast(rawValue[i], doc, false, void 0, opts);
        }
      } catch (e) {
        // rethrow
        throw new CastError('[' + e.kind + ']', util.inspect(value), this.path + '.' + i, e, this);
      }
    }

    return value;
  }

  throw new CastError('Array', util.inspect(value), this.path, null, this);
};

SchemaArray.prototype.$toObject = SchemaArray.prototype.toObject;

/*!
 * ignore
 */

SchemaArray.prototype.discriminator = function(...args) {
  let arr = this;
  while (arr.$isMongooseArray && !arr.$isMongooseDocumentArray) {
    arr = arr.embeddedSchemaType;
  }
  if (!arr.$isMongooseDocumentArray) {
    throw new MongooseError('You can only add an embedded discriminator on a document array, ' + this.path + ' is a plain array');
  }
  return arr.discriminator(...args);
};

/*!
 * ignore
 */

SchemaArray.prototype.clone = function() {
  const options = Object.assign({}, this.options);
  const schematype = new this.constructor(this.path, this.embeddedSchemaType, options, this.schemaOptions, this.parentSchema);
  schematype.validators = this.validators.slice();
  if (this.requiredValidator !== undefined) {
    schematype.requiredValidator = this.requiredValidator;
  }
  if (this.allowNullValidator !== undefined) {
    schematype.allowNullValidator = this.allowNullValidator;
  }
  return schematype;
};

SchemaArray.prototype._castForQuery = function(val, context) {
  let embeddedSchemaType = this.embeddedSchemaType;
  const discriminatorKey = embeddedSchemaType?.schema?.options?.discriminatorKey;
  const discriminators = embeddedSchemaType?.discriminators;

  if (val && discriminators && typeof discriminatorKey === 'string') {
    const discriminator = getDiscriminatorByKey(discriminators, val[discriminatorKey]);
    if (discriminator) {
      embeddedSchemaType = discriminator;
    } else {
      const constructorByValue = getDiscriminatorByValue(discriminators, val[discriminatorKey]);
      if (constructorByValue) {
        embeddedSchemaType = constructorByValue;
      }
    }
  }

  if (Array.isArray(val)) {
    for (let i = this.setters.length - 1; i >= 0; i--) {
      val = this.setters[i].call(this, val, this);
    }
    val = val.map(function(v) {
      if (utils.isObject(v) && v.$elemMatch) {
        return v;
      }
      return embeddedSchemaType.castForQuery(null, v, context);
    });
  } else {
    val = embeddedSchemaType.castForQuery(null, val, context);
  }

  return val;
};

/**
 * Casts values for queries.
 *
 * @param {string} $conditional
 * @param {any} [value]
 * @api private
 */

SchemaArray.prototype.castForQuery = function($conditional, val, context) {
  let handler;

  if ($conditional != null) {
    handler = getConditionalHandler(this.$conditionalHandlers, $conditional);

    if (!handler) {
      throw new Error('Can\'t use ' + $conditional + ' with Array.');
    }

    return handler.call(this, val, context);
  } else {
    return this._castForQuery(val, context);
  }
};

/**
 * Add a virtual to this array. Specifically to this array, not the individual elements.
 *
 * @param {string} name
 * @param {object} [options]
 * @api private
 */

SchemaArray.prototype.virtual = function virtual(name, options) {
  if (name instanceof VirtualType || getConstructorName(name) === 'VirtualType') {
    return this.virtual(name.path, name.options);
  }
  options = new VirtualOptions(options);

  if (utils.hasUserDefinedProperty(options, ['ref', 'refPath'])) {
    throw new MongooseError('Cannot set populate virtual as a property of an array');
  }

  const virtual = new VirtualType(options, name);
  if (this.virtuals === null) {
    this.virtuals = {};
  }
  this.virtuals[name] = virtual;
  return virtual;
};

function cast$all(val, context) {
  if (!Array.isArray(val)) {
    val = [val];
  }

  val = val.map((v) => {
    if (!utils.isObject(v)) {
      return v;
    }
    if (v.$elemMatch != null) {
      if (this.embeddedSchemaType.schema == null) {
        // `[Number]`, `[Date]`, etc. have no schema to cast against
        return { $elemMatch: cast$elemMatch.call(this, v.$elemMatch, context) };
      }
      return { $elemMatch: cast(this.embeddedSchemaType.schema, v.$elemMatch, null, this?.$$context) };
    }

    const o = {};
    o[this.path] = v;
    return cast(this.embeddedSchemaType.schema, o, null, this?.$$context)[this.path];
  }, this);

  return this.castForQuery(null, val, context);
}

function cast$elemMatch(val, context) {
  const keys = Object.keys(val);
  const numKeys = keys.length;
  for (let i = 0; i < numKeys; ++i) {
    const key = keys[i];
    const value = val[key];
    if (key === '$not') {
      // `$not` wraps other operators, like `{ $not: { $gt: 5 } }` or
      // `{ $not: { $elemMatch: ... } }`, so cast each wrapped operator.
      // A RegExp is left as-is.
      if (utils.isPOJO(value)) {
        cast$elemMatch.call(this, value, context);
      }
      continue;
    }
    // Leave operators that arrays have no handler for, like `$mod`, as-is.
    if (isOperator(key) && value != null && getConditionalHandler(this.$conditionalHandlers, key)) {
      val[key] = this.castForQuery(key, value, context);
    }
  }

  return val;
}

/**
 * Contains the handlers for different query operators for this schema type.
 * For example, `$conditionalHandlers.$all` is the function Mongoose calls to cast `$all` filter operators.
 *
 * @property $conditionalHandlers
 * @memberOf SchemaArray
 * @instance
 * @api public
 */

const handle = SchemaArray.prototype.$conditionalHandlers = {};

handle.$all = cast$all;
handle.$options = String;
handle.$elemMatch = cast$elemMatch;
handle.$geoIntersects = geospatial.cast$geoIntersects;
handle.$or = createLogicalQueryOperatorHandler('$or');
handle.$and = createLogicalQueryOperatorHandler('$and');
handle.$nor = createLogicalQueryOperatorHandler('$nor');

function createLogicalQueryOperatorHandler(op) {
  return function logicalQueryOperatorHandler(val) {
    if (!Array.isArray(val)) {
      throw new TypeError('conditional ' + op + ' requires an array');
    }

    const ret = [];
    // Arrays whose items have no schema (`[Mixed]`, `Array`, `[String]`, ...)
    // have nothing to cast the clauses against. Casting them against the
    // parent document's schema strips item fields under `strictQuery` (and
    // there is no parent schema at all in `bulkWrite()`), so keep them as-is.
    const schema = this.embeddedSchemaType.schema;
    for (const obj of val) {
      ret.push(schema == null ? obj : cast(schema, obj, null, this?.$$context));
    }

    return ret;
  };
}

handle.$near =
handle.$nearSphere = geospatial.cast$near;

handle.$within =
handle.$geoWithin = geospatial.cast$within;

handle.$size =
handle.$minDistance =
handle.$maxDistance = castToNumber;

handle.$exists = $exists;
handle.$type = $type;

handle.$eq =
handle.$gt =
handle.$gte =
handle.$lt =
handle.$lte =
handle.$not =
handle.$regex =
handle.$ne = SchemaArray.prototype._castForQuery;

// `$in` is special because you can also include an empty array in the query
// like `$in: [1, []]`, see gh-5913
handle.$nin = SchemaType.prototype.$conditionalHandlers.$nin;
handle.$in = SchemaType.prototype.$conditionalHandlers.$in;

/**
 * Returns this schema type's representation in a JSON schema.
 *
 * @param {object} [options]
 * @param {boolean} [options.useBsonType=false] If true, return a representation with `bsonType` for use with MongoDB's `$jsonSchema`.
 * @returns {object} JSON schema properties
 */

SchemaArray.prototype.toJSONSchema = function toJSONSchema(options) {
  const embeddedSchemaType = this.getEmbeddedSchemaType();
  return {
    ...this._createJSONSchemaTypeDefinition('array', 'array', options),
    // `_overrideRequired` is for the array itself, not for its elements
    items: embeddedSchemaType.toJSONSchema({ ...options, _overrideRequired: undefined })
  };
};

SchemaArray.prototype.autoEncryptionType = function autoEncryptionType() {
  return 'array';
};

/*!
 * Module exports.
 */

module.exports = SchemaArray;
