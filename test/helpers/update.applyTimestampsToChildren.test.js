'use strict';

const Schema = require('../../lib/schema');
const applyTimestampsToChildren = require('../../lib/helpers/update/applyTimestampsToChildren');
const assert = require('assert');

describe('applyTimestampsToChildren', function() {
  it('applies timestamps to nested subdocs within a $push (gh-11775)', function() {
    const update = {
      $push: {
        l1: {
          l2: {
            prop: 'test'
          }
        }
      }
    };
    const now = new Date('2016-01-01');
    const schema = new Schema({
      l1: [new Schema({ l2: new Schema({ prop: String }, { timestamps: true }) }, { timestamps: true })]
    });
    applyTimestampsToChildren(now, update, schema);

    assert.equal(update.$push.l1.l2.createdAt.valueOf(), now.valueOf());
    assert.equal(update.$push.l1.l2.updatedAt.valueOf(), now.valueOf());
  });

  describe('with triply nested subdocs (gh-8799)', function() {
    const now = new Date('2016-01-01');
    let schema;

    beforeEach(function() {
      const l3 = new Schema({ prop: String }, { timestamps: true });
      const l2 = new Schema({ l3, l3Arr: [l3] }, { timestamps: true });
      const l1 = new Schema({ l2, l2Arr: [l2] }, { timestamps: true });
      schema = new Schema({ l1, l1Arr: [l1] });
    });

    it('sets updatedAt on every ancestor when setting a dotted path', function() {
      const update = { $set: { 'l1.l2.l3.prop': 'test' } };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $set: {
          'l1.l2.l3.prop': 'test',
          'l1.l2.l3.updatedAt': now,
          'l1.l2.updatedAt': now,
          'l1.updatedAt': now
        }
      });
    });

    it('sets updatedAt on every ancestor when setting a path underneath document arrays', function() {
      const update = { $set: { 'l1Arr.0.l2Arr.$[].l3Arr.$[el].prop': 'test' } };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $set: {
          'l1Arr.0.l2Arr.$[].l3Arr.$[el].prop': 'test',
          'l1Arr.0.l2Arr.$[].l3Arr.$[el].updatedAt': now,
          'l1Arr.0.l2Arr.$[].updatedAt': now,
          'l1Arr.0.updatedAt': now
        }
      });
    });

    it('sets createdAt and updatedAt at every level when setting the top-level subdoc', function() {
      const update = { $set: { l1: { l2: { l3: { prop: 'test' } } } } };
      applyTimestampsToChildren(now, update, schema);

      const timestamps = { createdAt: now, updatedAt: now };
      assert.deepStrictEqual(update, {
        $set: { l1: { l2: { l3: { prop: 'test', ...timestamps }, ...timestamps }, ...timestamps } }
      });
    });

    it('sets updatedAt on every ancestor when setting a nested subdoc', function() {
      const update = { $set: { 'l1.l2.l3': { prop: 'test' } } };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $set: {
          'l1.l2.l3': { prop: 'test', createdAt: now, updatedAt: now },
          'l1.l2.updatedAt': now,
          'l1.updatedAt': now
        }
      });
    });

    it('sets updatedAt on every ancestor when using $push on a nested document array', function() {
      const update = { $push: { 'l1.l2.l3Arr': { prop: 'test' } } };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $push: { 'l1.l2.l3Arr': { prop: 'test', createdAt: now, updatedAt: now } },
        $set: { 'l1.l2.updatedAt': now, 'l1.updatedAt': now }
      });
    });

    it('does not set the same updatedAt in both $set and $setOnInsert', function() {
      const update = {
        $push: { 'l1.l2.l3Arr': { prop: 'test' } },
        $setOnInsert: { 'l1.l2.l3.prop': 'test' }
      };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $push: { 'l1.l2.l3Arr': { prop: 'test', createdAt: now, updatedAt: now } },
        $set: { 'l1.l2.updatedAt': now, 'l1.updatedAt': now },
        $setOnInsert: { 'l1.l2.l3.prop': 'test', 'l1.l2.l3.updatedAt': now }
      });
    });

    it('does not set the same updatedAt in both top-level keys and $setOnInsert', function() {
      const update = {
        'l1.l2.l3': { prop: 'test' },
        $setOnInsert: { 'l1.l2Arr': [] }
      };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        'l1.l2.l3': { prop: 'test', createdAt: now, updatedAt: now },
        'l1.l2.updatedAt': now,
        'l1.updatedAt': now,
        $setOnInsert: { 'l1.l2Arr': [] }
      });
    });

    it('removes user-specified updatedAt from $setOnInsert if set by $push', function() {
      const update = {
        $push: { 'l1.l2.l3Arr': { prop: 'test' } },
        $setOnInsert: { 'l1.updatedAt': new Date('2010-01-01') }
      };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $push: { 'l1.l2.l3Arr': { prop: 'test', createdAt: now, updatedAt: now } },
        $set: { 'l1.l2.updatedAt': now, 'l1.updatedAt': now },
        $setOnInsert: {}
      });
    });

    it('does not set updatedAt if already in $currentDate', function() {
      const update = {
        $push: { 'l1.l2.l3Arr': { prop: 'test' } },
        $setOnInsert: { 'l1.l2.l3.prop': 'test' },
        $currentDate: { 'l1.updatedAt': true }
      };
      applyTimestampsToChildren(now, update, schema);

      assert.deepStrictEqual(update, {
        $push: { 'l1.l2.l3Arr': { prop: 'test', createdAt: now, updatedAt: now } },
        $set: { 'l1.l2.updatedAt': now },
        $setOnInsert: { 'l1.l2.l3.prop': 'test', 'l1.l2.l3.updatedAt': now },
        $currentDate: { 'l1.updatedAt': true }
      });
    });
  });
});
