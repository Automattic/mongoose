'use strict';

const isBsonType = require('../isBsonType');
const isOperator = require('../query/isOperator');
const isPOJO = require('../isPOJO');

/**
 * Returns true if MongoDB copies the filter condition `{ [path]: value }` into
 * the document it inserts on upsert. Mirrors the server: plain equality, `$eq`,
 * single-element `$in`, and single-element `$all`, but not regular expressions.
 * Cast subdocuments, maps, and DBRef-like `{ $ref, $id }` objects are equality.
 *
 * @param {string} path
 * @param {any} value
 * @return {boolean}
 * @api private
 */

module.exports = function filterAppliesToUpsert(path, value) {
  if (path.charAt(0) === '$' || isRegExp(value)) {
    return false;
  }
  // Only POJOs can hold query operators: cast subdocs and maps have `$__` keys
  if (!isPOJO(value)) {
    return true;
  }
  const keys = Object.keys(value);
  const numKeys = keys.length;
  let hasOperator = false;
  for (let i = 0; i < numKeys; ++i) {
    if (isOperator(keys[i])) {
      hasOperator = true;
      break;
    }
  }
  return !hasOperator ||
    Object.hasOwn(value, '$eq') ||
    (Object.hasOwn(value, '$in') && Array.isArray(value.$in) && value.$in.length === 1 && !isRegExp(value.$in[0])) ||
    (Object.hasOwn(value, '$all') && Array.isArray(value.$all) && value.$all.length === 1 && !isRegExp(value.$all[0]) &&
      !(value.$all[0] != null && typeof value.$all[0] === 'object' && Object.hasOwn(value.$all[0], '$elemMatch')));
};

function isRegExp(value) {
  return value instanceof RegExp || isBsonType(value, 'BSONRegExp');
}
