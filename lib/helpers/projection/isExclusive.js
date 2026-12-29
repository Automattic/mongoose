'use strict';

const isDefiningProjection = require('./isDefiningProjection');
const isPOJO = require('../isPOJO');

/*!
 * Returns true if `projection` is exclusive, false if inclusive, or null if
 * `projection` doesn't define inclusive vs exclusive. Set `isNested` for
 * sub-projections, where `_id` isn't special.
 */

module.exports = function isExclusive(projection, isNested) {
  if (projection == null) {
    return null;
  }

  const keys = Object.keys(projection);
  let includesId = null;
  let hasElemMatch = false;
  let hasMinusPath = false;
  for (let ki = 0; ki < keys.length; ++ki) {
    const key = keys[ki];
    // Plus paths can't define the projection (see gh-7050)
    if (key[0] === '+') {
      continue;
    }
    // Minus paths are exclusions unless the rest of the projection is inclusive,
    // because `applyPaths()` may use them to exclude `select: true` paths from an inclusive projection
    if (key[0] === '-') {
      hasMinusPath = true;
      continue;
    }
    const val = projection[key];
    // `null` and `undefined` are literal values for MongoDB, which make the projection inclusive
    if (val == null) {
      return false;
    }
    // Skip `$meta` and `$slice`, because they don't define the projection
    if (!isDefiningProjection(val)) {
      continue;
    }
    // `$elemMatch` is inclusive on its own, but MongoDB treats `{ arr: { $elemMatch }, name: 0 }` as exclusive
    if (val.$elemMatch != null) {
      hasElemMatch = true;
      continue;
    }
    // Top-level `_id: 1` is also allowed in exclusive projections, like `{ name: 0, _id: 1 }`
    if (!isNested && key === '_id' && !isPOJO(val)) {
      includesId = !!val;
      continue;
    }
    const exclude = isPOJO(val) ? isExclusive(val, true) : !val;
    if (exclude != null) {
      return exclude;
    }
  }

  if (hasElemMatch || includesId === true) {
    return false;
  }
  if (hasMinusPath || includesId === false) {
    return true;
  }
  return null;
};
