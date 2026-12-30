'use strict';

const Query = require('../../lib/query');
const Schema = require('../../lib/schema');
const Types = require('../../lib/types');
const assert = require('assert');
const castArrayFilters = require('../../lib/helpers/update/castArrayFilters');

describe('castArrayFilters', function() {
  it('works', function() {
    const schema = new Schema({ comments: [{ date: Date }] });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'comments.$[x].date': '2018-01-01' } }, {
      arrayFilters: [{ 'x.date': { $gte: '2018-01-01' } }]
    });
    castArrayFilters(q);

    assert.ok(q.options.arrayFilters[0]['x.date'].$gte instanceof Date);
  });

  it('casts multiple', function() {
    const schema = new Schema({
      comments: [{
        text: String,
        replies: [{ date: Date }]
      }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'comments.$[x].replies.$[y].date': '2018-01-01' } }, {
      arrayFilters: [{ 'x.text': 123 }, { 'y.date': { $gte: '2018-01-01' } }]
    });
    castArrayFilters(q);
    assert.strictEqual(q.options.arrayFilters[0]['x.text'], '123');
    assert.ok(q.options.arrayFilters[1]['y.date'].$gte instanceof Date);
  });

  it('casts on multiple fields', function() {
    const schema = new Schema({
      comments: [{
        text: String,
        replies: [{
          beginAt: Date,
          endAt: Date
        }]
      }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'comments.$[x].replies.$[y].endAt': '2019-01-01' } }, {
      arrayFilters: [{ 'x.text': 123 }, { 'y.beginAt': { $gte: '2018-01-01' }, 'y.endAt': { $lt: '2020-01-01' } }]
    });
    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0]['x.text'], '123');
    assert.ok(q.options.arrayFilters[1]['y.beginAt'].$gte instanceof Date);
    assert.ok(q.options.arrayFilters[1]['y.endAt'].$lt instanceof Date);
  });

  it('sane error on same filter twice', function() {
    const schema = new Schema({
      comments: [{
        text: String,
        replies: [{ date: Date }]
      }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'comments.$[x].replies.$[x].date': '2018-01-01' } }, {
      arrayFilters: [{ 'x.text': 123 }]
    });

    assert.throws(() => {
      castArrayFilters(q);
    }, /same array filter/);
  });

  it('using $in (gh-7431)', function() {
    const schema = new Schema({
      itemsInfo: {
        allUsers: { all: Number },
        individual: [{
          userId: String,
          all: Number
        }]
      }
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, {
      $inc: {
        'itemsInfo.allUsers.all': 1,
        'itemsInfo.individual.$[element].all': 1
      }
    },
    { arrayFilters: [{ 'element.userId': { $in: ['1', '2', '3'] } }] });
    castArrayFilters(q);

    assert.deepEqual(q.options.arrayFilters[0]['element.userId'].$in, ['1', '2', '3']);
  });

  it('all positional operator works (gh-7540)', function() {
    const schema = new Schema({
      doctorsAppointment: {
        queries: [{
          suggestedAppointment: [{ key: String, isDeleted: Boolean }]
        }]
      }
    });
    const q = new Query();
    q.schema = schema;

    const path = 'doctorsAppointment.queries.$[].suggestedAppointment.$[u].isDeleted';
    const update = { $set: { [path]: true } };
    q.updateOne({}, update, { arrayFilters: [{ 'u.key': 123 }] });

    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0]['u.key'], '123');
  });

  it('handles deeply nested arrays (gh-7603)', function() {
    const schema = new Schema({
      arr: [{
        id: Number,
        nestedArr: [{ nestedId: Number, code: Boolean }]
      }]
    });
    const q = new Query();
    q.schema = schema;

    const p = { 'arr.$[arr].nestedArr.$[nArr].code': true };
    const opts = {
      arrayFilters: [
        { 'arr.nestedArr.nestedId': '2' },
        { 'nArr.nestedId': '2' }
      ]
    };

    q.updateOne({}, p, opts);

    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0]['arr.nestedArr.nestedId'], 2);
    assert.strictEqual(q.options.arrayFilters[1]['nArr.nestedId'], 2);
  });

  it('respects `strictQuery` option (gh-7728)', function() {
    const schema = new Schema({
      arr: [{
        id: Number
      }]
    });
    const q = new Query();
    q.schema = schema;

    const p = { 'arr.$[arr].id': 42 };
    const opts = {
      arrayFilters: [
        { 'arr.notInSchema': '42' }
      ]
    };

    q.updateOne({}, p, opts);

    q.schema._userProvidedOptions.strictQuery = true;
    assert.throws(function() {
      castArrayFilters(q);
    }, /Could not find path.*in schema/);

    q.schema._userProvidedOptions.strictQuery = false;
    castArrayFilters(q);
    assert.strictEqual(q.options.arrayFilters[0]['arr.notInSchema'], '42');
  });

  it('respects `strict` override (gh-11062)', function() {
    const schema = new Schema({
      arr: [{
        id: Number
      }]
    });
    const q = new Query();
    q.schema = schema;

    const p = { 'arr.$[arr].id': 42 };
    const opts = {
      strict: false,
      arrayFilters: [
        { 'arr.notInSchema': '42' }
      ]
    };

    q.updateOne({}, p, opts);

    castArrayFilters(q);
    assert.strictEqual(q.options.arrayFilters[0]['arr.notInSchema'], '42');
  });

  it('respects `$or` option (gh-10696)', function() {
    const schema = new Schema({
      arr: [{
        id: Number
      }]
    });
    const q = new Query();
    q.schema = schema;

    const p = { 'arr.$[arr].id': 42 };
    const opts = {
      arrayFilters: [
        { $or: [{ 'arr.id': '12' }] }
      ]
    };

    q.updateOne({}, p, opts);
    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0].$or[0]['arr.id'], 12);
  });

  it('respects global strictQuery option (gh-11836)', function() {
    const schema = new Schema({
      arr: [{
        id: Number
      }]
    });
    let q = new Query();
    q.schema = schema;
    q.model = { base: { Types, options: { strictQuery: false } } };

    let p = { 'arr.$[arr].id': 42 };
    let opts = {
      arrayFilters: [
        { $or: [{ 'arr.notInSchema': '12' }] }
      ]
    };

    q.updateOne({}, p, opts);
    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0].$or[0]['arr.notInSchema'], '12');

    q = new Query();
    q.schema = schema;
    q.model = { base: { Types, options: { strictQuery: true } } };

    p = { 'arr.$[arr].id': 42 };
    opts = {
      arrayFilters: [
        { $or: [{ 'arr.notInSchema': '12' }] }
      ]
    };

    q.updateOne({}, p, opts);
    assert.throws(() => {
      castArrayFilters(q);
    }, /Could not find path "arr\.0\.notInSchema" in schema/);
  });

  it('handles embedded discriminators (gh-12565)', function() {
    const elementSchema = new Schema(
      { elementType: String },
      { discriminatorKey: 'elementType' }
    );
    const versionSchema = new Schema(
      { version: Number, elements: [elementSchema] },
      { strictQuery: 'throw' }
    );
    versionSchema.path('elements').discriminator(
      'Graph',
      new Schema({
        number: Number,
        curves: [{ line: { label: String, type: String, number: String, latLong: [Number], controller: String } }]
      })
    );

    const testSchema = new Schema({ versions: [versionSchema] });

    const q = new Query();
    q.schema = testSchema;

    const p = {
      $push: {
        'versions.$[version].elements.$[element].curves': {
          line: {
            label: 'CC110_Ligne 02',
            type: 'numerique',
            number: '30',
            latLong: [44, 8],
            controller: 'CC110'
          }
        }
      }
    };
    const opts = {
      arrayFilters: [
        {
          'element.elementType': 'Graph',
          'element.number': '1'
        }
      ]
    };
    q.updateOne({}, p, opts);
    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0]['element.number'], 1);
  });

  it('correctly casts array of strings underneath doc array (gh-12565)', function() {
    const userSchema = new Schema({
      groups: [{
        document: 'ObjectId',
        tags: [String]
      }]
    });

    const q = new Query();
    q.schema = userSchema;

    const groupId = new Types.ObjectId();
    const filter = {
      groups: {
        $elemMatch: {
          document: groupId,
          tags: 'tag-to-update'
        }
      }
    };
    const update = {
      $set: {
        'groups.$[group].tags.$[tag]': 42
      }
    };
    const opts = {
      arrayFilters: [
        { 'group.document': groupId },
        { tag: { $eq: 'tag-to-update' } }
      ]
    };
    q.updateOne(filter, update, opts);
    castArrayFilters(q);
    q._update = q._castUpdate(q._update, false);

    assert.strictEqual(q.getUpdate().$set['groups.$[group].tags.$[tag]'], '42');
  });

  it('casts paths underneath embedded discriminators (gh-15386)', async function() {
    const eventSchema = new Schema({ message: String }, { discriminatorKey: 'kind', _id: false });
    const batchSchema = new Schema({ events: [eventSchema] });

    const docArray = batchSchema.path('events');
    docArray.discriminator('Clicked', new Schema({ element: { type: String, required: true } }, { _id: false }));

    const productSchema = new Schema({
      name: String,
      price: Number
    });

    docArray.discriminator(
      'Purchased',
      new Schema({
        products: {
          type: [productSchema],
          required: true
        }
      })
    );

    const q = new Query();
    q.schema = batchSchema;

    const filter = {};
    const update = {
      $set: {
        'events.$[event].products.$[product].price': '20'
      }
    };
    const purchasedId = new Types.ObjectId();
    const productId = new Types.ObjectId();
    const opts = {
      arrayFilters: [
        { 'event._id': purchasedId, 'event.kind': 'Purchased' },
        { 'product._id': productId.toString() }
      ]
    };

    q.updateOne(filter, update, opts);
    castArrayFilters(q);
    q._update = q._castUpdate(q._update, false);

    assert.strictEqual(q.getOptions().arrayFilters[1]['product._id'].toHexString(), productId.toHexString());
    assert.strictEqual(q.getUpdate().$set['events.$[event].products.$[product].price'], 20);
  });

  it('does not cast array filters that point into mixed array paths (gh-15653)', function() {
    const schema = new Schema({
      anything: [Schema.Types.Mixed]
    });
    const q = new Query();
    q.schema = schema;

    const update = { $set: { 'anything.$[item].any.foo': 'bar' } };
    const opts = {
      arrayFilters: [
        { 'item.any.foo': 123 }
      ]
    };

    q.updateOne({}, update, opts);

    castArrayFilters(q);

    // value is left as is, not cast to string
    assert.strictEqual(q.options.arrayFilters[0]['item.any.foo'], 123);
  });

  it('respects `strictQuery` passed as a query option (gh-16447)', function() {
    const itemSchema = new Schema({ name: String }, { _id: false });
    const schema = new Schema({ items: [itemSchema] });

    const update = { $set: { 'items.$[item].name': 'test' } };

    // `items._id` is not in the schema because `itemSchema` sets `_id: false`,
    // so the array filter throws by default.
    const q = new Query();
    q.schema = schema;
    q.updateOne({}, update, { arrayFilters: [{ 'item._id': 42 }] });
    assert.throws(function() {
      castArrayFilters(q);
    }, /Could not find path "items\.0\._id" in schema/);

    // `strictQuery: false` as a query option leaves the path as-is, the same way
    // `strict: false` does.
    const q2 = new Query();
    q2.schema = schema;
    q2.updateOne({}, update, { arrayFilters: [{ 'item._id': 42 }], strictQuery: false });
    castArrayFilters(q2);
    assert.strictEqual(q2.options.arrayFilters[0]['item._id'], 42);

    // Same via `setOptions()`.
    const q3 = new Query();
    q3.schema = schema;
    q3.updateOne({}, update, { arrayFilters: [{ 'item._id': 42 }] });
    q3.setOptions({ strictQuery: false });
    castArrayFilters(q3);
    assert.strictEqual(q3.options.arrayFilters[0]['item._id'], 42);
  });

  it('casts the remaining array filters after a path that is not in the schema with `strictQuery: false`', function() {
    const schema = new Schema({
      arr: [{ id: Number, date: Date }]
    }, { strictQuery: false });
    const q = new Query();
    q.schema = schema;

    const update = { $set: { 'arr.$[x].id': 1, 'arr.$[y].id': 2, 'arr.$[z].id': 3 } };
    q.updateOne({}, update, {
      arrayFilters: [
        { 'x.notInSchema': '1', 'x.id': '1' },
        { 'y.date': { $gte: '2018-01-01' } },
        { $or: [{ 'z.notInSchema': '3' }, { 'z.id': '3' }] }
      ]
    });
    castArrayFilters(q);

    const arrayFilters = q.options.arrayFilters;
    assert.strictEqual(arrayFilters[0]['x.notInSchema'], '1');
    assert.strictEqual(arrayFilters[0]['x.id'], 1);
    assert.ok(arrayFilters[1]['y.date'].$gte instanceof Date);
    assert.strictEqual(arrayFilters[2].$or[0]['z.notInSchema'], '3');
    assert.strictEqual(arrayFilters[2].$or[1]['z.id'], 3);
  });

  it('casts `$or` and `$and` that come after a field key in the same filter (gh-16637)', function() {
    const schema = new Schema({
      arr: [{ id: Number, deleted: Boolean }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'arr.$[el].id': 1 } }, {
      arrayFilters: [
        { 'el.deleted': 'false', $or: [{ 'el.id': '12' }, { 'el.id': { $exists: false } }] },
        { 'el.deleted': 'true', $and: [{ 'el.id': { $gte: '3' } }] }
      ]
    });
    castArrayFilters(q);

    const arrayFilters = q.options.arrayFilters;
    assert.deepStrictEqual(arrayFilters[0], {
      'el.deleted': false,
      $or: [{ 'el.id': 12 }, { 'el.id': { $exists: false } }]
    });
    assert.deepStrictEqual(arrayFilters[1], {
      'el.deleted': true,
      $and: [{ 'el.id': { $gte: 3 } }]
    });
  });

  it('casts field keys that come after a leading `$or` (gh-16637)', function() {
    const schema = new Schema({
      arr: [{ id: Number, deleted: Boolean }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'arr.$[el].id': 1 } }, {
      arrayFilters: [{ $or: [{ 'el.id': '12' }], 'el.deleted': 'true' }]
    });
    castArrayFilters(q);

    assert.deepStrictEqual(q.options.arrayFilters[0], { $or: [{ 'el.id': 12 }], 'el.deleted': true });
  });

  it('skips array filters whose identifier is an Object.prototype property', function() {
    const schema = new Schema({ arr: [{ id: Number }] });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'arr.$[el].id': 1 } }, {
      arrayFilters: [{ 'el.id': '12' }, { toString: '1' }, { 'constructor.id': '1' }]
    });
    castArrayFilters(q);

    assert.deepStrictEqual(q.options.arrayFilters, [{ 'el.id': 12 }, { toString: '1' }, { 'constructor.id': '1' }]);
  });

  it('uses the embedded discriminator schema for custom values, `$eq` and `$in`', function() {
    const itemSchema = new Schema({ count: Number });
    const clickSchema = new Schema({ count: Number, items: [itemSchema] });
    const schema = new Schema({ events: [new Schema({}, { discriminatorKey: 'kind' })] });
    schema.path('events').discriminator('ArrayFiltersClick', clickSchema, 'click');

    for (const kind of ['click', { $eq: 'click' }, { $in: ['click'] }]) {
      const q = new Query();
      q.schema = schema;
      q.updateOne({}, { $set: { 'events.$[event].items.$[item].count': 1 } }, {
        arrayFilters: [{ 'event.kind': kind, 'event.count': '42' }, { 'item.count': '43' }]
      });
      castArrayFilters(q);

      assert.strictEqual(q.options.arrayFilters[0]['event.count'], 42);
      assert.strictEqual(q.options.arrayFilters[1]['item.count'], 43);
    }
  });

  it('casts `$nor` (gh-16637)', function() {
    const schema = new Schema({
      arr: [{ id: Number }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'arr.$[el].id': 1 } }, {
      arrayFilters: [{ $nor: [{ 'el.id': '12' }] }]
    });
    castArrayFilters(q);

    assert.strictEqual(q.options.arrayFilters[0].$nor[0]['el.id'], 12);
  });

  it('casts operators under `$not` for array elements', function() {
    const schema = new Schema({
      nums: [Number],
      docs: [{ tags: [String], items: [{ qty: Number }], single: new Schema({ qty: Number }, { _id: false }) }]
    });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'nums.$[num]': 0, 'docs.$[doc].tags': [] } }, {
      arrayFilters: [
        { num: { $not: { $gte: '5', $in: ['1', '2'] } } },
        {
          'doc.tags': { $not: { $in: [1] } },
          'doc.items': { $not: { $elemMatch: { qty: '3' } } },
          'doc.single': { $not: { $eq: { qty: '4' } } }
        }
      ]
    });
    castArrayFilters(q);

    assert.deepStrictEqual(q.options.arrayFilters[0], { num: { $not: { $gte: 5, $in: [1, 2] } } });
    assert.deepStrictEqual(q.options.arrayFilters[1]['doc.tags'], { $not: { $in: ['1'] } });
    assert.strictEqual(q.options.arrayFilters[1]['doc.items'].$not.$elemMatch.qty, 3);
    assert.strictEqual(q.options.arrayFilters[1]['doc.single'].$not.$eq.qty, 4);
  });

  it('keeps regular expressions under `$not` for array elements', function() {
    const schema = new Schema({ tags: [String] });
    const q = new Query();
    q.schema = schema;

    q.updateOne({}, { $set: { 'tags.$[tag]': 'other' } }, {
      arrayFilters: [{ tag: { $not: /^a/ } }]
    });
    castArrayFilters(q);

    assert.deepStrictEqual(q.options.arrayFilters, [{ tag: { $not: /^a/ } }]);
  });
});
