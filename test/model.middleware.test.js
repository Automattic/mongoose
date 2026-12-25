'use strict';

/**
 * Test dependencies.
 */

const start = require('./common');

const assert = require('assert');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

describe('model middleware', function() {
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

  it('post save', async function() {
    const schema = new Schema({
      title: String
    });

    let called = 0;

    schema.post('save', function(obj) {
      assert.equal(obj.title, 'Little Green Running Hood');
      assert.equal(this.title, 'Little Green Running Hood');
      assert.equal(called, 0);
      called++;
    });

    schema.post('save', function(obj) {
      assert.equal(obj.title, 'Little Green Running Hood');
      assert.equal(this.title, 'Little Green Running Hood');
      assert.equal(called, 1);
      called++;
    });

    schema.post('save', function(obj, next) {
      assert.equal(obj.title, 'Little Green Running Hood');
      assert.equal(called, 2);
      called++;
      next();
    });

    const TestMiddleware = db.model('Test', schema);

    const test = new TestMiddleware({ title: 'Little Green Running Hood' });

    await test.save();

    assert.equal(test.title, 'Little Green Running Hood');
    assert.equal(called, 3);
  });

  it('sync error in post save (gh-3483)', async function() {
    const schema = new Schema({
      title: String
    });

    schema.post('save', function() {
      throw new Error('woops!');
    });

    const TestMiddleware = db.model('Test', schema);

    const test = new TestMiddleware({ title: 'Test' });

    await test.save().catch(err => {
      assert.ok(err);
      assert.equal(err.message, 'woops!');
    });
  });

  it('pre hook promises (gh-3779)', async function() {
    const schema = new Schema({
      title: String
    });

    let calledPre = 0;
    schema.pre('save', function() {
      return new Promise(resolve => {
        setTimeout(() => {
          ++calledPre;
          resolve();
        }, 100);
      });
    });

    const TestMiddleware = db.model('Test', schema);

    const test = new TestMiddleware({ title: 'Test' });

    await test.save();
    assert.equal(calledPre, 1);
  });

  it('post hook promises (gh-3779)', async function() {
    const schema = new Schema({
      title: String
    });

    schema.post('save', function(doc) {
      return new Promise(resolve => {
        setTimeout(() => {
          doc.title = 'From Post Save';
          resolve();
        }, 100);
      });
    });

    const TestMiddleware = db.model('Test', schema);

    const test = new TestMiddleware({ title: 'Test' });

    const doc = await test.save();

    assert.equal(doc.title, 'From Post Save');
  });

  it('validate middleware runs before save middleware (gh-2462)', async() => {
    const schema = new Schema({
      title: String
    });
    let count = 0;

    schema.pre('validate', function() {
      assert.equal(count++, 0);
    });

    schema.pre('save', function() {
      assert.equal(count++, 1);
    });

    const Book = db.model('Test', schema);

    await Book.create({});
    assert.equal(count, 2);
  });

  it('works', async function() {
    const schema = new Schema({
      title: String
    });

    let called = 0;

    schema.pre('init', function() {
      called++;
    });

    schema.pre('save', function() {
      called++;
      throw new Error('Error 101');
    });

    schema.pre('deleteOne', { document: true, query: false }, function() {
      called++;
    });

    const TestMiddleware = db.model('TestMiddleware', schema);

    const test = new TestMiddleware();

    await test.init({ title: 'Test' });
    assert.equal(called, 1);

    try {
      await test.save();

      assert.ok(false);
    } catch (err) {
      assert.ok(err instanceof Error);
      assert.equal(err.message, 'Error 101');
      assert.equal(called, 2);
    }

    await test.deleteOne();
    assert.equal(called, 3);
  });

  describe('post init hooks', function() {
    it('success', function() {
      const schema = new Schema({ title: String, loadedAt: Date });

      schema.pre('init', pojo => {
        assert.equal(pojo.constructor.name, 'Object'); // Plain object before init
      });

      const now = new Date();
      schema.post('init', doc => {
        assert.ok(doc instanceof mongoose.Document); // Mongoose doc after init
        doc.loadedAt = now;
      });

      const Test = db.model('Test', schema);

      return Test.create({ title: 'Casino Royale' }).
        then(doc => Test.findById(doc)).
        then(doc => assert.equal(doc.loadedAt.valueOf(), now.valueOf()));
    });

    it('with errors', function() {
      const schema = new Schema({ title: String });

      const swallowedError = new Error('will not show');
      // acquit:ignore:start
      swallowedError.$expected = true;
      // acquit:ignore:end
      // init hooks do **not** handle async errors or any sort of async behavior
      schema.pre('init', () => Promise.reject(swallowedError));
      schema.post('init', () => { throw Error('will show'); });

      const Test = db.model('Test', schema);

      return Test.create({ title: 'Casino Royale' }).
        then(doc => Test.findById(doc)).
        catch(error => assert.equal(error.message, 'will show'));
    });
  });

  it('gh-1829', async function() {
    const childSchema = new mongoose.Schema({
      name: String
    });

    let childPreCalls = 0;
    const childPreCallsByName = {};
    let parentPreCalls = 0;

    childSchema.pre('save', function() {
      childPreCallsByName[this.name] = childPreCallsByName[this.name] || 0;
      ++childPreCallsByName[this.name];
      ++childPreCalls;
    });

    const parentSchema = new mongoose.Schema({
      name: String,
      children: [childSchema]
    });

    parentSchema.pre('save', function() {
      ++parentPreCalls;
    });

    const Parent = db.model('Parent', parentSchema);

    const parent = new Parent({
      name: 'Han',
      children: [
        { name: 'Jaina' },
        { name: 'Jacen' }
      ]
    });

    await parent.save();

    assert.equal(childPreCalls, 2);
    assert.equal(childPreCallsByName.Jaina, 1);
    assert.equal(childPreCallsByName.Jacen, 1);
    assert.equal(parentPreCalls, 1);

    parent.children[0].name = 'Anakin';

    await parent.save();

    assert.equal(childPreCalls, 4);
    assert.equal(childPreCallsByName.Anakin, 1);
    assert.equal(childPreCallsByName.Jaina, 1);
    assert.equal(childPreCallsByName.Jacen, 2);

    assert.equal(parentPreCalls, 2);
  });

  it('sync error in pre save (gh-3483)', async function() {
    const schema = new Schema({
      title: String
    });

    schema.post('save', function postSaveTestError() {
      throw new Error('woops!');
    });

    const TestMiddleware = db.model('Test', schema);

    const test = new TestMiddleware({ title: 'Test' });

    try {
      await test.save();

      throw new Error('Should not get here');
    } catch (err) {
      assert.ok(err);
      assert.equal(err.message, 'woops!');
    }
  });

  it('supports skipping save() with skipMiddlewareFunction() (gh-16818)', async function() {
    const schema = new Schema({ name: String });

    let postArg = null;
    schema.pre('save', function() {
      throw mongoose.skipMiddlewareFunction('skipped');
    });
    schema.post('save', function(arg) {
      postArg = arg;
    });

    const Test = db.model('Test', schema);
    const doc = new Test({ name: 'test' });
    const res = await doc.save();
    assert.strictEqual(res, doc);
    assert.strictEqual(postArg, 'skipped');
    assert.equal(await Test.countDocuments(), 0);
  });

  it('skipMiddlewareFunction() in pre(validate) skips validation but not save() (gh-16818)', async function() {
    const schema = new Schema({ name: { type: String, required: true } });
    schema.pre('validate', function() {
      throw mongoose.skipMiddlewareFunction();
    });

    const Test = db.model('Test', schema);
    const doc = new Test({});
    const res = await doc.save();
    assert.strictEqual(res, doc);
    assert.equal(await Test.countDocuments({ _id: doc._id }), 1);
  });

  it('skipMiddlewareFunction() in pre(validate) runs post(validate) hooks as success (gh-16818)', async function() {
    const schema = new Schema({ name: { type: String, required: true } });
    const calls = [];
    schema.pre('validate', function() {
      throw mongoose.skipMiddlewareFunction();
    });
    schema.post('validate', function(doc) {
      calls.push(['post', doc]);
    });
    schema.post('validate', function(err, doc, next) {
      calls.push(['error', err]);
      next(err);
    });

    const Test = db.model('Test', schema);
    const doc = new Test({});
    await doc.validate();
    assert.deepStrictEqual(calls, [['post', doc]]);

    await Test.insertMany([{}]);
    assert.equal(await Test.countDocuments(), 1);
  });

  it('skipMiddlewareFunction() in subdocument pre(save) does not skip parent save() (gh-16818)', async function() {
    const childSchema = new Schema({ name: String });
    childSchema.pre('save', function() {
      throw mongoose.skipMiddlewareFunction();
    });
    const schema = new Schema({ children: [childSchema] });

    const Test = db.model('Test', schema);
    const doc = new Test({ children: [{ name: 'child' }] });
    const res = await doc.save();
    assert.strictEqual(res, doc);
    const fromDb = await Test.findById(doc._id).orFail();
    assert.equal(fromDb.children[0].name, 'child');
  });

  it('skipMiddlewareFunction() in subdocument pre(save) runs post(save) as success on subdoc.save() (gh-16818)', async function() {
    const childSchema = new Schema({ name: String });
    const calls = [];
    childSchema.pre('save', function() {
      throw mongoose.skipMiddlewareFunction('skipped');
    });
    childSchema.post('save', function(arg) {
      calls.push(['post', arg]);
    });
    childSchema.post('save', function(err, doc, next) {
      calls.push(['error', err]);
      next(err);
    });
    const schema = new Schema({ child: childSchema });

    const Test = db.model('Test', schema);
    const doc = new Test({ child: { name: 'child' } });
    await doc.child.save({ suppressWarning: true });
    assert.deepStrictEqual(calls, [['post', 'skipped']]);
  });

  it('skipMiddlewareFunction() in subdocument pre(deleteOne) does not skip parent save() (gh-16818)', async function() {
    const childSchema = new Schema({ name: String });
    childSchema.pre('deleteOne', { document: true, query: false }, function() {
      throw mongoose.skipMiddlewareFunction();
    });
    const schema = new Schema({ name: String, children: [childSchema] });

    const Test = db.model('Test', schema);
    const doc = await Test.create({ name: 'parent', children: [{ name: 'child' }] });
    doc.children[0].deleteOne();
    doc.name = 'updated';
    const res = await doc.save();
    assert.strictEqual(res, doc);
    const fromDb = await Test.findById(doc._id).orFail();
    assert.equal(fromDb.name, 'updated');
    assert.equal(fromDb.children.length, 0);
  });

  it('skipMiddlewareFunction() in subdocument pre(deleteOne) does not skip parent deleteOne()', async function() {
    const childSchema = new Schema({ name: String });
    childSchema.pre('deleteOne', { document: true, query: false }, function() {
      if (this.name === 'error') {
        throw new Error('child error');
      }
      throw mongoose.skipMiddlewareFunction();
    });
    const schema = new Schema({ child: childSchema, children: [childSchema] });

    const Test = db.model('Test', schema);
    for (const obj of [{ child: { name: 'single' } }, { children: [{ name: 'array' }] }]) {
      const doc = await Test.create(obj);
      const res = await doc.deleteOne();
      assert.equal(res.deletedCount, 1);
      assert.ok(doc.$isDeleted());
      assert.equal(await Test.countDocuments(), 0);
    }

    const doc = await Test.create({ children: [{ name: 'array' }, { name: 'error' }] });
    await assert.rejects(() => doc.deleteOne().exec(), /child error/);
    assert.equal(await Test.countDocuments(), 1);
  });

  it('supports skipping insertMany() with skipMiddlewareFunction()', async function() {
    const schema = new Schema({ name: String });
    const calls = [];
    let skip = mongoose.skipMiddlewareFunction([{ name: 'skipped' }]);
    schema.pre('insertMany', function() {
      throw skip;
    });
    schema.post('insertMany', function(res) {
      calls.push(['post', res]);
    });
    schema.post('insertMany', function(err, res, next) {
      calls.push(['error', err]);
      next(err);
    });

    const Test = db.model('Test', schema);
    let res = await Test.insertMany([{ name: 'test' }]);
    assert.deepStrictEqual(res, [{ name: 'skipped' }]);

    skip = mongoose.skipMiddlewareFunction();
    res = await Test.insertMany([{ name: 'test' }]);
    assert.strictEqual(res, undefined);

    assert.deepStrictEqual(calls, [['post', [{ name: 'skipped' }]], ['post', undefined]]);
    assert.equal(await Test.countDocuments(), 0);
  });

  it('skipMiddlewareFunction() in subdocument pre(validate) skips only that subdoc validation (gh-16818)', async function() {
    const childSchema = new Schema({ name: { type: String, required: true } });
    childSchema.pre('validate', function() {
      throw mongoose.skipMiddlewareFunction();
    });
    const schema = new Schema({ child: childSchema, children: [childSchema] });

    const Test = db.model('Test', schema);
    const doc = new Test({ child: {}, children: [{}] });
    const res = await doc.save();
    assert.strictEqual(res, doc);
    assert.equal(await Test.countDocuments({ _id: doc._id }), 1);
  });

  it('skipMiddlewareFunction() in one array subdoc pre(validate) still waits for other subdocs to validate (gh-16818)', async function() {
    const childSchema = new Schema({
      name: {
        type: String,
        validate: async v => {
          await new Promise(resolve => setTimeout(resolve, 20));
          return v !== 'bad';
        }
      }
    }, { discriminatorKey: 'kind' });
    const schema = new Schema({ children: [childSchema] });
    const skipSchema = new Schema({});
    skipSchema.pre('validate', function() {
      throw mongoose.skipMiddlewareFunction();
    });
    schema.path('children').discriminator('Skip', skipSchema);

    const Test = db.model('Test', schema);
    const err = await new Test({ children: [{ kind: 'Skip', name: 'bad' }, { name: 'bad' }] }).save().then(() => null, err => err);
    assert.ok(err instanceof mongoose.Error.ValidationError);
    assert.deepStrictEqual(Object.keys(err.errors), ['children.1.name']);
    assert.equal(await Test.countDocuments(), 0);
  });

  it('validate + remove', async function() {
    const schema = new Schema({
      title: String
    });

    let preValidate = 0,
        postValidate = 0,
        preRemove = 0,
        postRemove = 0;

    schema.pre('validate', function() {
      ++preValidate;
    });

    schema.pre('deleteOne', { document: true, query: false }, function(doc, opts) {
      ++preRemove;
      assert.strictEqual(opts.testOption, 'value');
      opts.testOption = 'something else';
    });

    schema.post('validate', function(doc) {
      assert.ok(doc instanceof mongoose.Document);
      ++postValidate;
    });

    schema.post('deleteOne', { document: true, query: false }, function(doc) {
      assert.ok(doc instanceof mongoose.Document);
      ++postRemove;
    });

    const Test = db.model('Test', schema);

    const test = new Test({ title: 'banana' });

    await test.save();
    assert.equal(preValidate, 1);
    assert.equal(postValidate, 1);
    assert.equal(preRemove, 0);
    assert.equal(postRemove, 0);

    await test.deleteOne({ testOption: 'value' });
    assert.equal(preValidate, 1);
    assert.equal(postValidate, 1);
    assert.equal(preRemove, 1);
    assert.equal(postRemove, 1);
  });

  it('static hooks (gh-5982)', async function() {
    const schema = new Schema({
      name: String
    });

    schema.statics.findByName = function(name) {
      return this.find({ name: name });
    };

    let preCalled = 0;
    schema.pre('findByName', function() {
      ++preCalled;
    });

    let postCalled = 0;
    schema.post('findByName', function(docs) {
      ++postCalled;
      assert.equal(docs.length, 1);
      assert.equal(docs[0].name, 'foo');
    });

    const Model = db.model('Test', schema);

    await Model.create({ name: 'foo' });

    const docs = await Model.findByName('foo');
    assert.equal(docs.length, 1);
    assert.equal(docs[0].name, 'foo');
    assert.equal(preCalled, 1);
    assert.equal(postCalled, 1);
  });

  it('static hooks async stack traces (gh-15317) (gh-5982)', async function staticHookAsyncStackTrace() {
    const schema = new Schema({
      name: String
    });

    schema.statics.findByName = function() {
      return this.find({ otherProp: { $notAnOperator: 'value' } });
    };

    let preCalled = 0;
    schema.pre('findByName', function() {
      ++preCalled;
    });

    let postCalled = 0;
    schema.post('findByName', function() {
      ++postCalled;
    });

    const Model = db.model('Test', schema);

    await Model.create({ name: 'foo' });

    const err = await Model.findByName('foo').then(() => null, err => err);
    assert.equal(err.name, 'MongoServerError');
    assert.ok(err.stack.includes('staticHookAsyncStackTrace'));
    assert.equal(preCalled, 1);
    assert.equal(postCalled, 0);
  });

  it('deleteOne hooks (gh-7538)', async function() {
    const schema = new Schema({
      name: String
    });

    let queryPreCalled = 0;
    let preCalled = 0;
    schema.pre('deleteOne', { document: false, query: true }, function() {
      ++queryPreCalled;
    });
    schema.pre('deleteOne', { document: true, query: false }, function() {
      ++preCalled;
    });

    let postCalled = 0;
    schema.post('deleteOne', { document: true, query: false }, function() {
      assert.equal(this.name, 'foo');
      ++postCalled;
    });

    const Model = db.model('Test', schema);

    await Model.create({ name: 'foo' });

    const doc = await Model.findOne();

    assert.equal(preCalled, 0);
    assert.equal(postCalled, 0);

    await doc.deleteOne();

    assert.equal(queryPreCalled, 1);
    assert.equal(preCalled, 1);
    assert.equal(postCalled, 1);

    await Model.deleteOne();

    assert.equal(queryPreCalled, 2);
    assert.equal(preCalled, 1);
    assert.equal(postCalled, 1);
  });

  describe('createCollection middleware', function() {
    it('calls createCollection hooks', async function() {
      const schema = new Schema({ name: String }, { autoCreate: true });

      const pre = [];
      const post = [];
      schema.pre('createCollection', function() {
        pre.push(this);
      });
      schema.post('createCollection', function() {
        post.push(this);
      });

      const Test = db.model('Test', schema);
      await Test.init();
      assert.equal(pre.length, 1);
      assert.equal(pre[0], Test);
      assert.equal(post.length, 1);
      assert.equal(post[0], Test);
    });

    it('allows skipping createCollection from hooks', async function() {
      const schema = new Schema({ name: String }, { autoCreate: true });

      schema.pre('createCollection', function() {
        throw mongoose.skipMiddlewareFunction();
      });

      const Test = db.model('CreateCollectionHookTest', schema);
      await Test.init();
      const collections = await db.listCollections();
      assert.equal(collections.length, 0);
    });
  });

  describe('bulkWrite middleware', function() {
    it('calls bulkWrite hooks', async function() {
      const schema = new Schema({ name: String });

      const pre = [];
      const post = [];
      schema.pre('bulkWrite', function(ops) {
        pre.push(ops);
      });
      schema.post('bulkWrite', function(res) {
        post.push(res);
      });

      const Test = db.model('Test', schema);
      await Test.bulkWrite([{
        updateOne: {
          filter: { name: 'foo' },
          update: { $set: { name: 'bar' } }
        }
      }]);
      assert.equal(pre.length, 1);
      assert.deepStrictEqual(pre[0], [{
        updateOne: {
          filter: { name: 'foo' },
          update: { $set: { name: 'bar' } }
        }
      }]);
      assert.equal(post.length, 1);
      assert.equal(post[0].constructor.name, 'BulkWriteResult');
    });

    it('allows updating ops', async function() {
      const schema = new Schema({ name: String, prop: String });

      schema.pre('bulkWrite', function(ops) {
        ops[0].updateOne.filter.name = 'baz';
      });

      const Test = db.model('Test', schema);
      const { _id } = await Test.create({ name: 'baz' });
      await Test.bulkWrite([{
        updateOne: {
          filter: { name: 'foo' },
          update: { $set: { prop: 'test prop value' } }
        }
      }]);
      const { prop } = await Test.findById(_id).orFail();
      assert.equal(prop, 'test prop value');
    });

    it('supports error handlers', async function() {
      const schema = new Schema({ name: String, prop: String });

      const errors = [];
      schema.post('bulkWrite', function(err, res, next) {
        errors.push(err);
        next();
      });

      const Test = db.model('Test', schema);
      const { _id } = await Test.create({ name: 'baz' });
      await assert.rejects(
        Test.bulkWrite([{
          insertOne: {
            document: {
              _id
            }
          }
        }]),
        /duplicate key error/
      );
      assert.equal(errors.length, 1);
      assert.equal(errors[0].name, 'MongoBulkWriteError');
      assert.ok(errors[0].message.includes('duplicate key error'), errors[0].message);
    });

    it('post save error handler gets doc as param (gh-15480)', async function() {
      const userSchema = new mongoose.Schema({
        name: String,
        arr: [String]
      });

      let postSaveErrorCalled = false;
      let postSaveErrorName = null;
      let postSaveErrorDoc = undefined;

      // Add post-save error handler
      userSchema.post('save', function(err, doc, next) {
        postSaveErrorCalled = true;
        postSaveErrorName = err && err.name;
        postSaveErrorDoc = doc;
        next();
      });

      const User = db.model('User', userSchema);

      const original = await User.create({ name: 'Alice' });
      await User.updateOne({ _id: original._id }, { $unset: { arr: 1 } });

      const docA = await User.findById(original._id);
      const docB = await User.findById(original._id);

      // Modify and save docA to bump __v
      docA.name = 'Alice A';
      await docA.save();

      // Now attempt to save docB, which has stale __v
      docB.name = 'Alice B';
      const err = await docB.save().then(() => null, err => err);
      assert.ok(err);

      assert.ok(postSaveErrorCalled, 'post save error handler should be called');
      assert.equal(postSaveErrorName, 'VersionError');
      assert.strictEqual(postSaveErrorDoc, docB);
    });

    it('supports skipping wrapped function', async function() {
      const schema = new Schema({ name: String, prop: String });

      schema.pre('bulkWrite', function() {
        throw mongoose.skipMiddlewareFunction('skipMiddlewareFunction test');
      });

      const Test = db.model('Test', schema);
      const { _id } = await Test.create({ name: 'baz' });
      const res = await Test.bulkWrite([{
        insertOne: {
          document: {
            _id
          }
        }
      }]);
      assert.strictEqual(res, 'skipMiddlewareFunction test');
    });

    describe('pre-hook errors should propagate (gh-15881)', function() {
      for (const ordered of [true, false]) {
        it(`bulkWrite() should throw when pre-hook throws an error (ordered: ${ordered})`, async function() {
          // Arrange
          const preHookError = new Error('Pre-hook error - should stop bulkWrite');
          const { User } = createTestContext({ preHookError });

          // Act
          const error = await User.bulkWrite([{
            insertOne: { document: { name: 'Sam' } }
          }], { ordered }).then(() => null, err => err);

          // Assert
          assert.ok(error);
          assert.equal(error.message, preHookError.message);
        });
      }

      it('bulkWrite() should not execute operations when pre-hook throws', async function() {
        // Arrange
        const preHookError = new Error('Pre-hook error - should stop bulkWrite');
        const { User } = createTestContext({ preHookError });

        // Act
        await User.bulkWrite([{
          insertOne: { document: { name: 'Sam' } }
        }]).catch(() => null);

        // Assert
        const count = await User.countDocuments();
        assert.equal(count, 0);
      });

      it('bulkWrite() should call error post hook when pre-hook throws', async function() {
        // Arrange
        let errorPostHookCalled = false;
        let normalPostHookCalled = false;
        const preHookError = new Error('Pre-hook error - should stop bulkWrite');
        const { User } = createTestContext({
          preHookError,
          postHook: function() {
            normalPostHookCalled = true;
          },
          errorPostHook: function(error, _res, next) {
            if (error && error.message === preHookError.message) {
              errorPostHookCalled = true;
            }
            next(error);
          }
        });

        // Act
        await User.bulkWrite([{
          insertOne: { document: { name: 'Sam' } }
        }]).catch(() => {});

        // Assert
        assert.equal(errorPostHookCalled, true);
        assert.equal(normalPostHookCalled, false);
      });

      function createTestContext(options) {
        const schema = new Schema({ name: String });

        schema.pre('bulkWrite', function() {
          throw options.preHookError;
        });

        if (options.postHook) {
          schema.post('bulkWrite', options.postHook);
        }

        if (options.errorPostHook) {
          schema.post('bulkWrite', options.errorPostHook);
        }

        const User = db.model('User', schema);
        return { User };
      }
    });
  });
});
