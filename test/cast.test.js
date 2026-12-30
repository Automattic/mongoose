/**
 * Module dependencies.
 */

'use strict';

const { mongoose } = require('./common');

const Schema = require('../lib/schema');
const assert = require('assert');
const cast = require('../lib/cast');
const ObjectId = require('mongodb/lib/bson').ObjectId;

describe('cast: ', function() {
  describe('when casting an array', function() {
    it('casts array with ObjectIds to $in query', function() {
      const schema = new Schema({ x: Schema.Types.ObjectId });
      const ids = [new ObjectId(), new ObjectId()];
      assert.deepEqual(cast(schema, { x: ids }), { x: { $in: ids } });
    });

    it('casts array with ObjectIds to $in query when values are strings', function() {
      const schema = new Schema({ x: Schema.Types.ObjectId });
      const ids = [new ObjectId(), new ObjectId()];
      assert.deepEqual(cast(schema, { x: ids.map(String) }), { x: { $in: ids } });
    });

    it('throws when ObjectIds not valid', function() {
      const schema = new Schema({ x: Schema.Types.ObjectId });
      const ids = [123, 456, 'asfds'];
      assert.throws(function() {
        cast(schema, { x: ids });
      }, /Cast to ObjectId failed/);
    });

    it('casts array with Strings to $in query', function() {
      const schema = new Schema({ x: String });
      const strings = ['bleep', 'bloop'];
      assert.deepEqual(cast(schema, { x: strings }), { x: { $in: strings } });
    });

    it('casts array with Strings when necessary', function() {
      const schema = new Schema({ x: String });
      const strings = [123, 456];
      assert.deepEqual(cast(schema, { x: strings }), { x: { $in: strings.map(String) } });
    });

    it('casts array with Numbers to $in query', function() {
      const schema = new Schema({ x: Number });
      const numbers = [42, 25];
      assert.deepEqual(cast(schema, { x: numbers }), { x: { $in: numbers } });
    });

    it('casts $in and $nin with empty array (gh-5913) (gh-7806)', function() {
      const schema = new Schema({
        v: Number,
        arr: [Number]
      });
      assert.deepEqual(cast(schema, { v: { $in: [1, []] } }),
        { v: { $in: [1, []] } });
      assert.deepEqual(cast(schema, { arr: { $in: [1, []] } }),
        { arr: { $in: [1, []] } });

      assert.deepEqual(cast(schema, { v: { $nin: [1, []] } }),
        { v: { $nin: [1, []] } });
      assert.deepEqual(cast(schema, { arr: { $nin: [1, []] } }),
        { arr: { $nin: [1, []] } });
    });

    it('casts array with Numbers to $in query when values are strings', function() {
      const schema = new Schema({ x: Number });
      const numbers = ['42', '25'];
      assert.deepEqual(cast(schema, { x: numbers }), { x: { $in: numbers.map(Number) } });
    });

    it('throws when Numbers are not valid', function() {
      const schema = new Schema({ x: Number });
      const numbers = [123, 456, 'asfds'];
      assert.throws(function() {
        cast(schema, { x: numbers });
      }, /Cast to Number failed for value "asfds"/);
    });
  });

  describe('$all', function() {
    it('casts $elemMatch (gh-11314)', async function() {
      const nested = new Schema({ _id: Number }, {});

      const schema = new Schema({ status: [nested] });

      const filter = {
        status: {
          $all: {
            $elemMatch: { _id: 42 }
          }
        }
      };

      assert.deepStrictEqual(cast(schema, filter), {
        status: {
          $all: [{ $elemMatch: { _id: 42 } }]
        }
      });
    });
  });

  describe('geo queries', function() {
    it('casts object-shaped geo values with scalar leaves (gh-16376)', function() {
      const schema = new Schema({ name: String });

      const res = cast(schema, {
        loc: { $geoIntersects: { foo: '5' } }
      }, { strictQuery: false });
      assert.strictEqual(res.loc.$geoIntersects.foo, 5);
    });

    it('still casts array-shaped geo values (gh-16376)', function() {
      const schema = new Schema({ name: String });

      const res = cast(schema, {
        loc: { $geoIntersects: { coordinates: ['1', '2'] } }
      }, { strictQuery: false });
      assert.deepStrictEqual(res.loc.$geoIntersects.coordinates, [1, 2]);
    });
  });

  describe('geo queries on nested paths', function() {
    let schema;

    beforeEach(function() {
      schema = new Schema({ loc: { long: Number, lat: Number } });
    });

    it('throws if $within has no shape', function() {
      assert.throws(() => cast(schema, { loc: { $within: {} } }), /Bad \$within parameter: {"\$within":{}}/);
    });

    it('throws if $geoWithin has no shape', function() {
      assert.throws(() => cast(schema, { loc: { $geoWithin: {} } }), /Bad \$geoWithin parameter: {"\$geoWithin":{}}/);
    });

    it('casts coordinates in GeometryCollection', function() {
      const geometries = [{ type: 'Point', coordinates: ['1', '2'] }, { type: 'LineString', coordinates: [['1', '2'], ['3', '4']] }];
      const filter = cast(schema, { loc: { $geoIntersects: { $geometry: { type: 'GeometryCollection', geometries } } } });
      assert.deepStrictEqual(filter.loc.$geoIntersects.$geometry, {
        type: 'GeometryCollection',
        geometries: [{ type: 'Point', coordinates: [1, 2] }, { type: 'LineString', coordinates: [[1, 2], [3, 4]] }]
      });
    });

    it('throws if $geoWithin $geometry is not a Polygon or MultiPolygon', function() {
      assert.throws(
        () => cast(schema, { loc: { $geoWithin: { $geometry: { type: 'Point', coordinates: [1, 2] } } } }),
        /Invalid geoJSON type for \$geoWithin "Point", must be "Polygon" or "MultiPolygon"/
      );
    });

    it('casts $minDistance and $maxDistance alongside $geometry', function() {
      const $geometry = { type: 'Point', coordinates: ['1', '2'] };
      assert.deepStrictEqual(
        cast(schema, { loc: { $near: { $geometry, $minDistance: '5', $maxDistance: '10' } } }),
        { loc: { $near: { $geometry: { type: 'Point', coordinates: [1, 2] }, $minDistance: 5, $maxDistance: 10 } } }
      );
    });

    it('supports Mongoose subdocuments and arrays', function() {
      const pointSchema = new Schema({ type: String, coordinates: [Number] }, { _id: false });
      const Test = new mongoose.Mongoose().model('Test', new Schema({ point: pointSchema, center: [] }));
      const doc = new Test({ point: { type: 'Point', coordinates: [1, 2] }, center: [['1', '2'], '3'] });

      const nearFilter = cast(schema, { loc: { $near: { $geometry: doc.point } } });
      assert.ok(!(nearFilter.loc.$near.$geometry instanceof mongoose.Document));
      assert.deepEqual(nearFilter, { loc: { $near: { $geometry: { type: 'Point', coordinates: [1, 2] } } } });

      const withinFilter = cast(schema, { loc: { $geoWithin: { $center: doc.center } } });
      assert.deepStrictEqual(withinFilter.loc.$geoWithin.$center.toObject(), [[1, 2], 3]);
    });
  });

  describe('bitwise query operators: ', function() {
    it('with a number', function() {
      const schema = new Schema({ x: Buffer });
      assert.deepEqual(cast(schema, { x: { $bitsAllClear: 3 } }),
        { x: { $bitsAllClear: 3 } });
    });

    it('with an array', function() {
      const schema = new Schema({ x: Buffer });
      assert.deepEqual(cast(schema, { x: { $bitsAllSet: [2, '3'] } }),
        { x: { $bitsAllSet: [2, 3] } });
    });

    it('with a buffer', function() {
      const schema = new Schema({ x: Number });
      assert.deepEqual(cast(schema, { x: { $bitsAnyClear: Buffer.from([3]) } }),
        { x: { $bitsAnyClear: Buffer.from([3]) } });
    });

    it('with int32 (gh-15170)', function() {
      const schema = new Schema({ x: 'Int32' });
      assert.deepEqual(cast(schema, { x: { $bitsAnySet: 3 } }),
        { x: { $bitsAnySet: 3 } });
    });

    it('throws when invalid', function() {
      const schema = new Schema({ x: Number });
      assert.throws(function() {
        cast(schema, { x: { $bitsAnySet: 'Not a number' } });
      }, /Cast to number failed/);
    });
  });

  describe('$expr', function() {
    it('does not get filtered out (gh-10662)', function() {
      const schema = new Schema({ spent: Number, budget: Number });
      const res = cast(schema, { $expr: { $gt: ['$spent', '$budget'] } }, { strict: true });
      assert.ok(res.$expr);
      assert.deepEqual(res.$expr.$gt, ['$spent', '$budget']);
    });
  });

  it('throws if filter is an array', function() {
    assert.throws(() => cast(new Schema({ x: Number }), [{ x: 1 }]), /Query filter must be an object, got an array/);
  });

  it('returns nullish filter as is', function() {
    assert.strictEqual(cast(new Schema({ x: Number }), null), null);
  });

  it('throws if logical operator is not an array', function() {
    assert.throws(() => cast(new Schema({ x: Number }), { $or: { x: 1 } }), { name: 'CastError', kind: 'Array', path: '$or' });
  });

  it('throws if $where is not a string or function', function() {
    assert.throws(() => cast(new Schema({ x: Number }), { $where: 42 }), /Must have a string or function for \$where/);
  });

  it('casts top-level $elemMatch', function() {
    assert.deepStrictEqual(cast(new Schema({ x: Number }), { $elemMatch: { x: '42' } }), { $elemMatch: { x: 42 } });
  });

  it('uses base schema if discriminator key in logical operator does not match a discriminator', function() {
    const schema = new Schema({ x: Number });
    assert.deepStrictEqual(
      cast(schema, { $or: [{ __t: 'NotFound', x: '42' }] }),
      { $or: [{ __t: 'NotFound', x: 42 }] }
    );
  });

  it('uses embedded discriminator schema in logical operators underneath $elemMatch', function() {
    const eventSchema = new Schema({}, { discriminatorKey: 'kind' });
    const schema = new Schema({ events: [eventSchema] }, { discriminatorKey: 'kind' });
    schema.path('events').discriminator('A', new Schema({ prop: Number }));
    schema.path('events').discriminator('B', new Schema({ prop: Boolean }));
    const Test = new mongoose.Mongoose().model('Test', schema);
    Test.discriminator('TestA', new Schema({ prop: String }), 'A');

    const $or = [{ kind: 'A', prop: '42' }, { kind: 'B', prop: 'true' }];
    assert.deepStrictEqual(
      cast(Test.schema, { events: { $elemMatch: { $or } } }, null, Test.find()),
      { events: { $elemMatch: { $or: [{ kind: 'A', prop: 42 }, { kind: 'B', prop: true }] } } }
    );
  });

  it('uses root discriminators in nested logical operators if filter has discriminator key', function() {
    const Test = new mongoose.Mongoose().model('Test', new Schema({}, { discriminatorKey: 'kind' }));
    Test.discriminator('A', new Schema({ prop: String }));
    Test.discriminator('B', new Schema({ prop: Number }));

    assert.deepStrictEqual(
      cast(Test.schema, { kind: 'A', $and: [{ $or: [{ kind: 'B', prop: '42' }] }] }),
      { kind: 'A', $and: [{ $or: [{ kind: 'B', prop: 42 }] }] }
    );
  });

  it('supports logical operators underneath $all and $elemMatch on Mixed arrays', function() {
    const schema = new Schema({ arr: [] });
    assert.deepStrictEqual(
      cast(schema, { arr: { $all: [{ $elemMatch: { $or: [{ x: 1 }] } }] } }),
      { arr: { $all: [{ $elemMatch: { $or: [{ x: 1 }] } }] } }
    );
  });

  it('keeps explicit undefined on embedded discriminator paths unless stripped by strictQuery', function() {
    const schema = new Schema({ events: [new Schema({}, { discriminatorKey: 'kind' })] });
    schema.path('events').discriminator('A', new Schema({ prop: Number }));

    assert.deepStrictEqual(cast(schema, { 'events.prop': undefined }), { 'events.prop': undefined });
    assert.deepStrictEqual(cast(schema, { 'events.prop': undefined }, { strictQuery: true }), {});
  });

  it('uses nested schema strict by default (gh-11291)', function() {
    const nested = new Schema({}, {
      id: false,
      _id: false,
      strict: false
    });

    const schema = new Schema({ roles: [String], customFields: nested });

    const res = cast(schema, {
      roles: { $ne: 'super' },
      'customFields.region': { $exists: true }
    });

    assert.deepEqual(res, {
      roles: { $ne: 'super' },
      'customFields.region': { $exists: true }
    });
  });

  it('casts $comment (gh-14576)', function() {
    const schema = new Schema({ name: String });

    let res = cast(schema, {
      $comment: 'test'
    });
    assert.deepStrictEqual(res, { $comment: 'test' });

    res = cast(schema, {
      $comment: 42
    });
    assert.deepStrictEqual(res, { $comment: '42' });

    assert.throws(
      () => cast(schema, {
        $comment: { name: 'taco' }
      }),
      /\$comment/
    );

    const schema2 = new Schema({ $comment: Number });
    res = cast(schema2, {
      $comment: 42
    });
    assert.deepStrictEqual(res, { $comment: 42 });
  });

  it('avoids setting stripped out nested schema values to undefined (gh-11291)', function() {
    const nested = new Schema({}, {
      id: false,
      _id: false,
      strict: false
    });

    const schema = new Schema({ roles: [String], customFields: nested });

    const res = cast(schema, {
      roles: { $ne: 'super' },
      'customFields.region': { $exists: true }
    }, { strictQuery: true });

    assert.deepEqual(res, {
      roles: { $ne: 'super' }
    });
  });

  it('does not strip top-level operators like $jsonSchema with strictQuery', function() {
    const schema = new Schema({ name: String });
    const filter = {
      name: 'foo',
      $jsonSchema: { required: ['name'] },
      $and: [{ $alwaysFalse: 1 }],
      $sampleRate: 0.5
    };

    assert.deepEqual(cast(schema, { ...filter, $and: [{ $alwaysFalse: 1 }] }, { strictQuery: true }), filter);
    assert.deepEqual(cast(schema, { ...filter, $and: [{ $alwaysFalse: 1 }] }, { strictQuery: 'throw' }), filter);
    assert.deepEqual(cast(schema, { ...filter, $and: [{ $alwaysFalse: 1 }] }, { upsert: true, strict: true }), filter);
  });

  it('uses schema-level strictQuery over schema-level strict (gh-12508)', function() {
    const schema = new Schema({}, {
      strict: 'throw',
      strictQuery: false
    });

    const res = cast(schema, {
      name: 'foo'
    });

    assert.deepEqual(res, {
      name: 'foo'
    });
  });

  it('handles $in with discriminators if $in has exactly 1 element (gh-13492)', function() {
    const itemStateFooSchema = new Schema({
      fieldFoo: String
    });

    const itemSchema = new Schema({
      state: new Schema(
        {
          field: String
        },
        {
          discriminatorKey: 'type'
        }
      )
    });

    itemSchema.path('state').discriminator('FOO', itemStateFooSchema);

    const res = cast(itemSchema, {
      'state.type': {
        $in: ['FOO']
      },
      'state.fieldFoo': 44
    });
    assert.deepStrictEqual(res, {
      'state.type': { $in: ['FOO'] },
      'state.fieldFoo': '44'
    });

    // With several values in $in, no single discriminator schema applies
    itemSchema.path('state').discriminator('BAR', new Schema({ fieldFoo: Number }));
    const resMany = cast(itemSchema, {
      'state.type': {
        $in: ['BAR', 'FOO']
      },
      'state.fieldFoo': '44'
    });
    assert.deepStrictEqual(resMany, {
      'state.type': { $in: ['BAR', 'FOO'] },
      'state.fieldFoo': '44'
    });
  });

  describe('nested paths', function() {
    it('casts the fields of an object that a nested path is compared to', function() {
      const schema = new Schema({
        address: { zip: Number, since: Date, geo: { lat: Number, tags: [String] } }
      });

      const res = cast(schema, {
        address: { zip: '12345', since: '2024-01-01', geo: { lat: '1.5', tags: [1, 2] } }
      });

      assert.deepStrictEqual(res, {
        address: {
          zip: 12345,
          since: new Date('2024-01-01'),
          geo: { lat: 1.5, tags: ['1', '2'] }
        }
      });
    });

    it('casts the objects that $eq, $ne, $in, $nin and $not compare a nested path to', function() {
      const schema = new Schema({ address: { zip: Number, city: String } });

      const res = cast(schema, {
        address: {
          $eq: { zip: '1', city: 1 },
          $ne: { zip: '2' },
          $in: [{ zip: '3' }, null],
          $nin: [{ zip: '4' }],
          $not: { $in: [{ zip: '5' }] },
          $exists: true
        }
      });

      assert.deepStrictEqual(res, {
        address: {
          $eq: { zip: 1, city: '1' },
          $ne: { zip: 2 },
          $in: [{ zip: 3 }, null],
          $nin: [{ zip: 4 }],
          $not: { $in: [{ zip: 5 }] },
          $exists: true
        }
      });
    });

    it('leaves fields that are not in the schema as they are', function() {
      const schema = new Schema({ address: { zip: Number } });

      assert.deepStrictEqual(
        cast(schema, { address: { zip: '1', other: '2' } }),
        { address: { zip: 1, other: '2' } }
      );
      assert.deepStrictEqual(cast(schema, { address: null }), { address: null });
    });

    it('reports the path of a field that cannot be cast', function() {
      const schema = new Schema({ address: { zip: Number } });

      assert.throws(
        () => cast(schema, { address: { zip: 'not a number' } }),
        /Cast to Number failed for value "not a number" \(type string\) at path "address.zip"/
      );
    });
  });

  it('treats unknown operators as passthrough (gh-15170)', function() {
    const schema = new Schema({ x: Boolean });
    assert.deepEqual(cast(schema, { x: { $someConditional: 'true' } }),
      { x: { $someConditional: true } });
  });
});
