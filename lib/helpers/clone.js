'use strict';

const Decimal = require('../types/decimal128');
const ObjectId = require('../types/objectid');
const specialProperties = require('./specialProperties');
const isMongooseObject = require('./isMongooseObject');
const getFunctionName = require('./getFunctionName');
const getInheritedProperty = require('./getInheritedProperty');
const isBsonType = require('./isBsonType');
const isMongooseArray = require('../types/array/isMongooseArray').isMongooseArray;
const isMongooseDocument = require('./isMongooseDocument');
const isObject = require('./isObject');
const symbols = require('./symbols');
const trackObjectPath = require('./trackObjectPath');
const trustedSymbol = require('./query/trusted').trustedSymbol;
const { isDate, isRegExp } = require('util').types;
const BSON = require('mongodb/lib/bson');
const UUID = BSON.UUID;

const Binary = BSON.Binary;

/**
 * Object clone with Mongoose natives support.
 *
 * If options.minimize is true, creates a minimal data object. Empty objects and undefined values will not be cloned. This makes the data payload sent to MongoDB as small as possible.
 *
 * Functions and primitives are never cloned.
 *
 * @param {object} obj the object to clone
 * @param {object} options
 * @param {boolean} isArrayChild true if cloning immediately underneath an array. Special case for minimize.
 * @param {object} [parent] Current branch of the object being cloned
 * @param {string|number} [key] Property name or array index
 * @return {object} the cloned object
 * @api private
 */

function clone(obj, options, isArrayChild, parent, key) {
  if (obj == null) {
    return obj;
  }

  if (isBsonType(obj, 'Double')) {
    return new BSON.Double(obj.value);
  }
  if (typeof obj === 'number' || typeof obj === 'string' || typeof obj === 'boolean' || typeof obj === 'bigint') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return cloneArray(obj, options, parent, key);
  }

  if (isMongooseObject(obj)) {
    if (options) {
      if (options.flattenUUIDs) {
        if (obj instanceof Binary && obj._subtype === Binary.SUBTYPE_UUID) {
          return obj.toString();
        }
        if (Buffer.isBuffer(obj) && obj.isMongooseBuffer && obj._subtype === Binary.SUBTYPE_UUID) {
          return obj.toUUID().toString();
        }
      }
      if (options.retainDocuments && isMongooseDocument(obj)) {
        const clonedDoc = obj.$clone();
        if (obj.__index != null) {
          clonedDoc.__index = obj.__index;
        }
        if (obj.__parentArray != null) {
          clonedDoc.__parentArray = options.parentArray ?? obj.__parentArray;
        }
        clonedDoc.$__setParent(options.parentDoc ?? obj.$__parent);
        return clonedDoc;
      }
      if (options.retainDocuments && getInheritedProperty(obj, '$isMongooseMap')) {
        const clonedParent = options.parentDoc ?? obj.$__parent;
        const MongooseMap = obj.constructor;
        const ret = new MongooseMap({}, obj.$__path, clonedParent, obj.$__schemaType);
        for (const [key, value] of obj) {
          ret.$__set(key, clone(value, { ...options, parentDoc: clonedParent }));
        }
        return ret;
      }
    }

    let ret;
    if (options?.json && typeof obj.toJSON === 'function') {
      ret = obj.toJSON(options);
    } else {
      ret = obj.toObject(options);
    }

    return ret;
  }

  // Check internal slots rather than constructor name for built-ins: plain objects like
  // `{ constructor: { name: 'RegExp' }, source: '.*' }` from JSON would otherwise become RegExps.
  if (isDate(obj)) {
    return new Date(obj.getTime());
  }
  if (isRegExp(obj)) {
    return cloneRegExp(obj);
  }

  const objConstructor = obj.constructor;

  if (objConstructor && getFunctionName(objConstructor) === 'Object') {
    // Spread documents (`{ ...doc }`) copy the document's `$__` and `_doc`
    if (getInheritedProperty(obj.$__, 'strictMode') != null && obj._doc != null) {
      return obj._doc;
    }
    return cloneObject(obj, options, isArrayChild, parent, key);
  }

  if (isBsonType(obj, 'ObjectId')) {
    if (options?.flattenObjectIds) {
      return obj.toJSON();
    }
    return new ObjectId(obj.id);
  }

  if (isBsonType(obj, 'Decimal128')) {
    if (options?.flattenDecimals) {
      return obj.toJSON();
    }
    return Decimal.fromString(obj.toString());
  }

  if (obj instanceof UUID) {
    if (options?.flattenUUIDs) {
      return obj.toJSON();
    }
    return new UUID(obj.buffer);
  }

  // object created with Object.create(null)
  if (!objConstructor && isObject(obj)) {
    return cloneObject(obj, options, isArrayChild, parent, key);
  }

  if (typeof obj === 'object' && obj[symbols.schemaTypeSymbol]) {
    return obj.clone();
  }

  // If we're cloning this object to go into a MongoDB command,
  // and there's a `toBSON()` function, assume this object will be
  // stored as a primitive in MongoDB and doesn't need to be cloned.
  if (options?.bson && typeof obj.toBSON === 'function') {
    return obj;
  }

  if (typeof obj.valueOf === 'function') {
    return obj.valueOf();
  }

  return cloneObject(obj, options, isArrayChild, parent, key);
}
module.exports = clone;

