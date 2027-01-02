'use strict';

const isBsonType = require('../helpers/isBsonType');
const assert = require('assert');

/**
 * Given a value, cast it to a Int32, or throw an `Error` if the value
 * cannot be casted. `null` and `undefined` are considered valid.
 *
 * @param {any} value
 * @return {number}
 * @throws {Error} if `value` does not represent an integer, or is outside the bounds of an 32-bit integer.
 * @api private
 */

module.exports = function castInt32(val) {
  if (val == null) {
    return val;
  }
  if (typeof val === 'string' && val.trim() === '') {
    // Empty and whitespace-only strings cast to null, like '' always has,
    // instead of silently becoming 0 via Number() / BigInt() coercion.
    return null;
  }
  if (Array.isArray(val)) {
    // `Number([5])` is `5` and `Number([])` is `0`, so without this guard a
    // single-element or empty array would silently coerce instead of throwing,
    // unlike every other array input and unlike `castNumber()`'s own guard.
    assert.ok(false);
  }

  const coercedVal = isBsonType(val, 'Long') ? val.toNumber() : Number(val);

  const INT32_MAX = 0x7FFFFFFF;
  const INT32_MIN = -0x80000000;

  if (coercedVal === (coercedVal | 0) &&
      coercedVal >= INT32_MIN &&
      coercedVal <= INT32_MAX
  ) {
    return coercedVal;
  }
  assert.ok(false);
};
