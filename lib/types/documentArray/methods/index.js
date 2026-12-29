'use strict';

const ArrayMethods = require('../../array/methods');
const Document = require('../../../document');
const getDiscriminatorByKey = require('../../../helpers/discriminator/getDiscriminatorByKey');
const getDiscriminatorByValue = require('../../../helpers/discriminator/getDiscriminatorByValue');
const internalToObjectOptions = require('../../../options').internalToObjectOptions;
const utils = require('../../../utils');
const isBsonType = require('../../../helpers/isBsonType');

const arrayParentSymbol = require('../../../helpers/symbols').arrayParentSymbol;
const arrayPathSymbol = require('../../../helpers/symbols').arrayPathSymbol;
const arraySchemaSymbol = require('../../../helpers/symbols').arraySchemaSymbol;
const documentArrayParent = require('../../../helpers/symbols').documentArrayParent;

const _baseReverse = Array.prototype.reverse;
const _baseToString = Array.prototype.toString;

const methods = {
  /*!
   * ignore
   */

  toBSON() {
    return this.toObject(internalToObjectOptions);
  },

  toString() {
    return _baseToString.call(this.__array.map(subdoc => {
      if (subdoc?.$__ != null) {
        return subdoc.toString();
      }
      return subdoc;
    }));
  },

  /*!
   * ignore
   */

  getArrayParent() {
    return this[arrayParentSymbol];
  },

  /*!
   * ignore
   */
  $schemaType() {
    return this[arraySchemaSymbol];
  },

  /**
   * Overrides MongooseArray#cast
   *
   * @method _cast
   * @api private
   * @memberOf MongooseDocumentArray
   */

  _cast(value, index, options) {
    if (this[arraySchemaSymbol] == null) {
      return value;
    }
    let Constructor = this[arraySchemaSymbol].Constructor;
    const isInstance = Constructor.$isMongooseDocumentArray ?
      utils.isMongooseDocumentArray(value) :
      value instanceof Constructor;
    if (isInstance ||
        // Hack re: #5001, see #5005
        value?.constructor?.baseCasterConstructor === Constructor) {
      if (!(value[documentArrayParent] && value.__parentArray)) {
        // value may have been created using array.create()
        value[documentArrayParent] = this[arrayParentSymbol];
        value.__parentArray = this;
      }
      value.$setIndex(index);
      return value;
    }

    if (value == null) {
      return null;
    }

    // handle cast('string') or cast(ObjectId) etc.
    // only objects are permitted so we can safely assume that
    // non-objects are to be interpreted as _id
    if (Buffer.isBuffer(value) ||
        isBsonType(value, 'ObjectId') || !utils.isObject(value)) {
      value = { _id: value };
    }

    if (value &&
        Constructor.discriminators &&
        Constructor.schema &&
        Constructor.schema.options &&
        Constructor.schema.options.discriminatorKey) {
      const discriminator = typeof value[Constructor.schema.options.discriminatorKey] === 'string' ?
        getDiscriminatorByKey(Constructor.discriminators, value[Constructor.schema.options.discriminatorKey]) :
        null;
      if (discriminator) {
        Constructor = discriminator;
      } else {
        const constructorByValue = getDiscriminatorByValue(Constructor.discriminators, value[Constructor.schema.options.discriminatorKey]);
        if (constructorByValue) {
          Constructor = constructorByValue;
        }
      }
    }

    if (Constructor.$isMongooseDocumentArray) {
      return Constructor.cast(value, this, undefined, undefined, index);
    }
    const ret = new Constructor(value, this, options, undefined, index);
    ret.isNew = true;
    return ret;
  },

  /**
   * Searches array items for the first document with a matching _id.
   *
   * #### Example:
   *
   *     const embeddedDoc = m.array.id(some_id);
   *
   * @return {EmbeddedDocument|null} the subdocument or null if not found.
   * @param {ObjectId|string|number|Buffer} id
   * @method id
   * @api public
   * @memberOf MongooseDocumentArray
   */

  id(id) {
    if (id == null) {
      return null;
    }

    const schemaType = this[arraySchemaSymbol];
    let idSchemaType = null;

    if (schemaType?.schema) {
      idSchemaType = schemaType.schema.path('_id');
    } else if (schemaType?.casterConstructor?.schema) {
      idSchemaType = schemaType.casterConstructor.schema.path('_id');
    }

    let castedId = null;
    if (idSchemaType) {
      try {
        castedId = idSchemaType.cast(id);
      } catch {
        // ignore error
      }
    }

    let _id;
    // Skip the array's proxy, reading every element through it is slow
    const rawArray = utils.isMongooseArray(this) ? this.__array : this;

    for (const val of rawArray) {
      if (!val) {
        continue;
      }

      _id = val.get('_id');

      if (_id == null) {
        continue;
      } else if (_id instanceof Document) {
        _id = _id.get('_id');
        if (castedId != null && utils.deepEqual(castedId, _id)) {
          return val;
        } else if (castedId == null && (id == _id || utils.deepEqual(id, _id))) {
          // Backwards compat: compare user-specified param to _id using loose equality
          return val;
        }
      } else if (castedId != null && utils.deepEqual(castedId, _id)) {
        return val;
      } else if (castedId == null && (_id == id || utils.deepEqual(id, _id))) {
        // Backwards compat: compare user-specified param to _id using loose equality
        return val;
      }
    }

    return null;
  },

  /**
   * Returns a native js Array of plain js objects
   *
   * #### Note:
   *
   * _Each sub-document is converted to a plain object by calling its `#toObject` method._
   *
   * @param {object} [options] optional options to pass to each documents `toObject` method call during conversion
   * @return {Array}
   * @method toObject
   * @api public
   * @memberOf MongooseDocumentArray
   */

  toObject(options) {
    // `[].concat` coerces the return value into a vanilla JS array, rather
    // than a Mongoose array.
    return [].concat(this.map(function(doc) {
      if (doc == null) {
        return null;
      }
      if (typeof doc.toObject !== 'function') {
        return doc;
      }
      return doc.toObject(options);
    }));
  },

  $toObject() {
    return this.constructor.prototype.toObject.apply(this, arguments);
  },

  /**
   * Wraps [`MongooseArray#addToSet`](https://mongoosejs.com/docs/api/array.html#MongooseArray.prototype.addToSet())
   * with proper change tracking.
   *
   * @param {...object} [args]
   * @api public
   * @method addToSet
   * @memberOf MongooseDocumentArray
   */

  addToSet() {
    // Arguments are cast before duplicates are skipped, so any value added
    // after a skipped duplicate is cast with an index that is too high.
    const ret = ArrayMethods.addToSet.apply(this, arguments);

    _updateSubdocIndexes(this);

    return ret;
  },

  /**
   * Wraps [`Array#push`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/push) with proper change tracking.
   *
   * @param {...object} [args]
   * @api public
   * @method push
   * @memberOf MongooseDocumentArray
   */

  push() {
    const shouldReindex = _shouldReindexAfterPush(arguments);
    const ret = ArrayMethods.push.apply(this, arguments);

    if (shouldReindex) {
      _updateSubdocIndexes(this);
    }
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Wraps [`Array#pop`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/pop) with proper change tracking.
   * @api private
   */

  pop() {
    const ret = ArrayMethods.pop.apply(this, arguments);

    _updateParentPopulated(this);

    return ret;
  },

  /*!
   * ignore
   */

  $pop() {
    const ret = ArrayMethods.$pop.apply(this, arguments);

    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Pulls items from the array atomically.
   *
   * @param {...object} [args]
   * @api public
   * @method pull
   * @memberOf MongooseDocumentArray
   */

  pull() {
    const ret = ArrayMethods.pull.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Wraps [`Array#shift`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/shift) with proper change tracking.
   * @api private
   */

  shift() {
    const ret = ArrayMethods.shift.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /*!
   * ignore
   */

  $shift() {
    const ret = ArrayMethods.$shift.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Wraps [`Array#splice`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/splice) with proper change tracking and casting.
   * @api private
   */

  splice() {
    const ret = ArrayMethods.splice.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Wraps [`Array#reverse`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/reverse)
   * with proper change tracking.
   * @api private
   */

  reverse() {
    _baseReverse.call(this.__array);
    this._registerAtomic('$set', this);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return this;
  },

  /**
   * Wraps [`Array#sort`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort)
   * with proper change tracking.
   *
   * @param {Function} [compareFunction]
   * @api private
   */

  sort() {
    const ret = ArrayMethods.sort.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Wraps [`Array#unshift`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/unshift)
   * with proper change tracking.
   * @api private
   */

  unshift() {
    const ret = ArrayMethods.unshift.apply(this, arguments);

    _updateSubdocIndexes(this);
    _updateParentPopulated(this);

    return ret;
  },

  /**
   * Helper for console.log
   *
   * @method inspect
   * @api public
   * @memberOf MongooseDocumentArray
   */

  inspect() {
    return this.toObject();
  },

  /**
   * Creates a subdocument casted to this schema.
   *
   * This is the same subdocument constructor used for casting.
   *
   * @param {object} obj the value to cast to this arrays SubDocument schema
   * @method create
   * @api public
   * @memberOf MongooseDocumentArray
   */

  create(obj) {
    let Constructor = this[arraySchemaSymbol].Constructor;
    if (obj &&
        Constructor.discriminators &&
        Constructor.schema &&
        Constructor.schema.options &&
        Constructor.schema.options.discriminatorKey) {
      const discriminator = typeof obj[Constructor.schema.options.discriminatorKey] === 'string' ?
        getDiscriminatorByKey(Constructor.discriminators, obj[Constructor.schema.options.discriminatorKey]) :
        null;
      if (discriminator) {
        Constructor = discriminator;
      } else {
        const constructorByValue = getDiscriminatorByValue(Constructor.discriminators, obj[Constructor.schema.options.discriminatorKey]);
        if (constructorByValue) {
          Constructor = constructorByValue;
        }
      }
    }

    return new Constructor(obj, this);
  },

  /*!
   * ignore
   */

  notify(event) {
    const _this = this;
    return function notify(val, _arr) {
      _arr = _arr || _this;
      let i = _arr.length;
      while (i--) {
        if (_arr[i] == null) {
          continue;
        }
        switch (event) {
          // only swap for save event for now, we may change this to all event types later
          case 'save':
            val = _this[i];
            break;
          default:
            // NO-OP
            break;
        }

        if (utils.isMongooseArray(_arr[i])) {
          notify(val, _arr[i]);
        } else if (_arr[i]) {
          _arr[i].emit(event, val);
        }
      }
    };
  },

  set(i, val, skipModified) {
    const arr = this.__array;
    if (skipModified) {
      arr[i] = val;
      return this;
    }
    const value = methods._cast.call(this, val, i);
    methods._markModified.call(this, i);
    arr[i] = value;
    return this;
  },

  _markModified(elem, embeddedPath) {
    const parent = this[arrayParentSymbol];
    let dirtyPath;

    if (parent) {
      dirtyPath = this[arrayPathSymbol];

      if (arguments.length) {
        if (embeddedPath != null) {
          // an embedded doc bubbled up the change
          const index = elem.__index;
          dirtyPath = dirtyPath + '.' + index + '.' + embeddedPath;
        } else {
          // directly set an index
          dirtyPath = dirtyPath + '.' + elem;
        }
      }

      if (dirtyPath != null && dirtyPath.endsWith('.$')) {
        return this;
      }

      parent.markModified(dirtyPath, arguments.length !== 0 ? elem : parent);
    }

    return this;
  }
};

module.exports = methods;

/*!
 * ignore
 */

function _updateSubdocIndexes(arr) {
  const rawArray = utils.isMongooseArray(arr) ? arr.__array : arr;

  for (let i = 0; i < rawArray.length; ++i) {
    if (typeof rawArray[i]?.$setIndex === 'function') {
      rawArray[i].$setIndex(i);
    }
  }
}

function _shouldReindexAfterPush(args) {
  return args[0] != null &&
    utils.hasUserDefinedProperty(args[0], '$each') &&
    args[0].$position != null;
}

/**
 * If this is a document array, each element may contain single
 * populated paths, so we need to modify the top-level document's
 * populated cache. See gh-8247, gh-8265.
 * @param {Array} arr
 * @api private
 */

function _updateParentPopulated(arr) {
  const parent = arr[arrayParentSymbol];
  if (!parent || parent.$__.populated == null) return;

  const populatedPaths = Object.keys(parent.$__.populated).
    filter(p => p.startsWith(arr[arrayPathSymbol] + '.'));

  for (const path of populatedPaths) {
    const remnant = path.slice((arr[arrayPathSymbol] + '.').length);
    if (!Array.isArray(parent.$__.populated[path].value)) {
      continue;
    }

    parent.$__.populated[path].value = arr.map(val => val.$populated(remnant));
  }
}
