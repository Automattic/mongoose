'use strict';

const mpath = require('mpath');

/**
 * Get the value of the child schema path `path` in the POJO `obj`. A path that
 * goes through a map, like `items.$*`, gives an array of the subdocuments in
 * the maps.
 *
 * @param {string} path path of the child schema, as in `schema.childSchemas`
 * @param {object} obj
 * @returns {*}
 */

module.exports = function getChildSchemaValue(path, obj) {
  if (path.indexOf('$*') === -1) {
    return mpath.get(path, obj);
  }

  let values = [obj];
  const pieces = path.split('.');
  for (const piece of pieces) {
    const next = [];
    for (const value of values) {
      if (value == null || typeof value !== 'object') {
        continue;
      }
      if (piece !== '$*') {
        next.push(mpath.get(piece, value));
      } else if (value instanceof Map) {
        next.push(...value.values());
      } else {
        next.push(...Object.values(value));
      }
    }
    values = next.flat(Infinity);
  }

  return values.filter(value => value != null);
};
