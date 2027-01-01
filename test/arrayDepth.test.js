'use strict';

const assert = require('assert');
const arrayDepth = require('../lib/helpers/arrayDepth');
const mongoose = require('../');

const Schema = mongoose.Schema;

describe('arrayDepth', function() {
  it('reports a non-array item in a single-element array', function() {
    assert.deepStrictEqual(arrayDepth([5]), { min: 1, max: 1, containsNonArrayItem: true });
    assert.deepStrictEqual(arrayDepth([[5], [6]]), { min: 2, max: 2, containsNonArrayItem: true });
    assert.deepStrictEqual(arrayDepth([[], [6]]), { min: 2, max: 2, containsNonArrayItem: true });
  });

  it('still reports no non-array items for empty nested arrays', function() {
    assert.deepStrictEqual(arrayDepth([]), { min: 1, max: 1, containsNonArrayItem: false });
    assert.deepStrictEqual(arrayDepth([[]]), { min: 2, max: 2, containsNonArrayItem: false });
    assert.deepStrictEqual(arrayDepth([[], []]), { min: 2, max: 2, containsNonArrayItem: false });
  });

  it('preserves grouping when casting single-element inner arrays to a nested array path', function() {
    const schema = new Schema({ x: [[[Number]]] });
    const Test = mongoose.model('ArrayDepthNested', schema);

    // Each inner array has a single element. The value is one level
    // shallower than the path, so it should be wrapped as a whole,
    // like `[[5, 6], [7]]` already is, rather than wrapping each
    // inner array separately.
    const doc = new Test({ x: [[5], [6]] });
    assert.deepStrictEqual(doc.x.toObject(), [[[5], [6]]]);

    const doc2 = new Test({ x: [[], [6]] });
    assert.deepStrictEqual(doc2.x.toObject(), [[[], [6]]]);

    const doc3 = new Test({ x: [[5, 6], [7]] });
    assert.deepStrictEqual(doc3.x.toObject(), [[[5, 6], [7]]]);
  });
});
