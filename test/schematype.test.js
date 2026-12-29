'use strict';

/**
 * Module dependencies.
 */

const start = require('./common');

const mongoose = start.mongoose;

const assert = require('assert');

const Schema = mongoose.Schema;

describe('schematype', function() {
  let db;

  before(function() {
    db = start();
  });

  after(async function() {
    await db.close();
  });

  beforeEach(() => db.deleteModel(/.*/));
  afterEach(() => require('./util').clearTestData(db));
  afterEach(() => require('./util').stopRemainingOps(db));

  it('honors the selected option', function() {
    const s = new Schema({ thought: { type: String, select: false } });
    assert.ok(!s.path('thought').selected);

    const a = new Schema({ thought: { type: String, select: true } });
    assert.ok(a.path('thought').selected);
  });

  it('properly handles specifying index in combination with unique or sparse', function() {
    let s = new Schema({ name: { type: String, index: true, unique: true } });
    assert.deepEqual(s.path('name')._index, { unique: true });
    s = new Schema({ name: { type: String, unique: true, index: true } });
    assert.deepEqual(s.path('name')._index, { unique: true });
    s = new Schema({ name: { type: String, index: true, sparse: true } });
    assert.deepEqual(s.path('name')._index, { sparse: true });
    s = new Schema({ name: { type: String, sparse: true, index: true } });
    assert.deepEqual(s.path('name')._index, { sparse: true });
  });

  it('handles index: false with unique, sparse, text set to false (gh-7620)', function() {
    let s = new Schema({ name: { type: String, index: false, unique: false } });
    assert.equal(s.path('name')._index, false);
    s = new Schema({ name: { type: String, unique: false, index: false } });
    assert.equal(s.path('name')._index, false);

    s = new Schema({ name: { type: String, index: false, sparse: false } });
    assert.equal(s.path('name')._index, false);
    s = new Schema({ name: { type: String, sparse: false, index: false } });
    assert.equal(s.path('name')._index, false);

    s = new Schema({ name: { type: String, index: false, text: false } });
    assert.equal(s.path('name')._index, false);
    s = new Schema({ name: { type: String, text: false, index: false } });
    assert.equal(s.path('name')._index, false);
  });

  it('handles unique, sparse, text set to false with no index property (gh-10738)', function() {
    let s = new Schema({ name: { type: String, unique: false } });
    assert.equal(s.path('name')._index, null);

    s = new Schema({ name: { type: String, sparse: false } });
    assert.equal(s.path('name')._index, null);

    s = new Schema({ name: { type: String, text: false } });
    assert.equal(s.path('name')._index, null);
  });

  describe('checkRequired()', function() {
    it('with inherits (gh-7486)', function() {
      const m = new mongoose.Mongoose();

      function CustomNumber(path, options) {
        m.Schema.Types.Number.call(this, path, options);
      }
      CustomNumber.prototype.cast = v => v;
      require('util').inherits(CustomNumber, m.Schema.Types.Number);
      mongoose.Schema.Types.CustomNumber = CustomNumber;

      function CustomString(path, options) {
        m.Schema.Types.String.call(this, path, options);
      }
      CustomString.prototype.cast = v => v;
      require('util').inherits(CustomString, m.Schema.Types.String);
      mongoose.Schema.Types.CustomString = CustomString;

      function CustomObjectId(path, options) {
        m.Schema.Types.ObjectId.call(this, path, options);
      }
      CustomObjectId.prototype.cast = v => v;
      require('util').inherits(CustomObjectId, m.Schema.Types.ObjectId);
      mongoose.Schema.Types.CustomObjectId = CustomObjectId;

      function CustomUUID(path, options) {
        m.Schema.Types.UUID.call(this, path, options);
      }
      CustomUUID.prototype.cast = v => v;
      require('util').inherits(CustomUUID, m.Schema.Types.UUID);
      mongoose.Schema.Types.CustomUUID = CustomUUID;

      const s = new Schema({
        foo: { type: CustomNumber, required: true },
        bar: { type: CustomString, required: true },
        baz: { type: CustomObjectId, required: true },
        qux: { type: CustomUUID, required: true }
      });
      const M = m.model('Test', s);
      const doc = new M({ foo: 1, bar: '2', baz: new mongoose.Types.ObjectId(), qux: '09190f70-3d30-11e5-8814-0f4df9a59c41' });
      const err = doc.validateSync();
      assert.ifError(err);
    });
  });

  it('handles function as positional message arg (gh-8360)', function() {
    const schema = Schema({
      name: {
        type: String,
        validate: [() => false, err => `${err.path} is invalid!`]
      }
    });

    const err = schema.path('name').doValidateSync('test');
    assert.equal(err.name, 'ValidatorError');
    assert.equal(err.message, 'name is invalid!');
  });

  describe('clone()', function() {
    let schemaType;
    beforeEach(function() {
      schemaType = Schema({ value: String }).path('value');
    });

    function cloneAndTestDeepEquals() {
      const clone = schemaType.clone();
      assert.deepStrictEqual(clone, schemaType);
    }

    it('clones added default', function() {
      schemaType.default(() => 'abc');
      cloneAndTestDeepEquals();
    });

    it('clones added getters', function() {
      schemaType.get(v => v.trim());
      cloneAndTestDeepEquals();
    });

    it('clones added immutable', function() {
      // Note: cannot compare with deep equals due to the immutable function
      schemaType.immutable(true);
      let clonePath = schemaType.clone();
      assert.equal(schemaType.$immutable, clonePath.$immutable);
      assert.equal(schemaType.setters.length, clonePath.setters.length);

      schemaType.immutable(false);
      clonePath = schemaType.clone();
      assert.equal(schemaType.$immutable, clonePath.$immutable);
      assert.equal(schemaType.setters.length, clonePath.setters.length);
    });

    it('clones added index', function() {
      schemaType.index(true);
      cloneAndTestDeepEquals();
    });

    it('clones added ref', function() {
      schemaType.ref('User');
      cloneAndTestDeepEquals();
    });

    it('clones added required', function() {
      schemaType.required(true);
      cloneAndTestDeepEquals();
    });

    it('clones added select: false', function() {
      schemaType.select(false);
      cloneAndTestDeepEquals();
    });

    it('clones added setter', function() {
      schemaType.set(v => v.trim());
      cloneAndTestDeepEquals();
    });

    it('clones added sparse', function() {
      schemaType.sparse(true);
      cloneAndTestDeepEquals();
    });

    it('clones added sparse (index option)', function() {
      schemaType.sparse(true);
      cloneAndTestDeepEquals();
    });

    it('clones added text (index option)', function() {
      schemaType.text(true);
      cloneAndTestDeepEquals();
    });

    it('clones added unique (index option)', function() {
      schemaType.unique(true);
      cloneAndTestDeepEquals();
    });

    it('clones added validator', function() {
      schemaType.validate(v => v.length > 3);
      cloneAndTestDeepEquals();
    });

    it('clones updated caster', function() {
      schemaType.cast(v => v.length > 3 ? v : v.trim());
      cloneAndTestDeepEquals();
    });
  });

  describe('get()', function() {
    Object.values(mongoose.SchemaTypes).forEach(schemaType => {
      it(`${schemaType.name} has a \`get\` method`, () => {
        assert.strictEqual(typeof schemaType.get, 'function');
      });
    });

    it('adds a getter to only the given SchemaType class', function() {
      class CustomType extends mongoose.SchemaType {}
      CustomType.get(v => v + 1);
      CustomType.get(v => v * 2);

      assert.deepStrictEqual(new CustomType('test').getters.map(getter => getter(5)), [6, 10]);
      assert.deepStrictEqual(new mongoose.SchemaType('test').getters, []);
    });
  });

  it('merges default validators (gh-14070)', function() {
    class TestSchemaType extends mongoose.SchemaType {}
    TestSchemaType.set('validate', checkIfString);

    const schemaType = new TestSchemaType('test-path', {
      validate: checkIfLength2
    });

    assert.equal(schemaType.validators.length, 2);
    assert.equal(schemaType.validators[0].validator, checkIfString);
    assert.equal(schemaType.validators[1].validator, checkIfLength2);

    let err = schemaType.doValidateSync([1, 2]);
    assert.ok(err);
    assert.equal(err.name, 'ValidatorError');

    err = schemaType.doValidateSync('foo');
    assert.ok(err);
    assert.equal(err.name, 'ValidatorError');

    err = schemaType.doValidateSync('ab');
    assert.ifError(err);

    function checkIfString(v) {
      return typeof v === 'string';
    }
    function checkIfLength2(v) {
      return v.length === 2;
    }
  });

  describe('set()', function() {
    describe('SchemaType.set()', function() {
      it('SchemaType.set, is a function', () => {
        assert.equal(typeof mongoose.SchemaType.set, 'function');
      });
      it('should allow setting values to a given property gh-13510', async function() {
        const m = new mongoose.Mongoose();
        await m.connect(start.uri);
        m.SchemaTypes.Date.setters.push(v => typeof v === 'string' && /^\d{8}$/.test(v) ? new Date(v.slice(0, 4), +v.slice(4, 6) - 1, v.slice(6, 8)) : v);
        const testSchema = new m.Schema({
          myDate: Date
        });
        const Test = m.model('Test', testSchema);
        await Test.deleteMany({});
        const doc = new Test();
        doc.myDate = '20220601';
        await doc.save();
        await m.connections[0].close();
        assert(doc.myDate instanceof Date);
      });

      after(() => {
        mongoose.SchemaTypes.Date.setters = [];
      });
    });

    const typesToTest = Object.values(mongoose.SchemaTypes).
      filter(t => t.name !== 'SchemaSubdocument' && t.name !== 'SchemaDocumentArray' && t.name !== 'Union' && t.name !== 'SchemaDocumentArrayElement');

    typesToTest.forEach((type) => {
      it(type.name + ', when given a default option, set its', () => {
        // Act
        type.set('someRandomOption', true);
        const schema = new mongoose.Schema({ test: type });

        // Assert
        assert.equal(schema.path('test').options.someRandomOption, true);

        delete type.defaultOptions.someRandomOption;
      });
    });
  });
  it('demonstrates the `validateAll()` function (gh-6910)', function() {
    const validateSchema = new Schema({ name: String, password: String });
    validateSchema.path('name').validate({
      validator: function(v) {
        return v.length > 5;
      },
      message: 'name must be longer than 5 characters'
    });
    validateSchema.path('password').validateAll([
      {
        validator: function(v) {
          return this.name !== v;
        },
        message: 'password must not equal name'
      },
      {
        validator: function(v) {
          return v.length > 5;
        },
        message: 'password must be at least six characters'
      }
    ]);
    assert.equal(validateSchema.path('password').validators.length, 2);

    const passwordPath = validateSchema.path('password');
    assert.throws(
      () => { throw passwordPath.doValidateSync('john', { name: 'john' }); },
      /password must not equal name/
    );
    assert.throws(
      () => { throw passwordPath.doValidateSync('short', { name: 'john' }); },
      /password must be at least six characters/
    );
  });

  it('supports getEmbeddedSchemaType() (gh-8389)', function() {
    const schema = new Schema({ name: String, tags: [String] });
    assert.strictEqual(schema.path('name').getEmbeddedSchemaType(), undefined);
    const schemaType = schema.path('tags').getEmbeddedSchemaType();
    assert.ok(schemaType);
    assert.equal(schemaType.instance, 'String');
    assert.equal(schemaType.path, 'tags');
  });

  it('castForQuery() finds $conditionalHandlers inherited through the prototype chain', function() {
    class CustomType extends mongoose.SchemaType {
      cast(v) {
        return String(v);
      }
    }
    CustomType.prototype.$conditionalHandlers = Object.create(mongoose.SchemaType.prototype.$conditionalHandlers);
    const schemaType = new CustomType('test');

    assert.deepStrictEqual(schemaType.castForQuery('$in', [1, 2]), ['1', '2']);
    assert.throws(() => schemaType.castForQuery('valueOf', 1), /Can't use valueOf/);
  });

  it('castForQuery() wraps non-array $all in an array', function() {
    const schema = new Schema({ age: Number });
    assert.deepStrictEqual(schema.path('age').castForQuery('$all', '42'), [42]);
  });

  describe('conflicting and combined index options', function() {
    it('throws if index: false is combined with unique, sparse, or text', function() {
      assert.throws(() => new Schema({ name: { type: String, index: false, unique: true } }), /`index` set to false and `unique` set to true/);
      assert.throws(() => new Schema({ name: { type: String, unique: true, index: false } }), /`index` set to false and `unique` set to true/);
      assert.throws(() => new Schema({ name: { type: String, index: false, sparse: true } }), /`index` set to false and `sparse` set to true/);
      assert.throws(() => new Schema({ name: { type: String, sparse: true, index: false } }), /`index` set to false and `sparse` set to true/);
      assert.throws(() => new Schema({ name: { type: String, index: false, text: true } }), /`index` set to false and `text` set to true/);
    });

    it('converts string index to an object if unique, sparse, or text is set', function() {
      const schema = new Schema({
        unique: { type: String, index: 'hashed', unique: true },
        sparse: { type: String, index: '2dsphere', sparse: true },
        text: { type: String, index: 'hashed', text: true }
      });
      assert.deepStrictEqual(schema.path('unique')._index, { type: 'hashed', unique: true });
      assert.deepStrictEqual(schema.path('sparse')._index, { type: '2dsphere', sparse: true });
      assert.deepStrictEqual(schema.path('text')._index, { type: 'hashed', text: true });
    });

    it('supports text with index: true', function() {
      const schema = new Schema({ name: { type: String, index: true, text: true } });
      assert.deepStrictEqual(schema.path('name')._index, { text: true });
    });
  });

  describe('default()', function() {
    it('throws if default is a schema', function() {
      assert.throws(
        () => new Schema({ name: { type: String, default: new Schema({}) } }),
        /Cannot set default value of path `name` to a mongoose Schema instance/
      );
    });

    it('uses an array as the default if called with multiple arguments', function() {
      const schemaType = new Schema({ tags: [String] }).path('tags');
      assert.deepStrictEqual(schemaType.default('a', 'b'), ['a', 'b']);
      assert.deepStrictEqual(schemaType.default(), ['a', 'b']);
    });
  });

  describe('custom schema types', function() {
    it('static cast() gets and sets the caster', function() {
      class CustomType extends mongoose.SchemaType {}
      const caster = v => String(v);

      assert.strictEqual(CustomType.cast(caster), caster);
      assert.strictEqual(CustomType.cast(), caster);
      assert.strictEqual(CustomType.cast(false)(42), 42);
      assert.strictEqual(mongoose.SchemaType.cast(), undefined);
    });

    it('castFunction() falls back to identity function if `cast: false` and no default caster', function() {
      const schemaType = new mongoose.SchemaType('test', { cast: false });
      assert.strictEqual(schemaType.castFunction()(42), 42);
    });

    it('throws if cast() or toJSONSchema() is not implemented', function() {
      const schemaType = new mongoose.SchemaType('test', {}, 'CustomType');
      assert.throws(() => schemaType.cast(42), /does not implement a `cast\(\)` function/);
      assert.throws(() => schemaType.toJSONSchema(), /unsupported SchemaType to JSON Schema: CustomType at path "test"/);
    });

    it('uses SchemaTypeOptions if OptionsConstructor is not set', function() {
      class CustomType extends mongoose.SchemaType {}
      CustomType.prototype.OptionsConstructor = null;
      assert.ok(new CustomType('test').options instanceof mongoose.SchemaTypeOptions);
    });
  });

  describe('validators', function() {
    it('required(null) removes the required validator', function() {
      const schemaType = new Schema({ name: { type: String, required: true } }).path('name');
      assert.strictEqual(schemaType.validators.length, 1);

      schemaType.required(null);
      assert.strictEqual(schemaType.isRequired, false);
      assert.deepStrictEqual(schemaType.validators, []);
    });

    it('skips required validator if required function returned false for a nested path', async function() {
      const schema = new Schema({ contact: { name: String, email: { type: String, required: () => false } } });
      const Test = db.model('Test', schema);
      const doc = new Test({ contact: { name: 'test', email: undefined } });
      await doc.validate();
    });

    it('skips required validator if path is not selected', async function() {
      const schema = new Schema({ name: String, email: { type: String, required: true } });
      const Test = db.model('Test', schema);
      const doc = Test.hydrate({ _id: new mongoose.Types.ObjectId(), name: 'test' }, { name: 1 });
      doc.$__.cachedRequired = {};
      await schema.path('email').doValidate(undefined, doc);
    });

    it('clones validator options that contain nested objects', async function() {
      const schemaType = new Schema({ name: String }).path('name');
      const options = { message: 'oops', nested: { answer: 42 } };
      schemaType.validate(() => false, options);
      options.nested.answer = 0;

      const err = await schemaType.doValidate('test').then(() => null, err => err);
      assert.strictEqual(err.message, 'oops');
      assert.strictEqual(err.properties.nested.answer, 42);
    });

    it('ignores malformed validators', async function() {
      const schemaType = new Schema({ name: String }).path('name');
      schemaType.validators = [{ validator: 'not a function' }];
      await schemaType.doValidate('test');
    });
  });

  describe('doValidateSync()', function() {
    it('skips undefined if path is not required', function() {
      const schemaType = new Schema({ name: { type: String, validate: () => false } }).path('name');
      assert.strictEqual(schemaType.doValidateSync(undefined), null);
      assert.ok(schemaType.doValidateSync('test'));
    });

    it('supports regular expressions', function() {
      const schemaType = new Schema({ name: { type: String, validate: /^foo$/ } }).path('name');
      assert.strictEqual(schemaType.doValidateSync('bar').name, 'ValidatorError');
      assert.ifError(schemaType.doValidateSync('foo'));
    });

    it('reports regular expression failure if a later validator succeeds', function() {
      const validate = [{ validator: /^foo$/, message: 'must be foo' }, { validator: () => true }];
      const schemaType = new Schema({ name: { type: String, validate } }).path('name');
      assert.strictEqual(schemaType.doValidateSync('bar').message, 'must be foo');
      assert.ifError(schemaType.doValidateSync('foo'));
    });

    it('ignores malformed validators', function() {
      const schemaType = new Schema({ name: String }).path('name');
      schemaType.validators = [null, { validator: 'not a function' }];
      assert.ifError(schemaType.doValidateSync('test'));
    });
  });

  describe('casting refs', function() {
    it('leaves null and primitive values as is when initializing', function() {
      const Test = db.model('Test', new Schema({ parent: { type: String, ref: 'Test' } }));
      assert.strictEqual(Test.hydrate({ parent: null }).parent, null);
      assert.strictEqual(Test.schema.path('parent').cast(null, null, true), null);
      assert.strictEqual(Test.hydrate({ parent: 42 }).parent, 42);
    });

    it('_castRef() throws CastError if value is a primitive and not initializing', function() {
      const schemaType = new Schema({ parent: { type: String, ref: 'Test' } }).path('parent');
      assert.throws(() => schemaType._castRef(42), { name: 'CastError', path: 'parent' });
    });

    it('hydrates POJO set on populated path unless populated with lean', async function() {
      const Person = db.model('Person', new Schema({ name: String }));
      const Test = db.model('Test', new Schema({ person: { type: 'ObjectId', ref: 'Person' } }));
      const person = await Person.create({ name: 'Alice' });
      const { _id } = await Test.create({ person });

      const doc = await Test.findById(_id).populate({ path: 'person', options: { sort: { name: 1 } } });
      doc.person = { _id: person._id, name: 'Bob' };
      assert.ok(doc.person instanceof Person);
      assert.strictEqual(doc.person.name, 'Bob');

      const leanDoc = await Test.findById(_id).populate({ path: 'person', options: { lean: true } });
      leanDoc.person = { _id: person._id, name: 'Bob' };
      assert.ok(!(leanDoc.person instanceof mongoose.Document));
      assert.strictEqual(leanDoc.person.name, 'Bob');
    });
  });
});
