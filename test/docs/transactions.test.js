'use strict';

const assert = require('assert');
const start = require('../common');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

describe('transactions', function() {
  let db;
  let _skipped = false;
  this.timeout(10000);

  before(async function() {
    if (!process.env.REPLICA_SET && !process.env.START_REPLICA_SET) {
      _skipped = true;
      this.skip();
    }
    db = start(process.env.REPLICA_SET ? { replicaSet: process.env.REPLICA_SET } : {});
    try {
      await db.asPromise();

      // Skip if not a repl set
      if (db.client.topology.constructor.name !== 'ReplSet' &&
      !db.client.topology.s.description.type.includes('ReplicaSet')) {
        _skipped = true;
        this.skip();

        throw new Error('skip');
      }

      const version = await start.mongodVersion();

      if (version[0] < 4) {
        _skipped = true;
        this.skip();
      }
    } catch {
      _skipped = true;
      this.skip();
    }
  });

  it('basic example', function() {
    const Customer = db.model('Customer', new Schema({ name: String }));

    let session = null;
    return Customer.createCollection().
      then(() => db.startSession()).
      then(_session => {
        session = _session;
        // Start a transaction
        session.startTransaction();
        // This `create()` is part of the transaction because of the `session`
        // option.
        return Customer.create([{ name: 'Test' }], { session: session });
      }).
      // Transactions execute in isolation, so unless you pass a `session`
      // to `findOne()` you won't see the document until the transaction
      // is committed.
      then(() => Customer.findOne({ name: 'Test' })).
      then(doc => assert.ok(!doc)).
      // This `findOne()` will return the doc, because passing the `session`
      // means this `findOne()` will run as part of the transaction.
      then(() => Customer.findOne({ name: 'Test' }).session(session)).
      then(doc => assert.ok(doc)).
      // Once the transaction is committed, the write operation becomes
      // visible outside of the transaction.
      then(() => session.commitTransaction()).
      then(() => Customer.findOne({ name: 'Test' })).
      then(doc => assert.ok(doc)).
      then(() => session.endSession());
  });

  it('withTransaction', function() {
    // acquit:ignore:start
    const Customer = db.model('Customer_withTrans', new Schema({ name: String }));
    // acquit:ignore:end
    let session = null;
    return Customer.createCollection().
      then(() => Customer.startSession()).
      // The `withTransaction()` function's first parameter is a function
      // that returns a promise.
      then(_session => {
        session = _session;
        return session.withTransaction(() => {
          return Customer.create([{ name: 'Test' }], { session: session });
        });
      }).
      then(() => Customer.countDocuments()).
      then(count => assert.strictEqual(count, 1)).
      then(() => session.endSession());
  });

  it('abort', function() {
    // acquit:ignore:start
    const Customer = db.model('Customer0', new Schema({ name: String }));
    // acquit:ignore:end
    let session = null;
    return Customer.createCollection().
      then(() => Customer.startSession()).
      then(_session => {
        session = _session;
        session.startTransaction();
        return Customer.create([{ name: 'Test' }], { session: session });
      }).
      then(() => Customer.create([{ name: 'Test2' }], { session: session })).
      then(() => session.abortTransaction()).
      then(() => Customer.countDocuments()).
      then(count => assert.strictEqual(count, 0)).
      then(() => session.endSession());
  });

  it('save', function() {
    const User = db.model('User', new Schema({ name: String }));

    let session = null;
    return User.createCollection().
      then(() => db.startSession()).
      then(_session => {
        session = _session;
        return User.create({ name: 'foo' });
      }).
      then(() => {
        session.startTransaction();
        return User.findOne({ name: 'foo' }).session(session);
      }).
      then(user => {
        // Getter/setter for the session associated with this document.
        assert.ok(user.$session());
        user.name = 'bar';
        // By default, `save()` uses the associated session
        return user.save();
      }).
      then(() => User.findOne({ name: 'bar' })).
      // Won't find the doc because `save()` is part of an uncommitted transaction
      then(doc => assert.ok(!doc)).
      then(() => session.commitTransaction()).
      then(() => session.endSession()).
      then(() => User.findOne({ name: 'bar' })).
      then(doc => assert.ok(doc));
  });

  it('create (gh-6909)', function() {
    const User = db.model('gh6909_User', new Schema({ name: String }));

    let session = null;
    return User.createCollection().
      then(() => db.startSession()).
      then(_session => {
        session = _session;
        session.startTransaction();
        return User.create([{ name: 'foo' }], { session: session });
      }).
      then(users => {
        users[0].name = 'bar';
        return users[0].save();
      }).
      then(() => User.findOne({ name: 'bar' })).
      then(user => {
        // Not in transaction, shouldn't find it
        assert.ok(!user);

        session.commitTransaction();
      });
  });

  it('aggregate', function() {
    const Event = db.model('Event', new Schema({ createdAt: Date }), 'Event');

    let session = null;
    return Event.createCollection().
      then(() => db.startSession()).
      then(_session => {
        session = _session;
        session.startTransaction();
        return Event.insertMany([
          { createdAt: new Date('2018-06-01') },
          { createdAt: new Date('2018-06-02') },
          { createdAt: new Date('2017-06-01') },
          { createdAt: new Date('2017-05-31') }
        ], { session: session });
      }).
      then(() => Event.aggregate([
        {
          $group: {
            _id: {
              month: { $month: '$createdAt' },
              year: { $year: '$createdAt' }
            },
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1, '_id.year': -1, '_id.month': -1 } }
      ]).session(session)).
      then(res => assert.deepEqual(res, [
        { _id: { month: 6, year: 2018 }, count: 2 },
        { _id: { month: 6, year: 2017 }, count: 1 },
        { _id: { month: 5, year: 2017 }, count: 1 }
      ])).
      then(() => session.commitTransaction()).
      then(() => session.endSession());
  });

  describe('populate (gh-6754)', function() {
    let Author;
    let Article;
    let session;

    before(function() {
      if (_skipped) {
        this.skip();
        return; // https://github.com/mochajs/mocha/issues/2546
      }

      Author = db.model('Author', new Schema({ name: String }), 'Author');
      Article = db.model('Article', new Schema({
        author: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Author'
        }
      }), 'Article');

      return Author.createCollection().
        then(() => Article.createCollection());
    });

    beforeEach(function() {
      return Author.deleteMany({}).
        then(() => Article.deleteMany({})).
        then(() => db.startSession()).
        then(_session => {
          session = _session;
          return session.startTransaction();
        });
    });

    afterEach(async function() {
      await session.commitTransaction();
      return session.endSession();
    });

    it('`populate()` uses the querys session', function() {
      return Author.create([{ name: 'Val' }], { session: session }).
        then(authors => Article.create([{ author: authors[0]._id }], { session: session })).
        then(articles => {
          return Article.
            findById(articles[0]._id).
            session(session).
            populate('author');
        }).
        then(article => assert.equal(article.author.name, 'Val'));
    });

    for (const plainOptions of [false, true]) {
      it(`uses the cloned query's session with ${plainOptions ? 'plain-object' : 'normalized'} populate options`, async function() {
        const author = await Author.create({ name: 'Alice' });
        const article = await Article.create({ author: author._id });
        const query = Article.findById(article._id).session(session);
        if (plainOptions) {
          query.mongooseOptions({ populate: { author: { path: 'author', options: {} } } });
        } else {
          query.populate('author');
        }
        const original = await query;
        assert.strictEqual(original.author.name, 'Alice');

        const nextSession = await db.startSession();
        try {
          await nextSession.withTransaction(async() => {
            await Author.updateOne({ _id: author._id }, { name: 'Bob' }, { session: nextSession });
            const cloned = await query.clone().session(nextSession);
            assert.strictEqual(cloned.author.name, 'Bob');
          });
          const withoutSession = await query.clone().session(null);
          assert.strictEqual(withoutSession.author.name, 'Bob');
        } finally {
          await nextSession.endSession();
        }
      });
    }

    it('can override `populate()` session', function() {
      return Author.create([{ name: 'Val' }], { session: session }).
        // Article created _outside_ the transaction
        then(authors => Article.create([{ author: authors[0]._id }])).
        then(articles => {
          return Article.
            findById(articles[0]._id).
            populate({ path: 'author', options: { session: session } });
        }).
        then(article => assert.equal(article.author.name, 'Val'));
    });

    it('`Document#populate()` uses the documents `$session()` by default', function() {
      return Author.create([{ name: 'Val' }], { session: session }).
        then(authors => Article.create([{ author: authors[0]._id }], { session: session })).
        // By default, the populate query should use the associated `$session()`
        then(articles => Article.findById(articles[0]._id).session(session)).
        then(article => {
          assert.ok(article.$session());
          return article.populate('author');
        }).
        then(article => assert.equal(article.author.name, 'Val'));
    });

    it('`Document#populate()` supports overwriting the session', function() {
      return Author.create([{ name: 'Val' }], { session: session }).
        then(authors => Article.create([{ author: authors[0]._id }], { session: session })).
        then(() => Article.findOne().session(session)).
        then(article => {
          return article.
            populate({ path: 'author', options: { session: null } });
        }).
        then(article => assert.ok(!article.author));
    });
  });

  it('deleteOne and deleteMany (gh-7857)(gh-6805)', function() {
    const Character = db.model('Character', new Schema({ name: String }), 'Character');

    let session = null;
    return Character.createCollection().
      then(() => db.startSession()).
      then(_session => {
        session = _session;
        session.startTransaction();
        return Character.insertMany([
          { name: 'Tyrion Lannister' },
          { name: 'Cersei Lannister' },
          { name: 'Jon Snow' },
          { name: 'Daenerys Targaryen' }
        ], { session: session });
      }).
      then(() => Character.deleteMany({ name: /Lannister/ }, { session: session })).
      then(() => Character.deleteOne({ name: 'Jon Snow' }, { session: session })).
      then(() => Character.find({}).session(session)).
      then(res => assert.equal(res.length, 1)).
      then(() => session.commitTransaction()).
      then(() => session.endSession());
  });

  it('remove, update, updateOne (gh-7455)', async function() {
    const Character = db.model('gh7455_Character', new Schema({ name: String, title: String }, { versionKey: false }));

    await Character.create({ name: 'Tyrion Lannister' });
    const session = await db.startSession();

    session.startTransaction();

    const tyrion = await Character.findOne().session(session);

    await tyrion.updateOne({ title: 'Hand of the King' });

    // Session isn't committed
    assert.equal(await Character.countDocuments({ title: /hand/i }), 0);

    await tyrion.deleteOne();

    // Undo both update and delete since doc should pull from `$session()`
    await session.abortTransaction();
    session.endSession();

    const fromDb = await Character.findOne().then(doc => doc.toObject());
    delete fromDb._id;
    assert.deepEqual(fromDb, { name: 'Tyrion Lannister' });
  });

  it('distinct (gh-8006)', async function() {
    const Character = db.model('gh8006_Character', new Schema({ name: String, rank: String }, { versionKey: false }));

    const session = await db.startSession();

    session.startTransaction();
    await Character.create([
      { name: 'Will Riker', rank: 'Commander' },
      { name: 'Jean-Luc Picard', rank: 'Captain' }
    ], { session, ordered: true });

    let names = await Character.distinct('name', {}, { session });
    assert.deepStrictEqual(names.sort(), ['Jean-Luc Picard', 'Will Riker']);

    names = await Character.distinct('name', { rank: 'Captain' }, { session });
    assert.deepStrictEqual(names.sort(), ['Jean-Luc Picard']);

    // Undo both update and delete since doc should pull from `$session()`
    await session.abortTransaction();
    session.endSession();
  });

  it('save() with no changes (gh-8571)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    const session = await db.startSession();
    await session.withTransaction(async() => {
      const test = await Test.create([{}], { session }).then(res => res[0]);
      await test.save(); // throws DocumentNotFoundError
    });
    await session.endSession();
  });

  describe('transactionAsyncLocalStorage option', function() {
    let m;
    before(async function() {
      m = new mongoose.Mongoose();
      m.set('transactionAsyncLocalStorage', true);

      await m.connect(start.uri);
    });

    after(async function() {
      await m.disconnect();
    });

    it('transaction() sets `session` by default if transactionAsyncLocalStorage option is set', async function() {
      const Test = m.model('Test', m.Schema({ name: String }));

      await Test.createCollection();
      await Test.deleteMany({});

      let doc = new Test({ name: 'test_transactionAsyncLocalStorage' });
      await assert.rejects(
        () => m.connection.transaction(async() => {
          await doc.save();

          await Test.updateOne({ name: 'foo' }, { name: 'foo' }, { upsert: true });

          let docs = await Test.aggregate([{ $match: { _id: doc._id } }]);
          assert.equal(docs.length, 1);

          const aggCursor = Test.aggregate([{ $match: { _id: doc._id } }]).cursor();
          docs = [await aggCursor.next()];
          assert.equal(docs[0].name, 'test_transactionAsyncLocalStorage');

          docs = await Test.find({ _id: doc._id });
          assert.equal(docs.length, 1);

          docs = await async function test() {
            return await Test.findOne({ _id: doc._id });
          }();
          assert.equal(doc.name, 'test_transactionAsyncLocalStorage');

          await Test.insertMany([{ name: 'bar' }]);

          throw new Error('Oops!');
        }),
        /Oops!/
      );
      let exists = await Test.exists({ _id: doc._id });
      assert.ok(!exists);

      exists = await Test.exists({ name: 'foo' });
      assert.ok(!exists);

      exists = await Test.exists({ name: 'bar' });
      assert.ok(!exists);

      doc = new Test({ name: 'test_transactionAsyncLocalStorage' });
      await assert.rejects(
        () => m.connection.transaction(async() => {
          await doc.save({ session: null });
          throw new Error('Oops!');
        }),
        /Oops!/
      );
      exists = await Test.exists({ _id: doc._id });
      assert.ok(exists);
    });

    it('bulkSave() rejects for a document with no changes that the transaction deleted (gh-16713)', async function() {
      // Arrange
      m.deleteModel(/Test/);
      const Test = m.model('Test', m.Schema({ name: String }));
      await Test.createCollection();
      await Test.deleteMany({});
      const [doc] = await Test.insertMany([{ name: 'deleted in the transaction' }]);

      // Act
      const err = await m.connection.transaction(async() => {
        await Test.deleteOne({ _id: doc._id });
        await Test.bulkSave([doc]);
      }).then(() => null, err => err);

      // Assert
      assert.equal(err?.name, 'DocumentNotFoundError');
    });

    it('bulkSave() uses the transaction session while the connection buffers (gh-16713)', async function() {
      // Arrange
      m.deleteModel(/Test/);
      const schema = m.Schema({ name: String });
      const Test = m.model('Test', schema);
      await Test.createCollection();
      await Test.deleteMany({});
      const [doc] = await Test.insertMany([{ name: 'deleted in the transaction' }]);
      const bufferingConnection = m.createConnection();
      const BufferingTest = bufferingConnection.model('Test', schema);

      // Act
      const err = await m.connection.transaction(async() => {
        await Test.deleteOne({ _id: doc._id });
        const buffered = new Promise(resolve => bufferingConnection.once('buffer', resolve));
        const bulkSave = BufferingTest.bulkSave([doc]);
        await buffered;
        bufferingConnection.setClient(m.connection.client);
        await bulkSave;
      }).then(() => null, err => err);

      // Assert
      assert.equal(err?.name, 'DocumentNotFoundError');
    });
  });

  it('transaction() resets $isNew on error', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const doc = new Test({ name: 'test' });
    assert.ok(doc.$isNew);
    await assert.rejects(
      db.transaction(async(session) => {
        await doc.save({ session });
        throw new Error('Oops!');
      }),
      /Oops!/
    );
    assert.ok(doc.$isNew);
    const exists = await Test.exists({ _id: doc._id });
    assert.ok(!exists);
  });

  it('transaction() resets $isNew between retries (gh-13698)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const doc = new Test({ name: 'test' });
    assert.ok(doc.$isNew);
    let retryCount = 0;
    await db.transaction(async(session) => {
      assert.ok(doc.$isNew);
      await doc.save({ session });
      if (++retryCount < 3) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    const docs = await Test.find();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].name, 'test');
  });

  describe('transaction() when commitTransaction() fails (gh-16639)', function() {
    let originalStartSession;

    // Make the first `commitTransaction()` abort the transaction and fail with the given error,
    // as the driver does when the primary steps down before the commit. The driver retries
    // the whole callback when the error is transient.
    function failFirstCommit(createError) {
      originalStartSession = db.startSession;
      let failed = false;
      db.startSession = async function() {
        const session = await originalStartSession.apply(this, arguments);
        const commitTransaction = session.commitTransaction.bind(session);
        session.commitTransaction = async function() {
          if (!failed) {
            failed = true;
            await session.abortTransaction();
            throw createError();
          }
          return commitTransaction();
        };
        return session;
      };
    }

    afterEach(function() {
      if (originalStartSession != null) {
        db.startSession = originalStartSession;
        originalStartSession = null;
      }
    });

    it('re-saves modified documents when the driver retries after a transient commit error', async function() {
      db.deleteModel(/Test/);
      const Test = db.model('Test', Schema({ name: String }));

      await Test.createCollection();
      await Test.deleteMany({});

      const { _id } = await Test.create({ name: 'initial' });
      const doc = await Test.findById(_id).orFail();

      failFirstCommit(() => new mongoose.mongo.MongoServerError({
        message: 'test',
        errorLabels: ['TransientTransactionError']
      }));

      let attempts = 0;
      await db.transaction(async(session) => {
        ++attempts;
        doc.name = 'updated';
        await doc.save({ session });
      });

      const fromDb = await Test.findById(_id).orFail();
      assert.strictEqual(attempts, 2);
      assert.strictEqual(fromDb.name, 'updated');
    });

    it('re-inserts new documents when the driver retries after a transient commit error', async function() {
      db.deleteModel(/Test/);
      const Test = db.model('Test', Schema({ name: String }));

      await Test.createCollection();
      await Test.deleteMany({});

      failFirstCommit(() => new mongoose.mongo.MongoServerError({
        message: 'test',
        errorLabels: ['TransientTransactionError']
      }));

      const doc = new Test({ name: 'test' });
      let attempts = 0;
      await db.transaction(async(session) => {
        ++attempts;
        await doc.save({ session });
      });

      const docs = await Test.find();
      assert.strictEqual(attempts, 2);
      assert.strictEqual(docs.length, 1);
      assert.strictEqual(docs[0].name, 'test');
      assert.ok(!doc.$isNew);
    });
  });

  it('transaction() resets $isDeleted between retries', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const doc = await Test.create({ name: 'test' });
    const isDeletedBefore = [];
    let retryCount = 0;

    await db.transaction(async(session) => {
      isDeletedBefore.push(doc.$isDeleted());
      await doc.deleteOne({ session });
      if (++retryCount < 2) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    assert.deepStrictEqual(
      {
        isDeletedBefore,
        stillExists: await Test.exists({ _id: doc._id }) != null
      },
      {
        isDeletedBefore: [false, false],
        stillExists: false
      }
    );
  });

  it('handles resetting array state with $set atomic (gh-13698)', async function() {
    db.deleteModel(/Test/);
    const subItemSchema = new mongoose.Schema(
      {
        name: { type: String, required: true }
      },
      { _id: false }
    );

    const itemSchema = new mongoose.Schema(
      {
        name: { type: String, required: true },
        subItems: { type: [subItemSchema], required: true }
      },
      { _id: false }
    );

    const schema = new mongoose.Schema({
      items: { type: [itemSchema], required: true }
    });

    const Test = db.model('Test', schema);

    const { _id } = await Test.create({
      items: [
        { name: 'test1', subItems: [{ name: 'x1' }] },
        { name: 'test2', subItems: [{ name: 'x2' }] }
      ]
    });

    const doc = await Test.findById(_id).orFail();
    let attempt = 0;

    const res = await db.transaction(async(session) => {
      await doc.save({ session });

      if (attempt === 0) {
        attempt += 1;
        throw new mongoose.mongo.MongoServerError({
          message: 'Test transient transaction failures & retries',
          errorLabels: [mongoose.mongo.MongoErrorLabel.TransientTransactionError]
        });
      }

      return { answer: 42 };
    });
    assert.deepStrictEqual(res, { answer: 42 });

    const { items } = await Test.findById(_id).orFail();
    assert.ok(Array.isArray(items));
    assert.equal(items.length, 2);
    assert.equal(items[0].name, 'test1');
    assert.equal(items[0].subItems.length, 1);
    assert.equal(items[0].subItems[0].name, 'x1');
    assert.equal(items[1].name, 'test2');
    assert.equal(items[1].subItems.length, 1);
    assert.equal(items[1].subItems[0].name, 'x2');
  });

  it('transaction() resets $isNew between retries with bulkSave() (gh-16432)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const doc = new Test({ name: 'test' });
    assert.ok(doc.$isNew);
    let retryCount = 0;
    await db.transaction(async(session) => {
      assert.ok(doc.$isNew);
      await Test.bulkSave([doc], { session });
      if (++retryCount < 3) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    const docs = await Test.find();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].name, 'test');
  });

  it('transaction() restores modified paths between retries with bulkSave() (gh-16432)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const { _id } = await Test.create({ name: 'initial' });

    const doc = await Test.findById(_id).orFail();
    let retryCount = 0;
    await db.transaction(async(session) => {
      doc.name = 'updated';
      await Test.bulkSave([doc], { session });
      if (++retryCount < 3) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    const fromDb = await Test.findById(_id).orFail();
    assert.equal(fromDb.name, 'updated');
  });

  it('bulkSave() rejects for a document with no changes that the transaction deleted (gh-16713)', async function() {
    // Arrange
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));
    await Test.createCollection();
    await Test.deleteMany({});
    const [doc] = await Test.insertMany([{ name: 'deleted in the transaction' }]);

    // Act
    const err = await db.transaction(async(session) => {
      await Test.deleteOne({ _id: doc._id }, { session });
      await Test.bulkSave([doc], { session });
    }).then(() => null, err => err);

    // Assert
    assert.equal(err?.name, 'DocumentNotFoundError');
  });

  it('bulkSave() finds a document with no changes through the session of the document (gh-16713)', async function() {
    // Arrange
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));
    await Test.createCollection();
    await Test.deleteMany({});

    // Act
    const err = await db.transaction(async(session) => {
      const [doc] = await Test.insertMany([{ name: 'created in the transaction' }], { session });
      await Test.bulkSave([doc]);
    }).then(() => null, err => err);

    // Assert
    assert.strictEqual(err, null);
  });

  it('bulkSave() keeps the write error of an unordered call that stops the transaction (gh-16713)', async function() {
    // Arrange
    db.deleteModel(/Test/);
    const savedNames = [];
    const schema = Schema({ name: String });
    schema.post('save', function() {
      savedNames.push(this.name);
    });
    const Test = db.model('Test', schema);
    await Test.createCollection();
    await Test.deleteMany({});
    const [existing] = await Test.insertMany([{ name: 'existing' }]);
    const duplicate = new Test({ _id: existing._id, name: 'duplicate' });
    const session = await db.startSession();
    session.startTransaction();

    // Act
    const err = await Test.bulkSave([existing, duplicate], { session, ordered: false }).then(() => null, err => err);
    await session.endSession();

    // Assert
    assert.equal(err?.name, 'MongoBulkWriteError');
    assert.deepStrictEqual(savedNames, []);
  });

  it('bulkSave() marks an insert as saved when the check of an unordered call fails and the transaction commits (gh-16713)', async function() {
    // Arrange
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }));
    await Test.createCollection();
    await Test.deleteMany({});
    const [existing] = await Test.insertMany([{ name: 'existing' }]);
    existing.$where = {};
    existing.$where.circular = existing.$where;
    const inserted = new Test({ name: 'inserted' });
    const session = await db.startSession();
    session.startTransaction();

    // Act
    const err = await Test.bulkSave([existing, inserted], { session, ordered: false }).then(() => null, err => err);
    await session.commitTransaction();
    await session.endSession();

    // Assert
    assert.equal(err?.name, 'BSONError');
    assert.strictEqual(await Test.countDocuments({ _id: inserted._id }), 1);
    assert.strictEqual(inserted.isNew, false);
  });

  it('bulkSave() uses the session of the document while the connection buffers (gh-16713)', async function() {
    // Arrange
    db.deleteModel(/Test/);
    const schema = Schema({ name: String });
    const Test = db.model('Test', schema);
    await Test.createCollection();
    await Test.deleteMany({});
    const bufferingConnection = mongoose.createConnection();
    const BufferingTest = bufferingConnection.model('Test', schema);

    // Act
    const err = await db.transaction(async(session) => {
      const [doc] = await Test.insertMany([{ name: 'created in the transaction' }], { session });
      const buffered = new Promise(resolve => bufferingConnection.once('buffer', resolve));
      const bulkSave = BufferingTest.bulkSave([doc]);
      await buffered;
      bufferingConnection.setClient(db.client);
      await bulkSave;
    }).then(() => null, err => err);

    // Assert
    assert.strictEqual(err, null);
  });

  it('transaction() retains modified status for documents created outside of the transaction then modified inside the transaction (gh-13973)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ status: String }));

    await Test.createCollection();
    await Test.deleteMany({});

    const { _id } = await Test.create({ status: 'test' });
    const doc = await Test.findById(_id);

    let i = 0;
    await db.transaction(async(session) => {
      doc.status = 'test2';
      assert.ok(doc.$isModified('status'));
      await doc.save({ session });
      if (++i < 3) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    assert.equal(i, 3);
  });

  it('transaction() still sends $inc when retrying', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', new Schema({ num: Number }));
    await Test.createCollection();
    await Test.deleteMany({});
    const { _id } = await Test.create({ num: 0 });
    const doc = await Test.findById(_id);
    doc.$inc('num', 1);
    await Test.updateOne({ _id }, { $inc: { num: 10 } });

    const changes = [];
    await db.transaction(async(session) => {
      changes.push(doc.$getChanges());
      await doc.save({ session });
      if (changes.length === 1) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    assert.deepStrictEqual(changes, [{ $inc: { num: 1 } }, { $inc: { num: 1 } }]);
    const res = await Test.findById(_id);
    assert.strictEqual(res.num, 11);
  });

  it('transaction() avoids duplicating atomic operations (gh-14848)', async function() {
    db.deleteModel(/Test/);
    const subItemSchema = new mongoose.Schema(
      {
        name: { type: String, required: true }
      },
      { _id: false }
    );
    const itemSchema = new mongoose.Schema(
      {
        name: { type: String, required: true },
        subItems: { type: [subItemSchema], required: true }
      },
      { _id: false }
    );
    const schema = new mongoose.Schema({
      items: { type: [itemSchema], required: true }
    });
    const Test = db.model('Test', schema);


    await Test.createCollection();
    await Test.deleteMany({});

    const { _id } = await Test.create({
      items: [
        { name: 'test1', subItems: [{ name: 'x1' }] },
        { name: 'test2', subItems: [{ name: 'x2' }] }
      ]
    });

    let doc = await Test.findById(_id);

    doc.items.push({ name: 'test3', subItems: [{ name: 'x3' }] });

    let i = 0;
    await db.transaction(async(session) => {
      await doc.save({ session });
      if (++i < 3) {
        throw new mongoose.mongo.MongoServerError({
          errorLabels: ['TransientTransactionError']
        });
      }
    });

    assert.equal(i, 3);

    doc = await Test.findById(_id);
    assert.equal(doc.items.length, 3);
  });

  it('doesnt apply schema write concern to transaction operations (gh-11382)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ status: String }, { writeConcern: { w: 'majority' } }));

    await Test.createCollection();
    await Test.deleteMany({});

    const session = await db.startSession();

    await session.withTransaction(async function() {
      await Test.findOneAndUpdate({}, { name: 'test' }, { session });
    });

    await session.endSession();
  });

  it('allows custom transaction wrappers to store and reset document state with $createModifiedPathsSnapshot (gh-14268)', async function() {
    db.deleteModel(/Test/);
    const Test = db.model('Test', Schema({ name: String }, { writeConcern: { w: 'majority' } }));

    await Test.createCollection();
    await Test.deleteMany({});

    const { _id } = await Test.create({ name: 'foo' });
    const doc = await Test.findById(_id);
    doc.name = 'bar';
    for (let i = 0; i < 2; ++i) {
      const session = await db.startSession();
      const snapshot = doc.$createModifiedPathsSnapshot();
      session.startTransaction();

      await doc.save({ session });
      if (i === 0) {
        await session.abortTransaction();
        doc.$restoreModifiedPathsSnapshot(snapshot);
      } else {
        await session.commitTransaction();
      }
      await session.endSession();
    }

    const { name } = await Test.findById(_id);
    assert.strictEqual(name, 'bar');
  });

  it('throws error if using `create()` with multiple docs in a transaction (gh-15091)', async function() {
    const BookingSchema = new Schema({
      user: mongoose.Types.ObjectId,
      slot: mongoose.Types.ObjectId,
      bookingFor: String,
      moreInfo: String
    });

    // Create models
    db.deleteModel(/Test/);
    const Booking = db.model('Test', BookingSchema);

    // Define a sample payload
    const user = { userId: new mongoose.Types.ObjectId() };
    const payload = {
      slotId: new mongoose.Types.ObjectId(),
      data: [
        { bookingFor: 'Person A', moreInfo: 'Some info' },
        { bookingFor: 'Person B', moreInfo: 'Other info' }
      ]
    };

    const session = await db.startSession();
    session.startTransaction();

    const bookingData = payload.data.map((obj) => ({
      user: user.userId,
      slot: payload.slotId,
      bookingFor: obj.bookingFor,
      moreInfo: obj.moreInfo
    }));

    const bookings = await Booking.create(bookingData, { session, ordered: true });
    assert.equal(bookings.length, 2);

    await assert.rejects(
      Booking.create(bookingData, { session }),
      /Cannot call `create\(\)` with a session and multiple documents unless `ordered: true` is set/
    );

    await session.abortTransaction();
    await session.endSession();
  });
});
