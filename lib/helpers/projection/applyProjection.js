'use strict';

const hasIncludedChildren = require('./hasIncludedChildren');
const isExclusive = require('./isExclusive');
const isInclusive = require('./isInclusive');
const isPOJO = require('../../utils').isPOJO;

module.exports = function applyProjection(doc, projection, _hasIncludedChildren) {
  if (projection == null) {
    return doc;
  }
  if (doc == null) {
    return doc;
  }

  let exclude = null;
  if (isInclusive(projection)) {
    exclude = false;
  } else if (isExclusive(projection)) {
    exclude = true;
  }

  if (exclude == null) {
    return doc;
  } else if (exclude) {
    _hasIncludedChildren = _hasIncludedChildren || hasIncludedChildren(projection);
    return applyExclusiveProjection(doc, projection, _hasIncludedChildren);
  } else {
    _hasIncludedChildren = _hasIncludedChildren || hasIncludedChildren(projection);
    return applyInclusiveProjection(doc, projection, _hasIncludedChildren);
  }
};

function applyExclusiveProjection(doc, projection, hasIncludedChildren, projectionLimb, prefix) {
  if (doc == null || typeof doc !== 'object') {
    return doc;
  }
  if (Array.isArray(doc)) {
    return doc.map(el => applyExclusiveProjection(el, projection, hasIncludedChildren, projectionLimb, prefix));
  }
  const ret = { ...doc };
  projectionLimb = prefix ? (projectionLimb || {}) : projection;

  for (const key of Object.keys(ret)) {
    const fullPath = prefix ? prefix + '.' + key : key;
    if (Object.hasOwn(projection, fullPath) || Object.hasOwn(projectionLimb, key)) {
      const nestedProjection = getNestedProjection(projection[fullPath], projectionLimb[key]);
      if (nestedProjection != null) {
        ret[key] = applyExclusiveProjection(ret[key], projection, hasIncludedChildren, nestedProjection, fullPath);
      } else if (!projection[fullPath] && !projectionLimb[key]) {
        delete ret[key];
      }
    } else if (hasIncludedChildren[fullPath]) {
      ret[key] = applyExclusiveProjection(ret[key], projection, hasIncludedChildren, projectionLimb[key], fullPath);
    }
  }
  return ret;
}

function applyInclusiveProjection(doc, projection, hasIncludedChildren, projectionLimb, prefix) {
  if (doc == null || typeof doc !== 'object') {
    return doc;
  }
  if (Array.isArray(doc)) {
    return doc.map(el => applyInclusiveProjection(el, projection, hasIncludedChildren, projectionLimb, prefix));
  }
  const ret = { ...doc };
  projectionLimb = prefix ? (projectionLimb || {}) : projection;

  for (const key of Object.keys(ret)) {
    const fullPath = prefix ? prefix + '.' + key : key;
    if (Object.hasOwn(projection, fullPath) || Object.hasOwn(projectionLimb, key)) {
      const nestedProjection = getNestedProjection(projection[fullPath], projectionLimb[key]);
      if (nestedProjection != null) {
        ret[key] = applyInclusiveProjection(ret[key], projection, hasIncludedChildren, nestedProjection, fullPath);
      } else if (!projection[fullPath] && !projectionLimb[key]) {
        delete ret[key];
      }
      continue;
    } else if (projection[fullPath + '.$'] === 1 || projection[fullPath + '.$'] === true) {
      // Positional projection selects the matching array element as a whole
      continue;
    } else if (hasIncludedChildren[fullPath]) {
      ret[key] = applyInclusiveProjection(ret[key], projection, hasIncludedChildren, projectionLimb[key], fullPath);
    } else if (fullPath === '_id') {
      // Like MongoDB, keep top-level `_id` unless the projection excludes it
      continue;
    } else {
      delete ret[key];
    }
  }
  return ret;
}

/*!
 * Returns the nested projection for a path, merging the dotted-path form
 * (`{ 'x.nested': { a: 1 } }`) with the nested-object form
 * (`{ x: { nested: { a: 1 } } }`). Returns null if neither form is a nested
 * projection: values with `$` keys like `{ $elemMatch: { x: 1 } }`,
 * `{ $slice: 1 }`, and `{ $meta: 'textScore' }` select the field as a whole
 * rather than projecting its subpaths.
 */

function getNestedProjection(dottedValue, limbValue) {
  const dotted = isNestedProjection(dottedValue) ? dottedValue : null;
  const limb = isNestedProjection(limbValue) ? limbValue : null;
  if (dotted != null && limb != null) {
    return { ...limb, ...dotted };
  }
  return dotted ?? limb;
}

function isNestedProjection(value) {
  return isPOJO(value) && !Object.keys(value).some(key => key[0] === '$');
}
