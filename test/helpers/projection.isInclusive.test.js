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
});
