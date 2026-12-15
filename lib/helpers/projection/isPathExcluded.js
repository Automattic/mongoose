'use strict';

const isDefiningProjection = require('./isDefiningProjection');
const isInclusive = require('./isInclusive');
const isPOJO = require('../isPOJO');

/**
 * Determines if `path` is excluded by `projection`
 *
 * @param {object} projection
 * @param {string} path
 * @return {boolean}
 * @api private
 */

module.exports = function isPathExcluded(projection, path) {
  if (projection == null) {
    return false;
  }

  if (path === '_id') {
    return projection._id === 0;
  }

  if (isInclusive(projection)) {
    // An inclusive projection excludes every path that is not selected by
    // itself, by one of its parents (including a positional `parent.$`), or
    // by one of its children. Only `1`, `true`, and objects (nested projections,
    // `$elemMatch`, `$slice`) select a path: other values like `null` or
    // strings are literals that overwrite the stored value.
    return !Object.keys(projection).some(key => {
      const val = projection[key];
      if (val !== 1 && val !== true && !isPOJO(val)) {
        return false;
      }
      const selected = key.endsWith('.$') ? key.slice(0, -2) : key;
      return selected === path || path.startsWith(selected + '.') || selected.startsWith(path + '.');
    });
  }

  const paths = Object.keys(projection);
  for (const _path of paths) {
    if (isDefiningProjection(projection[_path])) {
      return projection[path] === 0;
    }
  }

  return false;
};
