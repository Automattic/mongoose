'use strict';

const assert = require('assert');
const isPathExcluded = require('../../lib/helpers/projection/isPathExcluded');
const isPathSelectedInclusive = require('../../lib/helpers/projection/isPathSelectedInclusive');
const isSubpath = require('../../lib/helpers/projection/isSubpath');

describe('isSubpath', function() {
  it('handles single-part paths', function(done) {
    assert.equal(isSubpath('a', 'a'), true);
    assert.equal(isSubpath('a', 'b'), false);

    done();
  });

  it('handles multi-part paths', function(done) {
    assert.equal(isSubpath('a.b.c', 'a.b.c'), true);
    assert.equal(isSubpath('a.c.b', 'a.b.c'), false);
    assert.equal(isSubpath('a', 'a.b.c'), true);
    assert.equal(isSubpath('a.b.c', 'a'), false);

    done();
  });
});

describe('isPathSelectedInclusive', function() {
  it('handles single-part paths', function() {
    assert.equal(isPathSelectedInclusive({ a: 1 }, 'a'), true);
    assert.equal(isPathSelectedInclusive({ a: 1 }, 'b'), false);
    assert.equal(isPathSelectedInclusive({}, 'a'), false);
  });

  it('handles dotted paths', function() {
    assert.equal(isPathSelectedInclusive({ 'a.b': 1 }, 'a.b'), true);
    assert.equal(isPathSelectedInclusive({ 'a.b.c': 1 }, 'a.b.c'), true);
    assert.equal(isPathSelectedInclusive({ 'a.b': 1 }, 'a.c'), false);
    assert.equal(isPathSelectedInclusive({ 'a.b': 1 }, 'b'), false);
  });

  it('treats a selected ancestor as selecting its subpaths', function() {
    assert.equal(isPathSelectedInclusive({ a: 1 }, 'a.b'), true);
    assert.equal(isPathSelectedInclusive({ 'a.b': 1 }, 'a.b.c'), true);
    assert.equal(isPathSelectedInclusive({ 'a.b.c': 1 }, 'a.b'), false);
  });
});

describe('isPathExcluded', function() {
  it('handles exclusive projections', function() {
    assert.equal(isPathExcluded({ name: 0 }, 'name'), true);
    assert.equal(isPathExcluded({ name: 0 }, 'kind'), false);
    assert.equal(isPathExcluded({ name: 0, _id: 0 }, 'kind'), false);
  });

  it('handles inclusive projections', function() {
    assert.equal(isPathExcluded({ name: 1 }, 'name'), false);
    assert.equal(isPathExcluded({ name: 1 }, 'kind'), true);
    assert.equal(isPathExcluded({ name: 1, item: 1 }, 'kind'), true);
    assert.equal(isPathExcluded({ _id: 0, name: 1 }, 'kind'), true);
    assert.equal(isPathExcluded({ name: true }, 'kind'), true);
  });

  it('handles parents and children of the path in inclusive projections', function() {
    assert.equal(isPathExcluded({ meta: 1 }, 'meta.kind'), false);
    assert.equal(isPathExcluded({ 'meta.kind': 1 }, 'meta'), false);
    assert.equal(isPathExcluded({ 'meta.other': 1 }, 'meta.kind'), true);
    assert.equal(isPathExcluded({ 'items.$': 1 }, 'items.kind'), false);
    assert.equal(isPathExcluded({ items: { $elemMatch: { kind: 'a' } } }, 'items.kind'), false);
    assert.equal(isPathExcluded({ meta: { kind: 1 } }, 'meta.kind'), false);
  });

  it('treats literal values in inclusive projections as excluding the stored value', function() {
    assert.equal(isPathExcluded({ text: 1, city: null }, 'city'), true);
    assert.equal(isPathExcluded({ text: 1, city: 'foobar' }, 'city'), true);
  });

  it('ignores inherited keys in inclusive projections', function() {
    assert.equal(isPathExcluded({ text: 1 }, 'constructor'), true);
  });

  it('ignores projections that do not define inclusion or exclusion', function() {
    assert.equal(isPathExcluded({ comments: { $slice: 5 } }, 'kind'), false);
    assert.equal(isPathExcluded(null, 'kind'), false);
  });
});
