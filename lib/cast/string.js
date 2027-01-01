'use strict';

const CastError = require('../error/cast');

/**
 * Given a value, cast it to a string, or throw a `CastError` if the value
 * cannot be casted. `null` and `undefined` are considered valid.
 *
 * @param {any} value
 * @param {string} [path] optional the path to set on the CastError
 * @return {string|null|undefined}
 * @throws {CastError}
 * @api private
 */

module.exports = function castString(value, path) {
  // If null or undefined
  if (value == null) {
    return value;
  }

  // handle documents being passed
  if (typeof value?._id === 'string') {
    return value._id;
  }

  // Re: gh-647 and gh-3030, we're ok with casting using `toString()`
  // **unless** its the default Object.toString, because "[object Object]"
  // doesn't really qualify as useful data
  if (typeof value.toString === 'function' &&
      value.toString !== Object.prototype.toString &&
      !Array.isArray(value)) {
    const result = value.toString();
    // A custom `toString()` that returns a non-string would otherwise store
    // a value of the wrong type on a string path, so only accept strings.
    if (typeof result === 'string') {
      return result;
    }
  }

  throw new CastError('string', value, path);
};
