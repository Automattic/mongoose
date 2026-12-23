'use strict';

module.exports = function parentPaths(path) {
  let idx = path.indexOf('.');
  if (idx === -1) {
    return [path];
  }
  const ret = [];
  // Leading dots are empty pieces, like with `split('.')`
  let start = 0;
  while (idx === start) {
    ret.push('');
    idx = path.indexOf('.', ++start);
  }
  while (idx !== -1) {
    ret.push(path.slice(start, idx));
    idx = path.indexOf('.', idx + 1);
  }
  ret.push(path.slice(start));

  return ret;
};
