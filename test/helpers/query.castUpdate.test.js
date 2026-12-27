'use strict';

const Schema = require('../../lib/schema');
const assert = require('assert');
const castUpdate = require('../../lib/helpers/query/castUpdate');
const { BSONRegExp } = require('mongodb/lib/bson');

describe('castUpdate', function() {
  it('casts nested paths set to objects with a null prototype', function() {
    const schema = new Schema({ nested: { num: Number } });
    const obj = { $set: { nested: Object.assign(Object.create(null), { num: '42', notInSchema: 1 }) } };

    const res = castUpdate(schema, obj);
    assert.deepStrictEqual(res, { $set: { nested: Object.assign(Object.create(null), { num: 42 }) } });
  });

  it('avoids adding `$each` if `$addToSet` on mixed array (gh-11284)', function() {
    const schema = new Schema({ test: [] });
    const obj = { $addToSet: { test: [1, 2, 3] } };

    const res = castUpdate(schema, obj);
    assert.deepEqual(res, { $addToSet: { test: [1, 2, 3] } });
  });

  it('casts the update correctly when target discriminator type is missing', function() {
    const shapeSchema = Schema({ name: String }, { discriminatorKey: 'kind' });
    const schema = Schema({ shape: shapeSchema });

    schema
      .path('shape')
      .discriminator(
        'gh8378_Circle',
        Schema({ radius: String, color: String })
      );

    // schema
    //   .path('shape')
    //   .discriminator('gh8378_Square', Schema({ side: Number, color: String }));

    const toBeUpdated = {
      'shape.name': 'aName',
      'shape.kind': 'gh8378_Square',
      'shape.side': 4,
      'shape.color': 'white'
    };

    const res = castUpdate(schema, { $set: toBeUpdated });
    assert.deepEqual(res, { $set: toBeUpdated });
  });

  describe('nested objects on embedded discriminators', function() {
    const eventSchema = new Schema({ name: String }, { discriminatorKey: 'kind' });
    const schema = new Schema({ events: [eventSchema] });
    schema.path('events').discriminator('Purchase', new Schema({
      details: { quantity: Number, currency: String, serial: { type: Number, immutable: true } }
    }));
    schema.path('events').discriminator('Click', new Schema({ url: String }));

    it('keeps $unset and null assignments to the whole nested object', function() {
      const filter = { 'events.kind': 'Purchase' };
      const unset = { $unset: { 'events.$.details': 1, 'events.$.unknown': 1 } };
      assert.deepStrictEqual(castUpdate(schema, unset, {}, null, filter), {
        $unset: { 'events.$.details': 1 }
      });
      const update = { 'events.$.details': null };
      assert.deepStrictEqual(castUpdate(schema, update, { strict: 'throw' }, null, filter), {
        $set: { 'events.$.details': null }
      });
    });

    it('rejects scalar values for the whole nested object', function() {
      const filter = { 'events.kind': 'Purchase' };
      assert.throws(
        () => castUpdate(schema, { $set: { 'events.$.details': 'oops' } }, { strict: 'throw' }, null, filter),
        { name: 'StrictModeError', path: 'events.$.details' }
      );
      assert.deepStrictEqual(castUpdate(schema, { $inc: { 'events.$.details': 1 } }, {}, null, filter), {});
    });

    it('casts replacement fields using the discriminator selected by an array filter', function() {
      const options = { arrayFilters: [{ 'event.kind': 'Purchase' }] };
      const update = { $set: { 'events.$[event].details': { quantity: '2', unknown: 1 } } };
      assert.deepStrictEqual(castUpdate(schema, update, options), {
        $set: { 'events.$[event].details': { quantity: 2 } }
      });
    });

    it('strips immutable fields from a replacement while casting mutable siblings', function() {
      const filter = { 'events.kind': 'Purchase' };
      const update = { $set: { 'events.$.details': { serial: '9', quantity: '2' } } };
      assert.deepStrictEqual(castUpdate(schema, update, { strict: true }, null, filter), {
        $set: { 'events.$.details': { quantity: 2 } }
      });
    });

    it('reports the immutable discriminator field in strict throw mode', function() {
      const filter = { 'events.kind': 'Purchase' };
      const update = { $set: { 'events.$.details': { serial: '9' } } };
      assert.throws(
        () => castUpdate(schema, update, { strict: 'throw' }, null, filter),
        { name: 'StrictModeError', message: /events\.\$\.details\.serial is immutable/ }
      );
    });

    it('casts immutable discriminator fields on insert or when overwriteImmutable is set', function() {
      const filter = { 'events.kind': 'Purchase' };
      const insert = { $setOnInsert: { 'events.$.details': { serial: '9' } } };
      assert.deepStrictEqual(castUpdate(schema, insert, { strict: 'throw' }, null, filter), {
        $setOnInsert: { 'events.$.details': { serial: 9 } }
      });
      const update = { $set: { 'events.$.details': { serial: '9' } } };
      const options = { strict: 'throw', overwriteImmutable: true };
      assert.deepStrictEqual(castUpdate(schema, update, options, null, filter), {
        $set: { 'events.$.details': { serial: 9 } }
      });
    });

    it('retains a discriminator specified in the update when casting nested fields', function() {
      const update = { $set: { 'events.$.kind': 'Purchase', 'events.$.details': { quantity: '2' } } };
      assert.deepStrictEqual(castUpdate(schema, update), {
        $set: { 'events.$.kind': 'Purchase', 'events.$.details': { quantity: 2 } }
      });
    });

    it('uses the matching array filter when two discriminators share an array', function() {
      const options = { arrayFilters: [{ 'purchase.kind': 'Purchase' }, { 'click.kind': 'Click' }] };
      const purchase = 'events.$[purchase].details';
      const click = 'events.$[click].details';
      for (const paths of [[click, purchase], [purchase, click]]) {
        const update = { $set: Object.fromEntries(paths.map(path => [path, { quantity: '2' }])) };
        assert.deepStrictEqual(castUpdate(schema, update, options), {
          $set: { [purchase]: { quantity: 2 } }
        });
      }
    });

    it('still rejects a nested object that belongs to a different discriminator', function() {
      const update = { $unset: { 'events.$.details': 1 } };
      assert.throws(
        () => castUpdate(schema, update, { strict: 'throw' }, null, { 'events.kind': 'Click' }),
        { name: 'StrictModeError', path: 'events.$.details' }
      );
    });
  });

  it('casts a schema path whose name is also an update modifier', function() {
    // Arrange
    const accountSchema = new Schema({ $each: Number });
    const update = { $set: { $each: '42' } };

    // Act
    const castedUpdate = castUpdate(accountSchema, update);

    // Assert
    assert.deepEqual(castedUpdate, { $set: { $each: 42 } });
  });

  it('casts a nested schema path whose root name is also an update modifier', function() {
    // Arrange
    const accountSchema = new Schema({ $each: { count: Number } });
    const update = { $set: { $each: { count: '42' } } };

    // Act
    const castedUpdate = castUpdate(accountSchema, update);

    // Assert
    assert.deepEqual(castedUpdate, { $set: { $each: { count: 42 } } });
  });

  it('preserves scalar update operators on a nested modifier-named path', function() {
    // Arrange
    const accountSchema = new Schema({ $each: { count: Number } });
    const updates = [
      { $unset: { $each: 1 } },
      { $set: { $each: null } },
      { $rename: { $each: 'archived' } }
    ];

    // Act
    const castedUpdates = updates.map(update => castUpdate(accountSchema, structuredClone(update)));

    // Assert
    assert.deepEqual(castedUpdates, updates);
  });

  it('casts a modifier-named schema path nested under another path', function() {
    // Arrange
    const accountSchema = new Schema({ preferences: { $each: Number } });
    const update = { $set: { preferences: { $each: '42' } } };

    // Act
    const castedUpdate = castUpdate(accountSchema, update);

    // Assert
    assert.deepEqual(castedUpdate, { $set: { preferences: { $each: 42 } } });
  });

  it('casts an array schema path whose name is also an update modifier', function() {
    // Arrange
    const accountSchema = new Schema({ $each: [Number] });
    const update = { $push: { $each: '42' } };

    // Act
    const castedUpdate = castUpdate(accountSchema, update);

    // Assert
    assert.deepEqual(castedUpdate, { $push: { $each: 42 } });
  });

  it('preserves a mixed schema path whose name is also an update modifier', function() {
    // Arrange
    const accountSchema = new Schema({ $in: Schema.Types.Mixed });
    const update = { $set: { $in: { count: '42' } } };

    // Act
    const castedUpdate = castUpdate(accountSchema, update);

    // Assert
    assert.deepEqual(castedUpdate, { $set: { $in: { count: '42' } } });
  });

  it('only copies equality conditions from the filter when upserting with an empty update', function() {
    const schema = new Schema({ name: String, email: String, phone: String, age: Number });
    const filter = {
      name: 'test',
      email: /@example\.com$/,
      phone: new BSONRegExp('^555'),
      age: { $gt: 18 },
      $or: [{ age: 20 }, { age: 21 }]
    };

    const res = castUpdate(schema, {}, { upsert: true }, null, filter);
    assert.deepStrictEqual(res, { $setOnInsert: { name: 'test' } });
    assert.deepStrictEqual(Object.keys(filter), ['name', 'email', 'phone', 'age', '$or']);
  });

  it('aggregates cast errors from $rename', function() {
    const schema = new Schema({ name: String, email: String });
    const update = { $rename: { name: null, email: null } };
    const context = { options: { multipleCastError: true } };

    assert.throws(
      () => castUpdate(schema, update, {}, context),
      error => error.name === 'ValidationError' &&
        error.errors.name?.name === 'CastError' &&
        error.errors.email?.name === 'CastError'
    );
  });

  it('aggregates cast errors from $pull', function() {
    const schema = new Schema({
      items: [{
        count: {
          type: Number,
          cast: '{VALUE} is not a valid count for model {MODEL}'
        }
      }],
      otherItems: [{
        count: {
          type: Number,
          cast: '{VALUE} is not a valid count for model {MODEL}'
        }
      }]
    });
    const update = {
      $pull: {
        items: { count: 'not a number' },
        otherItems: { count: 'also not a number' }
      }
    };
    const context = {
      model: { modelName: 'PullModel' },
      options: { multipleCastError: true }
    };

    assert.throws(
      () => castUpdate(schema, update, {}, context),
      error => error.name === 'ValidationError' &&
        error.errors.items?.message ===
          '"not a number" is not a valid count for model PullModel' &&
        error.errors.otherItems?.message ===
          '"also not a number" is not a valid count for model PullModel'
    );
  });

  it('casts a nested primitive array element with arrayFilters after the parent path is cached (gh-16756)', function() {
    const elementSchema = new Schema({ grid: [[Number]] });
    const schema = new Schema({ outer: [new Schema({ elements: [elementSchema] })] });
    schema.path('outer.0.elements.0.grid');

    const res = castUpdate(schema, { $set: { 'outer.$[o].elements.$[e].grid.1.1': '3' } });
    assert.deepStrictEqual(res, { $set: { 'outer.$[o].elements.$[e].grid.1.1': 3 } });
  });
});
