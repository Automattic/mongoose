'use strict';

const isDefiningProjection = require('./isDefiningProjection');
const isPOJO = require('../isPOJO');

/*!
 * Returns true if `projection` is inclusive.
 */

module.exports = function isInclusive(projection) {
  if (projection == null) {
    return false;
  }

  return isInclusiveInternal(projection, false) ?? false;
};

/*!
 * `isNested` is set for sub-projections, where `_id` isn't special. Returns `null`
 * if `projection` doesn't define inclusive vs exclusive.
 */

function isInclusiveInternal(projection, isNested) {
  const props = Object.keys(projection);
  const numProps = props.length;

  let includesId = false;
  let hasElemMatch = false;
  let excludesField = false;
  for (let i = 0; i < numProps; ++i) {
    const prop = props[i];
    // Plus paths can't define the projection (see gh-7050). Minus paths are resolved
    // in `applyPaths()`, potentially to exclude `select: true` paths from an inclusive projection
    if (prop[0] === '+' || prop[0] === '-') {
      continue;
    }
    const val = projection[prop];
    // `null` and `undefined` are literal values for MongoDB, which make the projection inclusive
    if (val == null) {
      return true;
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
    if (!isNested && prop === '_id' && !isPOJO(val)) {
      includesId = !!val;
      continue;
    }
    const inclusive = isPOJO(val) ? isInclusiveInternal(val, true) : !!val;
    if (inclusive) {
      return true;
    }
    if (inclusive === false) {
      excludesField = true;
    }
  }

  if (excludesField) {
    return false;
  }
  if (includesId || hasElemMatch) {
    return true;
  }
  return null;
}
