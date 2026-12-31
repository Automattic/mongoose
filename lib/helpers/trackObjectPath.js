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
  let ancestors = null;
  if (depth < arrayDepth) {
    for (let p = parent; p != null; p = p.parent) {
      if (p.value === value) {
        throwCircularReference(parent, key);
      }
    }
  } else {
    ancestors = trackDeepPath(value, parent, key);
  }
  return { value, parent, key, depth: depth + 1, ancestors };
};

function trackDeepPath(value, parent, key) {
  let ancestors = parent.ancestors;
  if (ancestors == null) {
    ancestors = { values: [], seen: null };
    for (let p = parent; p != null; p = p.parent) {
      ancestors.values[p.depth - 1] = p.value;
    }
  }

  // Traversal is depth-first. Drop the previous sibling's branch before
  // checking the next child, without requiring callers to pop on return.
  const { values, seen } = ancestors;
  while (values.length > parent.depth) {
    const previous = values.pop();
    seen?.delete(previous);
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
  return ancestors;
}

function throwCircularReference(parent, key) {
  let path = key;
  for (let p = parent; p != null && p.key != null; p = p.parent) {
    path = p.key + '.' + path;
  }
  throw new MongooseError(`Circular reference detected at path "${path}"`);
}
