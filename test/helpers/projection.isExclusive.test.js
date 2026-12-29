'use strict';

const assert = require('assert');

require('../common'); // required for side-effect setup (so that the default driver is set-up)
const isExclusive = require('../../lib/helpers/projection/isExclusive');

describe('isExclusive', function() {
  it('handles $elemMatch (gh-14893)', function() {
    assert.strictEqual(isExclusive({ field: { $elemMatch: { test: new Date('2024-06-01') } }, otherProp: 1 }), false);
  });

  it('does not look inside $elemMatch', function() {
    assert.strictEqual(isExclusive({ arr: { $elemMatch: { qty: { $gt: 0 } } } }), false);
    assert.strictEqual(isExclusive({ _id: 1, arr: { $elemMatch: { qty: { $gt: 0 } } } }), false);
    assert.strictEqual(isExclusive({ arr: { $elemMatch: { flag: false } }, name: 0 }), true);
  });

  it('only treats top-level `_id` as special', function() {
    assert.strictEqual(isExclusive({ _id: 1, name: 0 }), true);
    assert.strictEqual(isExclusive({ _id: 0, name: 1 }), false);
    assert.strictEqual(isExclusive({ _id: 0 }), true);
    assert.strictEqual(isExclusive({ _id: 1 }), false);
    assert.strictEqual(isExclusive({ _id: 0, score: { $meta: 'textScore' } }), true);
    assert.strictEqual(isExclusive({ sub: { _id: 1, name: 0 } }), false);
    assert.strictEqual(isExclusive({ arr: { $elemMatch: { _id: 1, flag: false } } }), false);
  });

  it('handles plus paths, minus paths, undefined, and empty nested projections', function() {
    assert.strictEqual(isExclusive({ '-password': 0 }), true);
    assert.strictEqual(isExclusive({ _id: 1, '-password': 0 }), false);
    assert.strictEqual(isExclusive({ '-password': 0, name: 1 }), false);
    assert.strictEqual(isExclusive({ '+password': 1, name: 0 }), true);
    assert.strictEqual(isExclusive({ _id: 0, '+password': 1 }), true);
    assert.strictEqual(isExclusive({ _id: 1, name: undefined }), false);
    assert.strictEqual(isExclusive({ nested: {}, name: 0 }), true);
  });

  it('treats `null` and `undefined` as inclusive literals', function() {
    assert.strictEqual(isExclusive({ _id: 0, name: null }), false);
    assert.strictEqual(isExclusive({ name: null }), false);
    assert.strictEqual(isExclusive({ _id: 0, name: undefined }), false);
    assert.strictEqual(isExclusive({ _id: null }), false);
    assert.strictEqual(isExclusive({ sub: { name: null } }), false);
  });
});
