'use strict';

const assert = require('assert');

require('../common'); // required for side-effect setup (so that the default driver is set-up)
const isInclusive = require('../../lib/helpers/projection/isInclusive');

describe('isInclusive', function() {
  it('handles $elemMatch (gh-14893)', function() {
    assert.strictEqual(isInclusive({ field: { $elemMatch: { test: new Date('2024-06-01') } }, otherProp: 1 }), true);
  });

  it('does not treat `_id: 1` in an exclusive projection as inclusive', function() {
    assert.strictEqual(isInclusive({ name: 0, _id: 1 }), false);
    assert.strictEqual(isInclusive({ _id: 1, name: 0 }), false);
    assert.strictEqual(isInclusive({ _id: 1, nested: { name: 0 } }), false);
    assert.strictEqual(isInclusive({ _id: 1 }), true);
    assert.strictEqual(isInclusive({ _id: 1, name: 1 }), true);
    assert.strictEqual(isInclusive({ _id: 0, name: 1 }), true);
    assert.strictEqual(isInclusive({ _id: 0 }), false);
  });

  it('handles `_id: 1` with $elemMatch, minus paths, undefined, and empty nested projections', function() {
    assert.strictEqual(isInclusive({ _id: 1, arr: { $elemMatch: { qty: { $gt: 0 } } } }), true);
    assert.strictEqual(isInclusive({ arr: { $elemMatch: { flag: false } }, name: 0 }), false);
    assert.strictEqual(isInclusive({ _id: 1, '-password': 0 }), true);
    assert.strictEqual(isInclusive({ _id: 1, name: undefined }), true);
    assert.strictEqual(isInclusive({ _id: 1, nested: {} }), true);
    assert.strictEqual(isInclusive({ _id: 1, score: { $meta: 'textScore' }, arr: { $slice: 1 } }), true);
    assert.strictEqual(isInclusive({ name: 0, score: { $meta: 'textScore' }, _id: 1 }), false);
  });

  it('only treats top-level `_id` as special', function() {
    assert.strictEqual(isInclusive({ sub: { _id: 1, name: 0 } }), true);
    assert.strictEqual(isInclusive({ arr: { $elemMatch: { _id: 1, flag: false } } }), true);
  });

  it('treats `null` and `undefined` as inclusive literals', function() {
    assert.strictEqual(isInclusive({ _id: 0, name: null }), true);
    assert.strictEqual(isInclusive({ name: null }), true);
    assert.strictEqual(isInclusive({ _id: 0, name: undefined }), true);
    assert.strictEqual(isInclusive({ _id: null }), true);
    assert.strictEqual(isInclusive({ sub: { name: null } }), true);
  });
});
