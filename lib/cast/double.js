'use strict';

const assert = require('assert');
const BSON = require('mongodb/lib/bson');
const isBsonType = require('../helpers/isBsonType');

/**
 * Given a value, cast it to a IEEE 754-2008 floating point, or throw an `Error` if the value
 * cannot be casted. `null`, `undefined`, and `NaN` are considered valid inputs.
 *
 * @param {any} value
 * @return {number}
 * @throws {Error} if `value` does not represent a IEEE 754-2008 floating point. If casting from a string, see [BSON Double.fromString API documentation](https://mongodb.github.io/node-mongodb-native/Next/classes/BSON.Double.html#fromString)
 * @api private
 */

module.exports = function castDouble(val) {
  if (val == null || val === '') {
    return null;
  }

  let coercedVal;
  if (isBsonType(val, 'Long')) {
    coercedVal = val.toNumber();
  } else if (typeof val === 'string') {
    try {
      coercedVal = BSON.Double.fromString(val);
      return coercedVal;
    } catch {
      assert.ok(false);
    }
  } else if (typeof val === 'object') {
    if (Array.isArray(val)) {
      // `[5].valueOf()` returns the array itself, so without this guard a
      // single-element or empty array would fall through to `Number(tempVal)`
      // below and silently coerce instead of throwing.
      assert.ok(false);
    }
    const tempVal = val.valueOf() ?? val.toString();
    // ex: { a: 'im an object, valueOf: () => 'helloworld' } // throw an error
    if (typeof tempVal === 'string') {
      try {
        coercedVal = BSON.Double.fromString(tempVal);
        return coercedVal;
      } catch {
        assert.ok(false);
      }
    } else {
      coercedVal = Number(tempVal);
    }
  } else {
    coercedVal = Number(val);
  }

  if (Number.isNaN(coercedVal) &&
      typeof val !== 'number' &&
      !(val instanceof Number) &&
      !isBsonType(val, 'Double')) {
    // `NaN` itself is a valid Double value, but a non-numeric value like a
    // plain object, a function, or an invalid Date should not silently
    // become `Double(NaN)`: `Number({})` is `NaN`, so without this guard
    // such values slip through instead of throwing a cast error, unlike
    // non-numeric strings and arrays above.
    assert.ok(false);
  }

  return new BSON.Double(coercedVal);
};
