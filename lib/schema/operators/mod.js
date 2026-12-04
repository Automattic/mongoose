/*!
 * Module requirements.
 */

'use strict';

const CastError = require('../../error/cast');

/**
 * Casts the `[divisor, remainder]` argument of `$mod`. MongoDB applies `$mod`
 * to any numeric field, and the divisor and remainder are plain numbers
 * whatever the field's own type.
 *
 * @param {any} val
 * @api private
 */

function handleMod(val) {
  const _this = this;
  if (!Array.isArray(val)) {
    return [_castNumber(_this.path, val)];
  }
  return val.map(function(v) {
    return _castNumber(_this.path, v);
  });
}

/*!
 * ignore
 */

function _castNumber(path, num) {
  const v = Number(num);
  if (isNaN(v)) {
    throw new CastError('number', num, path);
  }
  return v;
}

module.exports = handleMod;
