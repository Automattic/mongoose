'use strict';

const MongooseError = require('../error/mongooseError');

// Avoid allocating a collection for short paths. For longer paths, scanning
// a compact array is cheaper than following parent pointers. Bound the scan
// so a deeply nested object doesn't require quadratic work.
const arrayDepth = 16;
const setDepth = 128;

/**
 * Track just the current branch so siblings can share a value. Only build
 * the dotted path if we find a reference back to an ancestor.
 *
 * @api private
 */
module.exports = function trackObjectPath(value, parent, key) {
  const depth = parent == null ? 0 : parent.depth;
  if (depth < arrayDepth) {
    for (let p = parent; p != null; p = p.parent) {
      if (p.value === value) {
        throwCircularReference(parent, key);
      }
    }
    return { value, parent, key, depth: depth + 1, ancestors: null };
  }

  const ancestors = parent.ancestors ?? collectAncestors(parent);
  const { values, seen } = ancestors;
  if (values.length > depth) {
    trimAncestors(ancestors, depth);
  }
  if (seen ? seen.has(value) : values.indexOf(value) !== -1) {
    throwCircularReference(parent, key);
  }
  values.push(value);
  if (seen) {
    seen.add(value);
  } else if (values.length === setDepth) {
    ancestors.seen = new Set(values);
  }
  return { value, parent, key, depth: depth + 1, ancestors };
};

function collectAncestors(parent) {
  const values = new Array(parent.depth);
  for (let p = parent; p != null; p = p.parent) {
    values[p.depth - 1] = p.value;
  }
  return { values, seen: null };
}

// Traversal is depth-first, so entries past the parent's depth belong to
// completed siblings. Remove them before checking the next child.
function trimAncestors({ values, seen }, depth) {
  while (values.length > depth) {
    const previous = values.pop();
    seen?.delete(previous);
  }
}

function throwCircularReference(parent, key) {
  let path = key;
  for (let p = parent; p != null && p.key != null; p = p.parent) {
    path = p.key + '.' + path;
  }
  throw new MongooseError(`Circular reference detected at path "${path}"`);
}
