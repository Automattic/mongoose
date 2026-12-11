/*!
 * Module requirements.
 */

'use strict';

const CastError = require('../../error/cast');
const castNumber = require('../../cast/number');

/**
 * Casts the `[divisor, remainder]` argument of `$mod`. MongoDB applies `$mod`
 * to any numeric field, and the divisor and remainder are plain numbers
 * whatever the field's own type, so they are cast the same way as for
 * `Number` paths.
 *
 * @param {any} val
 * @api private
 */

function handleMod(val) {
  const _this = this;
  if (!Array.isArray(val)) {
    return [_castModArgument(_this, val)];
  }
  return val.map(function(v) {
    return _castModArgument(_this, v);
  });
}

/*!
 * ignore
 */

function _castModArgument(schemaType, val) {
  try {
    return castNumber(val);
  } catch (err) {
    throw new CastError('Number', val, schemaType.path, err, schemaType);
  }
}

module.exports = handleMod;
