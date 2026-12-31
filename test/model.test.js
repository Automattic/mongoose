'use strict';

/**
 * Test dependencies.
 */
const start = require('./common');

const CastError = require('../lib/error/cast');
const assert = require('assert');
const model = require('../lib/model');
const { once } = require('events');
const random = require('./util').random;
const util = require('./util');
const sinon = require('sinon');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;
const ValidatorError = mongoose.Error.ValidatorError;
const ValidationError = mongoose.Error.ValidationError;
const ObjectId = Schema.Types.ObjectId;
const DocumentObjectId = mongoose.Types.ObjectId;
const EmbeddedDocument = mongoose.Types.Subdocument;
const MongooseError = mongoose.Error;
const ObjectParameterError = require('../lib/error/objectParameter');

describe('Model', function() {
  let db;
  let Comments;
  let BlogPost;

  beforeEach(() => db.deleteModel(/.*/));

  beforeEach(function() {
    Comments = new Schema();

    Comments.add({
      title: String,
      date: Date,
      body: String,
      comments: [Comments]
    });

    BlogPost = new Schema({
      title: String,
      author: String,
      slug: String,
      date: Date,
      meta: {
        date: Date,
        visitors: Number
      },
      published: Boolean,
      mixed: {},
      numbers: [Number],
      owners: [ObjectId],
      comments: [Comments],
      nested: { array: [Number] }
    });

    BlogPost
      .virtual('titleWithAuthor')
      .get(function() {
        return this.get('title') + ' by ' + this.get('author');
      })
      .set(function(val) {
        const split = val.split(' by ');
        this.set('title', split[0]);
        this.set('author', split[1]);
      });

    BlogPost.method('cool', function() {
      return this;
    });

    BlogPost.static('woot', function() {
      return this;
    });

    BlogPost = db.model('BlogPost', BlogPost);
  });

  before(function() {
    db = start();
  });

  after(async function() {
    await db.close();
  });

  afterEach(() => util.clearTestData(db));
  afterEach(() => require('./util').stopRemainingOps(db));

  it('can be created using _id as embedded document', async function() {
    const Test = db.model('Test', Schema({
      _id: { first_name: String, age: Number },
      last_name: String,
      doc_embed: {
        some: String
      }
    }));
    await Test.deleteMany();
    const t = new Test({
      _id: {
        first_name: 'Daniel',
        age: 21
      },
      last_name: 'Alabi',
      doc_embed: {
        some: 'a'
      }
    });

    await t.save();

    const doc = await Test.findOne();

    assert.ok('last_name' in doc);
    assert.ok('_id' in doc);
    assert.ok('first_name' in doc._id);
    assert.equal(doc._id.first_name, 'Daniel');
    assert.ok('age' in doc._id);
    assert.equal(doc._id.age, 21);

    assert.ok('doc_embed' in doc);
    assert.ok('some' in doc.doc_embed);
    assert.equal(doc.doc_embed.some, 'a');
  });

  describe('constructor', function() {
    it('works without "new" keyword', function() {
      const B = BlogPost;
      let b = B();
      assert.ok(b instanceof B);
      b = B();
      assert.ok(b instanceof B);
    });
    it('works "new" keyword', function() {
      const B = BlogPost;
      let b = new B();
      assert.ok(b instanceof B);
      b = new B();
      assert.ok(b instanceof B);
    });
  });
  describe('isNew', function() {
    it('is true on instantiation', function() {
      const post = new BlogPost();
      assert.equal(post.isNew, true);
    });
  });

  it('gh-2140', function() {
    db.deleteModel(/Test/);
    const S = new Schema({
      field: [{ text: String }]
    });

    const Model = db.model('Test', S);
    const s = new Model();
    s.field = [null];
    s.field = [{ text: 'text' }];

    assert.ok(s.field[0]);
  });

  describe('schema', function() {
    it('should exist', function() {
      assert.ok(BlogPost.schema instanceof Schema);
      assert.ok(BlogPost.prototype.schema instanceof Schema);
    });
    it('emits init event', function() {
      const schema = new Schema({ name: String });
      let model;

      schema.on('init', function(model_) {
        model = model_;
      });

      db.deleteModel(/Test/);
      const Named = db.model('Test', schema);
      assert.equal(model, Named);
    });
  });

  describe('structure', function() {
    it('default when instantiated', function() {
      const post = new BlogPost();
      assert.equal(post.db.model('BlogPost').modelName, 'BlogPost');
      assert.equal(post.constructor.modelName, 'BlogPost');

      assert.ok(post.get('_id') instanceof DocumentObjectId);

      assert.equal(post.get('title'), undefined);
      assert.equal(post.get('slug'), undefined);
      assert.equal(post.get('date'), undefined);

      assert.equal(typeof post.get('meta'), 'object');
      assert.deepEqual(post.get('meta'), {});
      assert.equal(post.get('meta.date'), undefined);
      assert.equal(post.get('meta.visitors'), undefined);
      assert.equal(post.get('published'), undefined);
      assert.equal(Object.keys(post.get('nested')).length, 1);
      assert.ok(Array.isArray(post.get('nested').array));

      assert.ok(post.get('numbers').isMongooseArray);
      assert.ok(post.get('owners').isMongooseArray);
      assert.ok(post.get('comments').isMongooseDocumentArray);
      assert.ok(post.get('nested.array').isMongooseArray);
    });

    describe('array', function() {
      describe('defaults', function() {
        it('to a non-empty array', function() {
          const DefaultArraySchema = new Schema({
            arr: { type: Array, default: ['a', 'b', 'c'] },
            single: { type: Array, default: ['a'] }
          });
          const DefaultArray = db.model('Test', DefaultArraySchema);
          const arr = new DefaultArray();
          assert.equal(arr.get('arr').length, 3);
          assert.equal(arr.get('arr')[0], 'a');
          assert.equal(arr.get('arr')[1], 'b');
          assert.equal(arr.get('arr')[2], 'c');
          assert.equal(arr.get('single').length, 1);
          assert.equal(arr.get('single')[0], 'a');
        });

        it('empty', function() {
          const DefaultZeroCardArraySchema = new Schema({
            arr: { type: Array, default: [] },
            auto: [Number]
          });
          const DefaultZeroCardArray = db.model('Test', DefaultZeroCardArraySchema);
          const arr = new DefaultZeroCardArray();
          assert.equal(arr.get('arr').length, 0);
          assert.equal(arr.arr.length, 0);
          assert.equal(arr.auto.length, 0);
        });
      });
    });

    it('a hash with one null value', function() {
      const post = new BlogPost({
        title: null
      });
      assert.strictEqual(null, post.title);
    });

    it('when saved', async function() {
      const post = new BlogPost();

      await post.save();
      assert.ok(post.get('_id') instanceof DocumentObjectId);

      assert.equal(post.get('title'), undefined);
      assert.equal(post.get('slug'), undefined);
      assert.equal(post.get('date'), undefined);
      assert.equal(post.get('published'), undefined);

      assert.equal(typeof post.get('meta'), 'object');
      assert.deepEqual(post.get('meta'), {});
      assert.equal(post.get('meta.date'), undefined);
      assert.equal(post.get('meta.visitors'), undefined);

      assert.ok(post.get('owners').isMongooseArray);
      assert.ok(post.get('comments').isMongooseDocumentArray);
    });

    describe('init', function() {
      it('works', async function() {
        const post = new BlogPost();

        post.init({
          title: 'Test',
          slug: 'test',
          date: new Date(),
          meta: {
            date: new Date(),
            visitors: 5
          },
          published: true,
          owners: [new DocumentObjectId(), new DocumentObjectId()],
          comments: [
            { title: 'Test', date: new Date(), body: 'Test' },
            { title: 'Super', date: new Date(), body: 'Cool' }
          ]
        });

        assert.equal(post.get('title'), 'Test');
        assert.equal(post.get('slug'), 'test');
        assert.ok(post.get('date') instanceof Date);
        assert.equal(typeof post.get('meta'), 'object');
        assert.ok(post.get('meta').date instanceof Date);
        assert.equal(typeof post.get('meta').visitors, 'number');
        assert.equal(post.get('published'), true);

        assert.equal(post.title, 'Test');
        assert.equal(post.slug, 'test');
        assert.ok(post.date instanceof Date);
        assert.equal(typeof post.meta, 'object');
        assert.ok(post.meta.date instanceof Date);
        assert.equal(typeof post.meta.visitors, 'number');
        assert.equal(post.published, true);

        assert.ok(post.get('owners').isMongooseArray);
        assert.ok(post.get('owners')[0] instanceof DocumentObjectId);
        assert.ok(post.get('owners')[1] instanceof DocumentObjectId);

        assert.ok(post.owners.isMongooseArray);
        assert.ok(post.owners[0] instanceof DocumentObjectId);
        assert.ok(post.owners[1] instanceof DocumentObjectId);

        assert.ok(post.get('comments').isMongooseDocumentArray);
        assert.ok(post.get('comments')[0] instanceof EmbeddedDocument);
        assert.ok(post.get('comments')[1] instanceof EmbeddedDocument);

        assert.ok(post.comments.isMongooseDocumentArray);
        assert.ok(post.comments[0] instanceof EmbeddedDocument);
        assert.ok(post.comments[1] instanceof EmbeddedDocument);
      });

      it('partially', function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          date: new Date()
        });

        assert.equal(post.get('title'), 'Test');
        assert.equal(post.get('slug'), 'test');
        assert.ok(post.get('date') instanceof Date);
        assert.equal(typeof post.get('meta'), 'object');

        assert.deepEqual(post.get('meta'), {});
        assert.equal(post.get('meta.date'), undefined);
        assert.equal(post.get('meta.visitors'), undefined);
        assert.equal(post.get('published'), undefined);

        assert.ok(post.get('owners').isMongooseArray);
        assert.ok(post.get('comments').isMongooseDocumentArray);
      });

      it('with partial hash', function() {
        const post = new BlogPost({
          meta: {
            date: new Date(),
            visitors: 5
          }
        });

        assert.equal(post.get('meta.visitors').valueOf(), 5);
      });

      it('isNew on embedded documents', function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
        });

        assert.equal(post.get('comments')[0].isNew, false);
      });

      it('isNew on embedded documents after saving', async function() {
        const post = new BlogPost({ title: 'hocus pocus' });
        post.comments.push({ title: 'Humpty Dumpty', comments: [{ title: 'nested' }] });
        assert.equal(post.get('comments')[0].isNew, true);
        assert.equal(post.get('comments')[0].comments[0].isNew, true);
        post.invalidate('title'); // force error

        await post.save().catch(() => {});
        assert.equal(post.isNew, true);
        assert.equal(post.get('comments')[0].isNew, true);
        assert.equal(post.get('comments')[0].comments[0].isNew, true);
        await post.save();
        assert.equal(post.isNew, false);
        assert.equal(post.get('comments')[0].isNew, false);
        assert.equal(post.get('comments')[0].comments[0].isNew, false);
      });
    });
  });

  it('collection name can be specified through schema', function() {
    const schema = new Schema({ name: String }, { collection: 'tests' });
    const Named = mongoose.model('CollectionNamedInSchema1', schema);
    assert.equal(Named.prototype.collection.name, 'tests');

    const users2schema = new Schema({ name: String }, { collection: 'tests' });
    const Named2 = db.model('FooBar', users2schema);
    assert.equal(Named2.prototype.collection.name, 'tests');
  });

  it('saving a model with a null value should perpetuate that null value to the db', async function() {
    const post = new BlogPost({
      title: null
    });
    assert.strictEqual(null, post.title);
    await post.save();
    const check = await BlogPost.findById(post.id);
    assert.strictEqual(check.title, null);
  });

  it('saves subdocuments middleware correctly', async function() {
    let child_hook;
    let parent_hook;
    const childSchema = new Schema({
      name: String
    });

    childSchema.pre('save', function() {
      child_hook = this.name;
    });

    const parentSchema = new Schema({
      name: String,
      children: [childSchema]
    });

    parentSchema.pre('save', function() {
      parent_hook = this.name;
    });

    const Parent = db.model('Parent', parentSchema);

    const parent = new Parent({
      name: 'Bob',
      children: [{
        name: 'Mary'
      }]
    });

    const doc = await parent.save();
    assert.equal(parent_hook, 'Bob');
    assert.equal(child_hook, 'Mary');
    doc.children[0].name = 'Jane';
    await doc.save();
    assert.equal(child_hook, 'Jane');
  });

  it('instantiating a model with a hash that maps to at least 1 undefined value', async function() {
    const post = new BlogPost({
      title: undefined
    });
    assert.strictEqual(undefined, post.title);
    await post.save();
    const check = await BlogPost.findById(post.id);
    assert.strictEqual(check.title, undefined);
  });

  it('modified nested objects which contain MongoseNumbers should not cause a RangeError on save (gh-714)', async function() {
    const schema = new Schema({
      nested: {
        num: Number
      }
    });

    const M = db.model('Test', schema);
    const m = new M();
    m.nested = null;
    await m.save();
    const check = await M.findById(m);
    check.nested.num = 5;
    const res = await check.save();
    assert.ok(res);
  });

  it('no RangeError on deleteOne() of a doc with Number _id (gh-714)', async function() {
    const MySchema = new Schema({
      _id: { type: Number },
      name: String
    });

    const MyModel = db.model('Test', MySchema);

    const instance = new MyModel({
      name: 'test',
      _id: 35
    });

    await instance.save();
    const doc = await MyModel.findById(35);
    assert.ok(doc);
    await doc.deleteOne({});
    assert.ok(doc);
  });

  it('over-writing a number should persist to the db (gh-342)', async function() {
    const post = new BlogPost({
      meta: {
        date: new Date(),
        visitors: 10
      }
    });
    const doc = await post.save();
    doc.set('meta.visitors', 20);
    await doc.save();
    const check = await BlogPost.findById(doc.id);
    assert.equal(check.get('meta.visitors').valueOf(), 20);
  });

  describe('methods', function() {
    it('can be defined', function() {
      const post = new BlogPost();
      assert.equal(post.cool(), post);

    });

    it('can be defined on embedded documents', function() {
      const ChildSchema = new Schema({ name: String });
      ChildSchema.method('talk', function() {
        return 'gaga';
      });

      const ParentSchema = new Schema({
        children: [ChildSchema]
      });

      const ChildA = db.model('Child', ChildSchema);
      const ParentA = db.model('Parent', ParentSchema);

      const c = new ChildA();
      assert.equal(typeof c.talk, 'function');

      const p = new ParentA();
      p.children.push({});
      assert.equal(typeof p.children[0].talk, 'function');

    });

    it('can be defined with nested key', function() {
      const NestedKeySchema = new Schema({});
      NestedKeySchema.method('foo', {
        bar: function() {
          return this;
        }
      });
      const NestedKey = db.model('Test', NestedKeySchema);
      const n = new NestedKey();
      assert.equal(n.foo.bar(), n);

    });
  });

  describe('statics', function() {
    it('can be defined', function() {
      assert.equal(BlogPost.woot(), BlogPost);

    });
  });

  describe('casting as validation errors', function() {
    it('error', async function() {
      let threw = false;

      let post;
      try {
        post = new BlogPost({ date: 'Test', meta: { date: 'Test' } });
      } catch {
        threw = true;
      }

      assert.equal(threw, false);

      try {
        post.set('title', 'Test');
      } catch {
        threw = true;
      }

      assert.equal(threw, false);

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      assert.equal(Object.keys(err.errors).length, 2);
      post.date = new Date();
      post.meta.date = new Date();
      await post.save();
    });
    it('nested error', async function() {
      let threw = false;

      const post = new BlogPost();

      try {
        post.init({
          meta: {
            date: 'Test'
          }
        });
      } catch {
        threw = true;
      }

      assert.equal(threw, false);

      try {
        post.set('meta.date', 'Test');
      } catch {
        threw = true;
      }

      assert.equal(threw, false);

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
    });


    it('subdocument cast error', async function() {
      const post = new BlogPost({
        title: 'Test',
        slug: 'test',
        comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
      });

      post.get('comments')[0].set('date', 'invalid');
      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
    });


    it('subdocument validation error', async function() {
      function failingvalidator() {
        return false;
      }

      db.deleteModel(/BlogPost/);
      const subs = new Schema({
        str: {
          type: String, validate: failingvalidator
        }
      });
      const BlogPost = db.model('BlogPost', { subs: [subs] });

      const post = new BlogPost();
      post.init({
        subs: [{ str: 'gaga' }]
      });

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof ValidationError);
    });


    it('subdocument error when adding a subdoc', async function() {
      let threw = false;

      const post = new BlogPost();

      try {
        post.get('comments').push({
          date: 'Bad date'
        });
      } catch {
        threw = true;
      }

      assert.equal(threw, false);

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
    });


    it('updates', async function() {
      const post = new BlogPost();
      post.set('title', '1');

      const id = post.get('_id');

      const doc = await post.save();
      await BlogPost.updateOne({ title: 1, _id: id }, { title: 2 });
      const check = await BlogPost.findOne({ _id: doc.get('_id') });
      assert.equal(check.get('title'), '2');
    });

    it('$pull', function() {
      const post = new BlogPost();

      post.get('numbers').push('3');
      assert.equal(post.get('numbers')[0], 3);

    });

    it('$push', async function() {
      const post = new BlogPost();

      post.get('numbers').push(1, 2, 3, 4);
      const doc = await post.save();
      let check = await BlogPost.findById(doc.get('_id'));
      assert.equal(check.get('numbers').length, 4);
      check.get('numbers').pull('3');
      await check.save();
      check = await BlogPost.findById(check.get('_id'));
      assert.equal(check.get('numbers').length, 3);
    });

    it('Number arrays', async function() {
      const post = new BlogPost();
      post.numbers.push(1, '2', 3);

      const doc = await post.save();
      const check = await BlogPost.findById(doc._id);
      assert.ok(~check.numbers.indexOf(1));
      assert.ok(~check.numbers.indexOf(2));
      assert.ok(~check.numbers.indexOf(3));
    });

    it('date casting compat with datejs (gh-502)', async function() {
      Date.prototype.toObject = function() {
        return {
          millisecond: 86,
          second: 42,
          minute: 47,
          hour: 17,
          day: 13,
          week: 50,
          month: 11,
          year: 2011
        };
      };

      const S = new Schema({
        name: String,
        description: String,
        sabreId: String,
        data: {
          lastPrice: Number,
          comm: String,
          curr: String,
          rateName: String
        },
        created: { type: Date, default: Date.now },
        valid: { type: Boolean, default: true }
      });

      const M = db.model('Test', S);

      const m = new M();
      const doc = await m.save();
      assert.ok(doc);
      const check = await M.findById(m._id);
      await check.save();
      assert.ok(check);
      await M.deleteOne();
      delete Date.prototype.toObject;
    });
  });

  describe('validation', function() {
    it('works', async function() {
      function dovalidate() {
        assert.equal(this.asyncScope, 'correct');
        return true;
      }

      function dovalidateAsync() {
        assert.equal(this.scope, 'correct');
        return Promise.resolve(true);
      }

      const TestValidation = db.model('Test', new Schema({
        simple: { type: String, required: true },
        scope: { type: String, validate: [dovalidate, 'scope failed'], required: true },
        asyncScope: { type: String, validate: [dovalidateAsync, 'async scope failed'], required: true }
      }));

      const post = new TestValidation();
      post.set('simple', '');
      post.set('scope', 'correct');
      post.set('asyncScope', 'correct');

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      post.set('simple', 'here');
      const doc = await post.save();
      assert.ok(doc);
    });

    it('custom messaging', async function() {
      function validate(val) {
        return val === 'abc';
      }

      const TestValidationMessage = db.model('Test', new Schema({
        simple: { type: String, validate: [validate, 'must be abc'] }
      }));

      const post = new TestValidationMessage();
      post.set('simple', '');

      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      assert.ok(err.errors.simple instanceof ValidatorError);
      assert.equal(err.errors.simple.message, 'must be abc');
      assert.equal(post.errors.simple.message, 'must be abc');
      post.set('simple', 'abc');
      const doc = await post.save();
      assert.ok(doc);
    });

    it('with Model.schema.path introspection (gh-272)', async function() {
      const IntrospectionValidationSchema = new Schema({
        name: String
      });
      const IntrospectionValidation = db.model('Test', IntrospectionValidationSchema);
      IntrospectionValidation.schema.path('name').validate(function(value) {
        return value.length < 2;
      }, 'Name cannot be greater than 1 character for path "{PATH}" with value `{VALUE}`');
      const doc = new IntrospectionValidation({ name: 'hi' });
      const err = await doc.save().then(() => null, err => err);
      assert.equal(err.errors.name.message, 'Name cannot be greater than 1 character for path "name" with value `hi`');
      assert.equal(err.name, 'ValidationError');
      assert.ok(err.message.indexOf('Test validation failed') !== -1, err.message);
    });

    it('of required undefined values', async function() {
      const TestUndefinedValidation = db.model('Test', new Schema({
        simple: { type: String, required: true }
      }));

      const post = new TestUndefinedValidation();
      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      post.set('simple', 'here');
      const doc = await post.save();
      assert.ok(doc);
    });

    it('save callback should only execute once (gh-319)', async function() {
      const D = db.model('Test', new Schema({
        username: { type: String, validate: /^[a-z]{6}$/i },
        email: { type: String, validate: /^[a-z]{6}$/i },
        password: { type: String, validate: /^[a-z]{6}$/i }
      }));

      const post = new D({
        username: 'nope',
        email: 'too',
        password: 'short'
      });

      let timesCalled = 0;
      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);

      assert.equal(++timesCalled, 1);

      assert.equal(Object.keys(err.errors).length, 3);
      assert.ok(err.errors.password instanceof ValidatorError);
      assert.ok(err.errors.email instanceof ValidatorError);
      assert.ok(err.errors.username instanceof ValidatorError);
      assert.equal(err.errors.password.message, 'Validator failed for path `password` with value `short`');
      assert.equal(err.errors.email.message, 'Validator failed for path `email` with value `too`');
      assert.equal(err.errors.username.message, 'Validator failed for path `username` with value `nope`');

      assert.equal(Object.keys(post.errors).length, 3);
      assert.ok(post.errors.password instanceof ValidatorError);
      assert.ok(post.errors.email instanceof ValidatorError);
      assert.ok(post.errors.username instanceof ValidatorError);
      assert.equal(post.errors.password.message, 'Validator failed for path `password` with value `short`');
      assert.equal(post.errors.email.message, 'Validator failed for path `email` with value `too`');
      assert.equal(post.errors.username.message, 'Validator failed for path `username` with value `nope`');
    });

    it('query result', async function() {
      const TestV = db.model('Test', new Schema({
        resultv: { type: String, required: true }
      }));

      const post = new TestV();

      const err = await post.validate().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      post.resultv = 'yeah';
      const doc = await post.save();
      const check = await TestV.findOne({ _id: doc._id });
      assert.equal(check.resultv, 'yeah');
      await check.save();
      assert.ok(check);
    });

    it('of required previously existing null values', async function() {
      const TestP = db.model('Test', new Schema({
        previous: { type: String, required: true },
        a: String
      }));

      const doc = { a: null, previous: null };
      await TestP.collection.insertOne(doc);
      const check = await TestP.findOne({ _id: doc._id });
      assert.equal(check.isNew, false);
      assert.strictEqual(check.get('previous'), null);
      const err = await check.validate().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      check.set('previous', 'yoyo');
      await check.save();
      assert.ok(check);
    });

    it('nested', async function() {
      const TestNestedValidation = db.model('Test', new Schema({
        nested: {
          required: { type: String, required: true }
        }
      }));

      const post = new TestNestedValidation();
      post.set('nested.required', null);
      const err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      post.set('nested.required', 'here');
      const check = await post.save();
      assert.ok(check);
    });

    it('of nested subdocuments', async function() {
      const Subsubdocs = new Schema({ required: { type: String, required: true } });

      const Subdocs = new Schema({
        required: { type: String, required: true },
        subs: [Subsubdocs]
      });

      const TestSubdocumentsValidation = db.model('Test', new Schema({
        items: [Subdocs]
      }));

      const post = new TestSubdocumentsValidation();

      post.get('items').push({ required: '', subs: [{ required: '' }] });

      let err = await post.save().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      assert.ok(err.errors['items.0.subs.0.required'] instanceof ValidatorError);
      assert.equal(err.errors['items.0.subs.0.required'].message, 'Path `required` is required.');
      assert.ok(post.errors['items.0.subs.0.required'] instanceof ValidatorError);
      assert.equal(post.errors['items.0.subs.0.required'].message, 'Path `required` is required.');

      assert.ok(err.errors['items.0.required']);
      assert.ok(post.errors['items.0.required']);

      post.items[0].subs[0].set('required', true);
      assert.equal(post.$__.validationError, undefined);

      err = await post.save().then(() => null, err => err);
      assert.ok(err);
      assert.ok(err.errors);
      assert.ok(err.errors['items.0.required'] instanceof ValidatorError);
      assert.equal(err.errors['items.0.required'].message, 'Path `required` is required.');

      assert.ok(!err.errors['items.0.subs.0.required']);
      assert.ok(!err.errors['items.0.subs.0.required']);
      assert.ok(!post.errors['items.0.subs.0.required']);
      assert.ok(!post.errors['items.0.subs.0.required']);
      post.get('items')[0].set('required', true);
      await post.save();
      assert.ok(!post.errors);
    });

    it('without saving', async function() {
      const TestCallingValidation = db.model('Test', new Schema({
        item: { type: String, required: true }
      }));

      const post = new TestCallingValidation();

      assert.equal(post.schema.path('item').isRequired, true);
      assert.strictEqual(post.isNew, true);
      const err = await post.validate().then(() => null, err => err);
      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);
      assert.strictEqual(post.isNew, true);
      post.item = 'yo';
      await post.validate();
      assert.strictEqual(post.isNew, true);
    });

    it('when required is set to false', function() {
      function validator() {
        return true;
      }

      const TestV = db.model('Test', new Schema({
        result: { type: String, validate: [validator, 'chump validator'], required: false }
      }));

      const post = new TestV();

      assert.equal(post.schema.path('result').isRequired, false);

    });

    describe('middleware', function() {
      it('works', async function() {
        let ValidationMiddlewareSchema = null,
            Post = null,
            post = null;

        ValidationMiddlewareSchema = new Schema({
          baz: { type: String }
        });

        ValidationMiddlewareSchema.pre('validate', function() {
          if (this.get('baz') === 'bad') {
            this.invalidate('baz', 'bad');
          }
        });

        Post = db.model('Test', ValidationMiddlewareSchema);
        post = new Post();
        post.set({ baz: 'bad' });
        const err = await post.save().then(() => null, err => err);
        assert.ok(err instanceof MongooseError);
        assert.ok(err instanceof ValidationError);
        assert.equal(err.errors.baz.kind, 'user defined');
        assert.equal(err.errors.baz.path, 'baz');
        post.set('baz', 'good');
        const doc = await post.save();
        assert.ok(doc);
      });
    });
  });

  describe('defaults application', function() {
    it('works', function() {
      const now = Date.now();

      const TestDefaults = db.model('Test', new Schema({
        date: { type: Date, default: now }
      }));

      const post = new TestDefaults();
      assert.ok(post.get('date') instanceof Date);
      assert.equal(+post.get('date'), now);

    });

    it('nested', function() {
      const now = Date.now();

      const TestDefaults = db.model('Test', new Schema({
        nested: {
          date: { type: Date, default: now }
        }
      }));

      const post = new TestDefaults();
      assert.ok(post.get('nested.date') instanceof Date);
      assert.equal(+post.get('nested.date'), now);

    });

    it('subdocument', function() {
      const now = Date.now();

      const Items = new Schema({
        date: { type: Date, default: now }
      });

      const TestSubdocumentsDefaults = db.model('Test', new Schema({
        items: [Items]
      }));

      const post = new TestSubdocumentsDefaults();
      post.get('items').push({});
      assert.ok(post.get('items')[0].get('date') instanceof Date);
      assert.equal(+post.get('items')[0].get('date'), now);

    });

    it('allows nulls', async function() {
      const T = db.model('Test', new Schema({ name: { type: String, default: null } }));
      const t = new T();

      assert.strictEqual(null, t.name);
      await t.save();
      const check = await T.findById(t._id);
      assert.equal(null, check.name);
    });
  });

  describe('virtuals', function() {
    it('getters', function() {
      const post = new BlogPost({
        title: 'Letters from Earth',
        author: 'Mark Twain'
      });

      assert.equal(post.get('titleWithAuthor'), 'Letters from Earth by Mark Twain');
      assert.equal(post.titleWithAuthor, 'Letters from Earth by Mark Twain');

    });

    it('set()', function() {
      const post = new BlogPost();

      post.set('titleWithAuthor', 'Huckleberry Finn by Mark Twain');
      assert.equal(post.get('title'), 'Huckleberry Finn');
      assert.equal(post.get('author'), 'Mark Twain');

    });

    it('should not be saved to the db', async function() {
      const post = new BlogPost();

      post.set('titleWithAuthor', 'Huckleberry Finn by Mark Twain');
      await post.save();
      const check = await BlogPost.findById(post.get('_id'));
      assert.equal(check.get('title'), 'Huckleberry Finn');
      assert.equal(check.get('author'), 'Mark Twain');
      assert.ok(!('titleWithAuthor' in check.toObject()));
    });

    it('nested', function() {
      const PersonSchema = new Schema({
        name: {
          first: String,
          last: String
        }
      });

      PersonSchema.
        virtual('name.full').
        get(function() {
          return this.get('name.first') + ' ' + this.get('name.last');
        }).
        set(function(fullName) {
          const split = fullName.split(' ');
          this.set('name.first', split[0]);
          this.set('name.last', split[1]);
        });

      const Person = db.model('Person', PersonSchema);
      const person = new Person({
        name: {
          first: 'Michael',
          last: 'Sorrentino'
        }
      });

      assert.equal(person.get('name.full'), 'Michael Sorrentino');
      person.set('name.full', 'The Situation');
      assert.equal(person.get('name.first'), 'The');
      assert.equal(person.get('name.last'), 'Situation');

      assert.equal(person.name.full, 'The Situation');
      person.name.full = 'Michael Sorrentino';
      assert.equal(person.name.first, 'Michael');
      assert.equal(person.name.last, 'Sorrentino');

    });
  });

  describe('.deleteOne()', function() {
    it('works', async function() {
      await BlogPost.create({ title: 1 }, { title: 2 });
      await BlogPost.deleteOne({ title: 1 });
      const found = await BlogPost.find({});
      assert.equal(found.length, 1);
      assert.equal(found[0].title, '2');
    });

    it('errors when id deselected (gh-3118)', async function() {
      await BlogPost.create({ title: 1 }, { title: 2 });
      const doc = await BlogPost.findOne({ title: 1 }, { _id: 0 });
      try {
        await doc.deleteOne();
        assert.ok(false);
      } catch (err) {
        assert.equal(err.message, 'No _id found on document!');
      }
    });

    it('should not remove any records when deleting by id undefined', async function() {
      await BlogPost.create({ title: 1 }, { title: 2 });
      await BlogPost.deleteOne({ _id: undefined });
      const found = await BlogPost.find({});
      assert.equal(found.length, 2, 'Should not remove any records');
    });

    it('should not remove all documents in the collection (gh-3326)', async function() {
      await BlogPost.create({ title: 1 }, { title: 2 });
      const doc = await BlogPost.findOne({ title: 1 });
      await doc.deleteOne();
      const found = await BlogPost.find();
      assert.equal(found.length, 1);
      assert.equal(found[0].title, '2');
    });
  });

  describe('getters', function() {
    it('with same name on embedded docs do not class', function() {
      const Post = new Schema({
        title: String,
        author: { name: String },
        subject: { name: String }
      });

      db.deleteModel(/BlogPost/);
      const PostModel = db.model('BlogPost', Post);

      const post = new PostModel({
        title: 'Test',
        author: { name: 'A' },
        subject: { name: 'B' }
      });

      assert.equal(post.author.name, 'A');
      assert.equal(post.subject.name, 'B');
      assert.equal(post.author.name, 'A');

    });

    it('should not be triggered at construction (gh-685)', function() {
      let called = false;

      const schema = new mongoose.Schema({
        number: {
          type: Number,
          set: function(x) {
            return x / 2;
          },
          get: function(x) {
            called = true;
            return x * 2;
          }
        }
      });

      const A = db.model('Test', schema);

      const a = new A({ number: 100 });
      assert.equal(called, false);
      let num = a.number;
      assert.equal(called, true);
      assert.equal(num.valueOf(), 100);
      assert.equal(a.$__getValue('number').valueOf(), 50);

      called = false;
      const b = new A();
      b.init({ number: 50 });
      assert.equal(called, false);
      num = b.number;
      assert.equal(called, true);
      assert.equal(num.valueOf(), 100);
      assert.equal(b.$__getValue('number').valueOf(), 50);

    });

    it('with type defined with { type: Native } (gh-190)', function() {
      const schema = new Schema({ date: { type: Date } });

      const ShortcutGetter = db.model('Test', schema);
      const post = new ShortcutGetter();

      post.set('date', Date.now());
      assert.ok(post.date instanceof Date);

    });

    describe('nested', function() {
      it('works', function() {
        const schema = new Schema({
          first: {
            second: [Number]
          }
        });
        const ShortcutGetterNested = db.model('Test', schema);
        const doc = new ShortcutGetterNested();

        assert.equal(typeof doc.first, 'object');
        assert.ok(doc.first.second.isMongooseArray);

      });

      it('works with object literals', function() {
        const date = new Date();

        const meta = {
          date: date,
          visitors: 5
        };

        const post = new BlogPost();
        post.init({
          meta: meta
        });

        assert.ok(post.get('meta').date instanceof Date);
        assert.ok(post.meta.date instanceof Date);

        let threw = false;
        let getter1;
        let getter2;
        try {
          JSON.stringify(meta);
          getter1 = JSON.stringify(post.get('meta'));
          getter2 = JSON.stringify(post.meta);
        } catch {
          threw = true;
        }

        assert.equal(threw, false);
        getter1 = JSON.parse(getter1);
        getter2 = JSON.parse(getter2);
        assert.equal(getter1.visitors, 5);
        assert.equal(getter2.visitors, 5);
        assert.equal(getter1.date, getter2.date);

        post.meta.date = new Date() - 1000;
        assert.ok(post.meta.date instanceof Date);
        assert.ok(post.get('meta').date instanceof Date);

        post.meta.visitors = 2;
        assert.equal(typeof post.get('meta').visitors, 'number');
        assert.equal(typeof post.meta.visitors, 'number');

        const newmeta = {
          date: date - 2000,
          visitors: 234
        };

        post.set(newmeta, 'meta');

        assert.ok(post.meta.date instanceof Date);
        assert.ok(post.get('meta').date instanceof Date);
        assert.equal(typeof post.meta.visitors, 'number');
        assert.equal(typeof post.get('meta').visitors, 'number');
        assert.equal((+post.meta.date), date - 2000);
        assert.equal((+post.get('meta').date), date - 2000);
        assert.equal((+post.meta.visitors), 234);
        assert.equal((+post.get('meta').visitors), 234);

        // set object directly
        post.meta = {
          date: date - 3000,
          visitors: 4815162342
        };

        assert.ok(post.meta.date instanceof Date);
        assert.ok(post.get('meta').date instanceof Date);
        assert.equal(typeof post.meta.visitors, 'number');
        assert.equal(typeof post.get('meta').visitors, 'number');
        assert.equal((+post.meta.date), date - 3000);
        assert.equal((+post.get('meta').date), date - 3000);
        assert.equal((+post.meta.visitors), 4815162342);
        assert.equal((+post.get('meta').visitors), 4815162342);

      });

      it('object property access works when root initd with null', async function() {
        const schema = new Schema({
          nest: {
            st: String
          }
        });

        const T = db.model('Test', schema);

        const t = new T({ nest: null });

        assert.strictEqual(t.nest.st, undefined);
        t.nest = { st: 'jsconf rules' };
        assert.deepEqual(t.nest.toObject(), { st: 'jsconf rules' });
        assert.equal(t.nest.st, 'jsconf rules');
        const doc = await t.save();
        assert.ok(doc);
      });

      it('object property access works when root initd with undefined', async function() {
        const schema = new Schema({
          nest: {
            st: String
          }
        });

        const T = db.model('Test', schema);

        const t = new T({ nest: undefined });

        assert.strictEqual(t.nest.st, undefined);
        t.nest = { st: 'jsconf rules' };
        assert.deepEqual(t.nest.toObject(), { st: 'jsconf rules' });
        assert.equal(t.nest.st, 'jsconf rules');
        const doc = await t.save();
        assert.ok(doc);
      });

      it('pre-existing null object re-save', async function() {
        const schema = new Schema({
          nest: {
            st: String,
            yep: String
          }
        });

        const T = db.model('Test', schema);

        const t = new T({ nest: null });

        await t.save();
        t.nest = { st: 'jsconf rules', yep: 'it does' };
        // check that entire `nest` object is being $set
        const u = t.$__delta()[1];
        assert.ok(u.$set);
        assert.ok(u.$set.nest);
        assert.equal(Object.keys(u.$set.nest).length, 2);
        assert.ok(u.$set.nest.yep);
        assert.ok(u.$set.nest.st);
        await t.save();
        const res = await T.findById(t.id);
        assert.equal(res.nest.st, 'jsconf rules');
        assert.equal(res.nest.yep, 'it does');

        res.nest = null;
        const check = await res.save();
        assert.strictEqual(check._doc.nest, null);
      });

      it('array of Mixed on existing doc can be pushed to', async function() {
        const DooDad = db.model('Test', new Schema({
          nested: {
            arrays: []
          }
        }));
        const doodad = new DooDad({ nested: { arrays: [] } });
        const date = 1234567890;

        doodad.nested.arrays.push(['+10', 'yup', date]);
        await doodad.save();
        const res = await DooDad.findById(doodad._id);
        assert.deepEqual(res.nested.arrays.toObject(), [['+10', 'yup', date]]);
        res.nested.arrays.push(['another', 1]);
        await res.save();
        const check = await DooDad.findById(res._id);
        assert.deepEqual(check.nested.arrays.toObject(), [['+10', 'yup', date], ['another', 1]]);
      });

      it('props can be set directly when property was named "type"', async function() {
        function def() {
          return [{ x: 1 }, { x: 2 }, { x: 3 }];
        }

        const DooDad = db.model('Test', new Schema({
          nested: {
            type: { type: String, default: 'yep' },
            array: {
              type: Array, default: def
            }
          }
        }));
        const doodad = new DooDad();
        const doc = await doodad.save();
        const res = await DooDad.findById(doc._id);
        assert.equal(res.nested.type, 'yep');
        assert.deepEqual(res.nested.array.toObject(), [{ x: 1 }, { x: 2 }, { x: 3 }]);
        res.nested.type = 'nope';
        res.nested.array = ['some', 'new', 'stuff'];
        const newDoc = await res.save();
        const check = await DooDad.findById(newDoc._id);
        assert.equal(check.nested.type, 'nope');
        assert.deepEqual(check.nested.array.toObject(), ['some', 'new', 'stuff']);
      });
    });
  });

  describe('setters', function() {
    it('are used on embedded docs (gh-365 gh-390 gh-422)', async function() {
      function setLat(val) {
        return parseInt(val, 10);
      }

      let tick = 0;

      function uptick() {
        return ++tick;
      }

      let Location = new Schema({
        lat: { type: Number, default: 0, set: setLat },
        long: { type: Number, set: uptick }
      });

      let Deal = new Schema({
        title: String,
        locations: [Location]
      });

      Location = db.model('Location', Location);
      Deal = db.model('Test', Deal);

      const location = new Location({ lat: 1.2, long: 10 });
      assert.equal(location.lat.valueOf(), 1);
      assert.equal(location.long.valueOf(), 1);

      const deal = new Deal({ title: 'My deal', locations: [{ lat: 1.2, long: 33 }] });
      assert.equal(deal.locations[0].lat.valueOf(), 1);
      assert.equal(deal.locations[0].long.valueOf(), 2);
      const doc = await deal.save();
      const check = await Deal.findById(doc._id);
      assert.equal(check.locations[0].lat.valueOf(), 1);
      // GH-422
      assert.equal(check.locations[0].long.valueOf(), 2);
    });
  });

  it('changing a number non-atomically (gh-203)', async function() {
    const post = new BlogPost();

    post.meta.visitors = 5;

    const doc = await post.save();
    const res = await BlogPost.findById(doc._id);
    res.meta.visitors -= 2;
    const newDoc = await res.save();
    const check = await BlogPost.findById(newDoc._id);
    assert.equal(+check.meta.visitors, 3);
  });

  describe('atomic subdocument', function() {
    it('saving', async function() {
      const post = new BlogPost();

      await post.save();
      await Promise.all(
        Array(5).fill(null).map(async(_, i) => {
          const doc = await BlogPost.findOne({ _id: post.get('_id') });
          doc.get('comments').push({ title: '' + (i + 1) });
          await doc.save();
        })
      );

      const doc = await BlogPost.findOne({ _id: post.get('_id') });
      assert.equal(doc.get('comments').length, 5);

      let v = doc.get('comments').some(function(comment) {
        return comment.get('title') === '1';
      });

      assert.ok(v);

      v = doc.get('comments').some(function(comment) {
        return comment.get('title') === '2';
      });

      assert.ok(v);

      v = doc.get('comments').some(function(comment) {
        return comment.get('title') === '3';
      });

      assert.ok(v);

      v = doc.get('comments').some(function(comment) {
        return comment.get('title') === '4';
      });

      assert.ok(v);

      v = doc.get('comments').some(function(comment) {
        return comment.get('title') === '5';
      });

      assert.ok(v);
    });

    it('setting (gh-310)', async function() {
      const blog = await BlogPost.create({ comments: [{ title: 'first-title', body: 'first-body' }] });
      const agent1blog = await BlogPost.findById(blog.id);
      const agent2blog = await BlogPost.findById(blog.id);
      agent1blog.get('comments')[0].title = 'second-title';
      await agent1blog.save();
      agent2blog.get('comments')[0].body = 'second-body';
      await agent2blog.save();
      const res = await BlogPost.findById(blog.id);
      const comment = res.get('comments')[0];
      assert.equal(comment.title, 'second-title');
      assert.equal(comment.body, 'second-body');
    });
  });

  it('doubly nested array saving and loading', async function() {
    const Inner = new Schema({
      arr: [Number]
    });

    let Outer = new Schema({
      inner: [Inner]
    });
    Outer = db.model('Test', Outer);

    const outer = new Outer();
    outer.inner.push({});
    await outer.save();
    assert.ok(outer.get('_id') instanceof DocumentObjectId);
    const doc = await Outer.findById(outer.get('_id'));
    assert.equal(doc.inner.length, 1);
    doc.inner[0].arr.push(5);
    await doc.save();
    assert.ok(doc.get('_id') instanceof DocumentObjectId);
    const res = await Outer.findById(doc.get('_id'));
    assert.equal(res.inner.length, 1);
    assert.equal(res.inner[0].arr.length, 1);
    assert.equal(res.inner[0].arr[0], 5);
  });

  it('multiple number push() calls', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);

    const t = await Temp.create({});

    t.nested.nums.push(1);
    t.nested.nums.push(2);

    assert.equal(t.nested.nums.length, 2);

    await t.save();

    assert.equal(t.nested.nums.length, 2);

    const check = await Temp.findById(t._id);
    assert.equal(check.nested.nums.length, 2);
  });

  it('multiple push() calls', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);
    const t = await Temp.create({});

    t.nested.nums.push(1);
    t.nested.nums.push(2, 3);
    assert.equal(t.nested.nums.length, 3);
    await t.save();
    assert.equal(t.nested.nums.length, 3);
    const check = await Temp.findById(t._id);
    assert.equal(check.nested.nums.length, 3);
  });

  it('activePaths should be updated for nested modifieds', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);
    const t = await Temp.create({ nested: { nums: [1, 2, 3, 4, 5] } });
    t.nested.nums.pull(1);
    t.nested.nums.pull(2);
    assert.equal(t.$__.activePaths.paths['nested.nums'], 'modify');
  });


  it('activePaths should be updated for nested modifieds as promise', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);

    const t = await Temp.create({ nested: { nums: [1, 2, 3, 4, 5] } });
    t.nested.nums.pull(1);
    t.nested.nums.pull(2);
    assert.equal(t.$__.activePaths.paths['nested.nums'], 'modify');
  });

  it('$pull should affect what you see in an array before a save', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);
    const t = await Temp.create({ nested: { nums: [1, 2, 3, 4, 5] } });
    t.nested.nums.pull(1);
    assert.equal(t.nested.nums.length, 4);
  });

  it('$shift', async function() {
    const schema = new Schema({
      nested: {
        nums: [Number]
      }
    });

    const Temp = db.model('Test', schema);

    const t = await Temp.create({ nested: { nums: [1, 2, 3] } });
    const doc = await Temp.findById(t._id);
    assert.equal(doc.nested.nums.length, 3);
    doc.nested.nums.$pop();
    assert.equal(doc.nested.nums.length, 2);
    assert.equal(doc.nested.nums[0], 1);
    assert.equal(doc.nested.nums[1], 2);
    await doc.save();
    const check = await Temp.findById(t._id);
    assert.equal(check.nested.nums.length, 2);
    assert.equal(check.nested.nums[0], 1, 1);
    assert.equal(check.nested.nums[1], 2, 2);
    check.nested.nums.$shift();
    assert.equal(check.nested.nums.length, 1);
    assert.equal(check.nested.nums[0], 2);
    await check.save();
    const final = await Temp.findById(t._id);
    assert.equal(final.nested.nums.length, 1);
    assert.equal(final.nested.nums[0], 2);
  });

  describe('saving embedded arrays', function() {
    it('of Numbers atomically', async function() {
      const TempSchema = new Schema({
        nums: [Number]
      });

      const Temp = db.model('Test', TempSchema);

      const t = new Temp();

      await t.save();
      await Promise.all(Array(3).fill(null).map(async(_, i) => {
        const doc = await Temp.findOne({ _id: t.get('_id') });
        doc.get('nums').push(i + 1);
        await doc.save();
      }));

      const doc = await Temp.findById(t._id);
      assert.equal(doc.get('nums').length, 3);

      let v = doc.get('nums').some(function(num) {
        return num.valueOf() === 1;
      });
      assert.ok(v);

      v = doc.get('nums').some(function(num) {
        return num.valueOf() === 2;
      });
      assert.ok(v);

      v = doc.get('nums').some(function(num) {
        return num.valueOf() === 3;
      });
      assert.ok(v);
    });

    it('of Strings atomically', async function() {
      const StrListSchema = new Schema({
        strings: [String]
      });

      const StrList = db.model('Test', StrListSchema);

      const t = new StrList();

      await t.save();

      await Promise.all(Array(3).fill(null).map(async(_, i) => {
        const doc = await StrList.findOne({ _id: t.get('_id') });
        doc.get('strings').push(['a', 'b', 'c'][i]);
        await doc.save();
      }));

      const doc = await StrList.findById(t);

      assert.equal(doc.get('strings').length, 3);

      let v = doc.get('strings').some(function(str) {
        return str === 'a';
      });
      assert.ok(v);

      v = doc.get('strings').some(function(str) {
        return str === 'b';
      });
      assert.ok(v);

      v = doc.get('strings').some(function(str) {
        return str === 'c';
      });
      assert.ok(v);
    });

    it('of Buffers atomically', async function() {
      const BufListSchema = new Schema({
        buffers: [Buffer]
      });

      const BufList = db.model('Test', BufListSchema);

      const t = new BufList();

      await t.save();

      await Promise.all(Array(3).fill(null).map(async(_, i) => {
        const doc = await BufList.findOne({ _id: t.get('_id') });
        doc.get('buffers').push(Buffer.from([140 + i]));
        await doc.save();
      }));

      const doc = await BufList.findById(t);

      assert.equal(doc.get('buffers').length, 3);

      let v = doc.get('buffers').some(function(buf) {
        return buf[0] === 140;
      });
      assert.ok(v);

      v = doc.get('buffers').some(function(buf) {
        return buf[0] === 141;
      });
      assert.ok(v);

      v = doc.get('buffers').some(function(buf) {
        return buf[0] === 142;
      });
      assert.ok(v);
    });

    it('works with modified element properties + doc removal (gh-975)', async function() {
      const B = BlogPost;
      const b = new B({ comments: [{ title: 'gh-975' }] });

      await b.save();
      b.comments[0].title = 'changed';
      await b.save();
      await b.comments[0].deleteOne();
      await b.save();
      const check = await B.findByIdAndUpdate({ _id: b._id }, { $set: { comments: [{ title: 'a' }] } }, { new: true });
      check.comments[0].title = 'differ';
      await check.comments[0].deleteOne();
      await check.save();
      const final = await B.findById(check._id);
      assert.equal(final.comments.length, 0);
    });

    it('updating an embedded document in an embedded array with set call', async function() {
      const post = await BlogPost.create({
        comments: [{
          title: 'before-change'
        }]
      });
      const found = await BlogPost.findById(post._id);
      assert.equal(found.comments[0].title, 'before-change');
      const subDoc = [{
        _id: found.comments[0]._id,
        title: 'after-change'
      }];
      found.set('comments', subDoc);

      await found.save();
      const updated = await BlogPost.findById(found._id);
      assert.equal(updated.comments[0].title, 'after-change');
    });
  });

  it('updating an embedded document in an embedded array (gh-255)', async function() {
    const post = await BlogPost.create({ comments: [{ title: 'woot' }] });
    const found = await BlogPost.findById(post._id);
    assert.equal(found.comments[0].title, 'woot');
    found.comments[0].title = 'notwoot';
    await found.save();
    const updated = await BlogPost.findById(found._id);
    assert.equal(updated.comments[0].title, 'notwoot');
  });

  it('updating an embedded array document to an Object value (gh-334)', async function() {
    const SubSchema = new Schema({
      name: String,
      subObj: { subName: String }
    });
    const GH334Schema = new Schema({ name: String, arrData: [SubSchema] });

    const AModel = db.model('Test', GH334Schema);
    const instance = new AModel();

    instance.set({ name: 'name-value', arrData: [{ name: 'arrName1', subObj: { subName: 'subName1' } }] });
    await instance.save();
    let doc = await AModel.findById(instance.id);
    doc.arrData[0].set('subObj', { subName: 'modified subName' });
    await doc.save();
    doc = await AModel.findById(instance.id);
    assert.equal(doc.arrData[0].subObj.subName, 'modified subName');
  });

  it('saving an embedded document twice should not push that doc onto the parent doc twice (gh-267)', async function() {
    const post = new BlogPost();

    post.comments.push({ title: 'woot' });
    await post.save();
    assert.equal(post.comments.length, 1);
    let found = await BlogPost.findById(post.id);
    assert.equal(found.comments.length, 1);
    await post.save();
    assert.equal(post.comments.length, 1);
    found = await BlogPost.findById(post.id);
    assert.equal(found.comments.length, 1);
  });

  describe('embedded array filtering', function() {
    it('by the id shortcut function', async function() {
      const post = new BlogPost();

      post.comments.push({ title: 'woot' });
      post.comments.push({ title: 'aaaa' });

      const subdoc1 = post.comments[0];
      const subdoc2 = post.comments[1];

      await post.save();

      const doc = await BlogPost.findById(post.get('_id'));

      // test with an objectid
      assert.equal(doc.comments.id(subdoc1.get('_id')).title, 'woot');

      // test with a string
      const id = subdoc2._id.toString();
      assert.equal(doc.comments.id(id).title, 'aaaa');
    });

    it('by the id with cast error', async function() {
      const post = new BlogPost();

      await post.save();
      const doc = await BlogPost.findById(post.get('_id'));
      assert.strictEqual(doc.comments.id(null), null);
    });

    it('by the id shortcut with no match', async function() {
      const post = new BlogPost();

      await post.save();
      const doc = await BlogPost.findById(post.get('_id'));
      assert.strictEqual(doc.comments.id(new DocumentObjectId()), null);
    });
  });

  it('removing a subdocument atomically', async function() {
    const post = new BlogPost();
    post.title = 'hahaha';
    post.comments.push({ title: 'woot' });
    post.comments.push({ title: 'aaaa' });

    await post.save();
    let doc = await BlogPost.findById(post.get('_id'));

    doc.comments[0].deleteOne();
    await doc.save();
    doc = await BlogPost.findById(post.get('_id'));
    assert.equal(doc.comments.length, 1);
    assert.equal(doc.comments[0].title, 'aaaa');
  });

  it('single pull embedded doc', async function() {
    const post = new BlogPost();
    post.title = 'hahaha';
    post.comments.push({ title: 'woot' });
    post.comments.push({ title: 'aaaa' });

    await post.save();
    let doc = await BlogPost.findById(post.get('_id'));

    doc.comments.pull(doc.comments[0]);
    doc.comments.pull(doc.comments[0]);
    await doc.save();
    doc = await BlogPost.findById(post.get('_id'));
    assert.equal(doc.comments.length, 0);
  });

  it('saving mixed data', async function() {
    // string
    const post = new BlogPost();
    post.mixed = 'woot';
    await post.save();
    await BlogPost.findById(post._id);

    // array
    const post2 = new BlogPost();
    post2.mixed = { name: 'mr bungle', arr: [] };
    await post2.save();
    let doc = await BlogPost.findById(post2._id);

    assert.equal(Array.isArray(doc.mixed.arr), true);

    doc.mixed = [{ foo: 'bar' }];
    await doc.save();
    doc = await BlogPost.findById(doc._id);

    assert.equal(Array.isArray(doc.mixed), true);
    doc.mixed.push({ hello: 'world' });
    doc.mixed.push(['foo', 'bar']);
    doc.markModified('mixed');

    await doc.save();
    doc = await BlogPost.findById(post2._id);
    assert.deepEqual(doc.mixed[0], { foo: 'bar' });
    assert.deepEqual(doc.mixed[1], { hello: 'world' });
    assert.deepEqual(doc.mixed[2], ['foo', 'bar']);


    // date
    const post3 = new BlogPost();
    post3.mixed = new Date();
    await post3.save();
    doc = await BlogPost.findById(post3._id);
    assert.ok(doc.mixed instanceof Date);
  });

  it('populating mixed data from the constructor (gh-200)', function() {
    const post = new BlogPost({
      mixed: {
        type: 'test',
        github: 'rules',
        nested: {
          number: 3
        }
      }
    });

    assert.equal(post.mixed.type, 'test');
    assert.equal(post.mixed.github, 'rules');
    assert.equal(post.mixed.nested.number, 3);

  });

  it('"type" is allowed as a key', async function() {
    mongoose.model('TestTypeDefaults', new Schema({
      type: { type: String, default: 'YES!' }
    }));

    const TestDefaults = db.model('Test', new Schema({
      type: { type: String, default: 'YES!' }
    }));

    let post = new TestDefaults();
    assert.equal(typeof post.get('type'), 'string');
    assert.equal(post.get('type'), 'YES!');

    // GH-402
    db.deleteModel('Test');
    const TestDefaults2 = db.model('Test', new Schema({
      x: { y: { type: { type: String }, owner: String } }
    }));

    post = new TestDefaults2();
    post.x.y.type = '#402';
    post.x.y.owner = 'me';
    await post.save();
  });

  it('unaltered model does not clear the doc (gh-195)', async function() {
    const post = new BlogPost();
    post.title = 'woot';
    await post.save();
    let doc = await BlogPost.findById(post._id);
    // we deliberately make no alterations
    await doc.save();
    doc = await BlogPost.findById(doc._id);
    assert.equal(doc.title, 'woot');
  });

  describe('hooks', function() {
    describe('pre', function() {
      it('with undefined and null', async function() {
        const schema = new Schema({ name: String });
        let called = 0;

        schema.pre('save', function() {
          called++;
        });

        schema.pre('save', function() {
          called++;
        });

        const S = db.model('Test', schema);
        const s = new S({ name: 'zupa' });

        await s.save();
        assert.equal(called, 2);
      });

      it('called on all sub levels', async function() {
        const grandSchema = new Schema({ name: String });
        grandSchema.pre('save', function() {
          this.name = 'grand';
        });

        const childSchema = new Schema({ name: String, grand: [grandSchema] });
        childSchema.pre('save', function() {
          this.name = 'child';
        });

        const schema = new Schema({ name: String, child: [childSchema] });

        schema.pre('save', function() {
          this.name = 'parent';
        });

        const S = db.model('Test', schema);
        const s = new S({ name: 'a', child: [{ name: 'b', grand: [{ name: 'c' }] }] });

        await s.save();
        assert.equal(s.name, 'parent');
        assert.equal(s.child[0].name, 'child');
        assert.equal(s.child[0].grand[0].name, 'grand');
      });

      it('error on any sub level', async function() {
        const grandSchema = new Schema({ name: String });
        grandSchema.pre('save', function() {
          throw new Error('Error 101');
        });

        const childSchema = new Schema({ name: String, grand: [grandSchema] });
        childSchema.pre('save', function() {
          this.name = 'child';
        });

        let schemaPostSaveCalls = 0;
        const schema = new Schema({ name: String, child: [childSchema] });
        schema.pre('save', function() {
          this.name = 'parent';
        });
        schema.post('save', function testSchemaPostSave(err, res, next) {
          ++schemaPostSaveCalls;
          next(err);
        });

        const S = db.model('Test', schema);
        const s = new S({ name: 'a', child: [{ name: 'b', grand: [{ name: 'c' }] }] });

        const err = await s.save().then(() => null, err => err);
        assert.equal(err.message, 'Error 101');
        assert.equal(schemaPostSaveCalls, 1);
      });

      describe('init', function() {
        it('has access to the true ObjectId when used with querying (gh-289)', async function() {
          const PreInitSchema = new Schema({});
          let preId = null;

          PreInitSchema.pre('init', function() {
            preId = this._id;
          });

          const PreInit = db.model('Test', PreInitSchema);

          const doc = new PreInit();
          await doc.save();
          await PreInit.findById(doc._id);
          assert.strictEqual(undefined, preId);
        });
      });
    });

    describe('post', function() {
      it('works', async function() {
        const schema = new Schema({
          title: String
        });
        let save = false;
        let deleteOne = false;
        let init = false;
        let post = undefined;

        schema.post('save', function(arg) {
          assert.equal(arg.id, post.id);
          save = true;
        });

        schema.post('init', function() {
          init = true;
        });

        schema.post('deleteOne', { document: true, query: false }, function(arg) {
          assert.equal(arg.id, post.id);
          deleteOne = true;
        });

        const BlogPost = db.model('Test', schema);

        post = new BlogPost();

        await post.save();
        assert.ok(save);
        const doc = await BlogPost.findById(post._id);
        assert.ok(init);

        await doc.deleteOne();
        assert.ok(deleteOne);
      });

      it('on embedded docs', async function() {
        let save = false;

        const EmbeddedSchema = new Schema({
          title: String
        });

        EmbeddedSchema.post('save', function() {
          save = true;
        });

        const ParentSchema = new Schema({
          embeds: [EmbeddedSchema]
        });

        const Parent = db.model('Parent', ParentSchema);

        const parent = new Parent();

        parent.embeds.push({ title: 'Testing post hooks for embedded docs' });

        await parent.save();
        assert.ok(save);
      });

      it('callback should receive parameter of type document after bulkSave (gh-13026)', async function() {
        const schema = new Schema({
          foo: Boolean,
          bar: Boolean
        });

        schema.post('save', function(doc) {
          assert.deepEqual(this, doc);
        });

        const Test = db.model('Test', schema);

        await Test.create({
          foo: true,
          bar: true
        });

        const tests = await Test.find();
        tests.forEach(t => t.foo = false);
        await Test.bulkSave(tests);
      });
    });
  });

  describe('#exec()', function() {
    it('countDocuments()', function() {
      return BlogPost.create({ title: 'foo' }).
        then(() => BlogPost.countDocuments({ title: 'foo' }).exec()).
        then(count => {
          assert.equal(count, 1);
        });
    });

    it('estimatedDocumentCount()', function() {
      return BlogPost.create({ title: 'foo' }).
        then(() => BlogPost.estimatedDocumentCount({ title: 'foo' }).exec()).
        then(count => {
          assert.equal(count, 1);
        });
    });

    it('updateOne()', async function() {
      await BlogPost.create({ title: 'interoperable update as promise' });
      const query = BlogPost.updateOne({ title: 'interoperable update as promise' }, { title: 'interoperable update as promise delta' });
      const res = await query.exec();
      assert.equal(res.matchedCount, 1);
      assert.equal(res.modifiedCount, 1);
      const count = await BlogPost.countDocuments({ title: 'interoperable update as promise delta' });
      assert.equal(count, 1);
    });

    it('findOne()', async function() {
      const created = await BlogPost.create({ title: 'interoperable findOne as promise' });
      const query = BlogPost.findOne({ title: 'interoperable findOne as promise' });
      const found = await query.exec();
      assert.equal(found.id, created.id);
    });

    it('find()', async function() {
      const [createdOne, createdTwo] = await BlogPost.create([
        { title: 'interoperable find as promise' },
        { title: 'interoperable find as promise' }
      ]);

      const query = BlogPost.find({ title: 'interoperable find as promise' }).sort('_id');
      const found = await query.exec();
      assert.equal(found.length, 2);
      const ids = {};
      ids[String(found[0]._id)] = 1;
      ids[String(found[1]._id)] = 1;
      assert.ok(String(createdOne._id) in ids);
      assert.ok(String(createdTwo._id) in ids);
    });

    it('op can be changed', async function() {
      const title = 'interop ad-hoc as promise';

      const created = await BlogPost.create({ title: title });
      const query = BlogPost.countDocuments({ title: title });
      const found = await query.exec('findOne');
      assert.equal(found.id, created.id);
    });

    describe('promises', function() {
      it('findOne()', function() {
        let created;
        return BlogPost.create({ title: 'interoperable findOne as promise 2' }).
          then(doc => {
            created = doc;
            return BlogPost.
              findOne({ title: 'interoperable findOne as promise 2' }).
              exec();
          }).
          then(found => {
            assert.equal(found.id, created.id);
          });
      });

      it('find()', async function() {
        const [createdOne, createdTwo] = await BlogPost.create(
          { title: 'interoperable find as promise 2' },
          { title: 'interoperable find as promise 2' }
        );

        const query = BlogPost.find({ title: 'interoperable find as promise 2' }).sort('_id');
        const found = await query.exec();
        assert.equal(found.length, 2);
        assert.equal(found[0].id, createdOne.id);
        assert.equal(found[1].id, createdTwo.id);
      });
    });
  });

  describe('console.log', function() {
    it('hides private props', function() {
      const date = new Date(1305730951086);
      const id0 = new DocumentObjectId('4dd3e169dbfb13b4570000b9');
      const id1 = new DocumentObjectId('4dd3e169dbfb13b4570000b6');
      const id2 = new DocumentObjectId('4dd3e169dbfb13b4570000b7');
      const id3 = new DocumentObjectId('4dd3e169dbfb13b4570000b8');

      const post = new BlogPost({
        title: 'Test',
        _id: id0,
        date: date,
        numbers: [5, 6, 7],
        owners: [id1],
        meta: { visitors: 45 },
        comments: [
          { _id: id2, title: 'my comment', date: date, body: 'this is a comment' },
          { _id: id3, title: 'the next thang', date: date, body: 'this is a comment too!' }]
      });

      const out = post.inspect();
      assert.equal(out.meta.visitors, post.meta.visitors);
      assert.deepEqual(out.numbers, Array.prototype.slice.call(post.numbers));
      assert.equal(out.date.valueOf(), post.date.valueOf());
      assert.equal(out.activePaths, undefined);

    });
  });

  describe('pathnames', function() {
    it('named path can be used', function() {
      const P = db.model('Test', new Schema({ path: String }));

      let threw = false;
      try {
        new P({ path: 'i should not throw' });
      } catch {
        threw = true;
      }

      assert.ok(!threw);

    });
  });

  it('subdocuments with changed values should persist the values', async function() {
    const Subdoc = new Schema({ name: String, mixed: Schema.Types.Mixed });
    const T = db.model('Test', new Schema({ subs: [Subdoc] }));

    let t = new T({ subs: [{ name: 'Hubot', mixed: { w: 1, x: 2 } }] });
    assert.equal(t.subs[0].name, 'Hubot');
    assert.equal(t.subs[0].mixed.w, 1);
    assert.equal(t.subs[0].mixed.x, 2);

    await t.save();
    t = await T.findById(t._id);
    assert.equal(t.subs[0].name, 'Hubot');
    assert.equal(t.subs[0].mixed.w, 1);
    assert.equal(t.subs[0].mixed.x, 2);

    let sub = t.subs[0];
    sub.name = 'Hubot1';
    assert.equal(sub.name, 'Hubot1');
    assert.ok(sub.isModified('name'));
    assert.ok(t.isModified());

    await t.save();
    t = await T.findById(t._id);
    assert.strictEqual(t.subs[0].name, 'Hubot1');

    sub = t.subs[0];
    sub.mixed.w = 5;
    assert.equal(sub.mixed.w, 5);
    assert.ok(!sub.isModified('mixed'));
    sub.markModified('mixed');
    assert.ok(sub.isModified('mixed'));
    assert.ok(sub.isModified());
    assert.ok(t.isModified());

    await t.save();
    t = await T.findById(t._id);
    assert.strictEqual(t.subs[0].mixed.w, 5);
  });

  describe('RegExps', function() {
    it('can be saved', async function() {
      let post = new BlogPost({ mixed: { rgx: /^asdf$/ } });
      assert.ok(post.mixed.rgx instanceof RegExp);
      assert.equal(post.mixed.rgx.source, '^asdf$');
      await post.save();
      post = await BlogPost.findById(post._id);
      assert.ok(post.mixed.rgx instanceof RegExp);
      assert.equal(post.mixed.rgx.source, '^asdf$');
    });
  });

  // Demonstration showing why GH-261 is a misunderstanding
  it('a single instantiated document should be able to update its embedded documents more than once', async function() {
    const post = new BlogPost();
    post.comments.push({ title: 'one' });
    await post.save();
    assert.equal(post.comments[0].title, 'one');
    post.comments[0].title = 'two';
    assert.equal(post.comments[0].title, 'two');
    await post.save();
    const found = await BlogPost.findById(post._id);
    assert.equal(found.comments[0].title, 'two');
  });

  describe('save()', function() {
    describe('when no callback is passed', function() {
      it('should emit error on its Model when there are listeners', async function() {
        const DefaultErrSchema = new Schema({});
        DefaultErrSchema.pre('save', function() {
          throw new Error();
        });

        const DefaultErr = db.model('Test', DefaultErrSchema);

        new DefaultErr().save().catch(() => {});

        await new Promise(resolve => {
          DefaultErr.once('error', function(err) {
            assert.ok(err instanceof Error);
            resolve();
          });
        });
      });
    });

    it('rejects new documents that have no _id set (1595)', async function() {
      const s = new Schema({ _id: { type: String } });
      const B = db.model('Test', s);
      const b = new B();
      const err = await b.save().then(() => null, err => err);
      assert.ok(err);
      assert.ok(/must have an _id/.test(err));
    });

    it('no TypeError when attempting to save more than once after using atomics', async function() {
      const M = db.model('Test', new Schema({
        test: { type: 'string', unique: true },
        elements: [{
          el: { type: 'string', required: true }
        }]
      }));
      const a = new M({
        test: 'a',
        elements: [{ el: 'b' }]
      });
      const b = new M({
        test: 'b',
        elements: [{ el: 'c' }]
      });
      await M.init();
      await a.save();
      await b.save();

      b.elements.push({ el: 'd' });
      b.test = 'a';

      const error = await b.save().then(() => null, err => err);
      assert.ok(error);
    });
    it('should clear $versionError and saveOptions after saved for existing docs (gh-8040)', async function() {
      const schema = new Schema({ name: String });
      const Model = db.model('Test', schema);
      const doc = await Model.create({
        name: 'Fonger'
      });
      doc.name = 'Fong';

      const savePromise = doc.save();
      assert.ok(doc.$__.$versionError);
      assert.ok(doc.$__.saveOptions);

      await savePromise;
      assert.ok(!doc.$__.$versionError);
      assert.ok(!doc.$__.saveOptions);
    });
    it('should only save paths specificed in the `pathsToSave` array (gh-9583)', async function() {
      const schema = new Schema({ name: String, age: Number, weight: { type: Number, validate: v => v == null || v >= 140 }, location: String });
      const Test = db.model('Test', schema);
      await Test.create({ name: 'Test Testerson', age: 1, weight: 180, location: 'Florida' });
      const doc = await Test.findOne();
      doc.name = 'Test';
      doc.age = 100;
      doc.weight = 80;
      await doc.save({ pathsToSave: ['name'] });
      const check = await Test.findOne();
      assert.equal(check.name, 'Test');
      assert.equal(check.weight, 180);
      assert.equal(check.age, 1);
    });
    it('should have `pathsToSave` work with subdocs (gh-9583)', async function() {
      const locationSchema = new Schema({ state: String, city: String, zip: { type: Number, validate: v => v == null || v.toString().length == 5 } });
      const schema = new Schema({
        name: String,
        nickname: String,
        age: Number,
        weight: { type: Number, validate: v => v == null || v >= 140 },
        location: locationSchema
      });
      const Test = db.model('Test', schema);
      await Test.create({ name: 'Test Testerson', nickname: 'test', age: 1, weight: 180, location: { state: 'FL', city: 'Miami', zip: 33330 } });
      let doc = await Test.findOne();
      doc.name = 'Test';
      doc.nickname = 'Test2';
      doc.age = 100;
      doc.weight = 80;
      doc.location.state = 'Ohio';
      doc.location.zip = 0;
      await doc.save({ pathsToSave: ['name', 'location.state'] });
      let check = await Test.findOne();
      assert.equal(check.name, 'Test');
      assert.equal(check.nickname, 'test');
      assert.equal(check.weight, 180);
      assert.equal(check.age, 1);
      assert.equal(check.location.state, 'Ohio');
      assert.equal(check.location.zip, 33330);
      check.location = { state: 'Georgia', city: 'Athens', zip: 34512 };
      check.name = 'Quiz';
      check.age = 50;
      await check.save({ pathsToSave: ['name', 'location'] });
      const nestedCheck = await Test.findOne();
      assert.equal(nestedCheck.location.state, 'Georgia');
      assert.equal(nestedCheck.location.city, 'Athens');
      assert.equal(nestedCheck.location.zip, 34512);
      assert.equal(nestedCheck.name, 'Quiz');

      doc = await Test.findOne();
      doc.name = 'foobar';
      doc.location.city = 'Reynolds';
      await doc.save({ pathsToSave: ['location'] });
      check = await Test.findById(doc._id);
      assert.equal(check.name, 'Quiz');
      assert.equal(check.location.city, 'Reynolds');
      assert.equal(check.location.state, 'Georgia');
    });
    it('should have `pathsToSave` work with doc arrays (gh-9583)', async function() {
      const locationSchema = new Schema({ state: String, city: String, zip: { type: Number, validate: v => v == null || v.toString().length == 5 } });
      const schema = new Schema({ name: String, age: Number, weight: { type: Number, validate: v => v == null || v >= 140 }, location: [locationSchema] });
      const Test = db.model('Test', schema);
      await Test.create({ name: 'Test Testerson', age: 1, weight: 180, location: [{ state: 'FL', city: 'Miami', zip: 33330 }, { state: 'New York', city: 'Albany', zip: 34567 }] });
      const doc = await Test.findOne();
      doc.name = 'Test';
      doc.age = 100;
      doc.weight = 80;
      doc.location[0].state = 'Ohio';
      doc.location[0].zip = 0;
      doc.location[1].state = 'Ohio';
      await doc.save({ pathsToSave: ['name', 'location.0.state'] });
      const check = await Test.findOne();
      assert.equal(check.name, 'Test');
      assert.equal(check.weight, 180);
      assert.equal(check.age, 1);
      assert.equal(check.location[0].state, 'Ohio');
      assert.equal(check.location[0].zip, 33330);
      assert.equal(check.location[1].state, 'New York');
      check.location[0] = { state: 'Georgia', city: 'Athens', zip: 34512 };
      check.name = 'Quiz';
      check.age = 50;
      await check.save({ pathsToSave: ['name', 'location'] });
      const nestedCheck = await Test.findOne();
      assert.equal(nestedCheck.location[0].state, 'Georgia');
      assert.equal(nestedCheck.location[0].city, 'Athens');
      assert.equal(nestedCheck.location[0].zip, 34512);
      assert.equal(nestedCheck.name, 'Quiz');
    });
  });

  describe('pathsToSave should filter all update operators', function() {
    afterEach(() => sinon.restore());

    it('should not crash when document has no modifications', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'default', counter: 0, tags: ['v1'] });
      await Product.updateOne({ _id: product._id }, { $set: { name: 'DB Updated' } });

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'DB Updated');
    });

    it('should not reset document state when save has no changes', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'default', counter: 0, tags: ['v1'] });
      const resetSpy = sinon.spy(product, '$__reset');

      // Act
      await product.save();

      // Assert
      assert.strictEqual(resetSpy.callCount, 0);
    });

    it('should filter $pullAll, $pull, and $addToSet simultaneously', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({
        name: 'original',
        tags: ['javascript', 'typescript'],
        comments: [{ text: 'hello' }, { text: 'world' }],
        metadata: { views: 0, labels: ['sale', 'featured', 'new'] }
      });
      product.name = 'UPDATED';
      product.tags.pull('typescript');
      product.comments.pull(product.comments[0]);
      product.metadata.labels.addToSet('clearance');
      product.metadata.views = 999;

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert - in-memory document retains all modifications
      assert.strictEqual(product.name, 'UPDATED');
      assert.deepStrictEqual(product.tags.toObject(), ['javascript']);
      assert.strictEqual(product.comments.length, 1);
      assert.deepStrictEqual(product.metadata.labels.toObject(), ['sale', 'featured', 'new', 'clearance']);
      assert.strictEqual(product.metadata.views, 999);
      // DB only has the saved path
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'UPDATED');
      assert.deepStrictEqual(productFromDb.tags.toObject(), ['javascript', 'typescript']);
      assert.strictEqual(productFromDb.comments.length, 2);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale', 'featured', 'new']);
      assert.strictEqual(productFromDb.metadata.views, 0);
    });

    it('should filter $inc, $push, and $unset simultaneously', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', counter: 0, tags: ['v1'], description: 'keep me' });
      product.name = 'UPDATED';
      product.$inc('counter', 5);
      product.tags.push('v2');
      product.description = undefined;

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert - in-memory document retains all modifications
      assert.strictEqual(product.name, 'UPDATED');
      assert.strictEqual(product.counter, 5);
      assert.deepStrictEqual(product.tags.toObject(), ['v1', 'v2']);
      assert.strictEqual(product.description, undefined);
      // DB only has the saved path
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'UPDATED');
      assert.strictEqual(productFromDb.counter, 0);
      assert.deepStrictEqual(productFromDb.tags.toObject(), ['v1']);
      assert.strictEqual(productFromDb.description, 'keep me');
    });

    it('should save included paths and filter excluded paths across operators', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', counter: 0, tags: ['v1'] });
      product.name = 'UPDATED';
      product.$inc('counter', 5);
      product.tags.push('v2');

      // Act
      await product.save({ pathsToSave: ['name', 'tags'] });

      // Assert - in-memory document retains all modifications
      assert.strictEqual(product.name, 'UPDATED');
      assert.strictEqual(product.counter, 5);
      assert.deepStrictEqual(product.tags.toObject(), ['v1', 'v2']);
      // DB has saved paths, filtered path unchanged
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'UPDATED');
      assert.strictEqual(productFromDb.counter, 0);
      assert.deepStrictEqual(productFromDb.tags.toObject(), ['v1', 'v2']);
    });

    it('should save $inc and $unset when paths are in pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', counter: 0, description: 'remove me' });
      product.name = 'UPDATED';
      product.$inc('counter', 3);
      product.description = undefined;

      // Act
      await product.save({ pathsToSave: ['counter', 'description'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.strictEqual(productFromDb.counter, 3);
      assert.strictEqual(productFromDb.description, undefined);
    });

    it('should save $push and $addToSet when paths are in pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({
        name: 'original',
        tags: ['javascript'],
        metadata: { views: 0, labels: ['sale'] }
      });
      product.name = 'UPDATED';
      product.tags.push('typescript');
      product.metadata.labels.addToSet('featured');

      // Act
      await product.save({ pathsToSave: ['tags', 'metadata.labels'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.deepStrictEqual(productFromDb.tags.toObject(), ['javascript', 'typescript']);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale', 'featured']);
    });

    it('should save $pullAll, $pull, and $pop when paths are in pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({
        name: 'original',
        tags: ['javascript', 'typescript'],
        comments: [{ text: 'hello' }, { text: 'world' }],
        metadata: { views: 0, labels: ['sale', 'featured', 'new'] }
      });
      product.name = 'UPDATED';
      product.tags.pull('typescript');
      product.comments.pull(product.comments[0]);
      product.metadata.labels.pop();

      // Act
      await product.save({ pathsToSave: ['tags', 'comments', 'metadata.labels'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.deepStrictEqual(productFromDb.tags.toObject(), ['javascript']);
      assert.strictEqual(productFromDb.comments.length, 1);
      assert.strictEqual(productFromDb.comments[0].text, 'world');
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale', 'featured']);
    });

    it('should save dot-separated path and filter sibling nested paths', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', metadata: { views: 100, labels: ['sale'] } });
      product.name = 'UPDATED';
      product.metadata.views = 200;
      product.metadata.labels.push('featured');

      // Act
      await product.save({ pathsToSave: ['metadata.views'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.strictEqual(productFromDb.metadata.views, 200);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale']);
    });

    it('should save $push on dot-separated paths when in pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', metadata: { views: 100, labels: ['sale'] } });
      product.name = 'UPDATED';
      product.metadata.views = 200;
      product.metadata.labels.push('featured');

      // Act
      await product.save({ pathsToSave: ['metadata.labels'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.strictEqual(productFromDb.metadata.views, 100);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale', 'featured']);
    });

    it('should filter $push on dot-separated paths not in pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', metadata: { views: 100, labels: ['sale'] } });
      product.metadata.views = 200;
      product.metadata.labels.push('featured');

      // Act
      await product.save({ pathsToSave: ['metadata.views'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.metadata.views, 200);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale']);
    });

    it('should save dot-separated subdocument array path and filter sibling paths', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({
        name: 'original',
        comments: [{ text: 'hello', likes: 0 }, { text: 'world', likes: 0 }]
      });
      product.name = 'UPDATED';
      product.comments[0].text = 'changed';
      product.comments[0].likes = 5;

      // Act
      await product.save({ pathsToSave: ['comments.0.text'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.strictEqual(productFromDb.comments[0].text, 'changed');
      assert.strictEqual(productFromDb.comments[0].likes, 0);
      assert.strictEqual(productFromDb.comments[1].text, 'world');
    });

    it('should save parent path that includes dot-separated operator paths', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', metadata: { views: 100, labels: ['sale'] } });
      product.name = 'UPDATED';
      product.metadata.labels.push('featured');
      product.metadata.views = 200;

      // Act
      await product.save({ pathsToSave: ['metadata'] });

      // Assert
      const productFromDb = await Product.findById(product._id);
      assert.strictEqual(productFromDb.name, 'original');
      assert.strictEqual(productFromDb.metadata.views, 200);
      assert.deepStrictEqual(productFromDb.metadata.labels.toObject(), ['sale', 'featured']);
    });

    it('should not send empty operator objects to MongoDB after filtering', async function() {
      // Arrange
      const { Product } = createTestContext();
      const updateOneSpy = sinon.spy(Product.collection, 'updateOne');
      const product = await Product.create({ name: 'original', counter: 0, tags: ['v1'], description: 'keep me' });
      product.name = 'UPDATED';
      product.$inc('counter', 5);
      product.tags.push('v2');
      product.description = undefined;

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert - no $inc/__v since the array ops that triggered versioning were filtered out
      const capturedUpdate = updateOneSpy.getCall(0).args[1];
      assert.deepStrictEqual(capturedUpdate, {
        $set: { name: 'UPDATED' }
      });
    });

    it('should not send updateOne to MongoDB when pathsToSave filters out all changes', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', description: 'product 123' });
      product.description = 'product 123';
      product.name = 'UPDATED';
      const updateOneSpy = sinon.spy(Product.collection, 'updateOne');

      // Act
      await product.save({ pathsToSave: ['description'] });

      // Assert
      assert.strictEqual(updateOneSpy.callCount, 0);
    });

    it('should skip optimistic concurrency array version check when pathsToSave excludes modified paths', async function() {
      // Arrange
      const { Product } = createTestContext({ optimisticConcurrency: ['name'] });
      const product = await Product.create({ name: 'original', counter: 0 });
      product.name = 'UPDATED';
      const findOneSpy = sinon.spy(Product.collection, 'findOne');
      const updateOneSpy = sinon.spy(Product.collection, 'updateOne');

      // Act
      await product.save({ pathsToSave: ['counter'] });

      // Assert
      assert.strictEqual(updateOneSpy.callCount, 0);
      assert.strictEqual(findOneSpy.callCount, 1);
      const where = findOneSpy.getCall(0).args[0];
      assert.strictEqual(where.__v, undefined);
    });

    it('should skip optimistic concurrency exclude version check when pathsToSave excludes modified paths', async function() {
      // Arrange
      const { Product } = createTestContext({ optimisticConcurrency: { exclude: ['counter'] } });
      const product = await Product.create({ name: 'original', counter: 0 });
      product.name = 'UPDATED';
      const findOneSpy = sinon.spy(Product.collection, 'findOne');
      const updateOneSpy = sinon.spy(Product.collection, 'updateOne');

      // Act
      await product.save({ pathsToSave: ['counter'] });

      // Assert
      assert.strictEqual(updateOneSpy.callCount, 0);
      assert.strictEqual(findOneSpy.callCount, 1);
      const where = findOneSpy.getCall(0).args[0];
      assert.strictEqual(where.__v, undefined);
    });

    it('should keep unsaved paths dirty so a subsequent save() persists them', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', counter: 0, tags: ['v1'] });
      product.name = 'UPDATED';
      product.counter = 5;
      product.tags.push('v2');

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert - unsaved paths should still be dirty
      assert.strictEqual(product.isModified('counter'), true);
      assert.strictEqual(product.isModified('tags'), true);
      assert.strictEqual(product.isModified('name'), false);

      // Assert - a subsequent save should persist the remaining changes
      await product.save();
      const saved = await Product.findById(product._id);
      assert.strictEqual(saved.name, 'UPDATED');
      assert.strictEqual(saved.counter, 5);
      assert.deepStrictEqual(saved.tags.toObject(), ['v1', 'v2']);
    });

    it('should use $push not $set for unsaved array ops on subsequent save()', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', tags: ['v1'] });
      product.name = 'UPDATED';
      product.tags.push('v2');

      // Act
      await product.save({ pathsToSave: ['name'] });
      const updateOneSpy = sinon.spy(Product.collection, 'updateOne');
      await product.save();

      // Assert - should use $push, not $set the whole array
      const capturedUpdate = updateOneSpy.getCall(0).args[1];
      assert.deepStrictEqual(capturedUpdate, {
        $push: { tags: { $each: ['v2'] } },
        $inc: { __v: 1 }
      });
    });

    it('should persist unsaved $inc on subsequent save()', async function() {
      // Arrange
      const { Product } = createTestContext();
      const product = await Product.create({ name: 'original', counter: 0 });
      product.name = 'UPDATED';
      product.$inc('counter', 5);

      // Act
      await product.save({ pathsToSave: ['name'] });
      await product.save();

      // Assert
      const saved = await Product.findById(product._id);
      assert.strictEqual(saved.name, 'UPDATED');
      assert.strictEqual(saved.counter, 5);
    });

    it('should keep unsaved default paths dirty so a subsequent save() persists them', async function() {
      // Arrange: use insertOne to bypass mongoose defaults, then hydrate
      const { Product } = createTestContext({ defaults: true });
      await Product.collection.insertOne({ name: 'Laptop' });
      const product = await Product.findOne({ name: 'Laptop' });
      product.name = 'UPDATED';

      // Act - status has a default of 'active' applied during hydration
      assert.strictEqual(product.$isDefault('status'), true);
      assert.strictEqual(product.status, 'active');
      await product.save({ pathsToSave: ['name'] });

      // Assert - default path should still be pending save
      assert.strictEqual(product.$isDefault('status'), true);
      await product.save();
      const saved = await Product.findOne({ name: 'UPDATED' });
      assert.strictEqual(saved.status, 'active');
    });

    it('should preserve custom versionKey when filtering pathsToSave', async function() {
      // Arrange
      const { Product } = createTestContext({ versionKey: 'productVersion' });
      const product = await Product.create({ name: 'Laptop', tags: ['electronics'] });
      const productFromDb = await Product.findById(product._id);
      productFromDb.tags.push('sale');

      // Act
      await productFromDb.save({ pathsToSave: ['tags'] });

      // Assert
      const saved = await Product.findById(product._id);
      assert.deepStrictEqual(saved.tags.toObject(), ['electronics', 'sale']);
      assert.strictEqual(saved.productVersion, 1);
    });

    it('should keep using pathsToSave as default pathsToValidate', async function() {
      // Arrange
      const { Product } = createTestContext({ validation: true });
      const product = await Product.create({ name: 'Laptop', rating: 5 });
      product.name = 'Updated';
      product.rating = 0;

      // Act
      await product.save({ pathsToSave: ['name'] });

      // Assert
      const saved = await Product.findById(product._id);
      assert.strictEqual(saved.name, 'Updated');
      assert.strictEqual(saved.rating, 5);
    });

    it('should exclude subdocument when optimisticConcurrency exclude contains a parent path (gh-16054)', async function() {
      const profileSchema = new Schema({ firstName: String, lastName: String }, { _id: false });
      const userSchema = new Schema({
        profile: profileSchema,
        balance: Number
      }, { optimisticConcurrency: { exclude: ['profile'] } });

      const User = db.model('User', userSchema);
      const user = await User.create({ profile: { firstName: 'Alice', lastName: 'Smith' }, balance: 100 });

      user.profile.firstName = 'Bob';
      const delta = user.$__delta();
      assert.ok(delta, 'delta should exist');
      assert.strictEqual(delta[0].__v, undefined, 'should not include __v in query when only excluded nested path modified');
    });

    it('should exclude nested subpaths when optimisticConcurrency exclude contains a parent path (gh-16054)', async function() {
      const userSchema = new Schema({
        profile: {
          firstName: String,
          lastName: String
        },
        balance: Number
      }, { optimisticConcurrency: { exclude: ['profile'] } });

      const User = db.model('User', userSchema);
      const user = await User.create({ profile: { firstName: 'Alice', lastName: 'Smith' }, balance: 100 });

      user.profile.firstName = 'Bob';
      const delta = user.$__delta();
      assert.ok(delta, 'delta should exist');
      assert.strictEqual(delta[0].__v, undefined, 'should not include __v in query when only excluded nested path modified');
    });

    it('should include __v when optimisticConcurrency array contains a parent path and subdocument is modified (gh-16054)', async function() {
      const userSchema = new Schema({
        profile: {
          firstName: String,
          lastName: String
        },
        balance: Number
      }, { optimisticConcurrency: ['profile.firstName'] });

      const User = db.model('User_oc_include_parent', userSchema);
      const user = await User.create({ profile: { firstName: 'Alice', lastName: 'Smith' }, balance: 100 });

      user.profile = { firstName: 'Val' };
      const delta = user.$__delta();
      assert.ok(delta, 'delta should exist');
      assert.strictEqual(delta[0].__v, 0, 'should include __v in query when included parent path is modified');
    });

    it('should include __v when optimisticConcurrency exclude contains a nested path and parent assignment changes a non-excluded subpath (gh-16054)', async function() {
      const userSchema = new Schema({
        profile: {
          firstName: String,
          lastName: String
        },
        balance: Number
      }, { optimisticConcurrency: { exclude: ['profile.firstName'] } });

      const User = db.model('User_oc_exclude_nested', userSchema);
      const user = await User.create({ profile: { firstName: 'Alice', lastName: 'Smith' }, balance: 100 });

      user.profile = { firstName: 'Alice', lastName: 'Johnson' };
      const delta = user.$__delta();
      assert.ok(delta, 'delta should exist');
      assert.strictEqual(delta[0].__v, 0, 'should include __v in query when non-excluded nested path is modified via parent assignment');
    });

    it('should exclude ad-hoc nested subpaths on non-strict schemas when optimisticConcurrency exclude contains a parent path (gh-16054)', async function() {
      const profileSchema = new Schema({ firstName: String, lastName: String }, { _id: false, strict: false });
      const userSchema = new Schema({
        profile: profileSchema,
        balance: Number
      }, { optimisticConcurrency: { exclude: ['profile'] } });

      const User = db.model('User', userSchema);
      const user = await User.create({ profile: { firstName: 'Alice', lastName: 'Smith' }, balance: 100 });

      user.profile.set('nickname', 'A');
      const delta = user.$__delta();
      assert.ok(delta, 'delta should exist');
      assert.strictEqual(delta[0].__v, undefined, 'should not include __v in query when only excluded nested path modified');
    });

    function createTestContext({ versionKey, defaults, validation, optimisticConcurrency } = {}) {
      const commentSchema = new Schema({ text: String, likes: Number });
      const schemaOptions = {};
      if (versionKey != null) {
        schemaOptions.versionKey = versionKey;
      }
      if (optimisticConcurrency != null) {
        schemaOptions.optimisticConcurrency = optimisticConcurrency;
      }
      const productSchema = new Schema({
        name: String,
        description: String,
        counter: Number,
        rating: validation ? { type: Number, validate: v => v == null || v >= 1 } : Number,
        status: defaults ? { type: String, default: 'active' } : String,
        tags: [String],
        comments: [commentSchema],
        metadata: {
          views: Number,
          labels: [String]
        }
      }, schemaOptions);

      const Product = db.model('Product', productSchema);
      return { Product };
    }
  });


  describe('_delta()', function() {
    it('should overwrite arrays when directly set (gh-1126)', async function() {
      let b = await BlogPost.create({ title: 'gh-1126', numbers: [1, 2] });
      b = await BlogPost.findById(b._id);
      assert.deepEqual([1, 2].join(), b.numbers.join());

      b.numbers = [];
      b.numbers.push(3);

      let d = b.$__delta()[1];
      assert.ok('$set' in d, 'invalid delta ' + JSON.stringify(d));
      assert.ok(Array.isArray(d.$set.numbers));
      assert.equal(d.$set.numbers.length, 1);
      assert.equal(d.$set.numbers[0], 3);

      await b.save();
      b = await BlogPost.findById(b._id);
      assert.ok(Array.isArray(b.numbers));
      assert.equal(b.numbers.length, 1);
      assert.equal(b.numbers[0], 3);

      b.numbers = [3];
      d = b.$__delta();
      assert.ok(!d);

      b.numbers = [4];
      b.numbers.push(5);
      await b.save();
      b = await BlogPost.findById(b._id);
      assert.ok(Array.isArray(b.numbers));
      assert.equal(b.numbers.length, 2);
      assert.equal(b.numbers[0], 4);
      assert.equal(b.numbers[1], 5);
    });

    it('should use $set when subdoc changed before pulling (gh-1303)', async function() {
      const B = BlogPost;
      let b = await B.create(
        { title: 'gh-1303', comments: [{ body: 'a' }, { body: 'b' }, { body: 'c' }] }
      );

      b = await B.findById(b._id);
      b.comments[2].body = 'changed';
      b.comments.pull(b.comments[1]);

      assert.equal(b.comments.length, 2);
      assert.equal(b.comments[0].body, 'a');
      assert.equal(b.comments[1].body, 'changed');

      const d = b.$__delta()[1];
      assert.ok('$set' in d, 'invalid delta ' + JSON.stringify(d));
      assert.ok(Array.isArray(d.$set.comments));
      assert.equal(d.$set.comments.length, 2);

      await b.save();
      b = await B.findById(b._id);
      assert.ok(Array.isArray(b.comments));
      assert.equal(b.comments.length, 2);
      assert.equal(b.comments[0].body, 'a');
      assert.equal(b.comments[1].body, 'changed');
    });
  });

  describe('backward compatibility', function() {
    it('with conflicted data in db', async function() {
      const M = db.model('Test', new Schema({ namey: { first: String, last: String } }));
      const m = new M({ namey: '[object Object]' });
      m.namey = { first: 'GI', last: 'Joe' };// <-- should overwrite the string
      await m.save();
      assert.strictEqual('GI', m.namey.first);
      assert.strictEqual('Joe', m.namey.last);
    });

    it('with positional notation on path not existing in schema (gh-1048)', async function() {
      const M = db.model('Test', Schema({ name: 'string' }));
      const o = {
        name: 'gh-1048',
        _id: new mongoose.Types.ObjectId(),
        databases: {
          0: { keys: 100, expires: 0 },
          15: { keys: 1, expires: 0 }
        }
      };

      await M.updateOne({ _id: o._id }, o, { upsert: true, strict: false });
      const doc = await M.findById(o._id);
      assert.ok(doc);
      assert.ok(doc._doc.databases);
      assert.ok(doc._doc.databases['0']);
      assert.ok(doc._doc.databases['15']);
      assert.equal(doc.databases, undefined);
    });
  });

  describe('non-schema adhoc property assignments', function() {
    it('are not saved', async function() {
      const B = BlogPost;

      const b = new B();
      b.whateveriwant = 10;
      await b.save();
      const doc = await B.collection.findOne({ _id: b._id });
      assert.ok(!('whateveriwant' in doc));
    });
  });

  it('should not throw range error when using Number _id and saving existing doc (gh-691)', async function() {
    const T = new Schema({ _id: Number, a: String });
    const D = db.model('Test', T);
    let d = new D({ _id: 1 });
    await d.save();
    d = await D.findById(d._id);
    d.a = 'yo';
    await d.save();
  });

  describe('setting an unset value', function() {
    it('is saved (gh-742)', async function() {
      const DefaultTestObject = db.model('Test',
        new Schema({
          score: { type: Number, default: 55 }
        })
      );

      const myTest = new DefaultTestObject();

      await myTest.save();
      assert.equal(myTest.score, 55);

      let doc = await DefaultTestObject.findById(myTest._id);

      doc.score = undefined; // unset
      await doc.save();
      doc = await DefaultTestObject.findById(doc._id);

      doc.score = 55;
      await doc.save();
      assert.equal(doc.score, 55);
    });
    it('is saved object with proper defaults', async function() {
      const schema = new Schema({
        foo: {
          x: { type: String },
          y: { type: String }
        },
        boo: {
          x: { type: Boolean, default: false }
        },
        bee: {
          x: { type: Boolean, default: false },
          y: { type: Boolean, default: false }
        }
      });
      const Test = db.model('Test', schema);

      const doc = new Test({
        foo: { x: 'a', y: 'b' },
        bee: {},
        boo: {}
      });


      await doc.save();
      assert.equal(doc.bee.x, false);
      assert.equal(doc.bee.y, false);
      assert.equal(doc.boo.x, false);

      doc.bee = undefined;
      doc.boo = undefined;

      await doc.save();

      const docAfterUnsetting = await Test.findById(doc._id);

      assert.equal(docAfterUnsetting.bee.x, false);
      assert.equal(docAfterUnsetting.bee.y, false);
      assert.equal(docAfterUnsetting.boo.x, false);

    });

  });

  it('path is cast to correct value when retrieved from db', async function() {
    const schema = new Schema({ title: { type: 'string', index: true } });
    const T = db.model('Test', schema);
    await T.collection.insertOne({ title: 234 });
    const doc = await T.findOne();
    assert.equal(doc.title, '234');
  });

  it('setting a path to undefined should retain the value as undefined', async function() {
    const B = BlogPost;
    const doc = new B();
    doc.title = 'css3';
    assert.equal(doc.$__delta()[1].$set.title, 'css3');
    doc.title = undefined;
    assert.equal(doc.$__delta()[1].$unset.title, 1);
    assert.strictEqual(undefined, doc.$__delta()[1].$set.title);

    doc.title = 'css3';
    doc.author = 'aaron';
    doc.numbers = [3, 4, 5];
    doc.meta.date = new Date();
    doc.meta.visitors = 89;
    doc.comments = [{ title: 'thanksgiving', body: 'yuuuumm' }];
    doc.comments.push({ title: 'turkey', body: 'cranberries' });

    await doc.save();
    let b = await B.findById(doc._id);
    assert.equal(b.title, 'css3');
    assert.equal(b.author, 'aaron');
    assert.equal(b.meta.date.toString(), doc.meta.date.toString());
    assert.equal(b.meta.visitors.valueOf(), doc.meta.visitors.valueOf());
    assert.equal(b.comments.length, 2);
    assert.equal(b.comments[0].title, 'thanksgiving');
    assert.equal(b.comments[0].body, 'yuuuumm');
    assert.equal(b.comments[1].title, 'turkey');
    assert.equal(b.comments[1].body, 'cranberries');
    b.title = undefined;
    b.author = null;
    b.meta.date = undefined;
    b.meta.visitors = null;
    b.comments[0].title = null;
    b.comments[0].body = undefined;
    await b.save();
    b = await B.findById(b._id);
    assert.strictEqual(undefined, b.title);
    assert.strictEqual(null, b.author);

    assert.strictEqual(undefined, b.meta.date);
    assert.strictEqual(null, b.meta.visitors);
    assert.strictEqual(null, b.comments[0].title);
    assert.strictEqual(undefined, b.comments[0].body);
    assert.equal(b.comments[1].title, 'turkey');
    assert.equal(b.comments[1].body, 'cranberries');

    b.meta = undefined;
    b.comments = undefined;
    await b.save();
    b = await B.collection.findOne({ _id: b._id });
    assert.strictEqual(undefined, b.meta);
    assert.strictEqual(undefined, b.comments);

  });

  describe('unsetting a default value', function() {
    it('should be ignored (gh-758)', async function() {
      const M = db.model('Test', new Schema({ s: String, n: Number, a: Array }));
      await M.collection.insertOne({});
      const m = await M.findOne();
      m.s = m.n = m.a = undefined;
      assert.equal(m.$__delta(), undefined);
    });
  });

  it('allow for object passing to ref paths (gh-1606)', function() {
    const schA = new Schema({ title: String });
    const schma = new Schema({
      thing: { type: Schema.Types.ObjectId, ref: 'Test' },
      subdoc: {
        some: String,
        thing: [{ type: Schema.Types.ObjectId, ref: 'Test' }]
      }
    });

    const M1 = db.model('Test', schA);
    const M2 = db.model('Test1', schma);
    const a = new M1({ title: 'hihihih' }).toObject();
    const thing = new M2({
      thing: a,
      subdoc: {
        title: 'blah',
        thing: [a]
      }
    });

    assert.equal(thing.thing, a._id);
    assert.equal(thing.subdoc.thing[0], a._id);
  });

  it('setters trigger on null values (gh-1445)', function() {
    const calls = [];
    const OrderSchema = new Schema({
      total: {
        type: Number,
        default: 0,
        set: function(value) {
          calls.push(value);
          return 10;
        }
      }
    });

    const Order = db.model('Test', OrderSchema);
    const o = new Order({ total: null });

    assert.deepEqual(calls, [0, null]);
    assert.equal(o.total, 10);

  });

  describe('Skip setting default value for Geospatial-indexed fields (gh-1668)', function() {
    beforeEach(() => db.deleteModel(/Person/));

    this.timeout(5000);

    it('2dsphere indexed field with value is saved', async function() {
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          index: '2dsphere'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const loc = [0.3, 51.4];
      const p = new Person({
        name: 'Jimmy Page',
        loc: loc
      });

      await Person.init();
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.loc[0], loc[0]);
      assert.equal(personDoc.loc[1], loc[1]);

    });

    it('2dsphere indexed field without value is saved (gh-1668)', async function() {
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          index: '2dsphere'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });

      await Person.init();
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.name, 'Jimmy Page');
      assert.equal(personDoc.loc, undefined);
    });

    it('2dsphere indexed field in subdoc without value is saved', async function() {
      const PersonSchema = new Schema({
        name: { type: String, required: true },
        nested: {
          tag: String,
          loc: {
            type: [Number]
          }
        }
      }, { autoIndex: false });

      PersonSchema.index({ 'nested.loc': '2dsphere' });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });

      p.nested.tag = 'guitarist';

      await Person.collection.drop().catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await Person.createCollection();
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.name, 'Jimmy Page');
      assert.equal(personDoc.nested.tag, 'guitarist');
      assert.equal(personDoc.nested.loc, undefined);

    });

    it('2dsphere indexed field with geojson without value is saved (gh-3233)', async function() {
      const LocationSchema = new Schema({
        name: { type: String, required: true },
        location: {
          type: { type: String, enum: ['Point'] },
          coordinates: [Number]
        }
      }, { autoIndex: false });

      LocationSchema.index({ location: '2dsphere' });

      const Location = db.model('Test', LocationSchema);


      await Location.collection.drop().catch(() => {});
      await Location.init();

      await Location.create({
        name: 'Undefined location'
      });

    });

    it('Doc with 2dsphere indexed field without initial value can be updated', async function() {
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          index: '2dsphere'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });

      await Person.collection.drop().catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await Person.createIndexes();

      await p.save();

      const updates = {
        $set: {
          loc: [0.3, 51.4]
        }
      };

      const personDoc = await Person.findByIdAndUpdate(p._id, updates, { new: true });

      assert.equal(personDoc.loc[0], updates.$set.loc[0]);
      assert.equal(personDoc.loc[1], updates.$set.loc[1]);

    });

    it('2dsphere indexed required field without value is rejected', async function() {
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          required: true,
          index: '2dsphere'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });


      await Person.collection.drop().catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await Person.createIndexes();

      let err;
      await p.save().catch(_err => { err = _err; });

      assert.ok(err instanceof MongooseError);
      assert.ok(err instanceof ValidationError);

    });

    it('2dsphere field without value but with schema default is saved', async function() {
      const loc = [0, 1];
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          default: loc,
          index: '2dsphere'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });

      await Person.collection.drop().catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(loc[0], personDoc.loc[0]);
      assert.equal(loc[1], personDoc.loc[1]);

    });

    it('2d indexed field without value is saved', async function() {
      const PersonSchema = new Schema({
        name: String,
        loc: {
          type: [Number],
          index: '2d'
        }
      }, { autoIndex: false });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page'
      });


      await Person.collection.drop().catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.loc, undefined);

    });

    // the following causes "MongoServerError: ns not found" errors in mongodb 6.0.x
    it.skip('Compound index with 2dsphere field without value is saved', async function() {
      const PersonSchema = new Schema({
        name: String,
        type: String,
        slug: { type: String, index: { unique: true } },
        loc: { type: [Number] },
        tags: { type: [String], index: true }
      }, { autoIndex: false });

      PersonSchema.index({ name: 1, loc: '2dsphere' });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page',
        type: 'musician',
        slug: 'ledzep-1',
        tags: ['guitarist']
      });


      await Person.collection.drop();
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.name, 'Jimmy Page');
      assert.equal(personDoc.loc, undefined);

      await Person.collection.drop();
    });

    // the following causes "MongoServerError: ns not found" errors in mongodb 6.0.x
    it.skip('Compound index on field earlier declared with 2dsphere index is saved', async function() {
      const PersonSchema = new Schema({
        name: String,
        type: String,
        slug: { type: String, index: { unique: true } },
        loc: { type: [Number] },
        tags: { type: [String], index: true }
      }, { autoIndex: false });

      PersonSchema.index({ loc: '2dsphere' });
      PersonSchema.index({ name: 1, loc: -1 });

      const Person = db.model('Person', PersonSchema);
      const p = new Person({
        name: 'Jimmy Page',
        type: 'musician',
        slug: 'ledzep-1',
        tags: ['guitarist']
      });


      await Person.collection.drop();
      await Person.createIndexes();

      await p.save();

      const personDoc = await Person.findById(p._id);

      assert.equal(personDoc.name, 'Jimmy Page');
      assert.equal(personDoc.loc, undefined);

      await Person.collection.drop();
    });
  });

  describe('max bson size error', function() {
    let db;

    afterEach(async() => {
      if (db != null) {
        await db.close();
        db = null;
      }
    });

    it('save max bson size error with buffering (gh-3906)', async function() {
      this.timeout(10000);
      db = start({ noErrorListener: true });
      const Test = db.model('Test', { name: Object });

      const test = new Test({
        name: {
          data: (new Array(16 * 1024 * 1024)).join('x')
        }
      });

      const error = await test.save().then(() => null, err => err);

      assert.ok(error);
      assert.equal(error.name, 'MongoServerError');
    });

    it('reports max bson size error in save (gh-3906)', async function() {
      this.timeout(10000);
      db = await start({ noErrorListener: true });
      const Test = db.model('Test', { name: Object });

      const test = new Test({
        name: {
          data: (new Array(16 * 1024 * 1024)).join('x')
        }
      });

      const error = await test.save().then(() => null, err => err);

      assert.ok(error);
      assert.equal(error.name, 'MongoServerError');
    });
  });

  describe('bug fixes', function() {
    it('doesnt crash (gh-1920)', async function() {
      const parentSchema = new Schema({
        children: [new Schema({
          name: String
        })]
      });

      const Parent = db.model('Parent', parentSchema);

      const parent = new Parent();
      parent.children.push({ name: 'child name' });
      await parent.save();
      parent.children.push({ name: 'another child' });
      await Parent.findByIdAndUpdate(parent._id, { $set: { children: parent.children } });
    });

    it('doesnt reset "modified" status for fields', async function() {
      const UniqueSchema = new Schema({
        changer: String,
        unique: {
          type: Number,
          unique: true
        }
      });

      const Unique = db.model('Test', UniqueSchema);

      const u1 = new Unique({
        changer: 'a',
        unique: 5
      });

      const u2 = new Unique({
        changer: 'a',
        unique: 6
      });
      await Unique.init();


      await u1.save();

      assert.ok(!u1.isModified('changer'));
      await u2.save();

      assert.ok(!u2.isModified('changer'));
      u2.changer = 'b';
      u2.unique = 5;
      assert.ok(u2.isModified('changer'));
      const err = await u2.save().then(() => null, err => err);

      assert.ok(err);
      assert.ok(u2.isModified('changer'));
      await Unique.collection.drop();
    });

    it('deleteOne() with options (gh-7857)', async function() {
      const schema = new Schema({
        name: String
      });
      const Character = db.model('Test', schema);

      const arr = [
        { name: 'Tyrion Lannister' },
        { name: 'Cersei Lannister' },
        { name: 'Jon Snow' },
        { name: 'Daenerys Targaryen' }
      ];
      await Character.insertMany(arr);
      await Character.deleteOne({ name: 'Jon Snow' }, { w: 1 });
      const docs = await Character.find();
      assert.equal(docs.length, 3);
    });

    it('deleteMany() with options (gh-6805)', async function() {
      const schema = new Schema({
        name: String
      });
      const Character = db.model('Test', schema);

      const arr = [
        { name: 'Tyrion Lannister' },
        { name: 'Cersei Lannister' },
        { name: 'Jon Snow' },
        { name: 'Daenerys Targaryen' }
      ];
      await Character.insertMany(arr);
      await Character.deleteMany({ name: /Lannister/ }, { w: 1 });

      const docs = await Character.find();
      assert.equal(docs.length, 2);
    });

    it('run default function with correct this scope in DocumentArray (gh-6840)', function() {
      const schema = new Schema({
        title: String,
        actors: {
          type: [{ name: String, character: String }],
          default: function() {
            // `this` should be root document and has initial data
            if (this.title === 'Passengers') {
              return [
                { name: 'Jennifer Lawrence', character: 'Aurora Lane' },
                { name: 'Chris Pratt', character: 'Jim Preston' }
              ];
            }
            return [];
          }
        }
      });

      const Movie = db.model('Movie', schema);
      const movie = new Movie({ title: 'Passengers' });
      assert.equal(movie.actors.length, 2);
    });

    describe('3.6 features', function() {
      it('arrayFilter (gh-5965)', async function() {

        const MyModel = db.model('Test', new Schema({
          _id: Number,
          grades: [Number]
        }));

        await MyModel.create([
          { _id: 1, grades: [95, 92, 90] },
          { _id: 2, grades: [98, 100, 102] },
          { _id: 3, grades: [95, 110, 100] }
        ]);

        await MyModel.updateMany({}, { $set: { 'grades.$[element]': 100 } }, {
          arrayFilters: [{ element: { $gte: 100 } }]
        });

        const docs = await MyModel.find().sort({ _id: 1 });
        assert.deepEqual(docs[0].toObject().grades, [95, 92, 90]);
        assert.deepEqual(docs[1].toObject().grades, [98, 100, 100]);
        assert.deepEqual(docs[2].toObject().grades, [95, 100, 100]);

      });

      it('arrayFilter casting (gh-5965) (gh-7079)', async function() {

        const MyModel = db.model('Test', new Schema({
          _id: Number,
          grades: [Number]
        }));

        await MyModel.create([
          { _id: 1, grades: [95, 92, 90] },
          { _id: 2, grades: [98, 100, 102] },
          { _id: 3, grades: [95, 110, 100] }
        ]);

        await MyModel.updateMany({}, { $set: { 'grades.$[element]': 100 } }, {
          arrayFilters: [{
            element: { $gte: '100', $lte: { valueOf: () => 109 } }
          }]
        });

        const docs = await MyModel.find().sort({ _id: 1 });
        assert.deepEqual(docs[0].toObject().grades, [95, 92, 90]);
        assert.deepEqual(docs[1].toObject().grades, [98, 100, 100]);
        assert.deepEqual(docs[2].toObject().grades, [95, 110, 100]);

      });

      it('avoids unused array filter error (gh-9468)', async function() {

        const MyModel = db.model('Test', new Schema({
          _id: Number,
          grades: [Number]
        }));

        await MyModel.create([
          { _id: 1, grades: [95, 92, 90] },
          { _id: 2, grades: [98, 100, 102] },
          { _id: 3, grades: [95, 110, 100] }
        ]);

        await MyModel.updateMany({}, { $set: { 'grades.0': 100 } }, {
          arrayFilters: [{
            element: { $gte: 95 }
          }]
        });

        const docs = await MyModel.find().sort({ _id: 1 });
        assert.deepEqual(docs[0].toObject().grades, [100, 92, 90]);
        assert.deepEqual(docs[1].toObject().grades, [100, 100, 102]);
        assert.deepEqual(docs[2].toObject().grades, [100, 110, 100]);

      });

      describe('watch()', function() {
        this.timeout(10000);
        let changeStream;
        let listener;

        before(function() {
          if (!process.env.REPLICA_SET && !process.env.START_REPLICA_SET) {
            this.skip();
          }
        });

        afterEach(() => {
          if (listener == null) {
            return;
          }
          changeStream.removeListener('change', listener);
          listener = null;
          // Change stream may still emit "MongoAPIError: ChangeStream is closed" because change stream
          // may still poll after close.
          changeStream.on('error', () => {});
          changeStream.close();
          changeStream = null;
        });

        it('watch() (gh-5964)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const changed = new Promise(resolve => {
            changeStream = MyModel.watch();
            listener = data => resolve(data);
            changeStream.once('change', listener);
          });

          const doc = await MyModel.create({ name: 'Ned Stark' });

          const changeData = await changed;
          assert.equal(changeData.operationType, 'insert');
          assert.equal(changeData.fullDocument._id.toHexString(),
            doc._id.toHexString());
        });

        it('bubbles up resumeTokenChanged events (gh-13607)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const resumeTokenChangedEvent = new Promise(resolve => {
            changeStream = MyModel.watch();
            listener = data => resolve(data);
            changeStream.once('resumeTokenChanged', listener);
          });

          await MyModel.create({ name: 'test' });
          const { _data } = await resumeTokenChangedEvent;
          assert.ok(_data);
        });

        it('using next() and hasNext() (gh-11527)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const changeStream = await MyModel.watch();

          const p = Promise.all([changeStream.next(), changeStream.hasNext()]);
          const doc = await MyModel.create({ name: 'Ned Stark' });

          const [changeData] = await p;
          assert.equal(changeData.operationType, 'insert');
          assert.equal(changeData.fullDocument._id.toHexString(),
            doc._id.toHexString());
        });

        it('using next() and hasNext() before connecting (gh-16034)', async function() {
          const disconnected = start({
            noErrorListener: true
          });
          const MyModel = disconnected.model('Test16034', new Schema({ name: String }));

          const changeStream = MyModel.watch();
          const changes = Promise.all([changeStream.next(), changeStream.hasNext()]);

          await disconnected.asPromise();
          const doc = await MyModel.create({ name: 'Ned Stark' });

          const [changeData] = await changes;
          assert.equal(changeData.operationType, 'insert');
          assert.equal(changeData.fullDocument._id.toHexString(),
            doc._id.toHexString());

          await changeStream.close();
          await disconnected.close();
        });

        it('fullDocument (gh-11936)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const doc = await MyModel.create({ name: 'Ned Stark' });
          const changeStream = await MyModel.watch([], {
            fullDocument: 'updateLookup',
            hydrate: true
          });
          await changeStream.$driverChangeStreamPromise;

          const p = new Promise((resolve) => {
            changeStream.once('change', change => {
              resolve(change);
            });
          });
          // Need to wait for resume token to be set after the event listener,
          // otherwise change stream might not pick up the update.
          await once(changeStream.driverChangeStream, 'resumeTokenChanged');
          await MyModel.updateOne({ _id: doc._id }, { name: 'Tony Stark' });

          const changeData = await p;
          assert.equal(changeData.operationType, 'update');
          assert.equal(changeData.fullDocument._id.toHexString(),
            doc._id.toHexString());
          assert.ok(changeData.fullDocument.$__);
          assert.equal(changeData.fullDocument.get('name'), 'Tony Stark');

          await changeStream.close();
        });

        it('fullDocument with immediate watcher and hydrate (gh-14049)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const doc = await MyModel.create({ name: 'Ned Stark' });

          let changeStream = null;
          const p = new Promise((resolve) => {
            changeStream = MyModel.watch([], {
              fullDocument: 'updateLookup',
              hydrate: true
            });

            changeStream.on('change', change => {
              resolve(change);
            });
          });

          // Need to wait for cursor to be initialized and for resume token to
          // be set, otherwise change stream might not pick up the update.
          await changeStream.$driverChangeStreamPromise;
          await once(changeStream.driverChangeStream, 'resumeTokenChanged');
          await MyModel.updateOne({ _id: doc._id }, { name: 'Tony Stark' });

          const changeData = await p;
          assert.equal(changeData.operationType, 'update');
          assert.equal(changeData.fullDocument._id.toHexString(),
            doc._id.toHexString());
          assert.ok(changeData.fullDocument.$__);
          assert.equal(changeData.fullDocument.get('name'), 'Tony Stark');

          await changeStream.close();
        });

        it('respects discriminators (gh-11007)', async function() {
          const BaseModel = db.model('Test', new Schema({ name: String }));
          const ChildModel = BaseModel.discriminator('Test1', new Schema({ email: String }));

          const changed = new Promise(resolve => {
            changeStream = ChildModel.watch();
            listener = data => resolve(data);
            changeStream.once('change', listener);
          });

          await BaseModel.create({ name: 'Base' });
          await ChildModel.create({ name: 'Child', email: 'test' });

          const changeData = await changed;
          // Should get change data from 2nd insert, skipping first insert
          assert.equal(changeData.operationType, 'insert');
          assert.equal(changeData.fullDocument.name, 'Child');
        });

        it('watch() before connecting (gh-5964)', async function() {
          const db = start();

          const MyModel = db.model('Test5964', new Schema({ name: String }));

          // Synchronous, before connection happens
          const changeStream = MyModel.watch();
          const changed = new Promise(resolve => {
            changeStream.once('change', data => resolve(data));
          });

          await db;
          await MyModel.create({ name: 'Ned Stark' });

          const changeData = await changed;
          assert.equal(changeData.operationType, 'insert');
          assert.equal(changeData.fullDocument.name, 'Ned Stark');

          // Change stream may still emit "MongoAPIError: ChangeStream is closed" because change stream
          // may still poll after close.
          changeStream.on('error', () => {});
          await changeStream.close();
          await db.close();
        });

        it('watch() close() prevents buffered watch op from running (gh-7022)', async function() {
          const db = start();
          const MyModel = db.model('Test', new Schema({}));
          const changeStream = MyModel.watch();
          const ready = new Promise(resolve => {
            changeStream.once('data', () => {
              resolve(true);
            });
            setTimeout(resolve, 500, false);
          });

          // Change stream may still emit "MongoAPIError: ChangeStream is closed" because change stream
          // may still poll after close.
          changeStream.on('error', () => {});

          const close = changeStream.close();
          await db.asPromise();
          const readyCalled = await ready;
          assert.strictEqual(readyCalled, false);

          await close;
          await db.close();
        });

        it('watch() close() closes the stream (gh-7022)', async function() {
          const db = await start();
          const MyModel = db.model('Test', new Schema({ name: String }));

          await MyModel.init();

          const changeStream = MyModel.watch();
          const closed = new Promise(resolve => {
            changeStream.once('close', () => resolve(true));
          });

          await MyModel.create({ name: 'Hodor' });

          // Change stream may still emit "MongoAPIError: ChangeStream is closed" because change stream
          // may still poll after close.
          changeStream.on('error', () => {});

          changeStream.close();
          const closedData = await closed;
          assert.strictEqual(closedData, true);

          await db.close();
        });

        it('bubbles up resumeTokenChanged events (gh-14349)', async function() {
          const MyModel = db.model('Test', new Schema({ name: String }));

          const resumeTokenChangedEvent = new Promise(resolve => {
            changeStream = MyModel.watch();
            listener = data => resolve(data);
            changeStream.once('resumeTokenChanged', listener);
          });

          await MyModel.create({ name: 'test' });
          const { _data } = await resumeTokenChangedEvent;
          assert.ok(_data);
        });
      });

      describe('sessions (gh-6362)', function() {
        let MyModel;

        beforeEach(async function() {
          const nestedSchema = new Schema({ foo: String });
          db.deleteModel(/Test/);
          MyModel = db.model('Test', new Schema({
            name: String,
            nested: nestedSchema,
            arr: [nestedSchema]
          }));

          const version = await start.mongodVersion();

          const mongo36 = version[0] > 3 || (version[0] === 3 && version[1] >= 6);
          if (!mongo36) {
            this.skip();
          }
        });

        it('startSession()', async function() {

          const session = await MyModel.startSession({ causalConsistency: true });

          assert.equal(session.supports.causalConsistency, true);

          session.endSession();

        });

        it('startSession() before connecting', async function() {
          const db = start();

          const MyModel = db.model('Test', new Schema({ name: String }));

          // Don't wait for promise
          const sessionPromise = MyModel.startSession({ causalConsistency: true });

          await db.asPromise();

          const session = await sessionPromise;

          assert.equal(session.supports.causalConsistency, true);

          session.endSession();

          await db.close();
        });

        it('sets session when pulling a document from db', async function() {
          let doc = await MyModel.create({ name: 'test', nested: { foo: 'bar' } });

          const session = await MyModel.startSession();

          let lastUse = session.serverSession.lastUse;

          await delay(10);

          doc = await MyModel.findOne({ _id: doc._id }, null, { session });
          assert.strictEqual(doc.$__.session, session);
          assert.strictEqual(doc.$session(), session);
          assert.strictEqual(doc.nested.$session(), session);

          assert.ok(session.serverSession.lastUse > lastUse);
          lastUse = session.serverSession.lastUse;

          await delay(10);

          doc = await MyModel.findOneAndUpdate({}, { name: 'test2' },
            { session: session });
          assert.strictEqual(doc.$__.session, session);
          assert.strictEqual(doc.$session(), session);
          assert.strictEqual(doc.nested.$session(), session);

          assert.ok(session.serverSession.lastUse > lastUse);
          lastUse = session.serverSession.lastUse;

          await delay(10);

          doc.name = 'test3';

          await doc.save();

          assert.ok(session.serverSession.lastUse > lastUse);

          session.endSession();
        });

        it('sets session on child doc when creating new doc (gh-7104)', async function() {
          let doc = await MyModel.create({ name: 'test', arr: [{ foo: 'bar' }] });

          const session = await MyModel.startSession();

          const lastUse = session.serverSession.lastUse;

          await delay(10);

          doc = await MyModel.findOne({ _id: doc._id }, null, { session });
          assert.strictEqual(doc.$__.session, session);
          assert.strictEqual(doc.$session(), session);
          assert.strictEqual(doc.arr[0].$session(), session);

          assert.ok(session.serverSession.lastUse > lastUse);

          doc.arr.push({ foo: 'baz' });

          assert.strictEqual(doc.arr[0].$session(), session);
          assert.strictEqual(doc.arr[1].$session(), session);

          doc.nested = { foo: 'foo' };
          assert.strictEqual(doc.nested.$session(), session);

          await doc.save();

          assert.strictEqual(doc.arr[0].$session(), session);
          assert.strictEqual(doc.arr[1].$session(), session);

          doc.$session(null);

          assert.equal(doc.arr[0].$session(), null);
          assert.equal(doc.arr[1].$session(), null);

        });

        it('sets session when pulling multiple docs from db', async function() {
          const doc = await MyModel.create({ name: 'test' });

          const session = await MyModel.startSession();

          let lastUse = session.serverSession.lastUse;

          await delay(10);

          const docs = await MyModel.find({ _id: doc._id }, null,
            { session: session });
          assert.equal(docs.length, 1);
          assert.strictEqual(docs[0].$__.session, session);
          assert.strictEqual(docs[0].$session(), session);

          assert.ok(session.serverSession.lastUse > lastUse);
          lastUse = session.serverSession.lastUse;

          await delay(10);

          docs[0].name = 'test3';

          await docs[0].save();

          assert.ok(session.serverSession.lastUse > lastUse);

          session.endSession();

        });

        it('supports overwriting `session` in save()', async function() {
          let doc = await MyModel.create({ name: 'test' });

          const session = await MyModel.startSession();

          let lastUse = session.serverSession.lastUse;

          await delay(10);

          doc = await MyModel.findOne({ _id: doc._id }, null, { session });

          assert.ok(session.serverSession.lastUse > lastUse);
          lastUse = session.serverSession.lastUse;

          await delay(10);

          doc.name = 'test3';

          await doc.save({ session: null });

          assert.ok(session.serverSession.lastUse <= lastUse);

          session.endSession();
        });
      });
    });

    it('method with same name as prop should throw (gh-4475)', function() {
      const testSchema = new mongoose.Schema({
        isPaid: Boolean
      });
      testSchema.methods.isPaid = function() {
        return false;
      };

      let threw = false;
      try {
        db.model('Test', testSchema);
      } catch (error) {
        threw = true;
        assert.equal(error.message, 'You have a method and a property in ' +
          'your schema both named "isPaid"');
      }
      assert.ok(threw);

    });

    it('create() reuses existing doc if one passed in (gh-4449)', async function() {
      const testSchema = new mongoose.Schema({
        name: String
      });
      const Test = db.model('Test', testSchema);

      const t = new Test();
      const t2 = await Test.create(t);
      assert.ok(t === t2);
    });

    it('disabling id getter with .set() (gh-5548)', function() {
      const ChildSchema = new mongoose.Schema({
        name: String,
        _id: false
      });

      ChildSchema.set('id', false);

      const ParentSchema = new mongoose.Schema({
        child: {
          type: ChildSchema,
          default: {}
        }
      }, { id: false });

      const Parent = db.model('Parent', ParentSchema);

      const doc = new Parent({ child: { name: 'test' } });
      assert.ok(!doc.id);
      assert.ok(!doc.child.id);

      const obj = doc.toObject({ virtuals: true });
      assert.ok(!('id' in obj));
      assert.ok(!('id' in obj.child));


    });

    it('creates new array when initializing from existing doc (gh-4449)', async function() {
      const TodoSchema = new mongoose.Schema({
        title: String
      }, { _id: false });

      const UserSchema = new mongoose.Schema({
        name: String,
        todos: [TodoSchema]
      });
      const User = db.model('User', UserSchema);

      let val = new User({ name: 'Val' });
      await User.create(val);
      val.todos.push({ title: 'Groceries' });
      await val.save();
      val = await User.findById(val);
      assert.deepEqual(val.toObject().todos, [{ title: 'Groceries' }]);
      const u2 = new User();
      val.todos = u2.todos;
      val.todos.push({ title: 'Cook' });
      await val.save();
      val = await User.findById(val);
      assert.equal(val.todos.length, 1);
      assert.equal(val.todos[0].title, 'Cook');
    });

    describe('bulkWrite casting', function() {
      it('basic casting (gh-3998)', async function() {
        const schema = new Schema({
          str: String,
          num: Number
        });

        const M = db.model('Test', schema);

        const ops = [
          {
            insertOne: {
              document: { str: 1, num: '1' }
            }
          },
          {
            updateOne: {
              filter: { str: 1 },
              update: {
                $set: { num: '2' }
              }
            }
          }
        ];
        await M.bulkWrite(ops);
        const doc = await M.findOne({});
        assert.strictEqual(doc.str, '1');
        assert.strictEqual(doc.num, 2);
      });

      it('setDefaultsOnInsert (gh-5708)', async function() {
        const schema = new Schema({
          str: { type: String, default: 'test' },
          num: Number
        });

        const M = db.model('Test', schema);

        const ops = [
          {
            updateOne: {
              filter: { num: 0 },
              update: {
                $inc: { num: 1 }
              },
              upsert: true
            }
          }
        ];
        await M.bulkWrite(ops);
        const doc = await M.findOne({}).lean().exec();
        assert.strictEqual(doc.str, 'test');
        assert.strictEqual(doc.num, 1);

      });

      it('timestamps (gh-5708)', async function() {
        const schema = new Schema({
          str: { type: String, default: 'test' },
          num: Number
        }, { timestamps: true });

        const M = db.model('Test', schema);

        const ops = [
          {
            insertOne: {
              document: {
                num: 42
              }
            }
          },
          {
            updateOne: {
              filter: { num: 0 },
              update: {
                $inc: { num: 1 }
              },
              upsert: true
            }
          }
        ];

        const now = Date.now();


        await M.bulkWrite(ops);

        let doc = await M.findOne({ num: 42 });
        assert.ok(doc.createdAt);
        assert.ok(doc.createdAt.valueOf() >= now.valueOf());
        assert.ok(doc.updatedAt);
        assert.ok(doc.updatedAt.valueOf() >= now.valueOf());

        doc = await M.findOne({ num: 1 });
        assert.ok(doc.createdAt);
        assert.ok(doc.createdAt.valueOf() >= now.valueOf());
        assert.ok(doc.updatedAt);
        assert.ok(doc.updatedAt.valueOf() >= now.valueOf());
      });

      it('throwOnValidationError (gh-14572)', async function() {
        const schema = new Schema({
          num: Number
        });

        const M = db.model('Test', schema);

        const ops = [
          {
            insertOne: {
              document: {
                num: 'not a number'
              }
            }
          }
        ];

        const err = await M.bulkWrite(
          ops,
          { ordered: false, throwOnValidationError: true }
        ).then(() => null, err => err);
        assert.ok(err);
        assert.equal(err.name, 'MongooseBulkWriteError', err.stack);
        assert.equal(err.validationErrors[0].errors['num'].name, 'CastError');
      });

      it('handles array filters (gh-14978)', async function() {
        const embedDiscriminatorSchema = new mongoose.Schema({
          field1: String
        });

        const embedSchema = new mongoose.Schema({
          field: String,
          key: String
        }, { discriminatorKey: 'key' });
        embedSchema.discriminator('Type1', embedDiscriminatorSchema);

        const testSchema = new mongoose.Schema({
          testArray: [embedSchema]
        });
        const TestModel = db.model('Test', testSchema);

        const test = new TestModel({
          testArray: [{
            key: 'Type1',
            field: 'field',
            field1: 'field1'
          }]
        });
        const r1 = await test.save();
        assert.equal(r1.testArray[0].field1, 'field1');

        const field1update = 'field1 update';
        await TestModel.bulkWrite([{
          updateOne: {
            filter: { _id: r1._id },
            update: {
              $set: {
                'testArray.$[element].field1': field1update,
                'testArray.$[element].nonexistentProp': field1update
              }
            },
            arrayFilters: [
              {
                'element._id': r1.testArray[0]._id,
                'element.key': 'Type1'
              }
            ]
          }
        }]);
        const r2 = await TestModel.findById(r1._id).lean();
        assert.equal(r2.testArray[0].field1, field1update);
        assert.strictEqual(r2.testArray[0].nonexistentProp, undefined);
      });

      it('casts array filters in updateOne and updateMany', async function() {
        const Test = db.model('Test', new mongoose.Schema({
          items: [{ qty: Number, at: Date }]
        }));
        const doc = await Test.create({
          items: [{ qty: 1, at: new Date('2020-06-01') }, { qty: 2, at: new Date('2021-06-01') }]
        });

        const res = await Test.bulkWrite([
          {
            updateOne: {
              filter: { _id: doc._id },
              update: { $set: { 'items.$[item].qty': 10 } },
              arrayFilters: [{ 'item._id': doc.items[0]._id.toHexString() }]
            }
          },
          {
            updateMany: {
              filter: { _id: doc._id },
              update: { $inc: { 'items.$[item].qty': 5 } },
              arrayFilters: [{ 'item.qty': '2', 'item.at': { $gte: '2021-01-01' } }]
            }
          }
        ]);

        assert.equal(res.modifiedCount, 2);
        const fromDb = await Test.findById(doc._id).lean();
        assert.deepStrictEqual(fromDb.items.map(item => item.qty), [10, 7]);
      });

      it('handles overwriteDiscriminatorKey (gh-15218) (gh-15040)', async function() {
        const dSchema1 = new mongoose.Schema({
          field1: String
        });
        const dSchema2 = new mongoose.Schema({
          field2: String
        });
        const baseSchema = new mongoose.Schema({
          field: String,
          key: String
        }, { discriminatorKey: 'key' });
        const type1Key = 'Type1';
        const type2Key = 'Type2';

        baseSchema.discriminator(type1Key, dSchema1);
        baseSchema.discriminator(type2Key, dSchema2);

        const TestModel = db.model('Test', baseSchema);

        const test = new TestModel({
          field: 'base field',
          key: type1Key,
          field1: 'field1'
        });
        const r1 = await test.save();
        assert.equal(r1.field1, 'field1');
        assert.equal(r1.key, type1Key);

        let field2 = 'field2';
        await TestModel.bulkWrite([{
          updateOne: {
            filter: { _id: r1._id },
            update: {
              key: type2Key,
              field2
            },
            overwriteDiscriminatorKey: true
          }
        }]);

        let r2 = await TestModel.findById(r1._id);
        assert.equal(r2.key, type2Key);
        assert.equal(r2.field2, field2);

        field2 = 'field2 updated again';
        await TestModel.updateOne({ _id: r1._id }, { $set: { key: type2Key, field2 } }, { overwriteDiscriminatorKey: true });
        r2 = await TestModel.findById(r1._id);
        assert.equal(r2.key, type2Key);
        assert.equal(r2.field2, field2);
      });

      it('with child timestamps and array filters (gh-7032)', async function() {
        const childSchema = new Schema({ name: String }, { timestamps: true });

        const parentSchema = new Schema({ children: [childSchema] }, {
          timestamps: true
        });

        const Parent = db.model('Parent', parentSchema);


        await Parent.create({ children: [{ name: 'foo' }] });

        const end = Date.now();
        await new Promise(resolve => setTimeout(resolve, 100));

        await Parent.bulkWrite([
          {
            updateOne: {
              filter: {},
              update: { $set: { 'children.$[].name': 'bar' } }
            }
          }
        ]);

        const doc = await Parent.findOne();
        assert.ok(doc.children[0].updatedAt.valueOf() > end);
      });

      it('throws readable error if invalid op', async function() {
        const Test = db.model('Test', Schema({ name: String }));
        await assert.rejects(
          () => Test.bulkWrite([Promise.resolve(42)]),
          'MongooseError: Invalid op passed to `bulkWrite()`: Promise { 42 }'
        );
      });

      it('with timestamps and replaceOne (gh-5708)', async function() {
        const schema = new Schema({ num: Number }, { timestamps: true });

        const M = db.model('Test', schema);

        await M.create({ num: 42 });

        await new Promise((resolve) => setTimeout(resolve, 10));
        const now = Date.now();

        await M.bulkWrite([{
          replaceOne: {
            filter: { num: 42 },
            replacement: { num: 100 }
          }
        }]);

        const doc = await M.findOne({ num: 100 });
        assert.ok(doc.createdAt);
        assert.ok(doc.createdAt.valueOf() >= now.valueOf());
        assert.ok(doc.updatedAt);
        assert.ok(doc.updatedAt.valueOf() >= now.valueOf());
      });

      it('with timestamps from merged schema (gh-13409)', async function() {
        const schema = new Schema({ num: Number });
        schema.add(new Schema({}, { timestamps: true }));

        const M = db.model('Test', schema);

        await M.create({ num: 42 });

        await new Promise((resolve) => setTimeout(resolve, 10));
        const now = Date.now();

        await M.bulkWrite([{
          updateOne: {
            filter: { num: 42 },
            update: { num: 100 }
          }
        }]);

        const doc = await M.findOne({ num: 100 });
        assert.ok(doc.updatedAt);
        assert.ok(doc.updatedAt.valueOf() >= now.valueOf());
      });

      it('with child timestamps (gh-7032)', async function() {
        const nested = new Schema({ name: String }, { timestamps: true });
        const schema = new Schema({ nested: [nested] }, { timestamps: true });

        const M = db.model('Test', schema);


        await M.create({ nested: [] });

        await new Promise((resolve) => setTimeout(resolve, 10));
        const now = Date.now();

        await M.bulkWrite([{
          updateOne: {
            filter: {},
            update: { $push: { nested: { name: 'test' } } }
          }
        }]);

        const doc = await M.findOne({});
        assert.ok(doc.nested[0].createdAt);
        assert.ok(doc.nested[0].createdAt.valueOf() >= now.valueOf());
        assert.ok(doc.nested[0].updatedAt);
        assert.ok(doc.nested[0].updatedAt.valueOf() >= now.valueOf());

      });

      it('sets version key (gh-13944)', async function() {
        const userSchema = new Schema({
          firstName: { type: String, required: true },
          lastName: { type: String }
        });
        const User = db.model('User', userSchema);

        await User.bulkWrite([
          {
            updateOne: {
              filter: { lastName: 'Gibbons' },
              update: { firstName: 'Peter' },
              upsert: true
            }
          },
          {
            insertOne: {
              document: {
                firstName: 'Michael',
                lastName: 'Bolton'
              }
            }
          },
          {
            replaceOne: {
              filter: { lastName: 'Lumbergh' },
              replacement: { firstName: 'Bill', lastName: 'Lumbergh' },
              upsert: true
            }
          }
        ], { ordered: false });

        const users = await User.find();
        assert.deepStrictEqual(
          users.map(user => user.firstName).sort(),
          ['Bill', 'Michael', 'Peter']
        );
        assert.deepStrictEqual(
          users.map(user => user.__v),
          [0, 0, 0]
        );
      });

      it('with single nested and setOnInsert (gh-7534)', function() {
        const nested = new Schema({ name: String });
        const schema = new Schema({ nested: nested });

        const Model = db.model('Test', schema);

        return Model.
          bulkWrite([{
            updateOne: {
              filter: {},
              update: {
                $setOnInsert: {
                  nested: {
                    name: 'foo'
                  }
                }
              },
              upsert: true
            }
          }]).
          then(() => Model.findOne()).
          then(doc => assert.equal(doc.nested.name, 'foo'));
      });

      it('throws an error if no update object is provided (gh-8331)', async function() {
        const userSchema = new Schema({ name: { type: String, required: true } });
        const User = db.model('User', userSchema);


        const createdUser = await User.create({ name: 'Hafez' });

        const err = await User.bulkWrite([{
          updateOne: {
            filter: { _id: createdUser._id }
          }
        }])
          .then(() => null)
          .catch(err => err);


        assert.ok(err);
        assert.equal(err.message, 'Must provide an update object.');

        const userAfterUpdate = await User.findOne({ _id: createdUser._id });

        assert.equal(userAfterUpdate.name, 'Hafez', 'Document data is not wiped if no update object is provided.');

      });

      it('casts according to child discriminator if `discriminatorKey` is present (gh-8982)', async function() {

        const Person = db.model('Person', { name: String });
        Person.discriminator('Worker', new Schema({ age: Number }));


        await Person.create([
          { __t: 'Worker', name: 'Hafez1', age: '5' },
          { __t: 'Worker', name: 'Hafez2', age: '10' },
          { __t: 'Worker', name: 'Hafez3', age: '15' },
          { __t: 'Worker', name: 'Hafez4', age: '20' },
          { __t: 'Worker', name: 'Hafez5', age: '25' }
        ]);

        await Person.bulkWrite([
          { updateOne: { filter: { __t: 'Worker', age: '5' }, update: { age: '6' } } },
          { updateMany: { filter: { __t: 'Worker', age: '10' }, update: { age: '11' } } },
          { replaceOne: { filter: { __t: 'Worker', age: '15' }, replacement: { name: 'Hafez3', age: '16' } } },
          { deleteOne: { filter: { __t: 'Worker', age: '20' } } },
          { deleteMany: { filter: { __t: 'Worker', age: '25' } } },
          { insertOne: { document: { __t: 'Worker', name: 'Hafez6', age: '30' } } }
        ]);

        const people = await Person.find().sort('name');

        assert.equal(people.length, 4);
        assert.equal(people[0].age, 6);
        assert.equal(people[1].age, 11);
        assert.equal(people[2].age, 16);
        assert.equal(people[3].age, 30);

      });

      it('insertOne and replaceOne should not throw an error when set `timestamps: false` in schmea (gh-10048)', async function() {
        const schema = new Schema({ name: String }, { timestamps: false });
        const Model = db.model('Test', schema);


        await Model.create({ name: 'test' });

        await Model.bulkWrite([
          {
            insertOne: {
              document: { name: 'insertOne-test' }
            }
          },
          {
            replaceOne: {
              filter: { name: 'test' },
              replacement: { name: 'replaceOne-test' }
            }
          }
        ]);

        for (const name of ['insertOne-test', 'replaceOne-test']) {
          const doc = await Model.findOne({ name });
          assert.strictEqual(doc.createdAt, undefined);
          assert.strictEqual(doc.updatedAt, undefined);
        }

      });

      it('casts objects with null prototype (gh-10512)', function() {
        const schema = Schema({
          _id: String,
          someArray: [{ message: String }]
        });
        const Test = db.model('Test', schema);

        return Test.bulkWrite([{
          updateOne: {
            filter: {},
            update: { $set: { 'someArray.1': { __proto__: null, message: 'test' } } }
          }
        }]);
      });

      it('sends valid ops if ordered = false (gh-13176)', async function() {
        const testSchema = new mongoose.Schema({
          num: Number
        });
        const Test = db.model('Test', testSchema);

        const res = await Test.bulkWrite([
          {
            updateOne: {
              filter: {},
              update: { $set: { num: 'not a number' } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: {},
              update: { $set: { num: 42 } }
            }
          }
        ], { ordered: false });
        assert.ok(res.mongoose);
        assert.equal(res.mongoose.validationErrors.length, 1);
        assert.strictEqual(res.result.nUpserted, 0);
      });

      it('decorates write error with validation errors if unordered fails (gh-13176)', async function() {
        const testSchema = new mongoose.Schema({
          num: Number
        });
        const Test = db.model('Test', testSchema);

        await Test.deleteMany({});
        const { _id } = await Test.create({ num: 42 });

        const err = await Test.bulkWrite([
          {
            updateOne: {
              filter: {},
              update: { $set: { num: 'not a number' } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: {},
              update: { $push: { num: 42 } }
            }
          },
          {
            updateOne: {
              filter: {},
              update: { $inc: { num: 57 } }
            }
          }
        ], { ordered: false }).then(() => null, err => err);
        assert.ok(err);
        assert.equal(err.mongoose.validationErrors.length, 1);

        const { num } = await Test.findById(_id);
        assert.equal(num, 99);
      });

      it('bulkWrite should throw an error if there were operations that failed validation, ' +
        'but all operations that passed validation succeeded (gh-13256)', async function() {
        const userSchema = new Schema({ age: { type: Number } });
        const User = db.model('User', userSchema);

        const createdUser = await User.create({ name: 'Test' });

        const err = await User.bulkWrite([
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 'NaN' } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 13 } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 12 } },
              upsert: true
            }
          }
        ], { ordered: false, throwOnValidationError: true })
          .then(() => null)
          .catch(err => err);

        assert.ok(err);
        assert.equal(err.name, 'MongooseBulkWriteError');
        assert.equal(err.validationErrors[0].path, 'age');
        assert.equal(err.results[0].path, 'age');
      });

      it('casts $elemMatch filter (gh-14678)', async function() {
        const schema = new mongoose.Schema({
          name: String,
          ids: [String]
        });
        const TestModel = db.model('Test', schema);

        const { _id } = await TestModel.create({ ids: ['1'] });
        await TestModel.bulkWrite([
          {
            updateOne: {
              filter: {
                ids: {
                  $elemMatch: {
                    $in: [1]
                  }
                }
              },
              update: {
                $set: {
                  name: 'test'
                },
                $addToSet: {
                  ids: {
                    $each: [1, '2', 3]
                  }
                }
              }
            }
          }
        ]);

        const doc = await TestModel.findById(_id).orFail();
        assert.strictEqual(doc.name, 'test');
        assert.deepStrictEqual(doc.ids, ['1', '2', '3']);
      });

      it('throwOnValidationError (gh-14572) (gh-13256)', async function() {
        const schema = new Schema({
          num: Number
        });

        const M = db.model('Test', schema);

        const ops = [
          {
            insertOne: {
              document: {
                num: 'not a number'
              }
            }
          }
        ];

        const err = await M.bulkWrite(
          ops,
          { ordered: false, throwOnValidationError: true }
        ).then(() => null, err => err);
        assert.ok(err);
        assert.equal(err.name, 'MongooseBulkWriteError');
        assert.equal(err.validationErrors[0].errors['num'].name, 'CastError');
      });

      it('bulkWrite should throw an error if there were operations that failed validation, ' +
        'but all operations that passed validation succeeded (gh-13256)', async function() {
        const userSchema = new Schema({ age: { type: Number } });
        const User = db.model('User', userSchema);

        const createdUser = await User.create({ name: 'Test' });

        const err = await User.bulkWrite([
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 'NaN' } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 13 } },
              upsert: true
            }
          },
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 12 } },
              upsert: true
            }
          }
        ], { ordered: false, throwOnValidationError: true })
          .then(() => null)
          .catch(err => err);

        assert.ok(err);
        assert.equal(err.name, 'MongooseBulkWriteError');
        assert.equal(err.validationErrors[0].path, 'age');
        assert.equal(err.results[0].path, 'age');
      });

      it('bulkWrite should return both write errors and validation errors in error.results (gh-15265)', async function() {
        const userSchema = new Schema({ _id: Number, age: { type: Number } });
        const User = db.model('User', userSchema);

        const createdUser = await User.create({ _id: 1, name: 'Test' });

        const err = await User.bulkWrite([
          {
            updateOne: {
              filter: { _id: createdUser._id },
              update: { $set: { age: 'NaN' } }
            }
          },
          {
            insertOne: {
              document: { _id: 3, age: 14 }
            }
          },
          {
            insertOne: {
              document: { _id: 1, age: 13 }
            }
          },
          {
            insertOne: {
              document: { _id: 1, age: 14 }
            }
          }
        ], { ordered: false, throwOnValidationError: true })
          .then(() => null)
          .catch(err => err);

        assert.ok(err);
        assert.strictEqual(err.mongoose.results.length, 4);
        assert.ok(err.mongoose.results[0] instanceof CastError);
        assert.strictEqual(err.mongoose.results[1], null);
        assert.equal(err.mongoose.results[2].constructor.name, 'WriteError');
        assert.equal(err.mongoose.results[3].constructor.name, 'WriteError');
      });
    });

    it('deleteOne with cast error (gh-5323)', async function() {
      const schema = new mongoose.Schema({
        name: String
      });

      const Model = db.model('Test', schema);
      const arr = [
        { name: 'test-1' },
        { name: 'test-2' }
      ];

      await Model.create(arr);
      await assert.rejects(() => Model.deleteOne([]), /must be an object/);
      const docs = await Model.find({});

      assert.equal(docs.length, 2);
    });

    it('.create() with non-object (gh-2037)', async function() {
      const schema = new mongoose.Schema({ name: String });

      const Model = db.model('Test', schema);

      const error = await Model.create(1).then(() => null, err => err);
      assert.ok(error);
      assert.equal(error.name, 'ObjectParameterError');
    });

    it('bulkWrite casting updateMany, deleteOne, deleteMany (gh-3998)', async function() {
      const schema = new Schema({
        str: String,
        num: Number
      });

      const M = db.model('Test', schema);

      const ops = [
        {
          insertOne: {
            document: { str: 1, num: '1' }
          }
        },
        {
          insertOne: {
            document: { str: '1', num: '1' }
          }
        },
        {
          updateMany: {
            filter: { str: 1 },
            update: {
              $set: { num: '2' }
            }
          }
        },
        {
          deleteMany: {
            filter: { str: 1 }
          }
        }
      ];

      await M.bulkWrite(ops);
      const count = await M.countDocuments({});
      assert.equal(count, 0);
    });

    it('bulkWrite casting replaceOne (gh-3998)', async function() {
      const schema = new Schema({
        str: String,
        num: Number
      });

      const M = db.model('Test', schema);

      const ops = [
        {
          insertOne: {
            document: { str: 1, num: '1' }
          }
        },
        {
          replaceOne: {
            filter: { str: 1 },
            replacement: { str: 2, num: '2' }
          }
        }
      ];
      await M.bulkWrite(ops);
      const doc = await M.findOne({});
      assert.strictEqual(doc.str, '2');
      assert.strictEqual(doc.num, 2);
    });

    it('bulkWrite should return insertedIds in the same order as the arguments (gh-16079)', async function() {
      const schema = new mongoose.Schema({
        number: Number
      });
      const Model = db.model('gh16079_1', schema);
      await Model.deleteMany({});

      const ops = new Array(11).fill().map((_, i) => ({ insertOne: { document: { number: i } } }));

      const result = await Model.bulkWrite(ops, { ordered: false });

      const docs = await Promise.all(
        Object.values(result.insertedIds).map(id => Model.findById(id))
      );

      const resultNumbers = docs.map(doc => doc.number);
      const expectedNumbers = ops.map(op => op.insertOne.document.number);

      assert.deepStrictEqual(resultNumbers, expectedNumbers);
    });

    it('bulkWrite error index should point to the right argument (gh-16079)', async function() {
      const schema = new mongoose.Schema({
        number: { type: Number, unique: true }
      });
      const Model = db.model('gh16079_2', schema);
      await Model.deleteMany({});
      await Model.syncIndexes();

      const ops1 = new Array(11).fill().map((_, i) => ({ insertOne: { document: { number: i } } }));
      await Model.bulkWrite(ops1);

      const ops2 = new Array(21).fill().map((_, i) => ({ insertOne: { document: { number: 20 - i } } }));
      try {
        await Model.bulkWrite(ops2, { ordered: false });
        assert.fail('Should have thrown BulkWriteError');
      } catch (error) {
        assert.ok(error.name === 'MongoBulkWriteError', `Unexpected error name: ${error.name}`);

        const errorNumbers = error.writeErrors.map(({ err }) => ops2[err.index].insertOne.document.number);
        const expectedNumbers = ops2.slice(-11).map(op => op.insertOne.document.number);

        assert.deepStrictEqual(errorNumbers, expectedNumbers);
      }
    });

    it('alias with lean virtual (gh-6069)', async function() {
      const schema = new mongoose.Schema({
        name: {
          type: String,
          alias: 'nameAlias'
        }
      });

      const Model = db.model('Test', schema);


      const doc = await Model.create({ name: 'Val' });

      const res = await Model.findById(doc._id).lean();

      assert.equal(schema.virtual('nameAlias').getters[0].call(res), 'Val');
    });

    it('marks array as modified when initializing non-array from db (gh-2442)', async function() {
      const s1 = new Schema({
        array: mongoose.Schema.Types.Mixed
      }, { minimize: false });

      const s2 = new Schema({
        array: {
          type: [{
            _id: false,
            value: {
              type: Number,
              default: 0
            }
          }],
          default: [{}]
        }
      });

      const M1 = db.model('Test', s1);
      const M2 = db.model('Test1', s2, M1.collection.name);

      let doc = await M1.create({ array: {} });
      assert.ok(doc.array);
      doc = await M2.findOne({ _id: doc._id });
      assert.equal(doc.array[0].value, 0);
      doc.array[0].value = 1;
      await doc.save();
      doc = await M2.findOne({ _id: doc._id });
      assert.ok(!doc.isModified('array'));
      assert.deepEqual(doc.array[0].value, 1);
      assert.equal(JSON.stringify(doc.array), '[{"value":1}]');
    });

    it('Throws when saving same doc in parallel w/ callback (gh-6456)', async function() {
      const schema = new Schema({
        name: String
      });

      const Test = db.model('Test', schema);

      const test = new Test({
        name: 'Billy'
      });

      const promises = [test.save(), test.save()];
      const err = await Promise.all(promises).then(() => null, err => err);
      assert.strictEqual(err.name, 'ParallelSaveError');
      const regex = new RegExp(test.id);
      assert.ok(regex.test(err.message));
      await Promise.allSettled(promises);
    });

    describe('Model.syncIndexes()', () => {
      it('adds indexes to the collection', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          { name: { type: String, index: true } },
          { autoIndex: false }
        );
        const User = db.model('User', userSchema, collectionName);

        // Act
        await User.syncIndexes();

        // Assert
        const indexes = await User.listIndexes();
        assert.deepStrictEqual(indexes.map(index => index.name), ['_id_', 'name_1']);
      });

      it('avoids creating collection if autoCreate: false', async() => {
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          { name: { type: String, index: true } },
          { autoIndex: false, autoCreate: false, collation: { locale: 'en_US', strength: 2 } }
        );
        const User = db.model('User', userSchema, collectionName);

        // Act
        await User.syncIndexes();

        // Assert
        const indexes = await User.listIndexes();
        assert.deepStrictEqual(indexes.map(index => index.name), ['_id_', 'name_1']);

        const collections = await User.db.listCollections();
        const collection = collections.find(c => c.name === collectionName);
        assert.ok(collection);
        // Collation was not applied because autoCreate was false, so Mongoose did not send `createCollection()`
        assert.ok(!collection.options.collation);
      });

      it('drops indexes that are not present in schema', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          {
            name: { type: String, index: true },
            age: Number
          },
          { autoIndex: false }
        );
        const User = db.model('User', userSchema, collectionName);
        await User.collection.createIndex({ age: 1 });

        // Act
        const droppedIndexes = await User.syncIndexes();
        const indexesAfterSync = await User.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedIndexes, ['age_1']);
        assert.deepStrictEqual(indexesAfterSync.map(index => index.name), ['_id_', 'name_1']);
      });

      it('when two different models connect to the same collection, syncIndexes(...) respects the last call', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          {
            name: { type: String, index: true },
            age: Number
          },
          { autoIndex: false }
        );
        const User = db.model('User', userSchema, collectionName);

        const orderSchema = new Schema(
          {
            totalPrice: { type: Number, index: true }
          },
          { autoIndex: false }
        );
        const Order = db.model('Order', orderSchema, collectionName);
        await User.createCollection();

        // Act
        const userIndexesBeforeSync = await User.listIndexes();
        await User.syncIndexes();
        const orderIndexesBeforeSync = await Order.listIndexes();
        const droppedOrderIndexes = await Order.syncIndexes();

        // Assert
        assert.deepStrictEqual(userIndexesBeforeSync.map(index => index.name), ['_id_']);

        assert.deepStrictEqual(orderIndexesBeforeSync.map(index => index.name), ['_id_', 'name_1']);
        assert.deepStrictEqual(droppedOrderIndexes, ['name_1']);
      });

      it('when two models have the same collection name, same field but different options, syncIndexes(...) respects the last call', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          {
            customId: { type: String, index: true },
            age: Number
          },
          { autoIndex: false }
        );
        const User = db.model('User', userSchema, collectionName);

        const orderSchema = new Schema(
          {
            customId: { type: String, unique: true }
          },
          { autoIndex: false }
        );
        const Order = db.model('Order', orderSchema, collectionName);
        await User.createCollection();

        // Act
        await User.syncIndexes();
        const userIndexes = await User.listIndexes();
        await Order.syncIndexes();
        const orderIndexes = await Order.listIndexes();

        // Assert
        const userCustomIdIndex = userIndexes.find(index => index.key.customId === 1);
        assert.strictEqual(userCustomIdIndex.unique, undefined);

        const orderCustomIdIndex = orderIndexes.find(index => index.key.customId === 1);
        assert.strictEqual(orderCustomIdIndex.unique, true);
      });

      it('when syncIndexes(...) is called twice with no changes on the model, the second call should not do anything', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          {
            name: { type: String, index: true },
            age: Number
          },
          { autoIndex: false }
        );
        const User = db.model('User', userSchema, collectionName);

        // Act
        await User.collection.createIndex({ age: 1 });
        const droppedIndexesFromFirstSync = await User.syncIndexes();
        const droppedIndexesFromSecondSync = await User.syncIndexes();

        // Assert
        assert.deepStrictEqual(droppedIndexesFromFirstSync, ['age_1']);
        assert.deepStrictEqual(droppedIndexesFromSecondSync, []);
      });

      it('when called with different key order, it treats different order as different indexes (gh-8135)', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          { name: String, age: Number },
          { autoIndex: false }
        );
        userSchema.index({ name: 1, age: -1 });
        const User = db.model('User', userSchema, collectionName);
        await User.collection.createIndex({ age: -1, name: 1 });

        // Act
        const droppedIndexes = await User.syncIndexes();
        const indexesAfterSync = await User.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedIndexes, ['age_-1_name_1']);

        const compoundIndex = indexesAfterSync.find(index => index.key.name === 1 && index.key.age === -1);
        assert.strictEqual(compoundIndex.name, 'name_1_age_-1');
      });

      it('syncIndexes(...) compound index including `_id` (gh-8559)', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const userSchema = new Schema(
          { name: String, age: Number },
          { autoIndex: false }
        );
        userSchema.index({ name: 1 });
        const User = db.model('User', userSchema, collectionName);
        await User.collection.createIndex({ name: 1, _id: 1 });

        // Act
        const droppedIndexes = await User.syncIndexes();
        const indexesAfterSync = await User.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedIndexes, ['name_1__id_1']);
        assert.deepStrictEqual(
          indexesAfterSync.map(index => index.name),
          ['_id_', 'name_1']
        );
      });

      it('syncIndexes() does not call createIndex for indexes that already exist', async function() {
        const opts = { autoIndex: false };
        const schema = new Schema({ name: String }, opts);
        schema.index({ name: 1 });

        const M = db.model('Test', schema);
        await M.syncIndexes();

        const indexes = await M.listIndexes();
        assert.deepEqual(indexes[1].key, { name: 1 });

        sinon.stub(M.collection, 'createIndex').callsFake(() => Promise.resolve());
        try {
          await M.syncIndexes();
          assert.equal(M.collection.createIndex.getCalls().length, 0);
        } finally {
          sinon.restore();
        }
      });

      it('syncIndexes() supports hideIndexes (gh-14868)', async function() {
        const opts = { autoIndex: false };
        const schema = new Schema({ name: String }, opts);
        schema.index({ name: 1 });

        let M = db.model('Test', schema);
        await M.syncIndexes({});

        let indexes = await M.listIndexes();
        assert.deepEqual(indexes[1].key, { name: 1 });
        assert.ok(!indexes[1].hidden);

        db.deleteModel(/Test/);
        M = db.model('Test', new Schema({ name: String }, opts));
        await M.syncIndexes({ hideIndexes: true });
        indexes = await M.listIndexes();
        assert.deepEqual(indexes[1].key, { name: 1 });
        assert.ok(indexes[1].hidden);

        await M.syncIndexes({});
        indexes = await M.listIndexes();
        assert.equal(indexes.length, 1);
        assert.deepEqual(indexes[0].key, { _id: 1 });
      });

      it('should not drop a text index on .syncIndexes() call (gh-10850)', async function() {
        const collation = { collation: { locale: 'simple' } };
        const someSchema = new Schema({
          title: String,
          author: String
        });
        someSchema.index({ title: 1, author: 'text' }, collation);
        const M = db.model('Some', someSchema);
        await M.init();
        await M.syncIndexes();
        assert(await M.syncIndexes(), []);
      });

      it('adding discriminators should not drop the parent model\'s indexes', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();

        const eventSchema = new Schema({
          actorId: { type: Schema.Types.ObjectId, index: true }
        }, { autoIndex: false });

        const Event = db.model('Event', eventSchema, collectionName);

        Event.discriminator('AEvent', { aField: String });
        Event.discriminator('BEvent', { bField: String });

        // Act
        await db.syncIndexes();

        const indexes = await Event.listIndexes();

        // Assert
        const actorIdIndex = indexes.find(index => index.name === 'actorId_1');
        assert.ok(actorIdIndex);
      });

      it('syncing model with multiple discriminators works', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const eventSchema = new Schema(
          { actorId: { type: Schema.Types.ObjectId } },
          { autoIndex: false }
        );
        eventSchema.index({ actorId: 1 }, { unique: true });

        const Event = db.model('Event', eventSchema, collectionName);

        const clickEventSchema = new Schema(
          {
            clickedAt: Date,
            productCategory: String
          },
          { autoIndex: false }
        );
        clickEventSchema.index(
          { clickedAt: 1 },
          { partialFilterExpression: { productCategory: 'Computers' } }
        );
        const ClickEvent = Event.discriminator('ClickEvent', clickEventSchema);

        const buyEventSchema = new Schema(
          {
            boughtAt: String,
            productPrice: Number
          },
          { autoIndex: false }
        );
        buyEventSchema.index(
          { boughtAt: 1 },
          {
            unique: true,
            partialFilterExpression: { productPrice: { $gt: 100 } }
          }
        );
        const BuyEvent = Event.discriminator('BuyEvent', buyEventSchema);

        // Act
        const droppedByEvent = await Event.syncIndexes();
        const droppedByClickEvent = await ClickEvent.syncIndexes();
        const droppedByBuyEvent = await BuyEvent.syncIndexes();

        const eventIndexes = await Event.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedByEvent, []);
        assert.deepStrictEqual(droppedByClickEvent, []);
        assert.deepStrictEqual(droppedByBuyEvent, []);

        assert.deepStrictEqual(
          eventIndexes.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              unique: true,
              key: { actorId: 1 }
            },
            {
              key: { clickedAt: 1 },
              partialFilterExpression: {
                productCategory: 'Computers',
                __t: 'ClickEvent'
              }
            },
            {
              unique: true,
              key: { boughtAt: 1 },
              partialFilterExpression: {
                productPrice: { $gt: 100 },
                __t: 'BuyEvent'
              }
            }
          ]
        );
      });

      it('syncing one discriminator\'s indexes should not drop the main model\'s indexes', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const eventSchema = new Schema(
          { actorId: { type: Schema.Types.ObjectId } },
          { autoIndex: false }
        );
        eventSchema.index({ actorId: 1 }, { unique: true });

        const Event = db.model('Event', eventSchema, collectionName);

        const clickEventSchema = new Schema(
          {
            clickedAt: Date,
            productCategory: String
          },
          { autoIndex: false }
        );
        clickEventSchema.index(
          { clickedAt: 1 },
          { partialFilterExpression: { productCategory: 'Computers' } }
        );
        const ClickEvent = Event.discriminator('ClickEvent', clickEventSchema);

        const buyEventSchema = new Schema(
          {
            boughtAt: String,
            productPrice: Number
          },
          { autoIndex: false }
        );
        buyEventSchema.index(
          { boughtAt: 1 },
          {
            unique: true,
            partialFilterExpression: { productPrice: { $gt: 100 } }
          }
        );
        Event.discriminator('BuyEvent', buyEventSchema);

        // Act
        const droppedByEvent = await Event.syncIndexes();
        const droppedByClickEvent = await ClickEvent.syncIndexes();

        const eventIndexes = await Event.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedByEvent, []);
        assert.deepStrictEqual(droppedByClickEvent, []);

        assert.deepStrictEqual(
          eventIndexes.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              unique: true,
              key: { actorId: 1 }
            },
            {
              key: { clickedAt: 1 },
              partialFilterExpression: {
                productCategory: 'Computers',
                __t: 'ClickEvent'
              }
            }
          ]
        );
      });

      it('syncing main model does not sync discrimator indexes', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const eventSchema = new Schema(
          { actorId: { type: Schema.Types.ObjectId } },
          { autoIndex: false }
        );
        eventSchema.index({ actorId: 1 }, { unique: true });

        const Event = db.model('Event', eventSchema, collectionName);

        const clickEventSchema = new Schema(
          {
            clickedAt: Date,
            productCategory: String
          },
          { autoIndex: false }
        );
        clickEventSchema.index(
          { clickedAt: 1 },
          { partialFilterExpression: { productCategory: 'Computers' } }
        );
        const ClickEvent = Event.discriminator('ClickEvent', clickEventSchema);

        const buyEventSchema = new Schema(
          {
            boughtAt: String,
            productPrice: Number
          },
          { autoIndex: false }
        );
        buyEventSchema.index(
          { boughtAt: 1 },
          {
            unique: true,
            partialFilterExpression: { productPrice: { $gt: 100 } }
          }
        );
        Event.discriminator('BuyEvent', buyEventSchema);

        // Act
        const droppedByEvent = await Event.syncIndexes();
        const eventIndexesBeforeSyncingClickEvents = await Event.listIndexes();

        const droppedByClickEvent = await ClickEvent.syncIndexes();
        const eventIndexesAfterSyncingClickEvents = await ClickEvent.listIndexes();


        // Assert
        assert.deepStrictEqual(droppedByEvent, []);
        assert.deepStrictEqual(droppedByClickEvent, []);

        assert.deepStrictEqual(
          eventIndexesBeforeSyncingClickEvents.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              unique: true,
              key: { actorId: 1 }
            }
          ]
        );

        assert.deepStrictEqual(
          eventIndexesAfterSyncingClickEvents.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              unique: true,
              key: { actorId: 1 }
            },
            {
              key: { clickedAt: 1 },
              partialFilterExpression: {
                productCategory: 'Computers',
                __t: 'ClickEvent'
              }
            }
          ]
        );

      });
      it('syncing discriminator does not attempt to sync parent model\'s indexes', async() => {
        // Arrange
        const collectionName = generateRandomCollectionName();
        const eventSchema = new Schema(
          { actorId: { type: Schema.Types.ObjectId } },
          { autoIndex: false }
        );
        eventSchema.index({ actorId: 1 }, { unique: true });

        const Event = db.model('Event', eventSchema, collectionName);

        const clickEventSchema = new Schema(
          {
            clickedAt: Date,
            productCategory: String
          },
          { autoIndex: false }
        );
        clickEventSchema.index(
          { clickedAt: 1 },
          { partialFilterExpression: { productCategory: 'Computers' } }
        );
        const ClickEvent = Event.discriminator('ClickEvent', clickEventSchema);

        const buyEventSchema = new Schema(
          {
            boughtAt: String,
            productPrice: Number
          },
          { autoIndex: false }
        );
        buyEventSchema.index(
          { boughtAt: 1 },
          {
            unique: true,
            partialFilterExpression: { productPrice: { $gt: 100 } }
          }
        );
        Event.discriminator('BuyEvent', buyEventSchema);

        // Act
        const droppedByClickEvent = await ClickEvent.syncIndexes();
        const eventIndexesAfterSyncingClickEvents = await ClickEvent.listIndexes();

        const droppedByEvent = await Event.syncIndexes();
        const eventIndexesAfterSyncingEverything = await Event.listIndexes();

        // Assert
        assert.deepStrictEqual(droppedByClickEvent, []);
        assert.deepStrictEqual(droppedByEvent, []);

        assert.deepStrictEqual(
          eventIndexesAfterSyncingClickEvents.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              key: { clickedAt: 1 },
              partialFilterExpression: {
                productCategory: 'Computers',
                __t: 'ClickEvent'
              }
            }
          ]
        );
        assert.deepStrictEqual(
          eventIndexesAfterSyncingEverything.map(index => pick(index, ['key', 'unique', 'partialFilterExpression'])),
          [
            { key: { _id: 1 } },
            {
              key: { clickedAt: 1 },
              partialFilterExpression: {
                productCategory: 'Computers',
                __t: 'ClickEvent'
              }
            },
            {
              unique: true,
              key: { actorId: 1 }
            }
          ]
        );

      });

      it('creates indexes only when they do not exist on the mongodb server (gh-12250)', async() => {
        const userSchema = new Schema({
          name: { type: String }
        }, { autoIndex: false });

        userSchema.index({ name: 1 });

        const User = db.model('User', userSchema);

        await User.init();

        const createIndexSpy = sinon.spy(User.collection, 'createIndex');
        const listIndexesSpy = sinon.spy(User.collection, 'listIndexes');

        await User.syncIndexes();

        assert.equal(createIndexSpy.callCount, 1);
        assert.equal(listIndexesSpy.callCount, 1);

        await User.syncIndexes();

        assert.equal(listIndexesSpy.callCount, 2);
        assert.equal(createIndexSpy.callCount, 1);
      });
    });

    it('using `new db.model()()` (gh-6698)', function() {
      db.model('Test', new Schema({
        name: String
      }));

      assert.throws(function() {
        new db.model('Test')({ name: 'test' });
      }, /should not be run with `new`/);
    });

    it('allows calling save in a post save hook (gh-6611)', async function() {
      let called = 0;
      const noteSchema = new Schema({
        body: String
      });

      noteSchema.post('save', function(note) {
        if (!called) {
          called++;
          note.body = 'a note, part deux.';
          return note.save();
        }
      });


      const Note = db.model('Test', noteSchema);

      await Note.deleteMany({});
      await Note.create({ body: 'a note.' });
      assert.equal(called, 1);
      const doc = await Note.findOne({});
      assert.strictEqual(doc.body, 'a note, part deux.');
    });

    it('createCollection() respects schema collation (gh-6489)', async function() {
      const userSchema = new Schema({
        name: String
      }, { collation: { locale: 'en_US', strength: 1 } });
      const Model = db.model('User', userSchema);


      await Model.collection.drop().catch(() => {});
      await Model.createCollection();
      const collectionName = Model.collection.name;

      await Model.create([{ name: 'alpha' }, { name: 'Zeta' }]);

      // Ensure that the default collation is set. Mongoose will set the
      // collation on the query itself (see gh-4839).
      const res = await db.collection(collectionName).
        find({}).sort({ name: 1 }).toArray();
      assert.deepEqual(res.map(v => v.name), ['alpha', 'Zeta']);
    });

    it('createCollection() respects timeseries (gh-10611)', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        timeseries: {
          timeField: 'timestamp',
          metaField: 'metadata',
          granularity: 'hours'
        },
        autoCreate: false,
        autoIndex: false,
        expireAfterSeconds: 86400
      });

      const Test = db.model('Test', schema, 'Test_gh10611');
      await Test.init();

      await Test.collection.drop();

      let collections = await Test.db.db.listCollections().toArray();
      let coll = collections.find(coll => coll.name === 'Test_gh10611');
      assert.ok(!coll);

      await Test.createCollection();

      collections = await Test.db.db.listCollections().toArray();
      coll = collections.find(coll => coll.name === 'Test_gh10611');
      assert.ok(coll);
      assert.equal(coll.type, 'timeseries');
      assert.equal(coll.options.timeseries.timeField, 'timestamp');

      await Test.collection.drop().catch(() => {});
    });

    it('createCollection() enforces expireAfterSeconds (gh-11229)', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        timeseries: {
          timeField: 'timestamp',
          metaField: 'metadata',
          granularity: 'hours'
        },
        autoCreate: false
      });

      const Test = db.model('TestGH11229Var1', schema);

      await Test.collection.drop().catch(() => {});
      await Test.createCollection({ expireAfterSeconds: 5 });

      const collOptions = await Test.collection.options();
      assert.ok(collOptions);
      assert.equal(collOptions.expireAfterSeconds, 5);
      assert.ok(collOptions.timeseries);
    });

    it('createCollection() enforces expires (gh-11229)', async function() {
      this.timeout(10000);
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        timeseries: {
          timeField: 'timestamp',
          metaField: 'metadata',
          granularity: 'hours'
        },
        autoCreate: false
      });

      const Test = db.model('TestGH11229Var2', schema, 'TestGH11229Var2');

      await Test.collection.drop().catch(() => {});
      await Test.createCollection({ expires: '5 seconds' });

      const collOptions = await Test.collection.options();
      assert.ok(collOptions);
      assert.equal(collOptions.expireAfterSeconds, 5);
      assert.ok(collOptions.timeseries);
    });

    it('createCollection() enforces expireAfterSeconds when set by Schema (gh-11229)', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        timeseries: {
          timeField: 'timestamp',
          metaField: 'metadata',
          granularity: 'hours'
        },
        autoCreate: false,
        expireAfterSeconds: 5
      });

      const Test = db.model('TestGH11229Var3', schema);

      await Test.collection.drop().catch(() => {});
      await Test.createCollection();

      const collOptions = await Test.collection.options();
      assert.ok(collOptions);
      assert.equal(collOptions.expireAfterSeconds, 5);
      assert.ok(collOptions.timeseries);
    });

    it('createCollection() enforces expires when set by Schema (gh-11229)', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        timeseries: {
          timeField: 'timestamp',
          metaField: 'metadata',
          granularity: 'hours'
        },
        autoCreate: false,
        expires: '5 seconds'
      });

      const Test = db.model('TestGH11229Var4', schema);

      await Test.collection.drop().catch(() => {});
      await Test.createCollection();

      const collOptions = await Test.collection.options();
      assert.ok(collOptions);
      assert.equal(collOptions.expireAfterSeconds, 5);
      assert.ok(collOptions.timeseries);
    });

    it('createCollection() respects clusteredIndex', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 6) {
        this.skip();
        return;
      }

      const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
        clusteredIndex: {
          key: { _id: 1 },
          name: 'clustered test'
        },
        autoCreate: false,
        autoIndex: false
      });

      const Test = db.model('Test', schema, 'Test');
      await Test.init();

      await Test.collection.drop().catch(() => {});
      await Test.createCollection();

      const collections = await Test.db.db.listCollections().toArray();
      const coll = collections.find(coll => coll.name === 'Test');
      assert.ok(coll);
      assert.deepEqual(coll.options.clusteredIndex.key, { _id: 1 });
      assert.equal(coll.options.clusteredIndex.name, 'clustered test');

      await Test.collection.drop().catch(() => {});
    });

    it('createCollection() handles NamespaceExists errors (gh-9447)', async function() {
      const userSchema = new Schema({ name: String });
      const Model = db.model('User', userSchema);


      await Model.collection.drop().catch(() => {});

      await Model.createCollection();
      await Model.createCollection();

    });
  });

  it('dropDatabase() after init allows re-init (gh-6967)', async function() {
    this.timeout(10000);

    const Model = db.model('Test', new Schema({
      name: { type: String, index: true }
    }));


    await Model.init();

    await db.dropDatabase();

    assert.ok(!Model.$init);

    let threw = false;

    try {
      await Model.listIndexes();
    } catch (err) {
      assert.ok(err.message.indexOf('test') !== -1,
        err.message);
      threw = true;
    }
    assert.ok(threw);

    await Model.init();

    const indexes = await Model.listIndexes();

    assert.equal(indexes.length, 2);
    assert.deepEqual(indexes[1].key, { name: 1 });

  });

  it('replaceOne always sets version key in top-level (gh-7138)', async function() {
    const key = 'A';

    const schema = new mongoose.Schema({
      key: String,
      items: { type: [String], default: [] }
    });

    const Record = db.model('Test', schema);

    const record = { key: key, items: ['A', 'B', 'C'] };


    await Record.replaceOne({ key: key }, record, { upsert: true });

    const fetchedRecord = await Record.findOne({ key: key });

    assert.deepEqual(fetchedRecord.toObject().items, ['A', 'B', 'C']);

  });

  it('can JSON.stringify(Model.schema) with nested (gh-7220)', function() {
    const nested = Schema({ name: String });
    const Model = db.model('Test', Schema({ nested }));

    const _schema = JSON.parse(JSON.stringify(Model.schema));
    assert.ok(_schema.obj.nested);
  });

  it('sets $session() before pre save hooks run (gh-7742)', async function() {
    const schema = new Schema({ name: String });
    let sessions = [];
    schema.pre('save', function() {
      sessions.push(this.$session());
    });

    const SampleModel = db.model('Test', schema);

    await SampleModel.create({ name: 'foo' });
    // start session
    const session = await db.startSession();

    // get doc
    const doc = await SampleModel.findOne();
    doc.foo = 'bar';

    sessions = [];
    await doc.save({ session });
    assert.equal(sessions.length, 1);
    assert.strictEqual(sessions[0], session);

    sessions = [];
    await doc.save({ session: null });
    assert.equal(sessions.length, 1);
    assert.strictEqual(sessions[0], null);
  });

  it('sets $session() before pre deleteOne hooks run (gh-7742)', async function() {
    const schema = new Schema({ name: String });
    let sessions = [];
    schema.pre('deleteOne', { document: true, query: false }, function() {
      sessions.push(this.$session());
    });

    const SampleModel = db.model('Test', schema);


    await SampleModel.create({ name: 'foo' });
    // start session
    const session = await db.startSession();

    // get doc
    const doc = await SampleModel.findOne();
    doc.foo = 'bar';

    sessions = [];
    await doc.deleteOne({ session });
    assert.equal(sessions.length, 1);
    assert.strictEqual(sessions[0], session);
  });

  it('set $session() before pre validate hooks run on bulkWrite and insertMany (gh-7769)', async function() {
    const schema = new Schema({ name: String });
    const sessions = [];
    schema.pre('validate', function() {
      sessions.push(this.$session());
    });

    const SampleModel = db.model('Test', schema);


    // start session
    const session = await db.startSession();

    await SampleModel.insertMany([{ name: 'foo' }, { name: 'bar' }], { session });
    assert.strictEqual(sessions[0], session);
    assert.strictEqual(sessions[1], session);

    await SampleModel.bulkWrite([{
      insertOne: {
        doc: { name: 'Samwell Tarly' }
      }
    }, {
      replaceOne: {
        filter: { name: 'bar' },
        replacement: { name: 'Gilly' }
      }
    }], { session });

    assert.strictEqual(sessions[2], session);
    assert.strictEqual(sessions[3], session);

  });

  it('custom statics that overwrite query functions dont get hooks by default (gh-7790)', async function() {

    const schema = new Schema({ name: String, loadedAt: Date });

    schema.statics.findOne = function() {
      return this.findOneAndUpdate({}, { loadedAt: new Date() }, { new: true });
    };

    let called = 0;
    schema.pre('findOne', function() {
      ++called;
    });
    const Model = db.model('Test', schema);

    await Model.create({ name: 'foo' });

    const res = await Model.findOne();
    assert.ok(res.loadedAt);
    assert.equal(called, 0);

  });

  it('custom statics that overwrite aggregate functions dont get hooks by default (gh-14903)', async function() {

    const schema = new Schema({ name: String });

    schema.statics.aggregate = function(pipeline) {
      return model.aggregate.apply(this, [pipeline]);
    };

    let called = 0;
    schema.pre('aggregate', function() {
      ++called;
    });
    const Model = db.model('Test', schema);

    await Model.create({ name: 'foo' });

    const res = await Model.aggregate([
      {
        $match: {
          name: 'foo'
        }
      }
    ]);

    assert.ok(res[0].name);
    assert.equal(called, 1);
  });

  it('custom statics that overwrite model functions dont get hooks by default', async function() {

    const schema = new Schema({ name: String });

    schema.statics.insertMany = function(docs) {
      return model.insertMany.apply(this, [docs]);
    };

    let called = 0;
    schema.pre('insertMany', function() {
      ++called;
    });
    const Model = db.model('Test', schema);

    const res = await Model.insertMany([
      { name: 'foo' },
      { name: 'boo' }
    ]);

    assert.ok(res[0].name);
    assert.ok(res[1].name);
    assert.equal(called, 1);
  });

  it('custom statics that overwrite document functions dont get hooks by default', async function() {

    const schema = new Schema({ name: String });

    schema.statics.save = function() {
      return 'foo';
    };

    let called = 0;
    schema.pre('save', function() {
      ++called;
    });

    const Model = db.model('Test', schema);

    const doc = await Model.save();

    assert.ok(doc);
    assert.equal(doc, 'foo');
    assert.equal(called, 0);
  });

  it('error handling middleware passes saved doc (gh-7832)', async function() {
    const schema = new Schema({ _id: Number });

    const errs = [];
    const docs = [];
    schema.post('save', (err, doc, next) => {
      errs.push(err);
      docs.push(doc);
      next();
    });
    const Model = db.model('Test', schema);


    await Model.create({ _id: 1 });

    const doc = new Model({ _id: 1 });
    const err = await doc.save().then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.code, 11000);

    assert.equal(errs.length, 1);
    assert.equal(errs[0].code, 11000);

    assert.equal(docs.length, 1);
    assert.strictEqual(docs[0], doc);

  });

  it('throws readable error if calling Model function with bad context (gh-7957)', function() {
    const Model = db.model('Test', Schema({ name: String }));

    assert.throws(() => {
      new Model.discriminator('gh5957_fail', Schema({ doesntMatter: String }));
    }, /Model\.discriminator.*new Model/);

    const discriminator = Model.discriminator;

    assert.throws(() => {
      discriminator('gh5957_fail', Schema({ doesntMatter: String }));
    }, /Model\.discriminator.*MyModel/);
  });

  describe('exists() (gh-6872) (gh-8097) (gh-11138)', function() {
    it('returns a query', () => {
      const User = db.model('Test', new Schema({ name: String }));
      const query = User.exists({ name: 'Hafez' });
      assert.ok(query instanceof mongoose.Query);
    });

    it('returns lean document with `_id` only if document exists', async function() {
      const Model = db.model('Test', new Schema({ name: String }));

      const docFromCreation = await Model.create({ name: 'foo' });
      const existingDocument = await Model.exists({ _id: docFromCreation._id });
      assert.equal(existingDocument._id.toString(), docFromCreation._id.toString());
      assert.deepStrictEqual(Object.keys(existingDocument), ['_id']);
      assert.ok(isLean(existingDocument));
    });


    it('returns `null` when no document exists', async() => {
      const Model = db.model('Test', new Schema({ name: String }));

      const existingDocument = await Model.exists({ name: 'I do not exist' });
      assert.equal(existingDocument, null);
    });
    it('returns `null` if no doc exists', async function() {
      const Model = db.model('Test', new Schema({ name: String }));

      await Model.create({ name: 'foo' });

      const existingDocumentWithStrict = await Model.exists({ otherProp: 'foo' }, { strict: false });
      assert.equal(existingDocumentWithStrict, null);
    });

    it('options (gh-8075)', async function() {
      const Model = db.model('Test', new Schema({ name: String }));

      const existingDocument = await Model.exists({});
      assert.equal(existingDocument, null);

      const explainResult = await Model.exists({}, { explain: true });
      assert.ok(explainResult);
    });
  });

  it('sets correct `Document#op` with `save()` (gh-8439)', function() {
    const schema = Schema({ name: String });
    const ops = [];
    schema.pre('validate', function() {
      ops.push(this.$op);
    });
    schema.pre('save', function() {
      ops.push(this.$op);
    });
    schema.post('validate', function() {
      ops.push(this.$op);
    });
    schema.post('save', function() {
      ops.push(this.$op);
    });

    const Model = db.model('Test', schema);
    const doc = new Model({ name: 'test' });

    return doc.save().then(() => {
      assert.deepEqual(ops, ['validate', 'validate', 'save', 'save']);
    });
  });

  it('bulkWrite sets discriminator filters (gh-8590)', async function() {
    const Animal = db.model('Test', Schema({ name: String }));
    const Dog = Animal.discriminator('Dog', Schema({ breed: String }));


    await Dog.bulkWrite([{
      updateOne: {
        filter: { name: 'Pooka' },
        update: { $set: { breed: 'Chorkie' } },
        upsert: true
      }
    }]);
    const res = await Animal.findOne();
    assert.ok(res instanceof Dog);
    assert.strictEqual(res.breed, 'Chorkie');

    await Animal.create({ name: 'Tom' });
    await Dog.bulkWrite([{ deleteMany: { filter: {} } }]);
    const remaining = await Animal.find().lean();
    assert.deepStrictEqual(remaining.map(doc => doc.name), ['Tom']);
  });

  it('bulkWrite skips defaults based on global setDefaultsOnInsert (gh-13823)', async function() {
    const m = new mongoose.Mongoose();
    m.set('setDefaultsOnInsert', false);
    await m.connect(start.uri);

    const Test = m.model('Test', Schema({
      name: String,
      age: Number,
      status: {
        type: Number,
        enum: [1, 2],
        default: 1
      }
    }));
    await Test.bulkWrite([{
      updateOne: {
        filter: {
          name: 'test1'
        },
        update: {
          $set: {
            age: 19
          }
        },
        upsert: true
      }
    }]);
    const doc = await Test.findOne({ name: 'test1' }).lean();
    assert.ok(!doc.status);

    await m.disconnect();
  });

  it('bulkWrite upsert works when update casts to empty (gh-8698)', async function() {
    const userSchema = new Schema({
      name: String
    });
    const User = db.model('User', userSchema);


    await User.bulkWrite([{
      updateOne: {
        filter: { name: 'test' },
        update: { notInSchema: true },
        upsert: true
      }
    }]);

    const doc = await User.findOne();
    assert.ok(doc);
    assert.strictEqual(doc.notInSchema, undefined);

  });

  it('bulkWrite upsert with non-schema path in filter (gh-8698)', async function() {
    const userSchema = new Schema({
      name: String
    });
    const User = db.model('User', userSchema);


    let err = await User.bulkWrite([{
      updateOne: {
        filter: { notInSchema: 'foo' },
        update: { name: 'test' },
        upsert: true
      }
    }]).then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.name, 'StrictModeError');
    assert.ok(err.message.indexOf('notInSchema') !== -1, err.message);

    err = await User.bulkWrite([{
      updateMany: {
        filter: { notInSchema: 'foo' },
        update: { name: 'test' },
        upsert: true
      }
    }]).then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.name, 'StrictModeError');
    assert.ok(err.message.indexOf('notInSchema') !== -1, err.message);

    err = await User.bulkWrite([{
      replaceOne: {
        filter: { notInSchema: 'foo' },
        update: { name: 'test' },
        upsert: true
      }
    }]).then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.name, 'StrictModeError');
    assert.ok(err.message.indexOf('notInSchema') !== -1, err.message);

  });

  it('bulkWrite can disable timestamps with updateOne, and updateMany', async function() {
    const userSchema = new Schema({
      name: String
    }, { timestamps: true });

    const User = db.model('User', userSchema);


    const users = await User.create([{ name: 'Hafez1' }, { name: 'Hafez2' }]);

    await User.bulkWrite([
      { updateOne: { filter: { _id: users[0]._id }, update: { name: 'John1' }, timestamps: false } },
      { updateMany: { filter: { _id: users[1]._id }, update: { name: 'John2' }, timestamps: false } }
    ]);

    const usersAfterUpdate = await Promise.all([
      User.findOne({ _id: users[0]._id }),
      User.findOne({ _id: users[1]._id })
    ]);

    assert.deepEqual(users[0].updatedAt, usersAfterUpdate[0].updatedAt);
    assert.deepEqual(users[1].updatedAt, usersAfterUpdate[1].updatedAt);

  });

  it('bulkWrite can disable timestamps with insertOne and replaceOne (gh-15782)', async function() {
    const userSchema = new Schema({
      name: String
    }, { timestamps: true });

    const User = db.model('User', userSchema);

    const user = await User.create({ name: 'Hafez' });

    await User.bulkWrite([
      { insertOne: { document: { name: 'insertOne-test' }, timestamps: false } },
      { replaceOne: { filter: { _id: user._id }, replacement: { name: 'replaceOne-test' }, timestamps: false } }
    ]);

    const insertedDoc = await User.findOne({ name: 'insertOne-test' });
    assert.strictEqual(insertedDoc.createdAt, undefined);
    assert.strictEqual(insertedDoc.updatedAt, undefined);

    const replacedDoc = await User.findOne({ name: 'replaceOne-test' });
    assert.strictEqual(replacedDoc.createdAt, undefined);
    assert.strictEqual(replacedDoc.updatedAt, undefined);
  });

  it('bulkWrite insertOne and replaceOne respect per-op timestamps: true when global is false (gh-15782)', async function() {
    const userSchema = new Schema({
      name: String
    }, { timestamps: true });

    const User = db.model('User', userSchema);

    const user = await User.create({ name: 'Hafez' });

    await User.bulkWrite([
      { insertOne: { document: { name: 'insertOne-test' }, timestamps: true } },
      { replaceOne: { filter: { _id: user._id }, replacement: { name: 'replaceOne-test' }, timestamps: true } }
    ], { timestamps: false });

    const insertedDoc = await User.findOne({ name: 'insertOne-test' });
    assert.ok(insertedDoc.createdAt instanceof Date);
    assert.ok(insertedDoc.updatedAt instanceof Date);

    const replacedDoc = await User.findOne({ name: 'replaceOne-test' });
    assert.ok(replacedDoc.createdAt instanceof Date);
    assert.ok(replacedDoc.updatedAt instanceof Date);
  });

  it('bulkwrite should not change updatedAt on subdocs when timestamps set to false (gh-13611)', async function() {

    const postSchema = new Schema({
      title: String,
      category: String,
      isDeleted: Boolean
    }, { timestamps: true });

    const userSchema = new Schema({
      name: String,
      isDeleted: Boolean,
      posts: { type: [postSchema] }
    }, { timestamps: true });

    const User = db.model('gh13611User', userSchema);

    const entry = await User.create({
      name: 'Test Testerson',
      posts: [{ title: 'title a', category: 'a', isDeleted: false }, { title: 'title b', category: 'b', isDeleted: false }],
      isDeleted: false
    });
    const initialTime = entry.posts[0].updatedAt;
    await delay(10);

    await User.bulkWrite([{
      updateMany: {
        filter: {
          isDeleted: false
        },
        update: {
          'posts.$[post].isDeleted': true
        },
        arrayFilters: [
          {
            'post.category': { $eq: 'a' }
          }
        ],
        upsert: false,
        timestamps: false
      }
    }]);
    const res = await User.findOne({ _id: entry._id });
    const currentTime = res.posts[0].updatedAt;
    assert.equal(initialTime.getTime(), currentTime.getTime());
  });

  it('bulkWrite can overwrite schema `strict` option for filters and updates (gh-8778)', async function() {
    // Arrange
    const userSchema = new Schema({
      name: String
    }, { strict: true });

    const User = db.model('User', userSchema);


    const users = [
      { notInSchema: 1 },
      { notInSchema: 2 },
      { notInSchema: 3 }
    ];
    await User.collection.insertMany(users);

    // Act
    await User.bulkWrite([
      { updateOne: { filter: { notInSchema: 1 }, update: { notInSchema: 'first' } } },
      { updateMany: { filter: { notInSchema: 2 }, update: { notInSchema: 'second' } } },
      { replaceOne: { filter: { notInSchema: 3 }, replacement: { notInSchema: 'third' } } }
    ],
    { strict: false });

    // Assert
    const usersAfterUpdate = await Promise.all([
      User.collection.findOne({ _id: users[0]._id }),
      User.collection.findOne({ _id: users[1]._id }),
      User.collection.findOne({ _id: users[2]._id })
    ]);

    assert.equal(usersAfterUpdate[0].notInSchema, 'first');
    assert.equal(usersAfterUpdate[1].notInSchema, 'second');
    assert.equal(usersAfterUpdate[2].notInSchema, 'third');

  });

  it('cast errors have `kind` field (gh-8953)', async function() {

    const User = db.model('User', {});
    const err = await User.findOne({ _id: 'invalid' }).then(() => null, err => err);

    assert.deepEqual(err.kind, 'ObjectId');

  });

  it('casts bulkwrite timestamps to `Number` when specified (gh-9030)', async function() {

    const userSchema = new Schema({
      name: String,
      updatedAt: Number
    }, { timestamps: true });

    const User = db.model('User', userSchema);

    await User.create([{ name: 'user1' }, { name: 'user2' }]);

    await User.bulkWrite([
      {
        updateOne: {
          filter: { name: 'user1' },
          update: { name: 'new name' }
        }
      },
      {
        updateMany: {
          filter: { name: 'user2' },
          update: { name: 'new name' }
        }
      }
    ]);

    const users = await User.find().lean();
    assert.equal(typeof users[0].updatedAt, 'number');
    assert.equal(typeof users[1].updatedAt, 'number');

    // not-lean queries cast to number even if stored on DB as a date
    assert.equal(users[0] instanceof User, false);
    assert.equal(users[1] instanceof User, false);

  });

  it('Model.bulkWrite(...) does not throw an error when provided an empty array (gh-9131)', async function() {
    const userSchema = new Schema();
    const User = db.model('User', userSchema);

    const res = await User.bulkWrite([]);

    assert.deepEqual(
      res,
      {
        mongoose: {
          results: [],
          validationErrors: []
        },
        insertedCount: 0,
        matchedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        upsertedCount: 0,
        upsertedIds: {},
        insertedIds: {},
        n: 0
      }
    );
    assert.deepEqual(res.result, {
      ok: 1,
      writeErrors: [],
      writeConcernErrors: [],
      insertedIds: [],
      nInserted: 0,
      nUpserted: 0,
      nMatched: 0,
      nModified: 0,
      nRemoved: 0,
      upserted: []
    });

    assert.equal(typeof res.getWriteErrorAt, 'function');
  });

  it('Model.bulkWrite(...) does not throw an error with upsert:true, setDefaultsOnInsert: true (gh-9157)', async function() {

    const userSchema = new Schema(
      {
        friends: [String],
        age: { type: Number, default: 25 }
      },
      { timestamps: true }
    );
    const User = db.model('User', userSchema);

    await User.bulkWrite([
      {
        updateOne: {
          filter: { },
          update: { friends: ['Sam'] },
          upsert: true,
          setDefaultsOnInsert: true
        }
      }
    ]);

    const user = await User.findOne().sort({ _id: -1 });

    assert.equal(user.age, 25);
    assert.deepEqual(user.friends, ['Sam']);

  });

  it('Model.bulkWrite(...) does not hang with empty array and ordered: false (gh-13664)', async function() {
    const userSchema = new Schema({ name: String });
    const User = db.model('User', userSchema);

    const res = await User.bulkWrite([], { ordered: false });
    assert.deepEqual(
      res,
      {
        insertedCount: 0,
        matchedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        upsertedCount: 0,
        upsertedIds: {},
        insertedIds: {},
        n: 0,
        mongoose: {
          results: [],
          validationErrors: []
        }
      }
    );
    assert.deepEqual(
      res.result,
      {
        ok: 1,
        writeErrors: [],
        writeConcernErrors: [],
        insertedIds: [],
        nInserted: 0,
        nUpserted: 0,
        nMatched: 0,
        nModified: 0,
        nRemoved: 0,
        upserted: []
      }
    );

    assert.equal(typeof res.getWriteErrorAt, 'function');
  });

  it('allows calling `create()` after `bulkWrite()` (gh-9350)', async function() {
    const schema = Schema({ foo: Boolean });
    const Model = db.model('Test', schema);


    await Model.bulkWrite([
      { insertOne: { document: { foo: undefined } } },
      { updateOne: { filter: {}, update: { $set: { foo: true } } } }
    ]);

    await Model.create({ foo: undefined });

    const docs = await Model.find();
    assert.equal(docs.length, 2);

  });

  it('skips applying init hooks if `document` option set to `false` (gh-9316)', function() {
    const schema = new Schema({ name: String });
    let called = 0;
    schema.post(/.*/, { query: true, document: false }, function test() {
      ++called;
    });

    const Model = db.model('Test', schema);

    const doc = new Model();
    doc.init({ name: 'test' });
    assert.equal(called, 0);
  });

  it('retains atomics after failed `save()` (gh-9327)', async function() {
    const schema = new Schema({ arr: [String] });
    const Test = db.model('Test', schema);


    const doc = await Test.create({ arr: [] });

    await Test.deleteMany({});

    doc.arr.push('test');
    const err = await doc.save().then(() => null, err => err);
    assert.ok(err);

    const delta = doc.getChanges();
    assert.ok(delta.$push);
    assert.ok(delta.$push.arr);

  });

  it('doesnt wipe out changes made while `save()` is in flight (gh-9327)', async function() {
    const schema = new Schema({ num1: Number, num2: Number });
    const Test = db.model('Test', schema);


    const doc = await Test.create({});

    doc.num1 = 1;
    doc.num2 = 1;
    const p = doc.save();

    await new Promise((resolve) => setTimeout(resolve, 0));

    doc.num1 = 2;
    doc.num2 = 2;
    await p;

    await doc.save();

    const fromDb = await Test.findById(doc._id);
    assert.equal(fromDb.num1, 2);
    assert.equal(fromDb.num2, 2);

  });

  describe('returnOriginal (gh-9183)', function() {
    const originalValue = mongoose.get('returnOriginal');
    beforeEach(() => {
      mongoose.set('returnOriginal', false);
    });

    afterEach(() => {
      mongoose.set('returnOriginal', originalValue);
    });

    it('Setting `returnOriginal` works', async function() {

      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);

      const createdUser = await User.create({ name: 'Hafez' });

      const user1 = await User.findOneAndUpdate({ _id: createdUser._id }, { name: 'Hafez1' });
      assert.equal(user1.name, 'Hafez1');

      const user2 = await User.findByIdAndUpdate(createdUser._id, { name: 'Hafez2' });
      assert.equal(user2.name, 'Hafez2');

      const user3 = await User.findOneAndReplace({ _id: createdUser._id }, { name: 'Hafez3' });
      assert.equal(user3.name, 'Hafez3');

    });

    it('`returnOriginal` can be overwritten', async function() {

      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);

      const createdUser = await User.create({ name: 'Hafez' });

      const user1 = await User.findOneAndUpdate({ _id: createdUser._id }, { name: 'Hafez1' }, { new: false });
      assert.equal(user1.name, 'Hafez');

      const user2 = await User.findByIdAndUpdate(createdUser._id, { name: 'Hafez2' }, { new: false });
      assert.equal(user2.name, 'Hafez1');

      const user3 = await User.findOneAndReplace({ _id: createdUser._id }, { name: 'Hafez3' }, { new: false });
      assert.equal(user3.name, 'Hafez2');

    });
  });

  describe('`updatePipeline` global option (gh-15756)', function() {
    // Arrange
    const originalValue = mongoose.get('updatePipeline');

    afterEach(() => {
      mongoose.set('updatePipeline', originalValue);
    });

    describe('allows update pipelines when global `updatePipeline` is `true`', function() {
      it('works with updateOne', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        await User.updateOne({ _id: createdUser._id }, [{ $set: { counter: 1 } }]);
        const user = await User.findById(createdUser._id);

        // Assert
        assert.equal(user.counter, 1);
      });

      it('works with updateMany', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        await User.updateMany({ _id: createdUser._id }, [{ $set: { counter: 2 } }]);
        const user = await User.findById(createdUser._id);

        // Assert
        assert.equal(user.counter, 2);
      });

      it('works with findOneAndUpdate', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        const user = await User.findOneAndUpdate({ _id: createdUser._id }, [{ $set: { counter: 3, name: 'Hafez3' } }], { new: true });

        // Assert
        assert.equal(user.counter, 3);
        assert.equal(user.name, 'Hafez3');
      });

      it('works with findByIdAndUpdate', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        const user = await User.findByIdAndUpdate(createdUser._id, [{ $set: { counter: 4, name: 'Hafez4' } }], { new: true });

        // Assert
        assert.equal(user.counter, 4);
        assert.equal(user.name, 'Hafez4');
      });
    });

    describe('explicit `updatePipeline` option overrides global setting', function() {
      it('explicit false overrides global true for updateOne', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act & Assert
        assert.throws(
          () => User.updateOne({ _id: createdUser._id }, [{ $set: { counter: 1 } }], { updatePipeline: false }),
          /Cannot pass an array to query updates unless the `updatePipeline` option is set/
        );
      });

      it('explicit false overrides global true for findOneAndUpdate', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: true });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act & Assert
        assert.throws(
          () => User.findOneAndUpdate({ _id: createdUser._id }, [{ $set: { counter: 1 } }], { updatePipeline: false }),
          /Cannot pass an array to query updates unless the `updatePipeline` option is set/
        );
      });
    });

    describe('throws error when global `updatePipeline` is false and no explicit option', function() {
      it('updateOne should throw error', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: false });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act & Assert
        assert.throws(
          () => User.updateOne({ _id: createdUser._id }, [{ $set: { counter: 1 } }]),
          /Cannot pass an array to query updates unless the `updatePipeline` option is set/
        );
      });

      it('updateMany should throw error', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: false });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act & Assert
        assert.throws(
          () => User.updateMany({ _id: createdUser._id }, [{ $set: { counter: 1 } }]),
          /Cannot pass an array to query updates unless the `updatePipeline` option is set/
        );
      });

      it('findOneAndUpdate should throw error', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: false });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act & Assert
        assert.throws(
          () => User.findOneAndUpdate({ _id: createdUser._id }, [{ $set: { counter: 1 } }]),
          /Cannot pass an array to query updates unless the `updatePipeline` option is set/
        );
      });
    });

    describe('explicit `updatePipeline: true` overrides global `updatePipeline: false`', function() {
      it('works with updateOne', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: false });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        await User.updateOne({ _id: createdUser._id }, [{ $set: { counter: 1 } }], { updatePipeline: true });
        const user = await User.findById(createdUser._id);

        // Assert
        assert.equal(user.counter, 1);
      });

      it('works with findOneAndUpdate', async function() {
        // Arrange
        const { User } = createTestContext({ globalUpdatePipeline: false });
        const createdUser = await User.create({ name: 'Hafez', counter: 0 });

        // Act
        const user = await User.findOneAndUpdate({ _id: createdUser._id }, [{ $set: { counter: 2, name: 'Hafez2' } }], { updatePipeline: true, new: true });

        // Assert
        assert.equal(user.counter, 2);
        assert.equal(user.name, 'Hafez2');
      });
    });

    function createTestContext({ globalUpdatePipeline }) {
      mongoose.set('updatePipeline', globalUpdatePipeline);
      const userSchema = new Schema({
        name: { type: String },
        counter: { type: Number, default: 0 }
      });

      const User = db.model('User', userSchema);
      return { User };
    }
  });

  describe('buildBulkWriteOperations() (gh-9673)', () => {
    it('builds write operations', async() => {

      const userSchema = new Schema({
        name: { type: String },
        a: { type: Number }
      }, { shardKey: { a: 1 } });

      const User = db.model('User', userSchema);

      const users = [
        new User({ name: 'Hafez1_gh-9673-1', a: 1 }),
        new User({ name: 'Hafez2_gh-9673-1', a: 2 }),
        new User({ name: 'I am the third name', a: 3 })
      ];

      await users[2].save();
      users[2].name = 'I am the updated third name';

      const writeOperations = User.buildBulkWriteOperations(users);

      const desiredWriteOperations = [
        { insertOne: { document: users[0] } },
        { insertOne: { document: users[1] } },
        { updateOne: { filter: { _id: users[2]._id, a: 3 }, update: { $set: { name: 'I am the updated third name' } } } }
      ];

      assert.deepEqual(
        writeOperations,
        desiredWriteOperations
      );

    });

    it('throws an error when one document is invalid', () => {
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      });

      const User = db.model('User', userSchema);

      const users = [
        new User({ name: 'a' }),
        new User({ name: 'Hafez2_gh-9673-1' }),
        new User({ name: 'b' })
      ];

      assert.throws(
        () => User.buildBulkWriteOperations(users),
        /name: Path `name` \(`a`, length 1\) is shorter than the minimum allowed length/
      );
    });

    it('throws an error if documents is not an array', function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);


      assert.throws(
        () => User.buildBulkWriteOperations(null),
        /bulkSave expects an array of documents to be passed/
      );
    });

    it('throws an error if pre("save") middleware updates arguments (gh-15389)', async function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      userSchema.pre('save', function() {
        return mongoose.overwriteMiddlewareArguments({ password: 'taco' });
      });

      const User = db.model('User', userSchema);
      const doc = new User({ name: 'Hafez' });
      await assert.rejects(
        () => User.bulkSave([doc]),
        /Cannot overwrite options in pre\("save"\) hook on bulkSave\(\)/
      );
    });

    it('throws an error if one element is not a document', function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);

      assert.throws(
        () => User.buildBulkWriteOperations([
          new User({ name: 'Hafez' }),
          { name: 'I am not a document' }
        ]),
        /documents\.1 was not a mongoose document/
      );
    });
    it('skips validation when given `skipValidation` true', () => {
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      });

      const User = db.model('User', userSchema);

      const users = [
        new User({ name: 'a' }),
        new User({ name: 'Hafez2_gh-9673-1' }),
        new User({ name: 'b' })
      ];

      const writeOperations = User.buildBulkWriteOperations(users, { skipValidation: true });

      assert.equal(writeOperations.length, 3);
    });

    it('saves changes in discriminators if calling `bulkSave()` on base model (gh-13907)', async() => {
      const schema = new mongoose.Schema(
        { value: String },
        { discriminatorKey: 'type' }
      );
      const typeASchema = new mongoose.Schema({ aValue: String });
      schema.discriminator('A', typeASchema);

      const TestModel = db.model('Test', schema);
      const testData = { value: 'initValue', type: 'A', aValue: 'initAValue' };
      const doc = await TestModel.create(testData);

      doc.value = 'updatedValue1';
      doc.aValue = 'updatedValue2';
      await TestModel.bulkSave([doc]);

      const findDoc = await TestModel.findById(doc._id);
      assert.strictEqual(findDoc.value, 'updatedValue1');
      assert.strictEqual(findDoc.aValue, 'updatedValue2');
    });

    it('accepts `timestamps: false` (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      });

      const User = db.model('User', userSchema);

      const newUser = new User({ name: 'Hafez' });
      const userToUpdate = await User.create({ name: 'Hafez' });
      userToUpdate.name = 'John Doe';

      // Act
      const writeOperations = User.buildBulkWriteOperations([newUser, userToUpdate], { timestamps: false, skipValidation: true });

      // Assert
      const timestampsOptions = writeOperations.map(writeOperationContainer => {
        const operationObject = writeOperationContainer.updateOne || writeOperationContainer.insertOne;
        return operationObject.timestamps;
      });
      assert.deepEqual(timestampsOptions, [false, false]);
    });
    it('accepts `timestamps: true` (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      });

      const User = db.model('User', userSchema);

      const newUser = new User({ name: 'Hafez' });
      const userToUpdate = await User.create({ name: 'Hafez' });
      userToUpdate.name = 'John Doe';

      // Act
      const writeOperations = User.buildBulkWriteOperations([newUser, userToUpdate], { timestamps: true, skipValidation: true });

      // Assert
      const timestampsOptions = writeOperations.map(writeOperationContainer => {
        const operationObject = writeOperationContainer.updateOne || writeOperationContainer.insertOne;
        return operationObject.timestamps;
      });
      assert.deepEqual(timestampsOptions, [true, true]);
    });
    it('`timestamps` has `undefined` as default value (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      });

      const User = db.model('User', userSchema);

      const newUser = new User({ name: 'Hafez' });
      const userToUpdate = await User.create({ name: 'Hafez' });
      userToUpdate.name = 'John Doe';

      // Act
      const writeOperations = User.buildBulkWriteOperations([newUser, userToUpdate], { skipValidation: true });

      // Assert
      const timestampsOptions = writeOperations.map(writeOperationContainer => {
        const operationObject = writeOperationContainer.updateOne || writeOperationContainer.insertOne;
        return operationObject.timestamps;
      });
      assert.deepEqual(timestampsOptions, [undefined, undefined]);
    });
    it('should not modify the object in the $set clause and not error when dealing with or without timestamps (gh-14164)', async function() {
      const timeSchema = new Schema({
        name: String,
        properties: { type: Schema.Types.Mixed, default: {} }
      }, { timestamps: true });
      const timelessSchema = new Schema({
        name: String,
        properties: { type: Schema.Types.Mixed, default: {} }
      });

      const Time = db.model('Time', timeSchema);
      const Timeless = db.model('Timeless', timelessSchema);

      const timeDoc = await Time.create({
        name: 'Time Test'
      });
      timeDoc.properties.color = 'Red';
      const beforeSet = {};
      Object.assign(beforeSet, timeDoc.toObject());
      await Time.bulkWrite([{
        updateOne: {
          filter: { _id: timeDoc._id },
          update: { $set: timeDoc }
        }
      }]);
      assert.deepStrictEqual(beforeSet, timeDoc.toObject());

      const timelessDoc = await Timeless.create({
        name: 'Timeless Test'
      });
      timelessDoc.properties.color = 'Red';
      const timelessObj = {};
      Object.assign(timelessObj, timelessDoc.toObject());
      await Timeless.bulkWrite([{
        updateOne: {
          filter: { _id: timelessDoc._id },
          update: { $set: timelessDoc }
        }
      }]);
      assert.deepStrictEqual(timelessObj, timelessDoc.toObject());
    });

    it('should not modify the update object passed to updateMany (gh-14164)', async function() {
      const timeSchema = new Schema({
        name: String,
        properties: { type: Schema.Types.Mixed, default: {} }
      }, { timestamps: true });
      const Time = db.model('Time', timeSchema);

      const timeDoc = await Time.create({ name: 'Time Test' });
      timeDoc.properties.color = 'Red';
      const beforeSet = {};
      Object.assign(beforeSet, timeDoc.toObject());
      await Time.bulkWrite([{
        updateMany: {
          filter: { _id: timeDoc._id },
          update: { $set: timeDoc }
        }
      }]);
      assert.deepStrictEqual(beforeSet, timeDoc.toObject());

      // A plain update object must come back untouched as well: no
      // timestamps, defaults or version key written into the caller's object.
      const update = { $set: { name: 'Renamed' } };
      await Time.bulkWrite([{ updateMany: { filter: {}, update } }]);
      assert.deepStrictEqual(update, { $set: { name: 'Renamed' } });

      const fromDb = await Time.findById(timeDoc._id);
      assert.strictEqual(fromDb.name, 'Renamed');
      assert.ok(fromDb.updatedAt.valueOf() >= timeDoc.updatedAt.valueOf());
    });
  });

  describe('bulkSave() (gh-9673)', function() {
    it('saves new documents', async function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);


      await User.bulkSave([
        new User({ name: 'Hafez1_gh-9673-1' }),
        new User({ name: 'Hafez2_gh-9673-1' })
      ]);

      const users = await User.find().sort('name');

      assert.deepEqual(
        users.map(user => user.name),
        [
          'Hafez1_gh-9673-1',
          'Hafez2_gh-9673-1'
        ]
      );
    });

    it('increments version key on successful save (gh-15800)', async function() {
      // Arrange
      const userSchema = new Schema({
        name: [String],
        email: { type: String, minLength: 3 }
      });

      const User = db.model('User', userSchema);
      const user1 = new User({ name: ['123'], email: '12314' });
      await user1.save();

      // Act
      const user = await User.findOne({ _id: user1._id });
      assert.ok(user);

      // Before, __v should be 0
      assert.equal(user.__v, 0);

      // markModified on array field (triggers $set)
      user.markModified('name');
      await User.bulkSave([user]);

      const dbUser1 = await User.findById(user._id);
      assert.equal(dbUser1.__v, 1);
      assert.equal(user.__v, 1);

      // Update another path and markModified
      user.email = '1375';
      await User.bulkSave([user]);
      const dbUser2 = await User.findById(user._id);
      assert.equal(dbUser2.__v, 1);
      assert.equal(user.__v, 1);

      let reloaded = await User.findById(user._id);
      assert.equal(reloaded.__v, 1);

      user.email = '1';
      await assert.rejects(
        () => User.bulkSave([user]),
        /email.*is shorter than the minimum allowed length/
      );
      assert.equal(user.__v, 1);

      reloaded = await User.findById(user._id);
      assert.equal(reloaded.__v, 1);
    });

    it('does not lose updates after increment() on a new document (gh-15800)', async function() {
      // Arrange
      const userSchema = new Schema({
        name: String,
        items: [{ name: String }]
      });

      const User = db.model('User', userSchema);
      const user = new User({ name: 'Test User', items: [{ name: 'item1' }] });
      user.increment();

      // Act
      await User.bulkSave([user]);

      // Assert - like save(), inserting must not bump the in-memory version
      // ahead of the database
      let userFromDb = await User.findById(user._id);
      assert.strictEqual(user.__v, 0);
      assert.strictEqual(userFromDb.__v, 0);

      // Act - a VERSION_WHERE update must still match the inserted document,
      // and the pending increment() applies here
      user.items[0].name = 'updated-item';
      await User.bulkSave([user]);

      // Assert
      userFromDb = await User.findById(user._id);
      assert.equal(userFromDb.items[0].name, 'updated-item');
      assert.strictEqual(user.__v, 1);
      assert.strictEqual(userFromDb.__v, 1);
    });

    it('persists the version key when inserting new documents (gh-15800)', async function() {
      // Arrange
      const userSchema = new Schema({
        name: String
      });

      const User = db.model('User', userSchema);
      const user = new User({ name: 'Test User' });

      // Act
      await User.bulkSave([user]);

      // Assert - like save(), the insert must write the version key
      const userFromDb = await User.findById(user._id).lean();
      assert.equal(user.__v, 0);
      assert.equal(userFromDb.__v, 0);
    });

    it('saves new documents with ordered: false (gh-15495)', async function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);


      await User.bulkSave([
        new User({ name: 'Hafez1_gh-9673-1' }),
        new User({ name: 'Hafez2_gh-9673-1' })
      ], { ordered: false });

      const users = await User.find().sort('name');

      assert.deepEqual(
        users.map(user => user.name),
        [
          'Hafez1_gh-9673-1',
          'Hafez2_gh-9673-1'
        ]
      );
    });

    it('updates documents', async function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);


      await User.insertMany([
        new User({ name: 'Hafez1_gh-9673-2' }),
        new User({ name: 'Hafez2_gh-9673-2' }),
        new User({ name: 'Hafez3_gh-9673-2' })
      ]);

      const users = await User.find().sort('name');

      users[0].name = 'Hafez1_gh-9673-2-updated';
      users[1].name = 'Hafez2_gh-9673-2-updated';

      await User.bulkSave(users);

      const usersAfterUpdate = await User.find().sort('name');

      assert.deepEqual(
        usersAfterUpdate.map(user => user.name),
        [
          'Hafez1_gh-9673-2-updated',
          'Hafez2_gh-9673-2-updated',
          'Hafez3_gh-9673-2'
        ]
      );
    });

    it('updates documents with ordered: false (gh-15495)', async function() {
      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);

      await User.insertMany([
        new User({ name: 'Hafez1_gh-9673-2' }),
        new User({ name: 'Hafez2_gh-9673-2' }),
        new User({ name: 'Hafez3_gh-9673-2' })
      ]);

      const users = await User.find().sort('name');

      users[0].name = 'Hafez1_gh-9673-2-updated';
      users[1].name = 'Hafez2_gh-9673-2-updated';

      await User.bulkSave(users, { ordered: false });

      const usersAfterUpdate = await User.find().sort('name');

      assert.deepEqual(
        usersAfterUpdate.map(user => user.name),
        [
          'Hafez1_gh-9673-2-updated',
          'Hafez2_gh-9673-2-updated',
          'Hafez3_gh-9673-2'
        ]
      );

    });

    it('saves documents with embedded discriminators (gh-15410)', async function() {
      const requirementSchema = new Schema({
        kind: { type: String, required: true },
        quantity: Number,
        notes: String
      }, { _id: false, discriminatorKey: 'kind' });

      const componentRequirementSchema = new Schema({
        componentTest: 'ObjectId'
      }, { _id: false });

      const toolRequirementSchema = new Schema({
        toolTest: 'ObjectId'
      }, { _id: false });

      const subRowSchema = new Schema({
        requirements: [requirementSchema]
      }, { _id: false });

      const rowSchema = new Schema({
        rows: [subRowSchema]
      }, { _id: false });

      const orderSchema = new Schema({
        code: String,
        rows: [rowSchema]
      }, { timestamps: true });

      requirementSchema.discriminators = {};
      requirementSchema.discriminators['ComponentRequirement'] = componentRequirementSchema;
      requirementSchema.discriminators['ToolRequirement'] = toolRequirementSchema;

      subRowSchema.path('requirements').discriminator('ComponentRequirement', componentRequirementSchema);
      subRowSchema.path('requirements').discriminator('ToolRequirement', toolRequirementSchema);

      const Order = db.model('Order', orderSchema);

      const order = await Order.create({
        code: 'test-2',
        rows: [{
          rows: [{
            requirements: [
              { kind: 'ComponentRequirement', quantity: 1 },
              { kind: 'ToolRequirement', quantity: 1 }
            ]
          }]
        }]
      });

      const newObjectId = new mongoose.Types.ObjectId();
      order.rows[0].rows[0].requirements[1].set({ toolTest: newObjectId.toString() });
      await Order.bulkSave([order]);
      const reread = await Order.findById(order._id).lean();
      assert.strictEqual(reread.rows[0].rows[0].requirements[1].toolTest?.toHexString(), newObjectId.toHexString());
    });

    it('insertMany should throw an error if there were operations that failed validation, ' +
        'but all operations that passed validation succeeded (gh-14572) (gh-13256)', async function() {
      const userSchema = new Schema({
        age: { type: Number }
      });

      const User = db.model('User', userSchema);

      let err = await User.insertMany([
        new User({ age: 12 }),
        new User({ age: 12 }),
        new User({ age: 'NaN' })
      ], { ordered: false, throwOnValidationError: true })
        .then(() => null)
        .catch(err => err);

      assert.ok(err);
      assert.equal(err.name, 'MongooseBulkWriteError');
      assert.equal(err.validationErrors[0].errors['age'].name, 'CastError');
      assert.ok(err.results[2] instanceof Error);
      assert.equal(err.results[2].errors['age'].name, 'CastError');

      let docs = await User.find();
      assert.deepStrictEqual(docs.map(doc => doc.age), [12, 12]);

      err = await User.insertMany([
        new User({ age: 'NaN' })
      ], { ordered: false, throwOnValidationError: true })
        .then(() => null)
        .catch(err => err);

      assert.ok(err);
      assert.equal(err.name, 'MongooseBulkWriteError');
      assert.equal(err.validationErrors[0].errors['age'].name, 'CastError');

      docs = await User.find();
      assert.deepStrictEqual(docs.map(doc => doc.age), [12, 12]);
    });

    it('insertMany should return both write errors and validation errors in error.results (gh-15265)', async function() {
      const userSchema = new Schema({ _id: Number, age: { type: Number } });
      const User = db.model('User', userSchema);
      await User.insertOne({ _id: 1, age: 12 });

      const err = await User.insertMany([
        { _id: 1, age: 'NaN' },
        { _id: 3, age: 14 },
        { _id: 1, age: 13 },
        { _id: 1, age: 14 }
      ], { ordered: false }).then(() => null).catch(err => err);

      assert.ok(err);
      assert.strictEqual(err.results.length, 4);
      assert.ok(err.results[0] instanceof ValidationError);
      assert.ok(err.results[1] instanceof User);
      assert.ok(err.results[2].err);
      assert.ok(err.results[3].err);
    });

    it('insertMany should return both write errors and validation errors in error.results with rawResult (gh-15265)', async function() {
      const userSchema = new Schema({ _id: Number, age: { type: Number } });
      const User = db.model('User', userSchema);

      const res = await User.insertMany([
        { _id: 1, age: 'NaN' },
        { _id: 3, age: 14 }
      ], { ordered: false, rawResult: true });

      assert.ok(res);
      assert.strictEqual(res.mongoose.results.length, 2);
      assert.ok(res.mongoose.results[0] instanceof ValidationError);
      assert.ok(res.mongoose.results[1] instanceof User);
    });

    it('returns writeResult on success', async() => {

      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);


      await User.insertMany([
        new User({ name: 'Hafez1_gh-9673-2' }),
        new User({ name: 'Hafez2_gh-9673-2' })
      ]);

      const users = await User.find().sort('name');

      users[0].name = 'Hafez1_gh-9673-2-updated';
      users[1].name = 'Hafez2_gh-9673-2-updated';

      const writeResult = await User.bulkSave(users);
      assert.ok(writeResult.result.ok);

    });
    it('throws an error on failure', async() => {
      const userSchema = new Schema({
        name: { type: String, unique: true }
      });

      const User = db.model('User', userSchema);
      await User.init();

      await User.insertMany([
        new User({ name: 'Hafez1_gh-9673-2' }),
        new User({ name: 'Hafez2_gh-9673-2' })
      ]);

      const users = await User.find().sort('name');

      users[0].name = 'duplicate-name';
      users[1].name = 'duplicate-name';

      const err = await User.bulkSave(users).then(() => null, err => err);
      assert.ok(err);
    });

    it('changes document state from `isNew` `false` to `true`', async() => {

      const userSchema = new Schema({
        name: { type: String }
      });

      const User = db.model('User', userSchema);
      await User.init();

      const user1 = new User({ name: 'Hafez1_gh-9673-3' });
      const user2 = new User({ name: 'Hafez1_gh-9673-3' });

      assert.equal(user1.isNew, true);
      assert.equal(user2.isNew, true);

      await User.bulkSave([user1, user2]);

      assert.equal(user1.isNew, false);
      assert.equal(user2.isNew, false);

    });
    it('sets `isNew` to false when a document succeeds and `isNew` does not change when some fail', async() => {

      const userSchema = new Schema({
        name: { type: String, unique: true }
      });

      const User = db.model('User', userSchema);
      await User.init();

      const user1 = new User({ name: 'Hafez1_gh-9673-4' });
      const user2 = new User({ name: 'Hafez1_gh-9673-4' });

      const err = await User.bulkSave([user1, user2]).then(() => null, err => err);

      assert.ok(err);
      assert.equal(user1.isNew, false);
      assert.equal(user2.isNew, true);

    });
    it('changes documents state for successful writes', async() => {

      const userSchema = new Schema({
        name: { type: String, unique: true },
        age: Number
      });

      const User = db.model('User', userSchema);
      await User.init();

      const user1 = new User({ name: 'Sam', age: 26 });
      const user2 = new User({ name: 'Sam', age: 27 });

      assert.equal(user1.isNew, true);
      assert.equal(user2.isNew, true);

      const err = await User.bulkSave([user1, user2]).then(() => null, err => err);

      assert.ok(err);
      assert.deepEqual(user1.getChanges(), {});
      assert.deepEqual(user2.getChanges(), { $set: { age: 27, name: 'Sam' } });

    });
    it('preserves unattempted inserts after an ordered bulkSave error', async() => {
      const userSchema = new Schema({ name: { type: String, unique: true } });
      const savedNames = [];
      userSchema.post('save', function() {
        savedNames.push(this.name);
      });
      const User = db.model('User', userSchema);
      await User.init();

      const users = [
        new User({ name: 'duplicate' }),
        new User({ name: 'duplicate' }),
        new User({ name: 'last' })
      ];
      await assert.rejects(User.bulkSave(users), { name: 'MongoBulkWriteError', code: 11000 });

      assert.equal(await User.countDocuments(), 1);
      assert.deepStrictEqual(users.map(user => user.isNew), [false, true, true]);
      assert.deepStrictEqual(users.map(user => user.isModified('name')), [false, true, true]);
      assert.deepStrictEqual(savedNames, ['duplicate']);

      users[1].name = 'recovered';
      await User.bulkSave(users.slice(1));
      assert.equal(await User.countDocuments(), users.length);
      assert.ok(users.every(user => !user.isNew && !user.isModified()));
    });

    it('preserves unattempted inserts after an ordered bulkSave error with 25 documents', async() => {
      const userSchema = new Schema({ name: { type: String, unique: true } });
      const savedNames = [];
      userSchema.post('save', function() {
        savedNames.push(this.name);
      });
      const User = db.model('User', userSchema);
      await User.init();

      const documentCount = 25;
      const users = Array.from({ length: documentCount }, (_, index) => new User({
        name: index < 2 ? 'duplicate' : `user-${index}`
      }));
      await assert.rejects(User.bulkSave(users), { name: 'MongoBulkWriteError', code: 11000 });

      assert.equal(await User.countDocuments(), 1);
      assert.deepStrictEqual(users.map(user => user.isNew), [false, ...Array(documentCount - 1).fill(true)]);
      assert.deepStrictEqual(users.map(user => user.isModified('name')), [false, ...Array(documentCount - 1).fill(true)]);
      assert.deepStrictEqual(savedNames, ['duplicate']);

      users[1].name = 'recovered';
      await User.bulkSave(users.slice(1));
      assert.equal(await User.countDocuments(), documentCount);
      assert.ok(users.every(user => !user.isNew && !user.isModified()));
    });

    it('preserves unattempted updates after an ordered bulkSave error with an unchanged document', async() => {
      const userSchema = new Schema({ name: { type: String, unique: true } });
      const savedNames = [];
      userSchema.post('save', function() {
        savedNames.push(this.name);
      });
      const User = db.model('User', userSchema);
      await User.init();
      const users = await User.insertMany([
        { name: 'unchanged' },
        { name: 'first' },
        { name: 'second' },
        { name: 'third' }
      ]);

      users[1].name = 'duplicate';
      users[2].name = 'duplicate';
      users[3].name = 'pending';
      await assert.rejects(User.bulkSave(users, { ordered: true }), { name: 'MongoBulkWriteError', code: 11000 });

      assert.equal((await User.findById(users[1]._id)).name, 'duplicate');
      assert.equal((await User.findById(users[3]._id)).name, 'third');
      assert.deepStrictEqual(users.map(user => user.isModified('name')), [false, false, true, true]);
      assert.deepStrictEqual(savedNames, ['unchanged', 'duplicate']);

      users[2].name = 'recovered';
      await User.bulkSave(users.slice(2));
      assert.equal((await User.findById(users[2]._id)).name, 'recovered');
      assert.equal((await User.findById(users[3]._id)).name, 'pending');
    });

    it('uses operation order when an ordered bulkSave fails on a duplicate _id', async() => {
      const User = db.model('User', new Schema({ name: String }));
      const sharedId = new mongoose.Types.ObjectId();
      const users = [
        new User({ _id: sharedId, name: 'first' }),
        new User({ name: 'second' }),
        new User({ _id: sharedId, name: 'duplicate' }),
        new User({ name: 'unattempted' })
      ];

      await assert.rejects(User.bulkSave(users), { name: 'MongoBulkWriteError', code: 11000 });

      assert.equal(await User.countDocuments(), 2);
      assert.deepStrictEqual(users.map(user => user.isNew), [false, false, true, true]);
      assert.deepStrictEqual(users.map(user => user.isModified('name')), [false, false, true, true]);
    });

    it('preserves unattempted writes when ordered bulkSave mixes inserts and updates', async() => {
      const User = db.model('User', new Schema({ name: { type: String, unique: true } }));
      await User.init();
      const existing = await User.insertMany([{ name: 'unchanged' }, { name: 'original' }]);
      existing[1].name = 'pending';
      const inserted = new User({ name: 'new' });
      const duplicate = new User({ name: 'new' });
      const unattempted = new User({ name: 'last' });

      await assert.rejects(User.bulkSave([existing[0], inserted, duplicate, existing[1], unattempted]), {
        name: 'MongoBulkWriteError', code: 11000
      });

      assert.equal(inserted.isNew, false);
      assert.equal(duplicate.isNew, true);
      assert.equal(existing[1].isModified('name'), true);
      assert.equal(unattempted.isNew, true);
      await User.bulkSave([existing[1], unattempted]);
      assert.equal((await User.findById(existing[1]._id)).name, 'pending');
      assert.ok(await User.exists({ _id: unattempted._id }));
    });

    it('preserves unordered failures while saving later documents with a repeated _id', async() => {
      const savedNames = [];
      const userSchema = new Schema({ name: String });
      userSchema.post('save', function() {
        savedNames.push(this.name);
      });
      const User = db.model('User', userSchema);
      const existing = await User.create({ name: 'existing' });
      savedNames.length = 0;
      const sharedId = new mongoose.Types.ObjectId();
      const users = [
        existing,
        new User({ _id: sharedId, name: 'first' }),
        new User({ _id: sharedId, name: 'duplicate' }),
        new User({ name: 'last' })
      ];

      await assert.rejects(User.bulkSave(users, { ordered: false }), { name: 'MongoBulkWriteError', code: 11000 });

      assert.equal(await User.countDocuments(), 3);
      assert.deepStrictEqual(users.map(user => user.isNew), [false, false, true, false]);
      assert.deepStrictEqual(users.map(user => user.isModified('name')), [false, false, true, false]);
      assert.deepStrictEqual(savedNames, ['existing', 'first', 'last']);

      users[2]._id = new mongoose.Types.ObjectId();
      await User.bulkSave([users[2]], { ordered: false });
      assert.equal(await User.countDocuments(), users.length);
    });

    it('updates successful document state with multiple unordered write errors and 25 documents', async() => {
      const userSchema = new Schema({
        name: { type: String, unique: true }
      });

      const User = db.model('User', userSchema);
      await User.init();
      await User.create([{ name: 'duplicate-1' }, { name: 'duplicate-2' }]);

      const users = [
        new User({ name: 'duplicate-1' }),
        new User({ name: 'duplicate-2' }),
        ...Array.from({ length: 23 }, (_, i) => new User({ name: `success-${i}` }))
      ];
      const err = await User.bulkSave(users, { ordered: false }).then(() => null, err => err);

      assert.equal(err.name, 'MongoBulkWriteError');
      assert.equal(err.writeErrors.length, 2);
      assert.deepEqual(users.map(user => user.isNew), [true, true, ...Array(23).fill(false)]);
    });
    it('triggers pre/post-save hooks', async() => {

      const userSchema = new Schema({
        name: String,
        age: Number
      });

      let preSaveCallCount = 0;
      let postSaveCallCount = 0;

      userSchema.pre('save', function() {
        preSaveCallCount++;
      });
      userSchema.post('save', function() {
        postSaveCallCount++;
      });

      const User = db.model('User', userSchema);

      const user1 = new User({ name: 'Sam1' });
      const user2 = new User({ name: 'Sam2' });


      await User.bulkSave([user1, user2]);
      assert.equal(preSaveCallCount, 2);
      assert.equal(postSaveCallCount, 2);

    });
    it('calls pre-save before actually saving', async() => {

      const userSchema = new Schema({ name: String });


      userSchema.pre('save', function() {
        this.name = 'name from pre-save';
      });

      const User = db.model('User', userSchema);

      const user1 = new User({ name: 'Sam1' });
      const user2 = new User({ name: 'Sam2' });


      await User.bulkSave([user1, user2]);

      const usersFromDatabase = await User.find({ _id: { $in: [user1._id, user2._id] } }).sort('_id');
      assert.equal(usersFromDatabase[0].name, 'name from pre-save');
      assert.equal(usersFromDatabase[1].name, 'name from pre-save');

    });
    it('works if some document is not modified (gh-10437)', async() => {
      const userSchema = new Schema({
        name: String
      });

      const User = db.model('User', userSchema);


      const user = await User.create({ name: 'Hafez' });

      const err = await User.bulkSave([user]).then(() => null, err => err);
      assert.ok(err == null);

    });
    it('should error if no documents were inserted or updated (gh-14763)', async function() {
      const fooSchema = new mongoose.Schema({
        bar: { type: Number }
      }, { optimisticConcurrency: true });
      const TestModel = db.model('Test', fooSchema);

      const foo = await TestModel.create({
        bar: 0
      });

      // update 1
      foo.bar = 1;
      await foo.save();

      // parallel update
      const fooCopy = await TestModel.findById(foo._id);
      fooCopy.bar = 99;
      await fooCopy.save();

      foo.bar = 2;
      const err = await TestModel.bulkSave([foo]).then(() => null, err => err);
      assert.equal(err.name, 'MongooseBulkSaveIncompleteError');
      assert.equal(err.numDocumentsNotUpdated, 1);
    });
    it('should error if not all documents were inserted or updated (gh-14763)', async function() {
      const fooSchema = new mongoose.Schema({
        bar: { type: Number }
      }, { optimisticConcurrency: true });
      const TestModel = db.model('Test', fooSchema);

      const errorDoc = await TestModel.create({ bar: 0 });
      const okDoc = await TestModel.create({ bar: 0 });

      // update 1
      errorDoc.bar = 1;
      await errorDoc.save();

      // parallel update
      const errorDocCopy = await TestModel.findById(errorDoc._id);
      errorDocCopy.bar = 99;
      await errorDocCopy.save();

      errorDoc.bar = 2;
      okDoc.bar = 2;
      const err = await TestModel.bulkSave([errorDoc, okDoc]).then(() => null, err => err);
      assert.equal(err.name, 'MongooseBulkSaveIncompleteError');
      assert.equal(err.numDocumentsNotUpdated, 1);

      const updatedOkDoc = await TestModel.findById(okDoc._id);
      assert.equal(updatedOkDoc.bar, 2);
    });
    it('should error if there is a validation error', async function() {
      const fooSchema = new mongoose.Schema({
        bar: { type: Number }
      }, { optimisticConcurrency: true });
      const TestModel = db.model('Test', fooSchema);

      const docs = [
        new TestModel({ bar: 42 }),
        new TestModel({ bar: 'taco' })
      ];
      const err = await TestModel.bulkSave(docs).then(() => null, err => err);
      assert.equal(err.name, 'ValidationError');

      // bulkSave() does not save any documents if any documents fail validation
      const fromDb = await TestModel.find();
      assert.equal(fromDb.length, 0);
    });
    it('Using bulkSave should not trigger an error (gh-11071)', async function() {

      const pairSchema = mongoose.Schema({
        name: String,
        timestamp: String
      }, { versionKey: false });

      const model = db.model('test', pairSchema);
      const tests = [
        { name: 't1', timestamp: Date.now() },
        { name: 't2', timestamp: Date.now() },
        { name: 't3', timestamp: Date.now() },
        { name: 't4', timestamp: Date.now() }
      ];

      await model.insertMany(tests, {
        ordered: false
      });
      const entries = await model.find({});
      for (const p of entries) {
        p.timestamp = Date.now();
      }

      const res = await model.bulkSave(entries);
      assert.ok(res);
    });

    it('accepts `timestamps: false` (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String }
      }, { timestamps: true });

      const User = db.model('User', userSchema);
      const newUser = new User({ name: 'Sam' });

      const userToUpdate = await User.create({ name: 'Hafez', createdAt: new Date('1994-12-04'), updatedAt: new Date('1994-12-04') });
      userToUpdate.name = 'John Doe';

      // Act
      await User.bulkSave([newUser, userToUpdate], { timestamps: false });


      // Assert
      const createdUserPersistedInDB = await User.findOne({ _id: newUser._id });
      assert.deepStrictEqual(newUser.createdAt, undefined);
      assert.deepStrictEqual(newUser.updatedAt, undefined);

      assert.deepStrictEqual(createdUserPersistedInDB.createdAt, undefined);
      assert.deepStrictEqual(createdUserPersistedInDB.updatedAt, undefined);
      assert.deepStrictEqual(userToUpdate.createdAt, new Date('1994-12-04'));
      assert.deepStrictEqual(userToUpdate.updatedAt, new Date('1994-12-04'));
    });

    it('accepts `timestamps: true` (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      }, { timestamps: true });

      const User = db.model('User', userSchema);

      const newUser = new User({ name: 'Hafez' });
      const userToUpdate = await User.create({ name: 'Hafez' });
      userToUpdate.name = 'John Doe';

      // Act
      await User.bulkSave([newUser, userToUpdate], { timestamps: true });

      // Assert
      assert.ok(newUser.createdAt);
      assert.ok(newUser.updatedAt);
      assert.ok(userToUpdate.createdAt);
      assert.ok(userToUpdate.updatedAt);
    });

    it('`timestamps` has `undefined` as default value (gh-12059)', async() => {
      // Arrange
      const userSchema = new Schema({
        name: { type: String, minLength: 5 }
      }, { timestamps: true });

      const User = db.model('User', userSchema);

      const newUser = new User({ name: 'Hafez' });
      const userToUpdate = await User.create({ name: 'Hafez' });
      userToUpdate.name = 'John Doe';

      // Act
      await User.bulkSave([newUser, userToUpdate]);

      // Assert
      assert.ok(newUser.createdAt);
      assert.ok(newUser.updatedAt);
      assert.ok(userToUpdate.createdAt);
      assert.ok(userToUpdate.updatedAt);
    });

    it('respects `$timestamps()` (gh-12117)', async function() {
      // Arrange
      const userSchema = new Schema({ name: String }, { timestamps: true });

      const User = db.model('User', userSchema);

      const newUser1 = new User({ name: 'John' });
      const newUser2 = new User({ name: 'Bill' });

      newUser2.$timestamps(false);

      // Act
      await User.bulkSave([newUser1, newUser2]);

      // Assert
      assert.ok(newUser1.createdAt);
      assert.ok(newUser1.updatedAt);
      assert.ok(!newUser2.createdAt);
      assert.ok(!newUser2.updatedAt);
    });

    describe('documents with no changes that are not in the database (gh-16713)', function() {
      const operationListeners = [];
      const extraConnections = [];
      const cacheHexString = mongoose.Types.ObjectId.cacheHexString;

      afterEach(async function() {
        mongoose.Types.ObjectId.cacheHexString = cacheHexString;
        for (const { connection, listener } of operationListeners.splice(0)) {
          connection.off('operation-start', listener);
        }
        await Promise.all(extraConnections.splice(0).map(connection => connection.close()));
      });

      it('rejects when the only document is not in the database', async function() {
        // Arrange
        const { Account } = createTestContext();
        const [deleted] = await Account.insertMany([{ name: 'deleted' }]);
        await Account.collection.deleteOne({ _id: deleted._id });

        // Act
        const err = await Account.bulkSave([deleted]).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.deepStrictEqual(err.filter, { _id: deleted._id });
        assert.strictEqual(err.numAffected, 0);
      });

      it('stops an ordered bulkSave at the first document that is not in the database', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [unchanged, deleted, renamed] = await Account.insertMany([
          { name: 'unchanged' },
          { name: 'deleted' },
          { name: 'original' }
        ]);
        await Account.collection.deleteOne({ _id: deleted._id });
        renamed.name = 'renamed';
        const inserted = new Account({ name: 'inserted' });
        const unattempted = new Account({ name: 'unattempted' });

        // Act
        const err = await Account.bulkSave([unchanged, inserted, deleted, renamed, unattempted]).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.deepStrictEqual(err.filter, { _id: deleted._id });
        const storedNames = (await Account.find().sort({ name: 1 })).map(account => account.name);
        assert.deepStrictEqual(storedNames, ['inserted', 'original', 'unchanged']);
        assert.deepStrictEqual([inserted.isNew, unattempted.isNew], [false, true]);
        assert.strictEqual(renamed.isModified('name'), true);
        assert.deepStrictEqual(savedNames, ['unchanged', 'inserted']);
      });

      it('runs every write of an unordered bulkSave before it rejects', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [deleted, counter] = await Account.insertMany([{ name: 'deleted' }, { name: 'counter' }]);
        await Account.collection.deleteOne({ _id: deleted._id });
        counter.$inc('visits', 1);
        const inserted = new Account({ name: 'inserted' });

        // Act
        const err = await Account.bulkSave([deleted, counter, inserted], { ordered: false }).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.deepStrictEqual(err.filter, { _id: deleted._id });
        assert.strictEqual((await Account.findById(counter._id)).visits, 1);
        assert.ok(await Account.exists({ _id: inserted._id }));
        assert.strictEqual(counter.isModified(), false);
        assert.strictEqual(inserted.isNew, false);
        assert.deepStrictEqual(savedNames, ['counter', 'inserted']);
      });

      it('rejects with the first missing document of an unordered bulkSave with 25 documents', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [firstDeleted, secondDeleted] = await Account.insertMany([{ name: 'first deleted' }, { name: 'second deleted' }]);
        await Account.collection.deleteMany({});
        const inserted = Array.from({ length: 23 }, (_, i) => new Account({ name: `inserted-${i}` }));
        const accounts = [inserted[0], firstDeleted, ...inserted.slice(1), secondDeleted];

        // Act
        const err = await Account.bulkSave(accounts, { ordered: false }).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.deepStrictEqual(err.filter, { _id: firstDeleted._id });
        assert.strictEqual(await Account.countDocuments(), inserted.length);
        assert.ok(inserted.every(account => !account.isNew));
        assert.deepStrictEqual(savedNames, inserted.map(account => account.name));
      });

      it('keeps the write error of an unordered bulkSave and skips the missing document', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [existing, deleted] = await Account.insertMany([{ name: 'existing' }, { name: 'deleted' }]);
        await Account.collection.deleteOne({ _id: deleted._id });
        const duplicate = new Account({ _id: existing._id, name: 'duplicate' });
        const inserted = new Account({ name: 'inserted' });

        // Act
        const err = await Account.bulkSave([duplicate, deleted, inserted], { ordered: false }).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'MongoBulkWriteError');
        assert.deepStrictEqual([duplicate.isNew, inserted.isNew], [true, false]);
        assert.deepStrictEqual(savedNames, ['inserted']);
      });

      it('finds a document with no changes that a write of the same unordered bulkSave stores', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [restored] = await Account.insertMany([{ name: 'restored' }]);
        await Account.collection.deleteOne({ _id: restored._id });
        const replacement = new Account({ _id: restored._id, name: 'replacement' });

        // Act
        await Account.bulkSave([restored, replacement], { ordered: false });

        // Assert
        assert.deepStrictEqual(savedNames, ['restored', 'replacement']);
      });

      it('marks the written documents of an unordered bulkSave as saved when the read fails', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        const [existing] = await Account.insertMany([{ name: 'existing' }]);
        existing.$where = { $unknownOperator: 1 };
        const inserted = new Account({ name: 'inserted' });

        // Act
        const err = await Account.bulkSave([existing, inserted], { ordered: false }).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'MongoServerError');
        assert.strictEqual(inserted.isNew, false);
        assert.deepStrictEqual(savedNames, ['inserted']);
      });

      it('applies `$where` to a document with no changes', async function() {
        // Arrange
        const { Account } = createTestContext();
        const [active, archived] = await Account.insertMany([
          { name: 'active', status: 'active' },
          { name: 'archived', status: 'archived' }
        ]);
        active.$where = { status: 'active' };
        archived.$where = { status: 'active' };

        // Act
        const err = await Account.bulkSave([active, archived]).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.deepStrictEqual(err.filter, { _id: archived._id, status: 'active' });
      });

      const distinctIdCases = [
        { description: 'a string _id and a number _id that print the same', existingId: 1, deletedId: '1' },
        { description: 'two object _id values', existingId: { tenant: 1 }, deletedId: { tenant: 2 } },
        {
          description: 'two Binary _id values with different subtypes when the connection promotes buffers',
          existingId: new mongoose.mongo.Binary(Buffer.from('account'), 128),
          deletedId: new mongoose.mongo.Binary(Buffer.from('account'), 0),
          connectionOptions: { promoteBuffers: true }
        }
      ];
      for (const { description, existingId, deletedId, connectionOptions } of distinctIdCases) {
        it(`tells apart ${description}`, async function() {
          // Arrange
          const { Account } = createTestContext({ idType: Schema.Types.Mixed, connectionOptions });
          const [existing, deleted] = await Account.insertMany([
            { _id: existingId, name: 'existing' },
            { _id: deletedId, name: 'deleted' }
          ]);
          await Account.collection.deleteOne({ _id: deletedId });

          // Act
          const err = await Account.bulkSave([existing, deleted]).then(() => null, err => err);

          // Assert
          assert.equal(err?.name, 'DocumentNotFoundError');
          assert.deepStrictEqual(err.filter, { _id: deletedId });
        });
      }

      it('finds a document through a connection that returns raw BSON', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext({ connectionOptions: { raw: true } });
        const accounts = await Account.insertMany([{ name: 'existing' }]);

        // Act
        await Account.bulkSave(accounts);

        // Assert
        assert.deepStrictEqual(savedNames, ['existing']);
      });

      it('finds a document whose ObjectId caches an uppercase hex string', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext();
        mongoose.Types.ObjectId.cacheHexString = true;
        const _id = new mongoose.Types.ObjectId('ABCDEF0123456789ABCDEF01');
        const accounts = await Account.insertMany([{ _id, name: 'existing' }]);

        // Act
        await Account.bulkSave(accounts);

        // Assert
        assert.deepStrictEqual(savedNames, ['existing']);
      });

      it('ignores the session of a document that another client loaded', async function() {
        // Arrange
        const { Account } = createTestContext();
        const { Account: OtherAccount } = createTestContext({ connectionOptions: {} });
        const session = await OtherAccount.startSession();
        const [existing] = await OtherAccount.insertMany([{ name: 'existing' }], { session });
        const inserted = new Account({ name: 'inserted' });

        // Act
        await Account.bulkSave([existing, inserted]);

        // Assert
        assert.strictEqual(inserted.isNew, false);
      });

      it('checks documents whose _id values do not fit in one command', async function() {
        // Arrange
        const { Account, savedNames } = createTestContext({ idType: String });
        const megabyte = 'x'.repeat(1024 * 1024);
        const accounts = await Account.insertMany(Array.from({ length: 18 }, (_, i) => ({ _id: `${megabyte}-${i}`, name: `account-${i}` })));

        // Act
        await Account.bulkSave(accounts);

        // Assert
        assert.strictEqual(savedNames.length, accounts.length);
      });

      const sharedReadCases = [
        { description: 'ObjectId', idType: Schema.Types.ObjectId, createId: () => new mongoose.Types.ObjectId() },
        { description: 'String', idType: String, createId: i => `account-${i}` },
        { description: 'Number', idType: Number, createId: i => i },
        { description: 'UUID', idType: Schema.Types.UUID, createId: () => new mongoose.Types.UUID() },
        { description: 'Buffer', idType: Buffer, createId: i => Buffer.from(`account-${i}`) }
      ];
      for (const { description, idType, createId } of sharedReadCases) {
        it(`checks the documents with no changes in one read when _id is ${description}`, async function() {
          // Arrange
          const { Account, recordOperations } = createTestContext({ idType });
          const accounts = await Account.insertMany(Array.from({ length: 3 }, (_, i) => ({ _id: createId(i), name: `account-${i}` })));
          const operations = recordOperations();

          // Act
          await Account.bulkSave(accounts);

          // Assert
          assert.strictEqual(operations.length, 1);
        });
      }

      it('finds each missing document of an unordered bulkSave in one read', async function() {
        // Arrange
        const { Account, recordOperations } = createTestContext();
        const accounts = await Account.insertMany([{ name: 'first' }, { name: 'second' }, { name: 'third' }]);
        await Account.collection.deleteMany({});
        const operations = recordOperations();

        // Act
        const err = await Account.bulkSave(accounts, { ordered: false }).then(() => null, err => err);

        // Assert
        assert.equal(err?.name, 'DocumentNotFoundError');
        assert.strictEqual(operations.length, 1);
      });

      it('reads a document with `$where` on its own and the other documents in one read', async function() {
        // Arrange
        const { Account, recordOperations } = createTestContext();
        const accounts = await Account.insertMany([
          { name: 'first' },
          { name: 'active', status: 'active' },
          { name: 'last' }
        ]);
        accounts[1].$where = { status: 'active' };
        const operations = recordOperations();

        // Act
        await Account.bulkSave(accounts);

        // Assert
        assert.strictEqual(operations.length, 2);
      });

      it('sends no read when each document has a write', async function() {
        // Arrange
        const { Account, recordOperations } = createTestContext();
        const [renamed] = await Account.insertMany([{ name: 'original' }]);
        renamed.name = 'renamed';
        const operations = recordOperations();

        // Act
        await Account.bulkSave([renamed, new Account({ name: 'inserted' })]);

        // Assert
        assert.deepStrictEqual(operations, ['bulkWrite']);
      });

      function createTestContext({ idType, connectionOptions } = {}) {
        const connection = connectionOptions == null ? db : start(connectionOptions);
        if (connection !== db) {
          extraConnections.push(connection);
        }
        const savedNames = [];
        const accountSchema = new Schema({
          name: String,
          status: String,
          visits: { type: Number, default: 0 }
        });
        if (idType != null) {
          accountSchema.add({ _id: idType });
        }
        accountSchema.post('save', function() {
          savedNames.push(this.name);
        });
        const Account = connection.model('Account', accountSchema);

        return { Account, savedNames, recordOperations };

        function recordOperations() {
          const operations = [];
          const listener = ({ collectionName, method }) => {
            if (collectionName === Account.collection.name) {
              operations.push(method);
            }
          };
          operationListeners.push({ connection, listener });
          connection.on('operation-start', listener);
          return operations;
        }
      }
    });
  });

  describe('Setting the explain flag', function() {
    it('should give an object back rather than a boolean (gh-8275)', async function() {

      const MyModel = db.model('Character', mongoose.Schema({
        name: String,
        age: Number,
        rank: String
      }));

      await MyModel.create([
        { name: 'Jean-Luc Picard', age: 59, rank: 'Captain' },
        { name: 'William Riker', age: 29, rank: 'Commander' },
        { name: 'Deanna Troi', age: 28, rank: 'Lieutenant Commander' },
        { name: 'Geordi La Forge', age: 29, rank: 'Lieutenant' },
        { name: 'Worf', age: 24, rank: 'Lieutenant' }
      ]);
      const res = await MyModel.exists({}, { explain: true });

      assert.equal(typeof res, 'object');

    });
  });

  it('saves all error object properties to paths with type `Mixed` (gh-10126)', async() => {

    const userSchema = new Schema({ err: Schema.Types.Mixed });

    const User = db.model('User', userSchema);

    const err = new Error('I am a bad error');
    err.metadata = { reasons: ['Cloudflare is down', 'DNS'] };

    const user = await User.create({ err });
    const userFromDB = await User.findOne({ _id: user._id });

    assertErrorProperties(user);
    assertErrorProperties(userFromDB);


    function assertErrorProperties(user) {
      assert.equal(user.err.message, 'I am a bad error');
      assert.ok(user.err.stack);
      assert.deepEqual(user.err.metadata, { reasons: ['Cloudflare is down', 'DNS'] });
    }

  });

  it('casts ObjectIds with `ref` in schema when calling `hydrate()` (gh-11052)', async function() {
    const authorSchema = new Schema({
      name: String
    });
    const bookSchema = new Schema({
      author: { type: 'ObjectId', required: true, ref: 'Author' }
    });

    const Book = db.model('Book', bookSchema);
    const Author = db.model('Author', authorSchema);
    const entry = await Author.create({
      name: 'John'
    });

    const book = Book.hydrate({
      author: entry.id
    });

    assert.ok(book.author instanceof mongoose.Types.ObjectId);
  });

  it('respects `hydrate()` projection (gh-11375)', function() {
    const PieSchema = Schema({ filling: String, hoursToMake: Number, tasteRating: Number });
    const Test = db.model('Test', PieSchema);
    const doc = Test.hydrate({ filling: 'cherry', hoursToMake: 2 }, { filling: 1 });

    assert.equal(doc.filling, 'cherry');
    assert.equal(doc.hoursToMake, null);
  });

  it('supports setters option for `hydrate()` (gh-11653)', function() {
    const schema = Schema({
      text: {
        type: String,
        set: v => v.toLowerCase()
      }
    });
    const Test = db.model('Test', schema);

    const doc = Test.hydrate({ text: 'FOOBAR' }, null, { setters: true });
    assert.equal(doc.text, 'foobar');
  });

  it('supports virtuals option for `hydrate()` (gh-15627)', function() {
    // 2) virtual in a document array
    const arrSchema = new Schema({
      value: String
    });
    arrSchema.virtual('valueLower');

    // 3) virtual in a subdocument
    const nestedSchema = new Schema({
      foo: String
    });
    nestedSchema.virtual('fooRev');

    // 4) virtual in a map of subdocuments
    const mapSubSchema = new Schema({
      v: String
    }, { _id: false });
    mapSubSchema.virtual('vDouble');

    const schema = Schema({
      name: String,
      nested: nestedSchema,
      arr: [arrSchema],
      map: {
        type: Map,
        of: mapSubSchema
      },
      friendId: {
        type: mongoose.Schema.Types.ObjectId
      }
    }, { toObject: { virtuals: true }, toJSON: { virtuals: true } });

    // 1) top-level virtual
    schema.virtual('topLevel');

    // 5) top-level populated virtual
    schema.virtual('friend', {
      ref: 'TestUser',
      localField: 'friendId',
      foreignField: '_id',
      justOne: true
    });

    db.model('User', new Schema({
      _id: mongoose.Schema.Types.ObjectId,
      username: String
    }));

    const TestModel = db.model('Test', schema);

    const userId = new mongoose.Types.ObjectId();

    // Hydrate with various virtuals in the raw object
    const doc = TestModel.hydrate({
      name: 'Bill',
      topLevel: 'test top level virtual',
      arr: [
        { value: 'FOO', valueLower: 'foo' },
        { value: 'BAR', valueLower: 'bar' }
      ],
      nested: { foo: 'baz', fooRev: 'zab' },
      map: {
        first: { v: 'ab', vDouble: 'abab' },
        second: { v: 'xy', vDouble: 'xyxy' }
      },
      friendId: userId,
      friend: { _id: userId, username: 'Populated Friend' }
    }, null, { virtuals: true }); // ensure virtuals:true here

    // 1) Top-level virtual
    assert.equal(doc.name, 'Bill');
    assert.equal(doc.topLevel, 'test top level virtual');
    assert.strictEqual(doc.toObject().topLevel, 'test top level virtual');

    // 2) Document array virtuals
    assert.equal(doc.arr.length, 2);
    assert.equal(doc.arr[0].value, 'FOO');
    assert.equal(doc.arr[0].valueLower, 'foo');
    assert.strictEqual(doc.arr[0].toObject().valueLower, 'foo');
    assert.equal(doc.arr[1].value, 'BAR');
    assert.equal(doc.arr[1].valueLower, 'bar');
    assert.strictEqual(doc.arr[1].toObject().valueLower, 'bar');

    // 3) Virtual in subdocument
    assert.ok(doc.nested);
    assert.equal(doc.nested.foo, 'baz');
    assert.equal(doc.nested.fooRev, 'zab');
    assert.strictEqual(doc.nested.toObject().fooRev, 'zab');

    // 4) Virtual in map of subdocuments
    assert.ok(doc.map instanceof Map);
    assert.equal(doc.map.get('first').v, 'ab');
    assert.equal(doc.map.get('first').vDouble, 'abab');
    assert.strictEqual(doc.map.get('first').toObject().vDouble, 'abab');
    assert.equal(doc.map.get('second').v, 'xy');
    assert.equal(doc.map.get('second').vDouble, 'xyxy');
    assert.strictEqual(doc.map.get('second').toObject().vDouble, 'xyxy');

    // 5) Top-level populated virtual
    assert.equal(doc.friendId.toString(), userId.toString());
    assert.ok(doc.friend);
    assert.equal(doc.friend._id.toString(), userId.toString());
    assert.equal(doc.friend.username, 'Populated Friend');

    assert.throws(
      () => TestModel.hydrate({}, null, { virtuals: true, hydratedPopulatedDocs: false }),
      /Cannot set `hydratedPopulatedDocs` option to false if `virtuals` option is truthy/
    );
  });

  it('sets index collation based on schema collation (gh-7621)', async function() {
    let testSchema = new Schema(
      { name: { type: String, index: true } }
    );
    let Test = db.model('Test', testSchema);

    await Test.init();

    let indexes = await Test.collection.listIndexes().toArray();
    assert.strictEqual(indexes.length, 2);
    assert.deepEqual(indexes[1].key, { name: 1 });
    // `indexes[1].collation` will be `undefined` in MongoDB server 8.x
    // but will be `{ locale: 'simple' }` in MongoDB server 9.x.
    // This test does not switch on the MongoDB server version because
    // `{ locale: 'simple' }` is the default collation behavior in all
    // supported versions of MongoDB server, so even if the server starts
    // reporting `{ locale: 'simple' }` in MongoDB server 8, that
    // is still correct for the purposes of this test.
    if (indexes[1].collation) {
      assert.deepEqual(indexes[1].collation, { locale: 'simple' });
    } else {
      assert.equal(indexes[1].collation, undefined);
    }

    db.deleteModel(/Test/);
    testSchema = new Schema(
      { name: { type: String, index: true } },
      { collation: { locale: 'en' }, autoIndex: false }
    );
    Test = db.model('Test', testSchema);

    await Test.init();
    await Test.syncIndexes();

    indexes = await Test.collection.listIndexes().toArray();
    assert.strictEqual(indexes.length, 2);
    assert.deepEqual(indexes[1].key, { name: 1 });
    assert.strictEqual(indexes[1].collation.locale, 'en');
  });

  describe('Model.applyDefaults (gh-11945)', function() {
    it('applies defaults to POJOs', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        name: {
          type: String,
          default: 'John Smith'
        },
        age: {
          type: Number,
          default: 29
        },
        nestedName: {
          first: {
            type: String,
            default: 'John'
          },
          last: {
            type: String,
            default: 'Smith'
          },
          middle: {
            type: String,
            default: ''
          }
        },
        subdoc: {
          type: mongoose.Schema({
            _id: false,
            test: {
              type: String,
              default: 'subdoc default'
            }
          }),
          default: () => ({})
        },
        docArr: [{
          _id: false,
          test: {
            type: String,
            default: 'doc array default'
          }
        }]
      }));

      const obj = { age: 31, nestedName: { middle: 'James' }, docArr: [{}] };
      Test.applyDefaults(obj);

      assert.deepStrictEqual(obj, {
        name: 'John Smith',
        age: 31,
        nestedName: { first: 'John', last: 'Smith', middle: 'James' },
        subdoc: {
          test: 'subdoc default'
        },
        docArr: [{
          test: 'doc array default'
        }]
      });
    });

    it('does not replace explicitly null nested paths on POJOs', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        profile: {
          country: { type: String, default: 'US' },
          name: { type: String, default: 'guest' }
        },
        settings: {
          locale: { zone: { type: String, default: 'UTC' } },
          theme: { type: String, default: 'light' }
        }
      }));

      const obj = { profile: null, settings: { locale: null } };
      const expected = { profile: null, settings: { locale: null, theme: 'light' } };
      assert.deepStrictEqual(Test.hydrate(obj).toObject(), expected);
      assert.strictEqual(Test.applyDefaults(obj), obj);
      assert.deepStrictEqual(obj, expected);

      const missing = { profile: undefined, settings: { locale: undefined } };
      Test.applyDefaults(missing);
      assert.deepStrictEqual(missing, {
        profile: { country: 'US', name: 'guest' },
        settings: { locale: { zone: 'UTC' }, theme: 'light' }
      });
    });

    it('preserves null nested paths inside subdocuments and document arrays', function() {
      const childSchema = mongoose.Schema({
        _id: false,
        profile: { country: { type: String, default: 'US' } }
      });
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        child: childSchema,
        children: [childSchema]
      }));

      const obj = {
        child: { profile: null },
        children: [{ profile: null }, {}, { profile: { country: null } }]
      };
      const expected = {
        child: { profile: null },
        children: [{ profile: null }, { profile: { country: 'US' } }, { profile: { country: null } }]
      };

      assert.deepStrictEqual(Test.hydrate(obj).toObject(), expected);
      assert.strictEqual(Test.applyDefaults(obj), obj);
      assert.deepStrictEqual(obj, expected);
    });

    it('applies defaults to documents', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        name: {
          type: String,
          default: 'John Smith'
        },
        age: {
          type: Number,
          default: 29
        },
        nestedName: {
          first: {
            type: String,
            default: 'John'
          },
          last: {
            type: String,
            default: 'Smith'
          },
          middle: {
            type: String,
            default: ''
          }
        },
        subdoc: {
          type: mongoose.Schema({
            _id: false,
            test: {
              type: String,
              default: 'subdoc default'
            }
          }),
          default: () => ({})
        },
        docArr: [{
          _id: false,
          test: {
            type: String,
            default: 'doc array default'
          }
        }]
      }));

      const obj = { age: 31, nestedName: { middle: 'James' }, docArr: [{}] };
      const doc = new Test(obj, null, { defaults: false });
      Test.applyDefaults(doc);

      assert.deepStrictEqual(doc.toObject(), {
        name: 'John Smith',
        age: 31,
        nestedName: { first: 'John', last: 'Smith', middle: 'James' },
        subdoc: {
          test: 'subdoc default'
        },
        docArr: [{
          test: 'doc array default'
        }]
      });
    });
  });

  describe('castObject() (gh-11945)', function() {
    it('casts values', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        num: Number,
        nested: {
          num: Number
        },
        subdoc: {
          type: mongoose.Schema({
            _id: false,
            num: Number
          }),
          default: () => ({})
        },
        docArr: [{
          _id: false,
          num: Number
        }]
      }));

      const obj = {
        num: '1',
        nested: { num: '2' },
        subdoc: { num: '3' },
        docArr: [{ num: '4' }]
      };
      const ret = Test.castObject(obj);
      assert.deepStrictEqual(ret, {
        num: 1,
        nested: { num: 2 },
        subdoc: { num: 3 },
        docArr: [{ num: 4 }]
      });
    });

    it('throws if cannot cast', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        num: Number,
        nested: {
          num: Number
        },
        subdoc: {
          type: mongoose.Schema({
            _id: false,
            num: Number
          })
        },
        docArr: [{
          _id: false,
          num: Number
        }]
      }));

      const obj = {
        num: 'foo',
        nested: { num: 'bar' },
        subdoc: { num: 'baz' },
        docArr: [{ num: 'qux' }]
      };
      let error;
      try {
        Test.castObject(obj);
      } catch (err) {
        error = err;
      }
      assert.ok(error);
      assert.equal(error.errors['num'].name, 'CastError');
      assert.equal(error.errors['nested.num'].name, 'CastError');
      assert.equal(error.errors['subdoc.num'].name, 'CastError');
      assert.equal(error.errors['docArr.0.num'].name, 'CastError');
    });
    it('should not throw an error if `ignoreCastErrors` is set (gh-12156)', function() {
      const Test = db.model('Test', mongoose.Schema({
        _id: false,
        num: Number,
        nested: {
          num: Number
        },
        subdoc: {
          type: mongoose.Schema({
            _id: false,
            num: Number
          }),
          default: () => ({})
        },
        docArr: [{
          _id: false,
          num: Number
        }]
      }));

      const obj = {
        num: 'not a number',
        nested: { num: '2' },
        subdoc: { num: 'not a number' },
        docArr: [{ num: '4' }]
      };
      const ret = Test.castObject(obj, { ignoreCastErrors: true });
      assert.deepStrictEqual(ret, { nested: { num: 2 }, docArr: [{ num: 4 }] });
    });
    it('handles discriminators (gh-15075)', async function() {
      // Create the base shape schema
      const shapeSchema = new mongoose.Schema({ name: String }, {
        discriminatorKey: 'kind',
        _id: false
      });

      // Main schema with shape array
      const schema = new mongoose.Schema({
        shape: [shapeSchema]
      });

      // Circle discriminator
      schema
        .path('shape')
        .discriminator('Circle', new mongoose.Schema({
          radius: {
            type: mongoose.Schema.Types.Number,
            required: true
          }
        }, { _id: false }));

      // PropertyPath schema for Square
      const propertyPathSchema = new mongoose.Schema({
        property: {
          type: mongoose.Schema.Types.String,
          required: true
        },
        path: {
          type: mongoose.Schema.Types.String,
          required: true
        }
      }, { _id: false });

      // Square discriminator
      schema
        .path('shape')
        .discriminator(
          'Square',
          new mongoose.Schema({
            propertyPaths: {
              type: [propertyPathSchema],
              required: true
            }
          }, { _id: false })
        );

      const TestModel = db.model('Test', schema);

      const circle = { shape: [{ kind: 'Circle', radius: '5' }] };
      const square = { shape: [{ kind: 'Square', propertyPaths: [{ property: 42 }] }] };

      assert.deepStrictEqual(
        TestModel.castObject(circle).shape[0],
        { kind: 'Circle', radius: 5 }
      );
      assert.deepStrictEqual(
        TestModel.castObject(square).shape[0],
        { kind: 'Square', propertyPaths: [{ property: '42' }] }
      );

      const square2 = { shape: [{ kind: 'Square', propertyPaths: {} }] };
      assert.deepStrictEqual(
        TestModel.castObject(square2).shape[0],
        { kind: 'Square', propertyPaths: [{}] }
      );
    });
    it('handles castNonArrays when document array is set to non-array value (gh-15075)', function() {
      const sampleSchema = new mongoose.Schema({
        sampleArray: {
          type: [new mongoose.Schema({ name: String })],
          castNonArrays: false
        }
      });
      const Test = db.model('Test', sampleSchema);

      const obj = { sampleArray: { name: 'Taco' } };
      assert.throws(() => Test.castObject(obj), /Tried to set nested object field `sampleArray` to primitive value/);
    });
    it('handles document arrays (gh-15164)', function() {
      const barSchema = new mongoose.Schema({
        foo: {
          type: mongoose.Schema.Types.String,
          required: true
        }
      }, { _id: false });

      const fooSchema = new mongoose.Schema({
        bars: {
          type: [barSchema],
          required: true
        }
      });

      const Test = db.model('Test', fooSchema);

      let obj = Test.castObject({ bars: [] });
      assert.deepStrictEqual(obj.bars, []);

      obj = Test.castObject({ bars: [{ foo: 'bar' }] });
      assert.deepStrictEqual(obj.bars, [{ foo: 'bar' }]);
    });
  });

  it('works if passing class that extends Document to `loadClass()` (gh-12254)', async function() {
    const DownloadJobSchema = new mongoose.Schema({ test: String });

    class B extends mongoose.Document {
      get foo() { return 'bar'; }

      bar() { return 'baz'; }
    }

    DownloadJobSchema.loadClass(B);

    let Test = db.model('Test', DownloadJobSchema);

    const { _id } = await Test.create({ test: 'value' });
    let doc = await Test.findById(_id);
    assert.ok(doc);
    assert.equal(doc.foo, 'bar');
    assert.equal(doc.test, 'value');
    assert.equal(doc.bar(), 'baz');

    db.deleteModel(/Test/);
    Test = db.model('Test', { job: DownloadJobSchema });

    await Test.deleteMany({});
    await Test.create({ _id, job: { test: 'value' } });
    doc = await Test.findById(_id);
    assert.ok(doc);
    assert.equal(doc.job.foo, 'bar');
    assert.equal(doc.job.test, 'value');
    assert.equal(doc.job.bar(), 'baz');
  });

  it('handles shared schema methods (gh-12423)', async function() {
    const sharedSubSchema = new mongoose.Schema({
      name: {
        type: String
      }
    });

    sharedSubSchema.methods.sharedSubSchemaMethod = function() {
      return 'test';
    };

    const mainDocumentSchema = new mongoose.Schema({
      subdocuments: {
        type: [sharedSubSchema],
        required: true
      }
    });
    const Test1 = db.model('Test1', mainDocumentSchema);

    const secondaryDocumentSchema = new mongoose.Schema({
      subdocuments: {
        type: [sharedSubSchema],
        required: true
      }
    });
    const Test2 = db.model('Test2', secondaryDocumentSchema);

    const mainDoc = await Test1.create({
      subdocuments: [
        {
          name: 'one'
        }
      ]
    });

    const secondaryDoc = await Test2.create({
      subdocuments: [
        {
          name: 'secondary'
        }
      ]
    });

    assert.strictEqual(mainDoc.subdocuments[0].sharedSubSchemaMethod(), 'test');
    assert.strictEqual(secondaryDoc.subdocuments[0].sharedSubSchemaMethod(), 'test');
  });

  describe('Check if static function that is supplied in schema option is available', function() {
    it('should give a static function back rather than undefined', function() {
      const testSchema = new Schema({}, { statics: { staticFn() { return 'Returned from staticFn'; } } });
      const TestModel = db.model('TestModel', testSchema);
      assert.equal(TestModel.staticFn(), 'Returned from staticFn');
    });
  });

  describe('Bypass middleware', function() {
    it('should bypass middleware if save is called on a document with no changes gh-13250', async function() {
      const testSchema = new Schema({
        name: String
      });
      let bypass = true;
      testSchema.pre('findOne', function() {
        bypass = false;
      });
      const Test = db.model('gh13250', testSchema);
      const doc = await Test.create({
        name: 'Test Testerson'
      });
      await doc.save();
      assert(bypass);
    });
  });

  it('respects schema-level `collectionOptions` for setting options to createCollection()', async function() {
    const testSchema = new Schema({
      name: String
    }, { collectionOptions: { capped: true, size: 1024 } });
    const TestModel = db.model('Test', testSchema);
    await TestModel.init();
    await TestModel.collection.drop();
    await TestModel.createCollection();

    const isCapped = await TestModel.collection.isCapped();
    assert.ok(isCapped);
  });

  it('throws helpful error when calling Model() with string instead of model() (gh-14281)', async function() {
    assert.throws(
      () => mongoose.Model('taco'),
      /First argument to `Model` constructor must be an object/
    );
  });

  it('supports recompiling model with new schema additions (gh-14296)', function() {
    const schema = new mongoose.Schema({ field: String }, { toObject: { virtuals: false } });
    const TestModel = db.model('Test', schema);
    TestModel.schema.virtual('myVirtual').get(function() {
      return this.field + ' from myVirtual';
    });
    const doc = new TestModel({ field: 'Hello' });
    assert.strictEqual(doc.myVirtual, undefined);

    TestModel.recompileSchema();
    assert.equal(doc.myVirtual, 'Hello from myVirtual');
    assert.strictEqual(doc.toObject().myVirtual, undefined);

    doc.schema.options.toObject.virtuals = true;
    TestModel.recompileSchema();
    assert.equal(doc.myVirtual, 'Hello from myVirtual');
    assert.equal(doc.toObject().myVirtual, 'Hello from myVirtual');
  });

  it('applies changes to defaults, transforms, and select when recompiling', function() {
    const childSchema = new Schema({ status: String });
    const schema = new Schema({ name: String, secret: String, children: [childSchema] });
    const TestModel = db.model('Test', schema);
    new TestModel({ children: [{}] }).toObject();

    schema.path('name').default('test');
    schema.path('name').transform(v => v.toUpperCase());
    schema.path('secret').select(false);
    childSchema.path('status').default('active');
    TestModel.recompileSchema();

    const doc = new TestModel({ children: [{}] });
    assert.strictEqual(doc.name, 'test');
    assert.strictEqual(doc.toObject().name, 'TEST');
    assert.strictEqual(doc.children[0].status, 'active');

    const query = TestModel.find();
    query._applyPaths();
    assert.deepStrictEqual(query._fields, { secret: 0 });
  });

  it('removing a path with a transform and recompiling does not crash toObject()', function() {
    const schema = new Schema({ name: { type: String, transform: v => v.toUpperCase() }, age: Number });
    const TestModel = db.model('Test', schema);
    new TestModel({ name: 'test' }).toObject();

    schema.remove('name');
    TestModel.recompileSchema();

    assert.strictEqual(new TestModel({ age: 30 }).toObject().age, 30);
  });

  it('projects nested discriminator key after recompiling with a new embedded discriminator', function() {
    const eventSchema = new Schema({ message: String }, { discriminatorKey: 'kind', _id: false });
    const TestModel = db.model('Test', new Schema({
      outer: new Schema({ events: [eventSchema] })
    }));

    eventSchema.discriminator('Clicked', new Schema({ element: String }, { _id: false }));
    TestModel.recompileSchema();

    const query = TestModel.find().select({ 'outer.events.message': 1 });
    query._applyPaths();
    assert.deepStrictEqual(query._fields, { 'outer.events.message': 1, 'outer.events.kind': 1 });
  });

  it('supports recompiling model with new discriminators (gh-14444) (gh-14296)', function() {
    // Define discriminated schema
    const decoratorSchema = new Schema({
      type: { type: String, required: true }
    }, { discriminatorKey: 'type' });

    class Decorator {
      whoAmI() { return 'I am BaseDeco'; }
    }
    decoratorSchema.loadClass(Decorator);

    // Define discriminated class before model is compiled
    class Deco1 extends Decorator { whoAmI() { return 'I am Test1'; }}
    const deco1Schema = new Schema({});
    deco1Schema.loadClass(Deco1);
    decoratorSchema.discriminator('Test1', deco1Schema);

    // Define model that uses discriminated schema
    const shopSchema = new Schema({
      item: { type: decoratorSchema, required: true }
    });
    const shopModel = db.model('Test', shopSchema);

    // Define another discriminated class after the model is compiled
    class Deco2 extends Decorator { whoAmI() { return 'I am Test2'; }}
    const deco2Schema = new Schema({});
    deco2Schema.loadClass(Deco2);
    decoratorSchema.discriminator('Test2', deco2Schema);

    let instance = new shopModel({ item: { type: 'Test1' } });
    assert.equal(instance.item.whoAmI(), 'I am Test1');

    instance = new shopModel({ item: { type: 'Test2' } });
    assert.equal(instance.item.whoAmI(), 'I am BaseDeco');

    shopModel.recompileSchema();

    instance = new shopModel({ item: { type: 'Test1' } });
    assert.equal(instance.item.whoAmI(), 'I am Test1');

    instance = new shopModel({ item: { type: 'Test2' } });
    assert.equal(instance.item.whoAmI(), 'I am Test2');
  });

  it('overwrites existing discriminators when calling recompileSchema (gh-14527) (gh-14444)', async function() {
    const shopItemSchema = new mongoose.Schema({}, { discriminatorKey: 'type' });
    const shopSchema = new mongoose.Schema({
      items: { type: [shopItemSchema], required: true }
    });

    const shopItemSubType = new mongoose.Schema({ prop: Number });
    shopItemSchema.discriminator(2, shopItemSubType);
    const shopModel = db.model('shop', shopSchema);

    shopModel.recompileSchema();
    const doc = new shopModel({
      items: [{ type: 2, prop: 42 }]
    });
    assert.equal(doc.items[0].prop, 42);
  });

  it('does not throw with multiple self-referencing discriminator schemas applied to schema (gh-15120)', async function() {
    const baseSchema = new Schema({
      type: { type: Number, required: true }
    }, { discriminatorKey: 'type' });

    const selfRefSchema = new Schema({
      self: { type: [baseSchema] }
    });

    const anotherSelfRefSchema = new Schema({
      self2: { type: [baseSchema] }
    });

    baseSchema.discriminator(5, selfRefSchema);
    baseSchema.discriminator(6, anotherSelfRefSchema);
    const Test = db.model('Test', baseSchema);

    const doc = await Test.create({
      type: 5,
      self: {
        type: 6,
        self2: null
      }
    });
    assert.strictEqual(doc.type, 5);
    assert.equal(doc.self.length, 1);
    assert.strictEqual(doc.self[0].type, 6);
    assert.strictEqual(doc.self[0].self2, null);
  });

  it('inserts versionKey even if schema has `toObject.versionKey` set to false (gh-14344)', async function() {
    const schema = new mongoose.Schema(
      { name: String },
      { versionKey: '__v', toObject: { versionKey: false } }
    );

    const Model = db.model('Test', schema);

    await Model.insertMany([{ name: 'x' }]);

    const doc = await Model.findOne();

    assert.strictEqual(doc.__v, 0);
  });

  describe('Model.useConnection() (gh-14802)', function() {
    it('updates the model\'s db property to point to the provided connection instance and vice versa (gh-14802))', async function() {
      const schema = new mongoose.Schema({
        name: String
      });
      const Model = db.model('Test', schema, 'tests');
      assert.equal(db.model('Test'), Model);
      const original = Model.find();
      assert.equal(original.model.collection.conn.name, 'mongoose_test');
      await Model.create({ name: 'gh-14802 test' });
      let docs = await original;
      assert.equal(docs.length, 1);
      assert.strictEqual(docs[0].name, 'gh-14802 test');

      const connection = start({ uri: start.uri2 });
      await connection.asPromise();
      await Model.useConnection(connection);
      assert.equal(db.models[Model.modelName], undefined);
      assert(connection.models[Model.modelName]);
      const query = Model.find();
      assert.equal(query.model.collection.collectionName, 'tests');
      assert.equal(query.model.collection.conn.name, 'mongoose_test_2');

      await Model.deleteMany({});
      await Model.create({ name: 'gh-14802 test 2' });
      docs = await query;
      assert.equal(docs.length, 1);
      assert.strictEqual(docs[0].name, 'gh-14802 test 2');

      assert.equal(connection.model('Test'), Model);
      assert.throws(() => db.model('Test'), /MissingSchemaError/);
    });

    it('should throw an error if no connection is passed', async function() {
      const schema = new mongoose.Schema({
        name: String
      });
      const Model = db.model('Test', schema);
      assert.throws(
        () => Model.useConnection(),
        { name: 'MongooseError', message: '`useConnection()` requires a Mongoose connection.' }
      );
    });

    it('should throw a MongooseError if a non-connection object is passed (gh-16098)', function() {
      const schema = new mongoose.Schema({ name: String });
      const Model = db.model('Test', schema);
      assert.throws(
        () => Model.useConnection({}),
        { name: 'MongooseError', message: '`useConnection()` requires a Mongoose connection.' }
      );
    });

    it('should throw a MongooseError if null is passed (gh-16098)', function() {
      const schema = new mongoose.Schema({ name: String });
      const Model = db.model('Test', schema);
      assert.throws(
        () => Model.useConnection(null),
        { name: 'MongooseError', message: '`useConnection()` requires a Mongoose connection.' }
      );
    });

    it('should throw a MongooseError if mismatched Mongoose version (gh-16098)', function() {
      const schema = new mongoose.Schema({ name: String });
      const m = new mongoose.Mongoose();
      m.version = '0.0.7';
      const Model = db.model('Test', schema);
      assert.throws(
        () => Model.useConnection(m.connection),
        {
          name: 'MongooseError',
          message: `The connection passed to \`useConnection()\` has a different version of Mongoose (0.0.7) than the model you are using (${mongoose.version}).`
        }
      );
    });
  });

  it('insertMany should throw an error if there were operations that failed validation, ' +
      'but all operations that passed validation succeeded (gh-13256)', async function() {
    const userSchema = new Schema({
      age: { type: Number }
    });

    const User = db.model('User', userSchema);

    let err = await User.insertMany([
      new User({ age: 12 }),
      new User({ age: 12 }),
      new User({ age: 'NaN' })
    ], { ordered: false, throwOnValidationError: true })
      .then(() => null)
      .catch(err => err);

    assert.ok(err);
    assert.equal(err.name, 'MongooseBulkWriteError');
    assert.equal(err.validationErrors[0].errors['age'].name, 'CastError');
    assert.ok(err.results[2] instanceof Error);
    assert.equal(err.results[2].errors['age'].name, 'CastError');

    let docs = await User.find();
    assert.deepStrictEqual(docs.map(doc => doc.age), [12, 12]);

    err = await User.insertMany([
      new User({ age: 'NaN' })
    ], { ordered: false, throwOnValidationError: true })
      .then(() => null)
      .catch(err => err);

    assert.ok(err);
    assert.equal(err.name, 'MongooseBulkWriteError');
    assert.equal(err.validationErrors[0].errors['age'].name, 'CastError');

    docs = await User.find();
    assert.deepStrictEqual(docs.map(doc => doc.age), [12, 12]);
  });

  describe('applyVirtuals', function() {
    it('handles basic top-level virtuals', async function() {
      const userSchema = new Schema({
        name: String
      });
      userSchema.virtual('lowercase').get(function() {
        return this.name.toLowerCase();
      });
      userSchema.virtual('uppercase').get(function() {
        return this.name.toUpperCase();
      });
      const User = db.model('User', userSchema);

      const res = User.applyVirtuals({ name: 'Taco' });
      assert.equal(res.name, 'Taco');
      assert.equal(res.lowercase, 'taco');
      assert.equal(res.uppercase, 'TACO');
    });

    it('handles virtuals in subdocuments', async function() {
      const userSchema = new Schema({
        name: String
      });
      userSchema.virtual('lowercase').get(function() {
        return this.name.toLowerCase();
      });
      userSchema.virtual('uppercase').get(function() {
        return this.name.toUpperCase();
      });
      const groupSchema = new Schema({
        name: String,
        leader: userSchema,
        members: [userSchema]
      });
      const Group = db.model('Group', groupSchema);

      const res = Group.applyVirtuals({
        name: 'Microsoft',
        leader: { name: 'Bill' },
        members: [{ name: 'John' }, { name: 'Steve' }]
      });
      assert.equal(res.name, 'Microsoft');
      assert.equal(res.leader.name, 'Bill');
      assert.equal(res.leader.uppercase, 'BILL');
      assert.equal(res.leader.lowercase, 'bill');
      assert.equal(res.members[0].name, 'John');
      assert.equal(res.members[0].uppercase, 'JOHN');
      assert.equal(res.members[0].lowercase, 'john');
      assert.equal(res.members[1].name, 'Steve');
      assert.equal(res.members[1].uppercase, 'STEVE');
      assert.equal(res.members[1].lowercase, 'steve');
    });

    it('applies virtuals to subdocuments defined on a model discriminator', function() {
      const itemSchema = new Schema({ name: String });
      itemSchema.virtual('upper').get(function() {
        return this.name.toUpperCase();
      });
      const eventSchema = new Schema({ title: String, previousItem: itemSchema });
      eventSchema.virtual('label').get(function() {
        return this.title.toUpperCase();
      });
      const Event = db.model('Event', eventSchema);
      Event.discriminator('Order', new Schema({ item: itemSchema }));

      const obj = { __t: 'Order', title: 'Sale', previousItem: { name: 'coffee' }, item: { name: 'tea' } };
      Event.applyVirtuals(obj);

      assert.strictEqual(obj.label, 'SALE');
      assert.strictEqual(obj.previousItem.upper, 'COFFEE');
      assert.strictEqual(obj.item.upper, 'TEA');
    });

    it('applies subdocument virtuals for each embedded discriminator in arrays and maps', function() {
      const itemSchema = new Schema({ name: String });
      itemSchema.virtual('upper').get(function() {
        return this.name.toUpperCase();
      });
      const eventSchema = new Schema({}, { discriminatorKey: 'kind' });
      const batchSchema = new Schema({ events: [eventSchema], byName: { type: Map, of: eventSchema.clone() } });
      for (const path of ['events', 'byName.$*']) {
        batchSchema.path(path).discriminator('Order', new Schema({ item: itemSchema }), 'order');
        batchSchema.path(path).discriminator('Return', new Schema({ reason: itemSchema }), 'return');
      }
      const Batch = db.model('Batch', batchSchema);
      const obj = {
        events: [{ kind: 'order', item: { name: 'tea' } }, null, { kind: 'return', reason: { name: 'damaged' } }],
        byName: new Map([
          ['order', { kind: 'order', item: { name: 'coffee' } }],
          ['return', { kind: 'return', reason: { name: 'duplicate' } }],
          ['missing', null]
        ])
      };
      Batch.applyVirtuals(obj);

      assert.strictEqual(obj.events[0].item.upper, 'TEA');
      assert.strictEqual(obj.events[1], null);
      assert.strictEqual(obj.events[2].reason.upper, 'DAMAGED');
      assert.strictEqual(obj.byName.get('order').item.upper, 'COFFEE');
      assert.strictEqual(obj.byName.get('return').reason.upper, 'DUPLICATE');
      assert.strictEqual(obj.byName.get('missing'), null);
    });

    it('applies virtuals once to map subdocuments on discriminators', function() {
      const itemSchema = new Schema({ name: String });
      itemSchema.virtual('count').get(v => (v ?? 0) + 1);
      const eventSchema = new Schema({ baseItems: { type: Map, of: itemSchema } });
      const Event = db.model('Event', eventSchema);
      Event.discriminator('Order', new Schema({ items: { type: Map, of: itemSchema } }));

      const obj = { __t: 'Order', baseItems: { a: { name: 'tea' } }, items: { b: { name: 'coffee' } } };
      Event.applyVirtuals(obj);

      assert.strictEqual(obj.baseItems.a.count, 1);
      assert.strictEqual(obj.items.b.count, 1);
    });

    it('handles virtuals in subdocuments inside maps', async function() {
      const userSchema = new Schema({
        name: String
      });
      userSchema.virtual('uppercase').get(function() {
        return this.name.toUpperCase();
      });
      const teamSchema = new Schema({
        users: { type: Map, of: userSchema }
      });
      const groupSchema = new Schema({
        leaders: { type: Map, of: userSchema },
        nested: { leaders: { type: Map, of: userSchema } },
        teams: [teamSchema]
      });
      const Group = db.model('Group', groupSchema);

      const res = Group.applyVirtuals({
        leaders: { main: { name: 'Bill' } },
        nested: { leaders: new Map([['main', { name: 'John' }]]) },
        teams: [{ users: { a: { name: 'Steve' } } }, {}, { users: { b: null } }]
      });
      assert.strictEqual(res.leaders.main.uppercase, 'BILL');
      assert.strictEqual(res.nested.leaders.get('main').uppercase, 'JOHN');
      assert.strictEqual(res.teams[0].users.a.uppercase, 'STEVE');
      assert.strictEqual(res.teams[1].users, undefined);
      assert.strictEqual(res.teams[2].users.b, null);
    });

    it('handles virtuals on nested paths', async function() {
      const userSchema = new Schema({
        name: {
          first: String,
          last: String
        }
      });
      userSchema.virtual('name.firstUpper').get(function() {
        return this.name.first.toUpperCase();
      });
      userSchema.virtual('name.lastLower').get(function() {
        return this.name.last.toLowerCase();
      });
      const User = db.model('User', userSchema);

      const res = User.applyVirtuals({
        name: {
          first: 'Bill',
          last: 'Gates'
        }
      });
      assert.equal(res.name.first, 'Bill');
      assert.equal(res.name.last, 'Gates');
      assert.equal(res.name.firstUpper, 'BILL');
      assert.equal(res.name.lastLower, 'gates');
    });

    it('supports passing an array of virtuals to apply', async function() {
      const userSchema = new Schema({
        name: {
          first: String,
          last: String
        }
      });
      userSchema.virtual('fullName').get(function() {
        return `${this.name.first} ${this.name.last}`;
      });
      userSchema.virtual('name.firstUpper').get(function() {
        return this.name.first.toUpperCase();
      });
      userSchema.virtual('name.lastLower').get(function() {
        return this.name.last.toLowerCase();
      });
      const User = db.model('User', userSchema);

      let res = User.applyVirtuals({
        name: {
          first: 'Bill',
          last: 'Gates'
        }
      }, ['fullName', 'name.firstUpper']);
      assert.strictEqual(res.name.first, 'Bill');
      assert.strictEqual(res.name.last, 'Gates');
      assert.strictEqual(res.fullName, 'Bill Gates');
      assert.strictEqual(res.name.firstUpper, 'BILL');
      assert.strictEqual(res.name.lastLower, undefined);

      res = User.applyVirtuals({
        name: {
          first: 'Bill',
          last: 'Gates'
        }
      }, ['name.lastLower']);
      assert.strictEqual(res.name.first, 'Bill');
      assert.strictEqual(res.name.last, 'Gates');
      assert.strictEqual(res.fullName, undefined);
      assert.strictEqual(res.name.firstUpper, undefined);
      assert.strictEqual(res.name.lastLower, 'gates');
    });

    it('sets populate virtuals to `null` if `justOne`', async function() {
      const userSchema = new Schema({
        name: {
          first: String,
          last: String
        },
        friendId: {
          type: 'ObjectId'
        }
      });
      userSchema.virtual('fullName').get(function() {
        return `${this.name.first} ${this.name.last}`;
      });
      userSchema.virtual('friend', {
        ref: 'User',
        localField: 'friendId',
        foreignField: '_id',
        justOne: true
      });
      const User = db.model('User', userSchema);

      const friendId = new mongoose.Types.ObjectId();
      const res = User.applyVirtuals({
        name: {
          first: 'Bill',
          last: 'Gates'
        },
        friendId
      });
      assert.strictEqual(res.name.first, 'Bill');
      assert.strictEqual(res.name.last, 'Gates');
      assert.strictEqual(res.fullName, 'Bill Gates');
      assert.strictEqual(res.friend, null);
    });

    it('handles a nested path that is null', async function() {
      const userSchema = new Schema({
        name: { first: String, last: String }
      });
      userSchema.virtual('name.full').get(function() {
        return this.name?.first == null ? null : this.name.first + ' ' + this.name.last;
      });
      const User = db.model('User', userSchema);

      const doc = User.hydrate({ name: null });
      assert.deepStrictEqual(doc.toObject({ virtuals: true }).name, { full: null });

      assert.deepStrictEqual(User.applyVirtuals({ name: null }).name, { full: null });
      assert.deepStrictEqual(User.applyVirtuals({}).name, { full: null });
      assert.deepStrictEqual(
        User.applyVirtuals({ name: { first: 'Bill', last: 'Gates' } }).name,
        { first: 'Bill', last: 'Gates', full: 'Bill Gates' }
      );
    });
  });

  describe('applyTimestamps', function() {
    it('handles basic top-level timestamps', async function() {
      const startTime = new Date();
      const userSchema = new Schema({
        name: String
      }, { timestamps: true });
      const User = db.model('User', userSchema);

      const obj = { name: 'test' };
      User.applyTimestamps(obj);
      assert.equal(obj.name, 'test');
      assert.ok(obj.createdAt instanceof Date);
      assert.ok(obj.updatedAt instanceof Date);
      assert.ok(obj.createdAt.valueOf() >= startTime.valueOf());
      assert.ok(obj.updatedAt.valueOf() >= startTime.valueOf());
    });

    it('no-op if timestamps not set', async function() {
      const userSchema = new Schema({
        name: String
      });
      const User = db.model('User', userSchema);

      const obj = { name: 'test' };
      User.applyTimestamps(obj);
      assert.equal(obj.name, 'test');
      assert.ok(!('createdAt' in obj));
      assert.ok(!('updatedAt' in obj));
    });

    it('handles custom timestamp property names', async function() {
      const startTime = new Date();
      const userSchema = new Schema({
        name: String
      }, { timestamps: { createdAt: 'createdOn', updatedAt: 'updatedOn' } });
      const User = db.model('User', userSchema);

      const obj = { name: 'test' };
      User.applyTimestamps(obj);
      assert.equal(obj.name, 'test');
      assert.ok(obj.createdOn instanceof Date);
      assert.ok(obj.updatedOn instanceof Date);
      assert.ok(obj.createdOn.valueOf() >= startTime.valueOf());
      assert.ok(obj.updatedOn.valueOf() >= startTime.valueOf());
      assert.ok(!('createdAt' in obj));
      assert.ok(!('updatedAt' in obj));
    });

    it('applies timestamps to subdocs', async function() {
      const startTime = new Date();
      const userSchema = new Schema({
        name: String,
        posts: [new Schema({
          title: String,
          content: String
        }, { timestamps: true })],
        address: new Schema({
          city: String,
          country: String
        }, { timestamps: true })
      }, { timestamps: true });
      const User = db.model('User', userSchema);

      const obj = {
        name: 'test',
        posts: [{ title: 'Post 1', content: 'Content 1' }],
        address: { city: 'New York', country: 'USA' }
      };
      User.applyTimestamps(obj);
      assert.equal(obj.name, 'test');
      assert.ok(obj.createdAt instanceof Date);
      assert.ok(obj.updatedAt instanceof Date);
      assert.ok(obj.createdAt.valueOf() >= startTime.valueOf());
      assert.ok(obj.updatedAt.valueOf() >= startTime.valueOf());
      assert.ok(obj.posts[0].createdAt instanceof Date);
      assert.ok(obj.posts[0].updatedAt instanceof Date);
      assert.ok(obj.address.createdAt instanceof Date);
      assert.ok(obj.address.updatedAt instanceof Date);
    });

    it('supports isUpdate and currentTime options', async function() {
      const userSchema = new Schema({
        name: String,
        post: new Schema({
          title: String,
          content: String
        }, { timestamps: true })
      }, { timestamps: true });
      const User = db.model('User', userSchema);

      const obj = {
        name: 'test',
        post: { title: 'Post 1', content: 'Content 1' }
      };
      User.applyTimestamps(obj, { isUpdate: true, currentTime: () => new Date('2023-06-01T18:00:00.000Z') });
      assert.equal(obj.name, 'test');
      assert.ok(!('createdAt' in obj));
      assert.ok(obj.updatedAt instanceof Date);
      assert.equal(obj.updatedAt.valueOf(), new Date('2023-06-01T18:00:00.000Z').valueOf());
      assert.ok(!('createdAt' in obj.post));
      assert.ok(obj.post.updatedAt.valueOf(), new Date('2023-06-01T18:00:00.000Z').valueOf());
    });
  });

  describe('diffIndexes()', function() {
    it('returns indexOptionsToCreate in toCreate array if indexOptionsToCreate is true', async function() {
      const schema = new mongoose.Schema({
        name: { type: String, unique: true }
      }, { autoIndex: false, autoCreate: false });
      // Use a random collection name so it doesn't conflict with existing indexes
      const TestModel = db.model('DiffIndexesOptionsTest', schema, 'diffindexesoptionstest');

      const res = await TestModel.diffIndexes({ indexOptionsToCreate: true });
      assert.ok(Array.isArray(res.toCreate));
      assert.equal(res.toCreate.length, 1);

      // assert that the first element is an array (a tuple)
      assert.ok(Array.isArray(res.toCreate[0]), 'Expected toCreate elements to be arrays with [indexKeys, indexOptions]');
      assert.deepEqual(res.toCreate[0][0], { name: 1 });
      assert.equal(res.toCreate[0][1].unique, true);
    });

    it('avoids trying to drop timeseries collections (gh-14984)', async function() {
      const version = await start.mongodVersion();
      if (version[0] < 5) {
        this.skip();
        return;
      }

      const schema = new mongoose.Schema(
        {
          time: {
            type: Date
          },
          deviceId: {
            type: String
          }
        },
        {
          timeseries: {
            timeField: 'time',
            metaField: 'deviceId',
            granularity: 'seconds'
          },
          autoCreate: false
        }
      );

      const TestModel = db.model(
        'TimeSeriesTest',
        schema,
        'gh14984'
      );

      await db.dropCollection('gh14984').catch(err => {
        if (err.codeName === 'NamespaceNotFound') {
          return;
        }
        throw err;
      });
      await TestModel.createCollection();

      const { toDrop } = await TestModel.diffIndexes();
      assert.deepStrictEqual(toDrop, []);
    });
  });

  it('throws error if calling `updateMany()` with no update param (gh-15190)', async function() {
    const Test = db.model('Test', mongoose.Schema({ foo: String }));

    assert.throws(
      () => Test.updateMany({ foo: 'bar' }),
      { message: 'updateMany `update` parameter cannot be nullish' }
    );
  });

  describe('insertOne() (gh-14843)', function() {
    it('should insert a new document', async function() {
      const userSchema = new Schema({
        name: String
      });
      const User = db.model('User', userSchema);

      const res = await User.insertOne({ name: 'John' });
      assert.ok(res instanceof User);

      const doc = await User.findOne({ _id: res._id });
      assert.equal(doc.name, 'John');
    });

    it('should support validateBeforeSave: false option', async function() {
      const userSchema = new Schema({
        name: {
          type: String,
          required: true
        }
      });
      const User = db.model('User', userSchema);

      const res = await User.insertOne({}, { validateBeforeSave: false });
      assert.ok(res instanceof User);

      const doc = await User.findOne({ _id: res._id });
      assert.equal(doc.name, undefined);
    });
  });

  describe('Atlas/Vector Search Indexes (gh-15465)', function() {
    // Apply consistent timeout for all tests in this block
    this.timeout(20000);

    let TestModel;

    beforeEach(async function() {
      const version = await start.mongodVersion();
      if (version[0] < 8 || !process.env.IS_ATLAS) {
        this.skip();
      }
    });

    afterEach(async function() {
      if (this.currentTest.pending) {
        return; // Test was skipped
      }
      const indexes = await TestModel.listSearchIndexes().catch(() => []);
      for (const idx of indexes) {
        await TestModel.dropSearchIndex(idx.name);
      }
    });

    it('createSearchIndexes creates an index for each search index in schema (gh-15465)', async function() {
      const schema = new mongoose.Schema({
        name: String,
        description: String
      });

      schema.searchIndex({
        name: 'test',
        definition: {
          mappings: {
            dynamic: false,
            fields: { name: { type: 'string' }, description: { type: 'string' } }
          }
        }
      });

      TestModel = db.model('Test', schema);

      await TestModel.init();
      const results = await TestModel.createSearchIndexes();

      assert.equal(results.length, 1);
      assert.deepEqual(results, ['test']);

      let indexes = await TestModel.listSearchIndexes();
      assert.equal(indexes.length, 1);
      assert.equal(indexes[0].name, 'test');

      let isQueryable = indexes[0].queryable;
      while (!isQueryable) {
        await delay(100);
        indexes = await TestModel.listSearchIndexes();
        isQueryable = indexes[0].queryable;
      }

      // Insert a document to search.
      await TestModel.create({ name: 'Atlas Search Example', description: 'This is a test for MongoDB Atlas Search.' });

      // Retry aggregate up to 10 times every 500ms because Lucene index is not immediately queryable
      let searchResults;
      for (let tries = 0; tries < 10; ++tries) {
        searchResults = await TestModel.aggregate([
          {
            $search: {
              index: 'test',
              text: {
                query: 'Atlas',
                path: 'name'
              }
            }
          }
        ]);
        if (searchResults.length > 0) {
          break;
        }
        await delay(500);
      }
      assert.ok(searchResults.length > 0);
      assert.strictEqual(searchResults[0].name, 'Atlas Search Example');
    });

    it('can create a vector search index (gh-15465)', async function() {
      const schema = new mongoose.Schema({
        name: String,
        myVector: [Number]
      });
      schema.searchIndex({
        name: 'vector_index',
        type: 'vectorSearch',
        definition: {
          fields: [
            {
              type: 'vector',
              numDimensions: 2,
              path: 'myVector',
              similarity: 'dotProduct',
              quantization: 'scalar'
            }
          ]
        }
      });

      TestModel = db.model('Test', schema);

      await TestModel.init();
      const results = await TestModel.createSearchIndexes();

      assert.equal(results.length, 1);
      assert.deepEqual(results, ['vector_index']);

      await TestModel.create([{ name: 'Test1', myVector: [0, 99] }, { name: 'Test2', myVector: [99, 0] }]);

      let indexes = await TestModel.listSearchIndexes();
      let isQueryable = indexes[0].queryable;
      while (!isQueryable) {
        await delay(100);
        indexes = await TestModel.listSearchIndexes();
        isQueryable = indexes[0].queryable;
      }

      let [doc] = await TestModel.aggregate([
        {
          $vectorSearch: {
            index: 'vector_index',
            path: 'myVector',
            queryVector: [0, 100],
            numCandidates: 10,
            limit: 1
          }
        }
      ]);
      assert.strictEqual(doc.name, 'Test1');

      [doc] = await TestModel.aggregate([
        {
          $vectorSearch: {
            index: 'vector_index',
            path: 'myVector',
            queryVector: [100, 1],
            numCandidates: 10,
            limit: 1
          }
        }
      ]);
      assert.strictEqual(doc.name, 'Test2');
    });
  });
  describe('gh-15812', function() {
    it('should throw ObjectParameterError when init is called with null', function() {
      const doc = new mongoose.Document({}, new mongoose.Schema({ name: String }));
      try {
        doc.init(null);
        assert.fail('Should have thrown an error');
      } catch (error) {
        assert.ok(error instanceof ObjectParameterError);
        assert.strictEqual(error.name, 'ObjectParameterError');
        assert.ok(error.message.includes('Parameter "doc" to init() must be an object'));
      }
    });

    it('should throw ObjectParameterError when init is called with undefined', function() {
      const doc = new mongoose.Document({}, new mongoose.Schema({ name: String }));
      try {
        doc.init(undefined);
        assert.fail('Should have thrown an error');
      } catch (error) {
        assert.ok(error instanceof ObjectParameterError);
        assert.strictEqual(error.name, 'ObjectParameterError');
        assert.ok(error.message.includes('Parameter "doc" to init() must be an object'));
      }
    });

    it('should only select _id when checking document existence', async function() {
      // Arrange
      const userSchema = new Schema({ name: String, avatar: Buffer });
      const User = db.model('User', userSchema);
      const user = await User.create({ name: 'test', avatar: Buffer.alloc(16) });
      try {
        const findOneSpy = sinon.spy(User.collection, 'findOne');

        // Act
        await user.save();

        // Assert
        assert.equal(findOneSpy.calledOnce, true);
        const callArgs = findOneSpy.firstCall.args;
        assert.deepEqual(callArgs[1].projection, { _id: 1 });

        const returnedDoc = await findOneSpy.firstCall.returnValue;
        assert.deepEqual(Object.keys(returnedDoc), ['_id']);
      } finally {
        sinon.restore();
      }
    });
  });

  describe('bulkWrite - custom currentTime', function() {
    it('should use custom currentTime', async function() {
      // Arrange
      const FIXED_DATE = new Date('2026-01-01');
      const schema = new Schema(
        { name: { type: String, required: true } },
        { timestamps: { currentTime: () => FIXED_DATE } }
      );

      const Model = db.model('BulkPerson', schema);

      await Model.insertMany([
        { name: 'Alice' },
        { name: 'Bob' },
        { name: 'Eve' },
        { name: 'Frank' }
      ], { timestamps: false });
      const [alice, bob, eve, frank] = await Model.find().sort({ name: 1 });

      // Act
      await Model.bulkWrite([
        { insertOne: { document: { name: 'David' } } },
        { replaceOne: { filter: { _id: alice._id }, replacement: { name: 'Alice' } } },
        { updateOne: { filter: { _id: bob._id }, update: { $set: { name: 'Bob' } } } },
        { updateOne: { filter: { name: 'Charlie' }, update: { $set: { name: 'Charlie' } }, upsert: true } },
        { updateMany: { filter: { _id: { $in: [eve._id, frank._id] } }, update: { $set: { name: 'updated' } } } }
      ]);

      // Assert
      const [newDavid, newAlice, newBob, newCharlie, newEve, newFrank] = await Promise.all([
        Model.findOne({ name: 'David' }),
        Model.findById(alice._id),
        Model.findById(bob._id),
        Model.findOne({ name: 'Charlie' }),
        Model.findById(eve._id),
        Model.findById(frank._id)
      ]);

      // insertOne
      assert.deepStrictEqual(newDavid.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newDavid.updatedAt, FIXED_DATE);

      // replaceOne
      assert.deepStrictEqual(newAlice.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newAlice.updatedAt, FIXED_DATE);

      // updateOne (existing doc)
      assert.strictEqual(newBob.createdAt, undefined);
      assert.deepStrictEqual(newBob.updatedAt, FIXED_DATE);

      // updateOne with upsert (new doc)
      assert.deepStrictEqual(newCharlie.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newCharlie.updatedAt, FIXED_DATE);

      // updateMany (existing docs)
      assert.strictEqual(newEve.createdAt, undefined);
      assert.deepStrictEqual(newEve.updatedAt, FIXED_DATE);
      assert.strictEqual(newFrank.createdAt, undefined);
      assert.deepStrictEqual(newFrank.updatedAt, FIXED_DATE);
    });
  });

  describe('bulkWrite - custom currentTime', function() {
    it('should use custom currentTime', async function() {
      // Arrange
      const FIXED_DATE = new Date('2026-01-01');
      const schema = new Schema(
        { name: { type: String, required: true } },
        { timestamps: { currentTime: () => FIXED_DATE } }
      );

      const Model = db.model('BulkPerson', schema);

      await Model.insertMany([
        { name: 'Alice' },
        { name: 'Bob' },
        { name: 'Eve' },
        { name: 'Frank' }
      ], { timestamps: false });
      const [alice, bob, eve, frank] = await Model.find().sort({ name: 1 });

      // Act
      await Model.bulkWrite([
        { insertOne: { document: { name: 'David' } } },
        { replaceOne: { filter: { _id: alice._id }, replacement: { name: 'Alice' } } },
        { updateOne: { filter: { _id: bob._id }, update: { $set: { name: 'Bob' } } } },
        { updateOne: { filter: { name: 'Charlie' }, update: { $set: { name: 'Charlie' } }, upsert: true } },
        { updateMany: { filter: { _id: { $in: [eve._id, frank._id] } }, update: { $set: { name: 'updated' } } } }
      ]);

      // Assert
      const [newDavid, newAlice, newBob, newCharlie, newEve, newFrank] = await Promise.all([
        Model.findOne({ name: 'David' }),
        Model.findById(alice._id),
        Model.findById(bob._id),
        Model.findOne({ name: 'Charlie' }),
        Model.findById(eve._id),
        Model.findById(frank._id)
      ]);

      // insertOne
      assert.deepStrictEqual(newDavid.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newDavid.updatedAt, FIXED_DATE);

      // replaceOne
      assert.deepStrictEqual(newAlice.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newAlice.updatedAt, FIXED_DATE);

      // updateOne (existing doc)
      assert.strictEqual(newBob.createdAt, undefined);
      assert.deepStrictEqual(newBob.updatedAt, FIXED_DATE);

      // updateOne with upsert (new doc)
      assert.deepStrictEqual(newCharlie.createdAt, FIXED_DATE);
      assert.deepStrictEqual(newCharlie.updatedAt, FIXED_DATE);

      // updateMany (existing docs)
      assert.strictEqual(newEve.createdAt, undefined);
      assert.deepStrictEqual(newEve.updatedAt, FIXED_DATE);
      assert.strictEqual(newFrank.createdAt, undefined);
      assert.deepStrictEqual(newFrank.updatedAt, FIXED_DATE);
    });
  });
});


async function delay(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function isLean(document) {
  return document != null && !(document instanceof mongoose.Document);
}

function generateRandomCollectionName() {
  return 'mongoose_test_' + random();
}

function pick(obj, keys) {
  const newObj = {};
  for (const key of keys) {
    if (obj[key] !== undefined) {
      newObj[key] = obj[key];
    }
  }
  return newObj;
}
