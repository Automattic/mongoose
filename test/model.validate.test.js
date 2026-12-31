'use strict';

const start = require('./common');

const assert = require('assert');

const get = require('../lib/helpers/get');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

describe('model: validate: ', function() {
  beforeEach(() => mongoose.deleteModel(/.*/));
  after(() => mongoose.deleteModel(/.*/));

  it('Model.validate() (gh-7587)', async function() {
    const Model = mongoose.model('Test', new Schema({
      name: {
        first: {
          type: String,
          required: true
        },
        last: {
          type: String,
          required: true
        }
      },
      age: {
        type: Number,
        required: true
      },
      comments: [{ name: { type: String, required: true } }]
    }));


    let err = null;
    let obj = null;

    err = await Model.validate({ age: null }, ['age']).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['age']);

    err = await Model.validate({ name: {} }, ['name']).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['name.first', 'name.last']);

    obj = { name: { first: 'foo' } };
    err = await Model.validate(obj, ['name']).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['name.last']);

    obj = { comments: [{ name: 'test' }, {}] };
    err = await Model.validate(obj, ['comments']).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['comments.name']);

    obj = { age: '42' };
    obj = await Model.validate(obj, ['age']);
    assert.strictEqual(obj.age, 42);
  });

  it('Model.validate() with missing deeply nested objects', async function() {
    const Model = mongoose.model('Test', new Schema({
      name: String,
      profile: { address: { city: { type: String, required: true } } }
    }));

    const err = await Model.validate({ name: 'test' }).then(() => null, err => err);
    assert.equal(err.name, 'ValidationError');
    assert.deepEqual(Object.keys(err.errors), ['profile.address.city']);
  });

  it('Model.validate() validates paths underneath a nested path in the paths list', async function() {
    const Model = mongoose.model('Test', new Schema({
      profile: { address: { city: { type: String, required: true } } }
    }));

    const err = await Model.validate({}, ['profile.address']).then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['profile.address.city']);
  });

  it('Model["~standard"].validate() validates using standard schema result format', async function() {
    const User = mongoose.model('User', new Schema({
      name: {
        type: String,
        required: true,
        minlength: 2
      },
      age: {
        type: Number,
        min: 18
      },
      friends: [{ type: String, minlength: 3 }]
    }));

    assert.equal(User['~standard'].version, 1);
    assert.equal(User['~standard'].vendor, 'mongoose');

    const validResult = await User['~standard'].validate({
      name: 'Val',
      age: '42',
      friends: ['John']
    });

    assert.deepStrictEqual(validResult, {
      value: {
        name: 'Val',
        // Important: Mongoose still casts values internally so users need to use the result
        // of `validate()`.
        age: 42,
        friends: ['John']
      }
    });

    const invalidResult = await User['~standard'].validate({
      name: 'V',
      age: 16,
      friends: ['Al']
    });

    assert.deepStrictEqual(invalidResult.issues.map(issue => issue.path), [
      ['name'],
      ['age'],
      ['friends', 0]
    ]);
    assert.ok(invalidResult.issues.every(issue => typeof issue.message === 'string'));

    const skippedResult = await User['~standard'].validate({
      name: 'Val',
      age: '16'
    }, {
      libraryOptions: { pathsToSkip: ['age'] }
    });

    assert.deepStrictEqual(skippedResult, {
      value: {
        name: 'Val',
        age: 16
      }
    });
  });

  it('Model["~standard"].validate() respects discriminators', async function() {
    const AnimalSchema = new Schema({ name: String }, { discriminatorKey: 'kind' });
    const Animal = mongoose.model('Animal', AnimalSchema);
    Animal.discriminator('dog', new Schema({
      barks: { type: Boolean, required: true }
    }));

    const result = await Animal['~standard'].validate({
      kind: 'dog',
      name: 'Daisy'
    });

    assert.deepStrictEqual(result.issues.map(issue => issue.path), [['barks']]);
  });

  it('Model.validate(...) validates paths in arrays (gh-8821)', async function() {
    const userSchema = new Schema({
      friends: [{ type: String, required: true, minlength: 3 }]
    });

    const User = mongoose.model('User', userSchema);

    const err = await User.validate({ friends: [null, 'A'] }).catch(err => err);

    assert.ok(err.errors['friends.0']);
    assert.ok(err.errors['friends.1']);
  });

  it('Model.validate(...) respects discriminators (gh-12621)', async function() {
    const CatSchema = new Schema({ meows: { type: Boolean, required: true } });
    const DogSchema = new Schema({ barks: { type: Boolean, required: true } });
    const AnimalSchema = new Schema(
      { id: String },
      { discriminatorKey: 'kind' }
    );
    AnimalSchema.discriminator('cat', CatSchema);
    AnimalSchema.discriminator('dog', DogSchema);

    const Animal = mongoose.model('Test', AnimalSchema);

    const invalidPet1 = new Animal({
      id: '123',
      kind: 'dog',
      meows: true
    });

    const err = await Animal.validate(invalidPet1).then(() => null, err => err);
    assert.ok(err);
    assert.ok(err.errors['barks']);
  });

  it('Model.validate() works with arrays (gh-10669)', async function() {
    const testSchema = new Schema({
      docs: [String]
    });

    const Test = mongoose.model('Test', testSchema);

    const test = { docs: ['6132655f2cdb9d94eaebc09b'] };

    const err = await Test.validate(test).then(() => null, err => err);
    assert.ifError(err);
  });

  it('Model.validate(...) uses document instance as context by default (gh-10132)', async function() {
    const userSchema = new Schema({
      name: {
        type: String,
        required: function() {
          return this.nameRequired;
        }
      },
      nameRequired: Boolean
    });

    const User = mongoose.model('User', userSchema);

    const user = new User({ name: 'test', nameRequired: false });
    const err = await User.validate(user).then(() => null, err => err);

    assert.ifError(err);

  });
  it('Model.validate(...) uses object as context by default (gh-10346)', async() => {

    const userSchema = new mongoose.Schema({
      name: { type: String, required: true },
      age: { type: Number, required() {return this && this.name === 'John';} }
    });

    const User = mongoose.model('User', userSchema);

    const err1 = await User.validate({ name: 'John' }).then(() => null, err => err);
    assert.ok(err1);

    const err2 = await User.validate({ name: 'Sam' }).then(() => null, err => err);
    assert.ok(err2 === null);
  });
  it('Model.validate(...) supports passing in an object, array or string (gh-10353)', async function() {
    const testSchema = new Schema({
      docs: {
        type: String,
        validate: () => false
      },
      name: {
        type: String,
        validate: () => false
      },
      obj: {
        type: String,
        validate: () => false
      },
      arr: {
        type: String,
        validate: () => false
      }
    });

    const Test = mongoose.model('Test', testSchema);

    let test = { obj: 1, docs: 'a doc' };
    let pathsOrOptions = { pathsToSkip: ['obj'] };
    await assert.rejects(async() => {
      await Test.validate(test, pathsOrOptions);
    }, { message: 'Validation failed: docs: Validator failed for path `docs` with value `a doc`' });
    test = { arr: 1, docs: 'a doc' };
    pathsOrOptions = ['arr'];
    await assert.rejects(async() => {
      await Test.validate(test, pathsOrOptions);
    }, { message: 'Validation failed: arr: Validator failed for path `arr` with value `1`' });
    test = { name: 1, docs: 'a doc' };
    pathsOrOptions = 'name';
    await assert.rejects(async() => {
      await Test.validate(test, pathsOrOptions);
    }, { message: 'Validation failed: name: Validator failed for path `name` with value `1`' });
  });

  it('Model.validate() pathsToSkip string only skips exact paths', async function() {
    const Model = mongoose.model('Test', new Schema({
      name: { type: String, required: true },
      username: { type: String, required: true }
    }));

    const err = await Model.validate({}, { pathsToSkip: 'username' }).then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors), ['name']);
  });

  it('runs validation on casted paths even if cast error happened', async function() {
    const Model = mongoose.model('Test', new Schema({
      invalid1: {
        type: String,
        validate: () => false
      },
      myNumber: {
        type: Number,
        required: true
      },
      invalid2: {
        type: String,
        validate: () => false
      }
    }));

    const err = await Model.validate({ invalid1: 'foo', myNumber: 'not a number', invalid2: 'bar' }).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors).sort(), ['invalid1', 'invalid2', 'myNumber']);
    assert.equal(err.errors['myNumber'].name, 'CastError');
    assert.equal(err.errors['invalid1'].name, 'ValidatorError');
  });

  it('should return cast errors when validating only paths that fail casting', async function() {
    const Model = mongoose.model('Test', new Schema({
      validPath: {
        type: String,
        required: true
      },
      invalidPath1: {
        type: Number,
        required: true
      },
      invalidPath2: {
        type: Number,
        required: true
      }
    }));

    const err = await Model.validate({ validPath: 'foo', invalidPath1: 'not a number', invalidPath2: 'not a number' }, ['invalidPath1', 'invalidPath2']).
      then(() => null, err => err);
    assert.ok(err);
    assert.deepEqual(Object.keys(err.errors).sort(), ['invalidPath1', 'invalidPath2']);
    assert.equal(err.errors['invalidPath1'].name, 'CastError');
    assert.equal(err.errors['invalidPath2'].name, 'CastError');
  });

  describe('maps', function() {
    it('does not report the required value type of a map that has no such value', async function() {
      const Model = mongoose.model('Test', new Schema({
        name: String,
        labels: { type: Map, of: { type: String, required: true } }
      }));

      await Model.validate({ name: 'test' });
      await Model.validate({ name: 'test', labels: {} });
      const obj = await Model.validate({ name: 'test', labels: { env: 'prod' } });
      assert.equal(get(obj, 'labels.env'), 'prod');
    });

    it('runs the validators of the values of a map', async function() {
      const Model = mongoose.model('Test', new Schema({
        scores: { type: Map, of: { type: Number, min: 0 } },
        labels: { type: Map, of: { type: String, required: true } },
        nested: { colors: { type: Map, of: { type: String, enum: ['red', 'blue'] } } }
      }));

      const err = await Model.validate({
        scores: { math: -1, art: 5 },
        labels: { env: null },
        nested: { colors: { sky: 'green', sea: 'blue' } }
      }).then(() => null, err => err);

      assert.ok(err);
      assert.deepStrictEqual(
        Object.keys(err.errors).sort(),
        ['labels.env', 'nested.colors.sky', 'scores.math']
      );
      assert.equal(err.errors['scores.math'].kind, 'min');
      assert.equal(err.errors['labels.env'].kind, 'required');
      assert.equal(err.errors['nested.colors.sky'].kind, 'enum');
    });

    it('runs the validators of maps of subdocuments and of arrays', async function() {
      const Model = mongoose.model('Test', new Schema({
        people: { type: Map, of: new Schema({ age: { type: Number, min: 0 } }, { _id: false }) },
        lists: { type: Map, of: [{ type: Number, min: 0 }] }
      }));

      const err = await Model.validate({
        people: { ann: { age: -1 }, bob: { age: 1 } },
        lists: { a: [1, -2] }
      }).then(() => null, err => err);

      assert.ok(err);
      assert.deepStrictEqual(Object.keys(err.errors).sort(), ['lists.a.1', 'people.ann.age']);
    });

    it('applies the paths to validate and to skip to the values of a map', async function() {
      const Model = mongoose.model('Test', new Schema({
        name: { type: String, required: true },
        scores: { type: Map, of: { type: Number, min: 0 } }
      }));

      await Model.validate({ scores: { math: -1 } }, { pathsToSkip: ['name', 'scores'] });

      let err = await Model.validate({ scores: { math: -1 } }, ['name']).then(() => null, err => err);
      assert.deepStrictEqual(Object.keys(err.errors), ['name']);

      err = await Model.validate({ scores: { math: -1 } }, ['scores']).then(() => null, err => err);
      assert.deepStrictEqual(Object.keys(err.errors), ['scores.math']);
    });
  });
});