/*!
 * ignore
 */

function cloneObject(obj, options, isArrayChild, parent, parentKey) {
  const minimize = options?.minimize;
  const omitUndefined = options?.omitUndefined;
  const seen = options?._seen;
  const ret = {};
  let hasKeys;

  if (seen && seen.has(obj)) {
    return seen.get(obj);
  } else if (seen) {
    seen.set(obj, ret);
  } else {
    parent = trackObjectPath(obj, parent, parentKey);
  }
  if (trustedSymbol in obj && options?.copyTrustedSymbol !== false) {
    ret[trustedSymbol] = obj[trustedSymbol];
  }

  const keys = Object.keys(obj);
  const len = keys.length;

  for (let i = 0; i < len; ++i) {
    const key = keys[i];
    if (specialProperties.has(key)) {
      continue;
    }

    // Don't pass `isArrayChild` down
    const val = clone(obj[key], options, false, parent, key);

    if ((minimize === false || omitUndefined) && typeof val === 'undefined') {
      delete ret[key];
    } else if (minimize !== true || (typeof val !== 'undefined')) {
      hasKeys || (hasKeys = true);
      ret[key] = val;
    }
  }

  return minimize && !isArrayChild ? hasKeys && ret : ret;
}

function cloneArray(arr, options, parent, key) {
  const seen = options?._seen;
  if (seen && seen.has(arr)) {
    return seen.get(arr);
  }

  let i = 0;
  const len = arr.length;

  let ret = null;
  if (options?.retainDocuments) {
    // Use the cloned parent doc (options.parentDoc) when available so the new
    // array is wired up to the clone, not the source. Falling back to the
    // source's parent preserves the previous behavior for callers that don't
    // pass parentDoc.
    const newParent = options.parentDoc ?? (arr.isMongooseArray ? arr.$parent() : undefined);
    if (arr.isMongooseDocumentArray) {
      ret = new (arr.$schemaType().schema.base.Types.DocumentArray)([], arr.$path(), newParent, arr.$schemaType());
    } else if (arr.isMongooseArray) {
      ret = new (arr.$parent().schema.base.Types.Array)([], arr.$path(), newParent, arr.$schemaType());
    } else {
      ret = new Array(len);
    }
  } else {
    ret = new Array(len);
  }

  if (seen) {
    seen.set(arr, ret);
  } else {
    parent = trackObjectPath(arr, parent, key);
  }

  arr = isMongooseArray(arr) ? arr.__array : arr;
  if (ret.isMongooseDocumentArray) {
    // Create new options object to avoid mutating the shared options.
    // Subdocs need parentArray to point to their own cloned array.
    options = { ...options, parentArray: ret };
    // Skip change-tracking while populating the freshly cloned array: every
    // index assignment would otherwise call markModified on the cloned parent
    // doc and (before this guard) on the source parent doc.
    for (i = 0; i < len; ++i) {
      const doc = clone(arr[i], options, true, parent, i);
      // Document arrays can contain null entries, so only restamp actual subdocs.
      if (typeof doc?.$setIndex === 'function') {
        doc.$setIndex(i);
      }
      ret.set(i, doc, true);
    }
  } else {
    for (i = 0; i < len; ++i) {
      ret[i] = clone(arr[i], options, true, parent, i);
    }
  }

  return ret;
}

function cloneRegExp(regexp) {
  const ret = new RegExp(regexp.source, regexp.flags);

  if (ret.lastIndex !== regexp.lastIndex) {
    ret.lastIndex = regexp.lastIndex;
  }
  return ret;
}
