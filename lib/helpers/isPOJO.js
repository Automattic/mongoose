'use strict';

module.exports = function isPOJO(arg) {
  if (arg == null || typeof arg !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(arg);
  // Prototype may be null if you used `Object.create(null)`
  if (proto === Object.prototype || proto === null) {
    return true;
  }
  // Fall back to checking the constructor name to support objects from other realms,
  // like Jest or `vm` contexts, which have a different `Object.prototype`.
  // Checking `proto`'s constructor is safe because `getPrototypeOf()`
  // explicitly crosses the boundary from object data to object metadata.
  // Every realm's `Object.prototype` has a null prototype, which rules out
  // instances of user-defined classes named `Object`.
  return typeof proto.constructor === 'function' &&
    proto.constructor.name === 'Object' &&
    Object.getPrototypeOf(proto) === null;
};
