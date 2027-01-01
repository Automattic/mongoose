'use strict';

const assert = require('assert');
const isBsonType = require('../helpers/isBsonType');
const ObjectId = require('../types/objectid');

module.exports = function castObjectId(value) {
  if (value == null) {
    return value;
  }

  if (isBsonType(value, 'ObjectId')) {
    return value;
  }

  if (Array.isArray(value)) {
    // An array's `toString()` joins its elements, so without this guard a
    // single-element array like `['507f1f77bcf86cd799439011']` (or a nested
    // array wrapping one) silently casts to that ObjectId through the
    // `value.toString()` path below. Query casting already turns an array
    // value for a path into `$in` before reaching this caster, so an array
    // here is never a valid single ObjectId.
    assert.ok(false);
  }

  if (value._id) {
    if (isBsonType(value._id, 'ObjectId')) {
      return value._id;
    }
    if (value._id.toString instanceof Function) {
      return new ObjectId(value._id.toString());
    }
  }

  if (value.toString instanceof Function) {
    return new ObjectId(value.toString());
  }

  return new ObjectId(value);
};
