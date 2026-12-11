'use strict';

const specialProperties = new Set(['__proto__', 'constructor', 'prototype']);

const hasOwnProperty = Object.prototype.hasOwnProperty;

// Explicit `hasOwnProperty()` checks rather than looping over `Object.keys(obj)`, so the cost
// doesn't scale with the number of keys in `obj`
specialProperties.hasSpecialProperties = function hasSpecialProperties(obj) {
  return hasOwnProperty.call(obj, '__proto__') ||
    hasOwnProperty.call(obj, 'constructor') ||
    hasOwnProperty.call(obj, 'prototype');
};

// Returns `obj` if it has no own special properties, otherwise a shallow copy without them.
// Object rest excludes keys by name, so it also skips an own `__proto__` key.
specialProperties.withoutSpecialProperties = function withoutSpecialProperties(obj) {
  if (!specialProperties.hasSpecialProperties(obj)) {
    return obj;
  }
  // eslint-disable-next-line no-unused-vars
  const { ['__proto__']: _proto, constructor, prototype, ...ret } = obj;
  return ret;
};

module.exports = specialProperties;
