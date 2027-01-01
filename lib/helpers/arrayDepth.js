'use strict';

module.exports = arrayDepth;

function arrayDepth(arr) {
  if (!Array.isArray(arr)) {
    return { min: 0, max: 0, containsNonArrayItem: true };
  }
  if (arr.length === 0) {
    return { min: 1, max: 1, containsNonArrayItem: false };
  }
  // A single-element array like `[5]` still contains a non-array item, so
  // fall through to the recursive case below rather than reporting
  // `containsNonArrayItem: false`. Otherwise `[[5], [6]]` looks like it
  // contains no non-array items and nested-array casting does not wrap it
  // as a whole, splitting it into `[[[5]], [[6]]]` for a `[[[Number]]]`
  // path instead of preserving the grouping as `[[[5], [6]]]`.

  const res = arrayDepth(arr[0]);

  for (let i = 1; i < arr.length; ++i) {
    const _res = arrayDepth(arr[i]);
    if (_res.min < res.min) {
      res.min = _res.min;
    }
    if (_res.max > res.max) {
      res.max = _res.max;
    }
    res.containsNonArrayItem = res.containsNonArrayItem || _res.containsNonArrayItem;
  }

  res.min = res.min + 1;
  res.max = res.max + 1;

  return res;
}
