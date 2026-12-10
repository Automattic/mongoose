'use strict';

const isDefiningProjection = require('./isDefiningProjection');
const isInclusive = require('./isInclusive');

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
    // by one of its children
    let cur = '';
    for (const piece of path.split('.')) {
      cur = cur.length ? cur + '.' + piece : piece;
      if (projection[cur] || projection[cur + '.$']) {
        return false;
      }
    }
    const prefix = path + '.';
    return !Object.keys(projection).some(key => key.startsWith(prefix) && projection[key]);
  }

  const paths = Object.keys(projection);
  for (const _path of paths) {
    if (isDefiningProjection(projection[_path])) {
      return projection[path] === 0;
    }
  }

  return false;
};
