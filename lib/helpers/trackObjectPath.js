'use strict';

const MongooseError = require('../error/mongooseError');

/**
 * Track just the current branch so siblings can share a value. Only build
 * the dotted path if we find a reference back to an ancestor.
 *
 * @api private
 */
module.exports = function trackObjectPath(value, parent, key) {
  for (let ancestor = parent; ancestor != null; ancestor = ancestor.parent) {
    if (ancestor.value === value) {
      let path = key;
      for (let p = parent; p != null && p.key != null; p = p.parent) {
        path = p.key + '.' + path;
      }
      throw new MongooseError(`Circular reference detected at path "${path}"`);
    }
  }
  return { value, parent, key };
};
