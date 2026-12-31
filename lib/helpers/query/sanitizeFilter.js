'use strict';

const MongooseError = require('../../error/mongooseError');
const hasDollarKeys = require('./hasDollarKeys');
const { logicalOperators } = require('../../filters/operators');
const trackObjectPath = require('../trackObjectPath');
const { trustedSymbol } = require('./trusted');

module.exports = function sanitizeFilter(filter) {
  return _sanitizeFilter(filter, trackObjectPath(filter));
};

function _sanitizeFilter(filter, branch) {
  if (filter == null || typeof filter !== 'object') {
    return filter;
  }
  if (Array.isArray(filter)) {
    for (let i = 0; i < filter.length; ++i) {
      const subfilter = filter[i];
      _sanitizeFilter(subfilter, trackObjectPath(subfilter, branch, i));
    }
    return filter;
  }

  const filterKeys = Object.keys(filter);
  for (const key of filterKeys) {
    const value = filter[key];
    if (value?.[trustedSymbol]) {
      continue;
    }
    if (logicalOperators.has(key)) {
      _sanitizeFilter(value, trackObjectPath(value, branch, key));
      continue;
    } else if (key[0] === '$') {
      throw new MongooseError(key + ' is not allowed with sanitizeFilter');
    }

    if (hasDollarKeys(value)) {
      const keys = Object.keys(value);
      if (keys.length === 1 && keys[0] === '$eq') {
        continue;
      }
      filter[key] = { $eq: filter[key] };
    }
  }

  return filter;
}
