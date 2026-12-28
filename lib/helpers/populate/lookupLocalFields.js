'use strict';

module.exports = function lookupLocalFields(cur, path, val) {
  if (cur == null) {
    return cur;
  }

  if (cur._doc != null) {
    cur = cur._doc;
  }

  if (arguments.length >= 3) {
    if (typeof cur !== 'object') {
      return void 0;
    }
    if (val === void 0) {
      return void 0;
    }
    if (cur.$isMongooseMap && !cur.$__schemaType.$isSingleNested) {
      // Skip `set()` because populating a value should not mark it as modified. `set()` throws
      // an error for single nested subdocs, which can't be populated underneath a map.
      cur.$init(path, val);
    } else if (cur instanceof Map) {
      cur.set(path, val);
    } else {
      cur[path] = val;
    }
    return val;
  }


  // Support populating paths under maps using `map.$*.subpath`
  if (path === '$*') {
    return cur instanceof Map ?
      Array.from(cur.values()) :
      Object.keys(cur).map(key => cur[key]);
  }

  if (cur instanceof Map) {
    return cur.get(path);
  }

  return cur[path];
};
