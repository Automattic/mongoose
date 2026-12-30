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

  it('sets updatedAt on the subdocuments that other update operators modify', function() {
    const now = new Date('2016-01-01');
    const childSchema = new Schema({ count: Number, tags: [String] }, { timestamps: true });
    const schema = new Schema({ count: Number, child: childSchema, children: [childSchema] });

    let update = { $inc: { count: 1, 'child.count': 1, 'children.$[].count': 1 } };
    applyTimestampsToChildren(now, update, schema);
    assert.deepStrictEqual(update, {
      $inc: { count: 1, 'child.count': 1, 'children.$[].count': 1 },
      $set: { 'child.updatedAt': now, 'children.$[].updatedAt': now }
    });

    update = { $push: { 'children.2.tags': 'a' }, $unset: { 'children.0': 1, child: 1 }, $inc: { count: 1 } };
    applyTimestampsToChildren(now, update, schema);
    assert.deepStrictEqual(update, {
      $push: { 'children.2.tags': 'a' },
      $unset: { 'children.0': 1, child: 1 },
      $inc: { count: 1 },
      $set: { 'children.2.updatedAt': now }
    });

    update = { $unset: { 'child.updatedAt': 1 }, $inc: { 'child.count': 1 } };
    applyTimestampsToChildren(now, update, schema);
    assert.deepStrictEqual(update, { $unset: { 'child.updatedAt': 1 }, $inc: { 'child.count': 1 } });
  });
});
