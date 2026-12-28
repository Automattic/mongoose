/**
 * Test dependencies.
 */

'use strict';

const start = require('./common');

const assert = require('assert');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;
const DocumentObjectId = mongoose.Types.ObjectId;

describe('document modified', function() {
  let BlogPost;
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

  beforeEach(function() {
    const Comments = new Schema();

    Comments.add({
      title: String,
      date: Date,
      body: String,
      comments: [Comments]
    });

    const BlogPostSchema = new Schema({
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

    BlogPostSchema
      .path('title')
      .get(function(v) {
        if (v) {
          return v.toUpperCase();
        }
        return v;
      });

    BlogPostSchema
      .virtual('titleWithAuthor')
      .get(function() {
        return this.get('title') + ' by ' + this.get('author');
      })
      .set(function(val) {
        const split = val.split(' by ');
        this.set('title', split[0]);
        this.set('author', split[1]);
      });

    BlogPostSchema.method('cool', function() {
      return this;
    });

    BlogPostSchema.static('woot', function() {
      return this;
    });

    BlogPost = db.model('BlogPost', BlogPostSchema);
  });

  describe('modified states', function() {
    it('reset after save', async function() {
      const B = BlogPost;
      const b = new B();

      b.numbers.push(3);
      await b.save();

      b.numbers.push(3);
      await b.save();

      const blogPost = await B.findById(b);
      assert.equal(blogPost.numbers.length, 2);
    });

    it('of embedded docs reset after save', async() => {
      const post = new BlogPost({ title: 'hocus pocus' });
      post.comments.push({ title: 'Humpty Dumpty', comments: [{ title: 'nested' }] });
      await post.save();
      const mFlag = post.comments[0].isModified('title');
      assert.equal(mFlag, false);
      assert.equal(post.isModified('title'), false);
    });
  });

  describe('isDefault', function() {
    it('works', function() {
      const MyModel = db.model('Test',
        { name: { type: String, default: 'Val ' }, other: String });
      const m = new MyModel();
      assert.ok(m.$isDefault('name'));
      assert.ok(!m.$isDefault('other'));

      assert.ok(m.$isDefault(['name', 'other']));
      assert.ok(!m.$isDefault(['other']));
    });
  });

  describe('isModified', function() {
    it('should not throw with no argument', function() {
      const post = new BlogPost();

      assert.doesNotThrow(function() {
        post.isModified();
      });
    });

    it('when modifying keys', function() {
      const post = new BlogPost();
      post.init({
        title: 'Test',
        slug: 'test',
        date: new Date()
      });

      assert.equal(post.isModified('title'), false);
      post.set('title', 'test');
      assert.equal(post.isModified('title'), true);

      assert.equal(post.isModified('date'), false);
      post.set('date', new Date(post.date.getTime() + 10));
      assert.equal(post.isModified('date'), true);

      assert.equal(post.isModified('meta.date'), false);
    });

    it('setting a key identically to its current value should not dirty the key', function() {
      const post = new BlogPost();
      post.init({
        title: 'Test',
        slug: 'test',
        date: new Date()
      });

      assert.equal(post.isModified('title'), false);
      post.set('title', 'Test');
      assert.equal(post.isModified('title'), false);
    });

    it('should support passing a string of keys separated by a blank space as the first argument', function() {
      const post = new BlogPost();
      post.init({
        title: 'Test',
        slug: 'test',
        date: new Date()
      });

      assert.equal(post.isModified('title'), false);
      post.set('title', 'modified title');
      assert.equal(post.isModified('title'), true);
      assert.equal(post.isModified('slug'), false);
      assert.equal(post.isModified('title slug'), true);
    });

    it('does not report a path as modified when only a path that is a prefix of its name changed', function() {
      const Test = db.model('Test', new Schema({ name: String, nameNormalized: String }));
      const doc = new Test();
      doc.init({ name: 'foo', nameNormalized: 'foo' });

      doc.set('name', 'bar');
      assert.equal(doc.isModified('name'), true);
      assert.equal(doc.isModified('nameNormalized'), false);
    });


    describe('on DocumentArray', function() {
      it('work', function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
        });

        assert.equal(post.isModified('comments.0.title'), false);
        post.get('comments')[0].set('title', 'Woot');
        assert.equal(post.isModified('comments'), true);
        assert.equal(post.isDirectModified('comments'), false);
        assert.equal(post.isModified('comments.0.title'), true);
        assert.equal(post.isDirectModified('comments.0.title'), true);
      });
      it('with push (gh-14024)', async function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
        });

        post.comments.push({ title: 'new comment', body: 'test' });

        assert.equal(post.isModified('comments.0.title', { ignoreAtomics: true }), false);
        assert.equal(post.isModified('comments.0.body', { ignoreAtomics: true }), false);
        assert.equal(post.get('comments')[0].isModified('body', { ignoreAtomics: true }), false);
      });
      it('with push and set (gh-14024)', async function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
        });

        post.comments.push({ title: 'new comment', body: 'test' });
        post.get('comments')[0].set('title', 'Woot');

        assert.equal(post.isModified('comments', { ignoreAtomics: true }), true);
        assert.equal(post.isModified('comments.0.title', { ignoreAtomics: true }), true);
        assert.equal(post.isDirectModified('comments.0.title'), true);
        assert.equal(post.isDirectModified('comments.0.body'), false);
        assert.equal(post.isModified('comments.0.body', { ignoreAtomics: true }), false);

        assert.equal(post.isModified('comments', { ignoreAtomics: true }), true);
        assert.equal(post.isModified('comments.0.title', { ignoreAtomics: true }), true);
        assert.equal(post.isDirectModified('comments.0.title'), true);
        assert.equal(post.isDirectModified('comments.0.body'), false);
        assert.equal(post.isModified('comments.0.body', { ignoreAtomics: true }), false);
      });
      it('with accessors', function() {
        const post = new BlogPost();
        post.init({
          title: 'Test',
          slug: 'test',
          comments: [{ title: 'Test', date: new Date(), body: 'Test' }]
        });

        assert.equal(post.isModified('comments.0.body'), false);
        post.get('comments')[0].body = 'Woot';
        assert.equal(post.isModified('comments'), true);
        assert.equal(post.isDirectModified('comments'), false);
        assert.equal(post.isDirectModified(['comments']), false);
        assert.equal(post.isModified('comments.0.body'), true);
        assert.equal(post.isDirectModified('comments.0.body'), true);
        assert.equal(post.isDirectModified(['comments.0.body', 'comments']), true);
      });
    });

    describe('on MongooseArray', function() {
      it('atomic methods', function() {
        const post = new BlogPost();
        assert.equal(post.isModified('owners'), false);
        post.get('owners').push(new DocumentObjectId());
        assert.equal(post.isModified('owners'), true);
      });
      it('native methods', function() {
        const post = new BlogPost();
        assert.equal(post.isModified('owners'), false);
      });
    });

    it('on entire document', async function() {
      const doc = {
        title: 'Test',
        slug: 'test',
        date: new Date(),
        meta: {
          date: new Date(),
          visitors: 5
        },
        published: true,
        mixed: { x: [{ y: [1, 'yes', 2] }] },
        numbers: [],
        owners: [new DocumentObjectId(), new DocumentObjectId()],
        comments: [
          { title: 'Test', date: new Date(), body: 'Test' },
          { title: 'Super', date: new Date(), body: 'Cool' }
        ]
      };

      const post = await BlogPost.create(doc);

      const postRead = await BlogPost.findById(post.id);

      // set the same data again back to the document.
      // expected result, nothing should be set to modified
      assert.equal(postRead.isModified('comments'), false);
      assert.equal(postRead.isNew, false);
      postRead.set(postRead.toObject());

      assert.equal(postRead.isModified('title'), false);
      assert.equal(postRead.isModified('slug'), false);
      assert.equal(postRead.isModified('date'), false);
      assert.equal(postRead.isModified('meta.date'), false);
      assert.equal(postRead.isModified('meta.visitors'), false);
      assert.equal(postRead.isModified('published'), false);
      assert.equal(postRead.isModified('mixed'), false);
      assert.equal(postRead.isModified('numbers'), false);
      assert.equal(postRead.isModified('owners'), false);
      assert.equal(postRead.isModified('comments'), false);

      const arr = postRead.comments.slice();
      arr[2] = postRead.comments.create({ title: 'index' });
      postRead.comments = arr;

      assert.equal(postRead.isModified('comments'), true);
    });

    it('should let you set ref paths (gh-1530)', async function() {
      const parentSchema = new Schema({
        child: { type: Schema.Types.ObjectId, ref: 'Child' }
      });
      const Parent = db.model('Parent', parentSchema);
      const childSchema = new Schema({
        name: String
      });

      let preCalls = 0;
      childSchema.pre('save', function() {
        ++preCalls;
      });

      let postCalls = 0;
      childSchema.post('save', function(doc, next) {
        ++postCalls;
        next();
      });
      const Child = db.model('Child', childSchema);

      const p = new Parent();
      const c = new Child({ name: 'Luke' });
      p.child = c;
      assert.equal(p.child.name, 'Luke');

      await p.save();

      assert.equal(p.child.name, 'Luke');
      const originalParent = p;

      const foundParent = await Parent.findOne({});

      assert.ok(foundParent.child);
      assert.ok(typeof foundParent.child.name === 'undefined');
      assert.equal(preCalls, 0);
      assert.equal(postCalls, 0);

      const child = await Child.findOne({ name: 'Luke' });
      assert.ok(!child);

      await originalParent.child.save();

      const child2 = await Child.findOne({ name: 'Luke' });

      assert.ok(child2);
      assert.equal(foundParent.child.toString(), child2._id.toString());
    });

    it('properly sets populated for gh-1530 (gh-2678)', function() {
      const parentSchema = new Schema({
        name: String,
        child: { type: Schema.Types.ObjectId, ref: 'Child' }
      });

      const Parent = db.model('Parent', parentSchema);
      const Child = db.model('Child', parentSchema);

      const child = new Child({ name: 'Mary' });
      const p = new Parent({ name: 'Alex', child: child });

      assert.equal(child._id.toString(), p.populated('child').toString());
    });

    describe('manually populating arrays', function() {
      let db;

      before(function() {
        db = start();
      });

      after(async function() {
        await db.close();
      });

      it('gh-1530 for arrays (gh-3575)', function() {
        const parentSchema = new Schema({
          name: String,
          children: [{ type: Schema.Types.ObjectId, ref: 'Child' }]
        });

        const Parent = db.model('Parent', parentSchema);
        const Child = db.model('Child', parentSchema);

        const child = new Child({ name: 'Luke' });
        const p = new Parent({ name: 'Anakin', children: [child] });

        assert.equal('Luke', p.children[0].name);
        assert.ok(p.populated('children'));
      });

      it('setting nested arrays (gh-3721)', function() {
        const userSchema = new Schema({
          name: { type: Schema.Types.String }
        });
        const User = db.model('User', userSchema);

        const accountSchema = new Schema({
          roles: [{
            name: { type: Schema.Types.String },
            users: [{ type: Schema.Types.ObjectId, ref: 'User' }]
          }]
        });

        const Account = db.model('Test', accountSchema);

        const user = new User({ name: 'Test' });
        const account = new Account({
          roles: [
            { name: 'test group', users: [user] }
          ]
        });

        assert.ok(account.roles[0].isModified('users'));
        return Promise.all([User.init(), Account.init()]);
      });

      it('with discriminators (gh-3575)', function() {
        const shapeSchema = new mongoose.Schema({}, { discriminatorKey: 'kind' });

        db.deleteModel(/Test/);
        const Shape = db.model('Test', shapeSchema);

        const Circle = Shape.discriminator('Circle', new mongoose.Schema({
          radius: { type: Number }
        }, { discriminatorKey: 'kind' }));

        const fooSchema = new mongoose.Schema({
          bars: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }]
        });

        const Foo = db.model('Test1', fooSchema);

        const test = new Foo({});
        test.bars = [new Circle({}), new Circle({})];

        assert.ok(test.populated('bars'));
        assert.ok(test.bars[0]._id);
        assert.ok(test.bars[1]._id);
      });

      it('updates embedded doc parents upon direct assignment (gh-5189)', async function() {
        const familySchema = new Schema({
          children: [{ name: { type: String, required: true } }]
        });
        db.deleteModel(/Test/);
        const Family = db.model('Test', familySchema);
        const family = await Family.create({
          children: [
            { name: 'John' },
            { name: 'Mary' }
          ]
        });

        family.set({ children: family.children.slice(1) });
        family.children.forEach(function(child) {
          child.set({ name: 'Maryanne' });
        });

        assert.equal(await family.validate().then(() => null, err => err), undefined);
      });
    });

    it('should support setting mixed paths by string (gh-1418)', async function() {
      const BlogPost = db.model('Test', new Schema({ mixed: {} }));
      let b = new BlogPost();
      b.init({ mixed: {} });

      let path = 'mixed.path';
      assert.ok(!b.isModified(path));

      b.set(path, 3);
      assert.ok(b.isModified(path));
      assert.equal(b.get(path), 3);

      b = new BlogPost();
      b.init({ mixed: {} });
      path = 'mixed.9a';
      b.set(path, 4);
      assert.ok(b.isModified(path));
      assert.equal(b.get(path), 4);

      b = new BlogPost({ mixed: {} });
      await b.save();
      path = 'mixed.9a.x';
      b.set(path, 8);
      assert.ok(b.isModified(path));
      assert.equal(b.get(path), 8);

      await b.save();
      const doc = await BlogPost.findById(b);
      assert.equal(doc.get(path), 8);

    });

    it('should mark multi-level nested schemas as modified (gh-1754)', async function() {
      const grandChildSchema = new Schema({
        name: String
      });

      const childSchema = new Schema({
        name: String,
        grandChild: [grandChildSchema]
      });

      const parentSchema = new Schema({
        name: String,
        child: [childSchema]
      });

      const Parent = db.model('Parent', parentSchema);
      const p = await Parent.create({ child: [{ name: 'Brian', grandChild: [{ name: 'Jake' }] }] });

      assert.ok(p);
      assert.equal(p.child.length, 1);
      assert.equal(p.child[0].grandChild.length, 1);
      p.child[0].grandChild[0].name = 'Jason';
      assert.ok(p.isModified('child.0.grandChild.0.name'));
      await p.save();

      assert.equal(p.child[0].grandChild[0].name, 'Jason');
    });

    it('handles deeply nested recursive paths without exponential work (gh-16827)', function() {
      const nodeSchema = new Schema({ name: String });
      nodeSchema.add({ children: [nodeSchema] });

      const Tree = db.model('TestRecursiveModified', new Schema({ children: [nodeSchema] }));

      const build = depth => depth === 0 ? [] : [{ name: 'level ' + depth, children: build(depth - 1) }];
      const depth = 22;
      const doc = Tree.hydrate({ _id: new DocumentObjectId(), children: build(depth) });
      const path = Array(depth).fill('children.0').join('.') + '.children';

      const start = Date.now();
      doc.set(path, [{ name: 'changed' }]);
      assert.ok(doc.isDirectModified(path));
      assert.ok(!doc.isDirectModified('children'));
      assert.ok(!doc.isDirectModified(Array(depth + 4).fill('children.0').join('.') + '.children'));
      const elapsed = Date.now() - start;

      // Checking a dotted path walks every prefix, and recursing into each
      // subdocument's `isDirectModified()` made this cost 2^depth lookups: a
      // 22 level document took ~6 seconds before this fix.
      assert.ok(elapsed < 2000, 'took ' + elapsed + 'ms');
    });

    it('resolves aliases in nested subdocs without running virtuals (gh-16827)', function() {
      const grandChildSchema = new Schema({ name: String });
      const childSchema = new Schema({ g: { type: grandChildSchema, alias: 'grand' } });
      childSchema.virtual('virtGrand').get(() => {
        throw new Error('virtual should not run');
      });
      const Parent = db.model('Test', new Schema({ child: { type: childSchema, alias: 'kid' } }));

      const doc = Parent.hydrate({ _id: new DocumentObjectId(), child: { g: { name: 'a' } } });
      doc.child.g.name = 'b';

      assert.ok(doc.isDirectModified('child.grand.name'));
      assert.ok(doc.isDirectModified('kid.grand.name'));
      assert.ok(!doc.isDirectModified('child.virtGrand.name'));
    });

    it('should reset the modified state after calling unmarkModified', async function() {
      const b = new BlogPost();
      assert.equal(b.isModified('author'), false);
      b.author = 'foo';
      assert.equal(b.isModified('author'), true);
      assert.equal(b.isModified(), true);
      b.unmarkModified('author');
      assert.equal(b.isModified('author'), false);
      assert.equal(b.isModified(), false);

      await b.save();

      const b2 = await BlogPost.findById(b._id);

      assert.equal(b2.isModified('author'), false);
      assert.equal(b2.isModified(), false);
      b2.author = 'bar';
      assert.equal(b2.isModified('author'), true);
      assert.equal(b2.isModified(), true);
      b2.unmarkModified('author');
      assert.equal(b2.isModified('author'), false);
      assert.equal(b2.isModified(), false);

      await b2.save();

      const b3 = await BlogPost.findById(b._id);

      // was not saved because modified state was unset
      assert.equal(b3.author, 'foo');
    });

    it('unmarkModified() removes path from change tracking and skips validating it', async function() {
      const Test = db.model('Test', new Schema({ age: { type: Number, min: 0 }, other: String }));
      const { _id } = await Test.create({ age: 1 });

      const doc = await Test.findById(_id);
      doc.age = -1;
      doc.unmarkModified('age');
      assert.ok(!doc.isModified('age'));
      assert.ok(!doc.isInit('age'));
      await doc.save();

      const fromDb = await Test.findById(_id);
      assert.equal(fromDb.age, 1);
    });

    it('unmarkModified() does not change the state of paths that are not modified', function() {
      const Test = db.model('Test', new Schema({ age: Number, other: String }));
      const doc = Test.hydrate({ _id: new DocumentObjectId(), age: 1 });

      doc.unmarkModified('age');
      doc.unmarkModified('other');

      assert.ok(doc.isInit('age'));
      assert.ok(!doc.isInit('other'));
    });

    it('unmarkModified() still validates paths on new documents', async function() {
      const childSchema = new Schema({ age: { type: Number, min: 0 } });
      const Test = db.model('Test', new Schema({ age: { type: Number, min: 0 }, child: childSchema }));
      const doc = new Test({ age: -1, child: { age: -1 } });

      doc.unmarkModified('age');
      doc.child.unmarkModified('age');

      const err = await doc.validate().then(() => null, err => err);
      assert.deepStrictEqual(Object.keys(err?.errors ?? {}).sort(), ['age', 'child.age']);
    });

    it('unmarkModified() on a subdocument also unmarks the path on the parent', async function() {
      const childSchema = new Schema({ name: String, age: { type: Number, min: 0 } });
      const Test = db.model('Test', new Schema({ child: childSchema, children: [childSchema] }));
      const { _id } = await Test.create({ child: { name: 'a', age: 1 }, children: [{ name: 'b', age: 1 }] });

      const doc = await Test.findById(_id);
      doc.child.name = 'a2';
      doc.child.age = -1;
      doc.child.unmarkModified('age');
      doc.children[0].age = -1;
      doc.children[0].unmarkModified('age');
      assert.ok(!doc.isModified('child.age'));
      assert.ok(!doc.isModified('children.0.age'));
      await doc.save();

      const fromDb = await Test.findById(_id);
      assert.equal(fromDb.child.name, 'a2');
      assert.equal(fromDb.child.age, 1);
      assert.equal(fromDb.children[0].age, 1);
    });

    it('unmarkModified() still validates subdocument paths if the whole subdocument will be saved', async function() {
      const childSchema = new Schema({ name: String, age: { type: Number, min: 0 } });
      const Test = db.model('Test', new Schema({ child: childSchema }));
      const doc = Test.hydrate({ _id: new DocumentObjectId(), child: { name: 'a', age: 1 } });

      doc.child = { name: 'b', age: -1 };
      doc.child.unmarkModified('age');

      const err = await doc.validate().then(() => null, err => err);
      assert.deepStrictEqual(Object.keys(err?.errors ?? {}), ['child.age']);
    });
  });
});
