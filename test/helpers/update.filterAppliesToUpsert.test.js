'use strict';

const assert = require('assert');

require('../common'); // required for side-effect setup (so that the default driver is set-up)
const Document = require('../../lib/document');
const Schema = require('../../lib/schema');
const filterAppliesToUpsert = require('../../lib/helpers/update/filterAppliesToUpsert');
const { BSONRegExp, DBRef, ObjectId } = require('mongodb/lib/bson');

describe('filterAppliesToUpsert', function() {
  it('ignores top-level operators', function() {
    assert.strictEqual(filterAppliesToUpsert('$and', [{ name: 'test' }]), false);
    assert.strictEqual(filterAppliesToUpsert('$or', [{ name: 'test' }]), false);
  });

  it('applies plain equality on primitives and non-POJO objects', function() {
    assert.strictEqual(filterAppliesToUpsert('name', 'test'), true);
    assert.strictEqual(filterAppliesToUpsert('age', 42), true);
    assert.strictEqual(filterAppliesToUpsert('deletedAt', null), true);
    assert.strictEqual(filterAppliesToUpsert('_id', new ObjectId()), true);
    assert.strictEqual(filterAppliesToUpsert('createdAt', new Date()), true);
    assert.strictEqual(filterAppliesToUpsert('tags', ['a', 'b']), true);
    assert.strictEqual(filterAppliesToUpsert('link', new DBRef('users', 1)), true);
  });

  it('applies POJOs without operators, including DBRef-like objects', function() {
    assert.strictEqual(filterAppliesToUpsert('address', { city: 'test' }), true);
    assert.strictEqual(filterAppliesToUpsert('address', {}), true);
    assert.strictEqual(filterAppliesToUpsert('address', Object.assign(Object.create(null), { city: 'test' })), true);
    assert.strictEqual(filterAppliesToUpsert('link', { $ref: 'users', $id: 1 }), true);
    assert.strictEqual(filterAppliesToUpsert('link', { $ref: 'users', $id: 1, $db: 'test' }), true);
  });

  it('applies cast subdocuments and maps despite their `$__` keys', function() {
    const schema = new Schema({
      address: new Schema({ city: String }, { _id: false }),
      labels: { type: Map, of: String }
    });
    const doc = new Document({ address: { city: 'test' }, labels: { key: 'test' } }, schema);

    assert.ok(Object.keys(doc.address).some(key => key.startsWith('$__')));
    assert.ok(Object.keys(doc.labels).some(key => key.startsWith('$__')));
    assert.strictEqual(filterAppliesToUpsert('address', doc.address), true);
    assert.strictEqual(filterAppliesToUpsert('labels', doc.labels), true);
  });

  it('does not apply regular expressions', function() {
    assert.strictEqual(filterAppliesToUpsert('name', /test/), false);
    assert.strictEqual(filterAppliesToUpsert('name', new BSONRegExp('test')), false);
  });

  it('applies $eq, single-element $in, and single-element $all', function() {
    assert.strictEqual(filterAppliesToUpsert('name', { $eq: 'test' }), true);
    assert.strictEqual(filterAppliesToUpsert('name', { $in: ['test'] }), true);
    assert.strictEqual(filterAppliesToUpsert('tags', { $all: ['a'] }), true);
  });

  it('does not apply $in or $all with multiple elements, regular expressions, or non-array values', function() {
    assert.strictEqual(filterAppliesToUpsert('name', { $in: ['a', 'b'] }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $in: [] }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $in: [/test/] }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $in: [new BSONRegExp('test')] }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $in: 'test' }), false);
    assert.strictEqual(filterAppliesToUpsert('tags', { $all: ['a', 'b'] }), false);
    assert.strictEqual(filterAppliesToUpsert('tags', { $all: [/a/] }), false);
    assert.strictEqual(filterAppliesToUpsert('tags', { $all: [new BSONRegExp('a')] }), false);
    assert.strictEqual(filterAppliesToUpsert('tags', { $all: 'a' }), false);
  });

  it('does not apply $all with $elemMatch', function() {
    assert.strictEqual(filterAppliesToUpsert('items', { $all: [{ $elemMatch: { qty: 1 } }] }), false);
  });

  it('does not apply other operators', function() {
    assert.strictEqual(filterAppliesToUpsert('age', { $gt: 18 }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $ne: 'test' }), false);
    assert.strictEqual(filterAppliesToUpsert('deletedAt', { $exists: false }), false);
    assert.strictEqual(filterAppliesToUpsert('name', { $regex: 'test' }), false);
    assert.strictEqual(filterAppliesToUpsert('age', { $gte: 18, $lte: 65 }), false);
  });
});
