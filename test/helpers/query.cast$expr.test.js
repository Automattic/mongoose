'use strict';

const mongoose = require('../common').mongoose;
const { Schema } = mongoose;
const assert = require('assert');
const cast$expr = require('../../lib/helpers/query/cast$expr');

describe('castexpr', function() {
  it('casts comparisons', function() {
    const testSchema = new Schema({ date: Date, spent: Number, budget: Number, nums: [Number] });

    let res = cast$expr({ $eq: ['$date', '2021-06-01'] }, testSchema);
    assert.deepEqual(res, { $eq: ['$date', new Date('2021-06-01')] });

    res = cast$expr({ $eq: [{ $year: '$date' }, 2021] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $year: '$date' }, 2021] });

    res = cast$expr({ $eq: [{ $year: '$date' }, '2021'] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $year: '$date' }, 2021] });

    res = cast$expr({ $eq: [{ $year: '$date' }, { $literal: '2021' }] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $year: '$date' }, { $literal: 2021 }] });

    res = cast$expr({ $eq: [{ $year: '$date' }, { $literal: '2021' }] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $year: '$date' }, { $literal: 2021 }] });

    res = cast$expr({ $gt: ['$spent', '$budget'] }, testSchema);
    assert.deepStrictEqual(res, { $gt: ['$spent', '$budget'] });

    res = cast$expr({ $gt: [{ $last: '$nums' }, '42'] }, testSchema);
    assert.deepStrictEqual(res, { $gt: [{ $last: '$nums' }, 42] });
  });

  it('casts $ne like the other comparison operators', function() {
    const testSchema = new Schema({ date: Date, spent: Number, owner: Schema.Types.ObjectId });

    let res = cast$expr({ $ne: ['$date', '2021-06-01'] }, testSchema);
    assert.deepStrictEqual(res, { $ne: ['$date', new Date('2021-06-01')] });

    res = cast$expr({ $ne: ['$owner', '507f1f77bcf86cd799439011'] }, testSchema);
    assert.deepStrictEqual(res, { $ne: ['$owner', new mongoose.Types.ObjectId('507f1f77bcf86cd799439011')] });

    res = cast$expr({ $and: [{ $ne: ['$spent', '42'] }, { $ne: [{ $year: '$date' }, '2021'] }] }, testSchema);
    assert.deepStrictEqual(res, { $and: [{ $ne: ['$spent', 42] }, { $ne: [{ $year: '$date' }, 2021] }] });

    assert.throws(() => {
      cast$expr({ $ne: ['$spent', 'not a number'] }, testSchema);
    }, /Cast to Number failed/);
  });

  it('casts conditions', function() {
    const testSchema = new Schema({ price: Number, qty: Number });

    let discountedPrice = {
      $cond: {
        if: { $gte: ['$qty', { $floor: '100' }] },
        then: { $multiply: ['$price', '0.5'] },
        else: { $multiply: ['$price', '0.75'] }
      }
    };
    let res = cast$expr({ $lt: [discountedPrice, 5] }, testSchema);
    assert.deepStrictEqual(res, {
      $lt: [
        {
          $cond: {
            if: { $gte: ['$qty', { $floor: 100 }] },
            then: { $multiply: ['$price', 0.5] },
            else: { $multiply: ['$price', 0.75] }
          }
        },
        5
      ]
    });

    discountedPrice = {
      $cond: {
        if: { $and: [{ $gte: ['$qty', { $floor: '100' }] }] },
        then: { $multiply: ['$price', '0.5'] },
        else: { $multiply: ['$price', '0.75'] }
      }
    };
    res = cast$expr({ $lt: [discountedPrice, 5] }, testSchema);
    assert.deepStrictEqual(res, {
      $lt: [
        {
          $cond: {
            if: { $and: [{ $gte: ['$qty', { $floor: 100 }] }] },
            then: { $multiply: ['$price', 0.5] },
            else: { $multiply: ['$price', 0.75] }
          }
        },
        5
      ]
    });
  });

  it('casts boolean expressions', function() {
    const testSchema = new Schema({ date: Date, spent: Number, budget: Number });

    const res = cast$expr({ $and: [{ $eq: [{ $year: '$date' }, '2021'] }] }, testSchema);
    assert.deepStrictEqual(res, { $and: [{ $eq: [{ $year: '$date' }, 2021] }] });
  });

  it('cast errors', function() {
    const testSchema = new Schema({ date: Date, spent: Number, budget: Number });

    assert.throws(() => {
      cast$expr({ $eq: [{ $year: '$date' }, 'not a number'] }, testSchema);
    }, /Cast to Number failed/);
  });

  it('casts $in', function() {
    const testSchema = new Schema({ nums: [Number], docs: [new Schema({ prop: Number }, { _id: false })] });

    let res = cast$expr({ $in: ['42', '$nums'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [42, '$nums'] });

    res = cast$expr({ $in: [{ prop: '42' }, '$docs'] }, testSchema);
    res.$in[0] = res.$in[0].toBSON(); // So `deepStrictEqual()` doesn't complain about subdoc internals
    assert.deepStrictEqual(res, { $in: [{ prop: 42 }, '$docs'] });
  });

  it('casts $in when the search value is an expression', function() {
    const testSchema = new Schema({ num: Number, nums: [Number], owner: 'ObjectId', ids: ['ObjectId'] });

    let res = cast$expr({ $in: ['$num', '$nums'] }, testSchema);
    assert.deepStrictEqual(res, { $in: ['$num', '$nums'] });

    res = cast$expr({ $in: ['$owner', '$ids'] }, testSchema);
    assert.deepStrictEqual(res, { $in: ['$owner', '$ids'] });

    res = cast$expr({ $in: [{ $multiply: ['$num', '2'] }, '$nums'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [{ $multiply: ['$num', 2] }, '$nums'] });

    res = cast$expr({ $in: [{ $literal: '42' }, '$nums'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [{ $literal: 42 }, '$nums'] });

    const Test = mongoose.model('CastExprInDocument', new Schema({ name: String }));
    const doc = new Test({ name: 'test' });
    res = cast$expr({ $in: [doc, '$ids'] }, testSchema);
    assert.ok(res.$in[0] instanceof mongoose.Types.ObjectId);
    assert.strictEqual(res.$in[0].toHexString(), doc._id.toHexString());
  });

  it('casts $in with a path underneath a document array', function() {
    const testSchema = new Schema({
      score: Number,
      members: [{ user: Schema.Types.ObjectId, level: Number, address: new Schema({ zip: Number }) }],
      team: new Schema({ members: [{ level: Number }] })
    });
    const id = new mongoose.Types.ObjectId();

    let res = cast$expr({ $in: [id.toString(), '$members.user'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [id, '$members.user'] });

    for (const path of ['$members.level', '$members.address.zip', '$team.members.level']) {
      res = cast$expr({ $in: ['5', path] }, testSchema);
      assert.deepStrictEqual(res, { $in: [5, path] });
    }

    res = cast$expr({ $in: [{ $literal: '5' }, '$members.level'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [{ $literal: 5 }, '$members.level'] });

    res = cast$expr({ $in: ['$score', '$members.level'] }, testSchema);
    assert.deepStrictEqual(res, { $in: ['$score', '$members.level'] });

    assert.throws(() => cast$expr({ $in: ['not a number', '$members.level'] }, testSchema), /Cast to Number failed/);
    assert.throws(() => cast$expr({ $in: ['5', '$score'] }, testSchema), /Path must be an array for \$in/);
  });

  it('casts $in with a path underneath a document array that evaluates to nested arrays', function() {
    const testSchema = new Schema({
      members: [{ scores: [Number] }],
      team: new Schema({ members: [{ pets: [{ age: Number, scores: [Number] }] }] })
    });

    for (const path of ['$members.scores', '$team.members.pets.age']) {
      let res = cast$expr({ $in: [['1', '2'], path] }, testSchema);
      assert.deepStrictEqual(res, { $in: [[1, 2], path] });

      res = cast$expr({ $in: [{ $literal: ['1', '2'] }, path] }, testSchema);
      assert.deepStrictEqual(res, { $in: [{ $literal: [1, 2] }, path] });

      assert.throws(() => cast$expr({ $in: [['not a number'], path] }, testSchema), /Cast to Number failed/);
    }

    const res = cast$expr({ $in: [[['1'], ['2']], '$team.members.pets.scores'] }, testSchema);
    assert.deepStrictEqual(res, { $in: [[[1], [2]], '$team.members.pets.scores'] });
  });

  it('casts comparisons with a path underneath a document array', function() {
    const testSchema = new Schema({ members: [{ level: Number, scores: [Number] }] });

    let res = cast$expr({ $eq: ['$members.level', ['5', '6']] }, testSchema);
    assert.deepStrictEqual(res, { $eq: ['$members.level', [5, 6]] });

    res = cast$expr({ $eq: ['$members.level', { $literal: ['5', '6'] }] }, testSchema);
    assert.deepStrictEqual(res, { $eq: ['$members.level', { $literal: [5, 6] }] });

    res = cast$expr({ $eq: ['$members.scores', [['1', '2'], ['3']]] }, testSchema);
    assert.deepStrictEqual(res, { $eq: ['$members.scores', [[1, 2], [3]]] });

    res = cast$expr({ $eq: [{ $first: '$members.level' }, '5'] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $first: '$members.level' }, 5] });

    res = cast$expr({ $eq: [{ $first: '$members.scores' }, ['1', '2']] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $first: '$members.scores' }, [1, 2]] });

    assert.throws(() => cast$expr({ $eq: ['$members.level', ['not a number']] }, testSchema), /Cast to Number failed/);
  });

  it('leaves $in search value alone if path is mixed or not in the schema', function() {
    const testSchema = new Schema({ tags: [String], data: {} });

    for (const path of ['$data', '$data.tags', '$notInSchema', '$$ROOT.tags']) {
      const res = cast$expr({ $in: ['5', path] }, testSchema);
      assert.deepStrictEqual(res, { $in: ['5', path] });
    }

    assert.deepStrictEqual(cast$expr({ $in: ['5', '$notInSchema'] }, testSchema, true), {});
    assert.throws(() => cast$expr({ $in: ['5', '$notInSchema'] }, testSchema, 'throw'), { name: 'StrictModeError' });
  });

  it('casts $not (gh-11689)', function() {
    const testSchema = new Schema({ nums: [Number], docs: [new Schema({ prop: Number }, { _id: false })] });

    const res = cast$expr({ $not: { $in: ['42', '$nums'] } }, testSchema);
    assert.deepStrictEqual(res, { $not: { $in: [42, '$nums'] } });
  });

  it('casts $round (gh-13881)', function() {
    const testSchema = new Schema({ value: Number });

    let res = cast$expr({ $eq: [{ $round: ['$value', '00'] }, 2] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $round: ['$value', 0] }, 2] });

    res = cast$expr({ $eq: [{ $round: ['$value'] }, 2] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $round: ['$value'] }, 2] });
  });

  it('supports array arguments for number operators', function() {
    const testSchema = new Schema({ x: Number, y: Number, nums: [Number] });

    let res = cast$expr({ $gt: [{ $atan2: ['$y', '1'] }, 0] }, testSchema);
    assert.deepStrictEqual(res, { $gt: [{ $atan2: ['$y', 1] }, 0] });

    res = cast$expr({ $gt: [{ $abs: ['$x'] }, 5] }, testSchema);
    assert.deepStrictEqual(res, { $gt: [{ $abs: ['$x'] }, 5] });

    res = cast$expr({ $gt: [{ $size: ['$nums'] }, 1] }, testSchema);
    assert.deepStrictEqual(res, { $gt: [{ $size: ['$nums'] }, 1] });

    assert.throws(() => cast$expr({ $gt: [{ $atan2: ['$y', 'foo'] }, 0] }, testSchema), /Cast to Number failed/);
  });

  it('supports $round without an array', function() {
    const testSchema = new Schema({ value: Number });

    const res = cast$expr({ $eq: [{ $round: '$value' }, 2] }, testSchema);
    assert.deepStrictEqual(res, { $eq: [{ $round: '$value' }, 2] });
  });

  it('casts nested expressions on the right-hand side of a comparison', function() {
    const testSchema = new Schema({ isActive: Boolean, count: Number, nums: [Number] });

    let res = cast$expr({ $eq: ['$isActive', { $gt: ['$count', '5'] }] }, testSchema);
    assert.deepStrictEqual(res, { $eq: ['$isActive', { $gt: ['$count', 5] }] });

    res = cast$expr({ $eq: ['$isActive', { $in: ['42', '$nums'] }] }, testSchema);
    assert.deepStrictEqual(res, { $eq: ['$isActive', { $in: [42, '$nums'] }] });
  });

  it('casts $switch (gh-14751)', function() {
    const testSchema = new Schema({
      name: String,
      scores: [Number]
    });
    const res = cast$expr({
      $eq: [
        {
          $switch: {
            branches: [{ case: { $eq: ['$$NOW', '$$NOW'] }, then: true }],
            default: false
          }
        },
        true
      ]
    }, testSchema);
    assert.deepStrictEqual(res, {
      $eq: [
        {
          $switch: {
            branches: [{ case: { $eq: ['$$NOW', '$$NOW'] }, then: true }],
            default: false
          }
        },
        true
      ]
    });
  });

  it('casts case and then expressions in $switch branches', function() {
    const testSchema = new Schema({ age: Number, score: Number });

    const res = cast$expr({
      $switch: {
        branches: [{ case: { $gte: ['$age', '18'] }, then: { $multiply: ['$score', '2'] } }],
        default: '$score'
      }
    }, testSchema);
    assert.deepStrictEqual(res, {
      $switch: {
        branches: [{ case: { $gte: ['$age', 18] }, then: { $multiply: ['$score', 2] } }],
        default: '$score'
      }
    });

    const res2 = cast$expr({ $switch: { branches: [{ case: { $gte: ['$age', '18'] }, then: undefined }] } }, testSchema);
    assert.deepStrictEqual(res2, { $switch: { branches: [{ case: { $gte: ['$age', 18] } }] } });
  });
});
