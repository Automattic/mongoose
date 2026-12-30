'use strict';

/**
 * Module dependencies.
 */

const start = require('./common');

const SchemaMapOptions = require('../lib/options/schemaMapOptions');
const assert = require('assert');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

/**
 * Test.
 */

describe('Map', function() {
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

  it('validation', async function() {
    const nestedValidateCalls = [];
    const validateCalls = [];
    const TestSchema = new mongoose.Schema({
      v: {
        type: Map,
        of: {
          type: Number,
          validate: function(v) {
            nestedValidateCalls.push(v);
            return v < 4;
          }
        },
        validate: function(v) {
          validateCalls.push(v);
          return true;
        }
      }
    });

    assert.ok(TestSchema.path('v').options instanceof SchemaMapOptions);

    const Test = db.model('MapTest', TestSchema);

    const doc = await Test.create({ v: { x: 1 } });
    assert.deepEqual(nestedValidateCalls, [1]);
    assert.equal(validateCalls.length, 1);
    assert.equal(validateCalls[0].get('x'), 1);

    assert.ok(doc.v instanceof Map);

    let threw = false;

    try {
      await Test.create({ v: { notA: 'number' } });
    } catch (error) {
      threw = true;
      assert.ok(!error.errors['v']);
      assert.ok(error.errors['v.notA']);
    }
    assert.ok(threw);

    doc.v.set('y', 5);

    threw = false;
    try {
      await doc.save();
    } catch (error) {
      threw = true;
      assert.ok(!error.errors['v']);
      assert.ok(error.errors['v.y']);
    }
    assert.ok(threw);
  });

  it('deep set', async function() {
    const userSchema = new mongoose.Schema({
      socialMediaHandles: {
        type: Schema.Types.Map,
        of: String
      }
    });

    const User = db.model('MapDeepSet', userSchema);

    const user = new User({ socialMediaHandles: {} });

    user.set('socialMediaHandles.github', 'vkarpov15');

    assert.equal(user.socialMediaHandles.get('github'), 'vkarpov15');
    assert.equal(user.get('socialMediaHandles.github'), 'vkarpov15');
    await user.validate();
  });

  it('handles required in maps', async function() {
    const userSchema = new mongoose.Schema({
      socialMediaHandles: {
        type: Schema.Types.Map,
        of: { type: String, required: true }
      }
    });

    const User = db.model('Test', userSchema);

    const user = new User({ socialMediaHandles: {} });
    user.set('socialMediaHandles.github', null);
    assert.strictEqual(user.socialMediaHandles.get('github'), null);
    assert.strictEqual(user.get('socialMediaHandles.github'), null);
    await assert.rejects(
      user.validate(),
      /socialMediaHandles.github: Path `socialMediaHandles.github` is required./
    );

    const user2 = new User({ socialMediaHandles: {} });
    user2.set('socialMediaHandles.github', 'vkarpov15');
    assert.equal(user2.socialMediaHandles.get('github'), 'vkarpov15');
    assert.equal(user2.get('socialMediaHandles.github'), 'vkarpov15');
    await user2.validate();
  });

  it('supports delete() (gh-7743)', async function() {
    const Person = db.model('gh7743', new mongoose.Schema({
      name: String,
      fact: {
        type: Map,
        default: {},
        of: Boolean
      }
    }));

    const person = new Person({
      name: 'Arya Stark',
      fact: {
        cool: true,
        girl: true,
        killer: true
      }
    });

    await person.save();

    assert.strictEqual(person.fact.get('killer'), true);

    person.fact.delete('killer');

    assert.deepStrictEqual(person.$__delta()[1], { $unset: { 'fact.killer': 1 } });
    assert.deepStrictEqual(Array.from(person.fact.keys()).sort(), ['cool', 'girl']);
    assert.strictEqual(person.fact.get('killer'), undefined);

    await person.save();

    const queryPerson = await Person.findOne({ name: 'Arya Stark' });
    assert.strictEqual(queryPerson.fact.get('killer'), undefined);
  });

  it('supports ObjectId keys in has()', function() {
    const Test = db.model('Test', new mongoose.Schema({
      votes: {
        type: Map,
        of: Number
      }
    }));

    const userId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const doc = new Test({ votes: { [userId.toString()]: 1 } });

    assert.strictEqual(doc.votes.get(userId), 1);
    assert.strictEqual(doc.votes.has(userId), true);
    assert.strictEqual(doc.votes.has(userId.toString()), true);
    assert.strictEqual(doc.votes.has(new mongoose.Types.ObjectId()), false);

    doc.votes.set(otherId, 2);
    assert.strictEqual(doc.votes.has(otherId), true);

    doc.votes.delete(userId);
    assert.strictEqual(doc.votes.has(userId), false);
  });

  it('query casting', async function() {
    const TestSchema = new mongoose.Schema({
      v: {
        type: Map,
        of: Number
      }
    });

    const Test = db.model('MapQueryTest', TestSchema);

    const docs = await Test.create([
      { v: { n: 1 } },
      { v: { n: 2 } }
    ]);

    let res = await Test.find({ 'v.n': 1 });
    assert.equal(res.length, 1);

    res = await Test.find({ v: { n: 2 } });
    assert.equal(res.length, 1);

    await Test.updateOne({ _id: docs[1]._id }, { 'v.n': 3 });

    res = await Test.find({ v: { n: 3 } });
    assert.equal(res.length, 1);

    let threw = false;
    try {
      await Test.updateOne({ _id: docs[1]._id }, { 'v.n': 'not a number' });
    } catch (error) {
      threw = true;
      assert.equal(error.name, 'CastError');
    }
    assert.ok(threw);
    res = await Test.find({ v: { n: 3 } });
    assert.equal(res.length, 1);
  });

  it('defaults', async function() {
    const TestSchema = new mongoose.Schema({
      n: Number,
      m: {
        type: Map,
        of: Number,
        default: { bacon: 2, eggs: 6 }
      }
    });

    const Test = db.model('MapDefaultsTest', TestSchema);

    const doc = new Test({});
    assert.ok(doc.m instanceof Map);
    assert.deepEqual(Array.from(doc.toObject().m.keys()), ['bacon', 'eggs']);

    await Test.updateOne({}, { n: 1 }, { upsert: true });

    const saved = await Test.findOne({ n: 1 });
    assert.ok(saved);
    assert.deepEqual(Array.from(saved.toObject().m.keys()),
      ['bacon', 'eggs']);
  });

  it('validation', async function() {
    const TestSchema = new mongoose.Schema({
      ratings: {
        type: Map,
        of: {
          type: Number,
          min: 1,
          max: 10
        }
      }
    });

    const Test = db.model('MapValidationTest', TestSchema);

    const doc = new Test({ ratings: { github: 11 } });
    assert.ok(doc.ratings instanceof Map);

    let threw = false;
    try {
      await doc.save();
    } catch (err) {
      threw = true;
      assert.ok(err.errors['ratings.github']);
    }
    assert.ok(threw);

    doc.ratings.set('github', 8);
    // Shouldn't throw
    await doc.save();

    threw = false;
    try {
      await Test.updateOne({}, { $set: { 'ratings.github': 11 } }, {
        runValidators: true
      });
    } catch (err) {
      threw = true;
      assert.ok(err.errors['ratings.github']);
    }
    assert.ok(threw);
  });

  it('with single nested subdocs', async function() {
    const TestSchema = new mongoose.Schema({
      m: {
        type: Map,
        of: new mongoose.Schema({ n: Number }, { _id: false, id: false })
      }
    });

    const Test = db.model('MapEmbeddedTest', TestSchema);

    let doc = new Test({ m: { bacon: { n: 2 } } });

    await doc.save();

    assert.ok(doc.m instanceof Map);
    assert.deepEqual(doc.toObject().m.get('bacon').toObject(), { n: 2 });

    doc.m.get('bacon').n = 4;
    await doc.save();
    assert.deepEqual(doc.toObject().m.get('bacon').toObject(), { n: 4 });

    doc = await Test.findById(doc._id);

    assert.deepEqual(doc.toObject().m.get('bacon').toObject(), { n: 4 });
  });

  describe('populate', function() {
    it('populate individual path', async function() {
      const UserSchema = new mongoose.Schema({
        keys: {
          type: Map,
          of: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }
        }
      });

      const KeySchema = new mongoose.Schema({ key: String });

      const User = db.model('User', UserSchema);
      const Key = db.model('Test', KeySchema);

      const key = await Key.create({ key: 'abc123' });
      const key2 = await Key.create({ key: 'key' });

      const doc = await User.create({ keys: { github: key._id } });

      const populated = await User.findById(doc).populate('keys.github');

      assert.equal(populated.keys.get('github').key, 'abc123');

      populated.keys.set('twitter', key2._id);

      await populated.save();

      const rawDoc = await User.collection.findOne({ _id: doc._id });
      assert.deepEqual(rawDoc.keys, { github: key._id, twitter: key2._id });
    });

    it('populate entire map', async function() {
      const UserSchema = new mongoose.Schema({
        apiKeys: {
          type: Map,
          of: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }
        }
      });

      const KeySchema = new mongoose.Schema({ key: String });

      const User = db.model('User', UserSchema);
      const Key = db.model('Test', KeySchema);

      const key = await Key.create({ key: 'abc123' });
      const key2 = await Key.create({ key: 'key' });

      const doc = await User.create({ apiKeys: { github: key._id, twitter: key2._id } });

      const populated = await User.findById(doc).populate('apiKeys');

      assert.equal(populated.apiKeys.get('github').key, 'abc123');
      assert.equal(populated.apiKeys.get('twitter').key, 'key');
    });

    it('populate entire map on POJO with a null prototype', async function() {
      const UserSchema = new mongoose.Schema({
        apiKeys: {
          type: Map,
          of: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }
        }
      });

      const KeySchema = new mongoose.Schema({ key: String });

      const User = db.model('User', UserSchema);
      const Key = db.model('Test', KeySchema);

      const key = await Key.create({ key: 'abc123' });

      const populated = await User.populate(
        { apiKeys: Object.assign(Object.create(null), { github: key._id }) },
        'apiKeys'
      );

      assert.equal(populated.apiKeys.get('github').key, 'abc123');
    });

    it('populate entire map in doc', async function() {
      const UserSchema = new mongoose.Schema({
        apiKeys: {
          type: Map,
          of: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }
        }
      });

      const KeySchema = new mongoose.Schema({ key: String });

      const User = db.model('User', UserSchema);
      const Key = db.model('Test', KeySchema);

      const key = await Key.create({ key: 'abc123' });
      const key2 = await Key.create({ key: 'key' });

      const doc = await User.create({ apiKeys: { github: key._id, twitter: key2._id } });

      const _doc = await User.findById(doc);
      await _doc.populate('apiKeys');

      assert.equal(_doc.apiKeys.get('github').key, 'abc123');
      assert.equal(_doc.apiKeys.get('twitter').key, 'key');
    });

    it('avoid populating as map if populate on obj (gh-6460) (gh-8157)', async function() {
      const UserSchema = new mongoose.Schema({
        apiKeys: {}
      });

      const KeySchema = new mongoose.Schema({ key: String });

      const User = db.model('User', UserSchema);
      const Key = db.model('Test', KeySchema);

      const key = await Key.create({ key: 'abc123' });
      const key2 = await Key.create({ key: 'key' });

      const doc = await User.create({ apiKeys: { github: key._id, twitter: key2._id } });

      const populated = await User.findById(doc).populate({
        path: 'apiKeys',
        skipInvalidIds: true
      });
      assert.ok(!(populated.apiKeys instanceof Map));
      assert.ok(!Array.isArray(populated.apiKeys));
    });

    it('handles setting populated path to doc and then saving (gh-7745)', async function() {
      const Scene = db.model('Test', new mongoose.Schema({
        name: String
      }));

      const Event = db.model('Event', new mongoose.Schema({
        scenes: {
          type: Map,
          default: {},
          of: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Test'
          }
        }
      }));

      const foo = await Scene.create({ name: 'foo' });
      let event = await Event.create({ scenes: { foo: foo._id } });

      event = await Event.findById(event).populate('scenes.$*');
      const bar = await Scene.create({ name: 'bar' });
      event.scenes.set('bar', bar);
      await event.save();

      event = await Event.findById(event).populate('scenes.$*');
      assert.ok(event.scenes.has('bar'));
      assert.equal(event.scenes.get('bar').name, 'bar');
    });

    it('does not mark populated values as modified or overwrite ids without a matching document', async function() {
      const User = db.model('User', new mongoose.Schema({ name: String }));
      const Team = db.model('Team', new mongoose.Schema({
        name: String,
        members: { type: Map, of: { type: 'ObjectId', ref: 'User' } }
      }));

      const user = await User.create({ name: 'Ann' });
      const deletedId = new mongoose.Types.ObjectId();
      const { _id } = await Team.create({ members: { a: user._id, b: deletedId } });

      let team = await Team.findById(_id).populate(['members.a', 'members.b']);
      assert.strictEqual(team.members.get('a').name, 'Ann');
      assert.deepStrictEqual(team.modifiedPaths(), []);
      team.name = 'updated';
      await team.save();
      assert.deepStrictEqual((await Team.findById(_id).lean()).members, { a: user._id, b: deletedId });

      team = await Team.findById(_id).populate('members');
      assert.deepStrictEqual(team.modifiedPaths(), []);
      assert.strictEqual(team.members.get('a').name, 'Ann');
      assert.deepStrictEqual(team.members.get('b'), deletedId);
      team.members.set('c', user);
      assert.deepStrictEqual(team.$getChanges(), { $set: { 'members.c': user._id } });
    });

    it('depopulates when saving the whole map', async function() {
      const User = db.model('User', new mongoose.Schema({ name: String }));
      const ref = { type: 'ObjectId', ref: 'User' };
      const Team = db.model('Team', new mongoose.Schema({
        members: { type: Map, of: ref },
        groups: { type: Map, of: [ref] },
        nested: { type: Map, of: { type: Map, of: ref } }
      }));

      const { _id: userId } = await User.create({ name: 'Ann' });
      const deletedId = new mongoose.Types.ObjectId();
      const expected = { members: { a: userId, b: deletedId }, groups: { a: [userId] }, nested: { x: { a: userId } } };
      const { _id } = await Team.create(expected);

      const team = await Team.findById(_id).populate(['members', 'groups.a', 'nested.x.a']);
      assert.deepStrictEqual(team.modifiedPaths(), []);
      assert.strictEqual(team.members.get('a').name, 'Ann');
      assert.strictEqual(team.groups.get('a')[0].name, 'Ann');
      assert.strictEqual(team.nested.get('x').get('a').name, 'Ann');

      team.markModified('members');
      team.markModified('groups');
      team.markModified('nested');
      await team.save();
      const { members, groups, nested } = await Team.findById(_id).lean();
      assert.deepStrictEqual({ members, groups, nested }, expected);
    });

    it('throws when populating a map of maps with `$*.$*`', async function() {
      const User = db.model('User', new mongoose.Schema({ name: String }));
      const Team = db.model('Team', new mongoose.Schema({
        nested: { type: Map, of: { type: Map, of: { type: 'ObjectId', ref: 'User' } } }
      }));

      const user = await User.create({ name: 'Ann' });
      await Team.create({ nested: { x: { a: user._id } } });
      await assert.rejects(Team.findOne().populate('nested.$*.$*'), /do not support keys that start with "\$"/);
    });

    it('tracks changes to populated arrays in maps', async function() {
      const User = db.model('User', new mongoose.Schema({ name: String }));
      const Team = db.model('Team', new mongoose.Schema({
        groups: { type: Map, of: [{ type: 'ObjectId', ref: 'User' }] }
      }));

      const [user1, user2, user3] = await User.create([{ name: 'Ann' }, { name: 'Bob' }, { name: 'Cat' }]);
      const deletedId = new mongoose.Types.ObjectId();
      const { _id } = await Team.create({ groups: { a: [user1._id, deletedId] } });

      let team = await Team.findById(_id).populate('groups.$*');
      assert.deepStrictEqual(team.modifiedPaths(), []);
      assert.strictEqual(team.groups.get('a')[0].name, 'Ann');
      team.groups.get('a').push(user2);
      await team.save();

      team = await Team.findById(_id).populate('groups.a');
      assert.deepStrictEqual(team.modifiedPaths(), []);
      assert.strictEqual(team.groups.get('a')[0].name, 'Ann');
      team.groups.get('a').push(user3);
      await team.save();

      const { groups } = await Team.findById(_id).lean();
      assert.deepStrictEqual(groups, { a: [user1._id, deletedId, user2._id, user3._id] });
    });

    it('handles populating path of subdoc (gh-9359)', async function() {
      const bookSchema = Schema({
        author: {
          type: 'ObjectId',
          ref: 'Person'
        },
        title: String
      }, { _id: false });

      const schema = Schema({
        books: {
          type: Map,
          of: bookSchema
        }
      });

      const Person = db.model('Person', Schema({ name: String }));
      const Test = db.model('Test', schema);

      const person = await Person.create({ name: 'Ian Fleming' });
      await Test.create({
        books: {
          key1: {
            title: 'Casino Royale',
            author: person._id
          }
        }
      });

      let doc = await Test.findOne().populate('books.$*.author');

      assert.equal(doc.books.get('key1').author.name, 'Ian Fleming');

      doc.books.set('key2', { title: 'Live and Let Die', author: person._id });
      await doc.save();

      doc = await Test.findOne().populate('books.$*.author');

      assert.equal(doc.books.get('key2').author.name, 'Ian Fleming');
    });
  });

  it('discriminators', async function() {
    const TestSchema = new mongoose.Schema({
      n: Number
    });

    const Test = db.model('Test', TestSchema);

    const Disc = Test.discriminator('D', new mongoose.Schema({
      m: {
        type: Map,
        of: Number
      }
    }));

    const doc = new Disc({ m: { test: 1 } });
    assert.ok(doc.m instanceof Map);
    assert.deepEqual(Array.from(doc.toObject().m.keys()), ['test']);
    await doc.save();

    const fromDb = await Disc.findOne({ 'm.test': 1 });
    assert.ok(fromDb);
    assert.equal(fromDb._id.toHexString(), doc._id.toHexString());
  });

  it('embedded discriminators', async function() {
    const EmployeeSchema = new mongoose.Schema({
      name: String
    }, { _id: false, id: false });

    const DepartmentSchema = new mongoose.Schema({
      employees: [EmployeeSchema]
    });

    DepartmentSchema.path('employees').discriminator('Sales', new mongoose.Schema({
      clients: [String]
    }, { _id: false, id: false }));

    DepartmentSchema.path('employees').discriminator('Engineering', new mongoose.Schema({
      apiKeys: {
        type: Map,
        of: String
      }
    }, { _id: false, id: false }));

    const Department = db.model('Test', DepartmentSchema);

    const dept = new Department({
      employees: [
        { __t: 'Sales', name: 'E1', clients: ['test1', 'test2'] },
        { __t: 'Engineering', name: 'E2', apiKeys: { github: 'test3' } }
      ]
    });

    assert.deepEqual(dept.toObject().employees[0],
      { __t: 'Sales', name: 'E1', clients: ['test1', 'test2'] });

    assert.deepEqual(Array.from(dept.toObject().employees[1].apiKeys.values()),
      ['test3']);

    await dept.save();

    let fromDb = await Department.findOne({ 'employees.apiKeys.github': 'test3' });
    assert.ok(fromDb);

    dept.employees[1].apiKeys.set('github', 'test4');
    await dept.save();

    fromDb = await Department.findOne({ 'employees.apiKeys.github': 'test4' });
    assert.ok(fromDb);
  });

  it('toJSON seralizes map paths (gh-6478)', async function() {
    const schema = new mongoose.Schema({
      str: {
        type: Map,
        of: String
      },
      num: {
        type: Map,
        of: Number
      }
    });

    const Test = db.model('Test', schema);
    const test = new Test({
      str: {
        testing: '123'
      },
      num: {
        testing: 456
      }
    });

    assert.deepEqual(test.str.toJSON(), { testing: '123' });
    assert.deepEqual(test.num.toJSON(), { testing: 456 });

    await test.save();

    const found = await Test.findOne();
    assert.deepEqual(found.str.toJSON(), { testing: '123' });
    assert.deepEqual(found.num.toJSON(), { testing: 456 });
  });

  it('updating map doesnt crash (gh-6750)', async function() {
    const Schema = mongoose.Schema;
    const User = db.model('User', {
      maps: { type: Map, of: String, default: {} }
    });

    const Post = db.model('BlogPost', {
      user: { type: Schema.Types.ObjectId, ref: 'User' }
    });

    const user = await User.create({});
    const doc = await Post.
      findOneAndUpdate({}, { user: user }, { upsert: true, new: true });
    assert.ok(doc);
    assert.equal(doc.user.toHexString(), user._id.toHexString());
  });

  it('works with sub doc hooks (gh-6938)', async function() {
    const Schema = mongoose.Schema;
    let subDocHooksCalledTimes = 0;
    let mapChildHooksCalledTimes = 0;
    const mapChildSchema = new Schema({
      y: Number
    });
    mapChildSchema.pre('save', function() {
      mapChildHooksCalledTimes++;
    });
    const mapSchema = new Schema({
      x: String,
      child: mapChildSchema
    });
    mapSchema.pre('save', function() {
      subDocHooksCalledTimes++;
    });
    const schema = new Schema({
      widgets: {
        type: Map,
        of: mapSchema
      }
    });

    const Test = db.model('Test', schema);
    const test = new Test({ widgets: { one: { x: 'a' } } });
    test.widgets.set('two', { x: 'b' });
    test.widgets.set('three', { x: 'c', child: { y: 2018 } });
    await test.save();
    assert.strictEqual(subDocHooksCalledTimes, 3);
    assert.strictEqual(mapChildHooksCalledTimes, 1);
  });

  it('array of mixed maps (gh-6995)', function() {
    const Model = db.model('Test', new Schema({ arr: [Map] }));

    return Model.create({ arr: [{ a: 1 }] }).
      then(doc => {
        assert.deepEqual(doc.toObject().arr, [new Map([['a', 1]])]);
      });
  });

  it('only runs setters once on init (gh-7272)', async function() {
    let setterContext = [];
    function set(v) {
      setterContext.push(this);
      return v;
    }

    const ChildSchema = new mongoose.Schema({
      age: {
        type: Number,
        set: set
      }
    });

    const ParentSchema = new mongoose.Schema({
      name: String,
      children: {
        type: Map,
        of: ChildSchema
      }
    });

    const Parent = db.model('Parent', ParentSchema);

    await Parent.create({ children: { luke: { age: 30 } } });

    setterContext = [];

    await Parent.findOne({ 'children.luke.age': 30 });

    assert.equal(setterContext.length, 1);
    assert.ok(setterContext[0] instanceof mongoose.Query);
  });

  it('init then set marks correct path as modified (gh-7321)', async function() {
    const childSchema = new mongoose.Schema({ name: String });

    const parentSchema = new mongoose.Schema({
      children: {
        type: Map,
        of: childSchema
      }
    });

    const Parent = db.model('Parent', parentSchema);

    const first = await Parent.create({
      children: {
        one: { name: 'foo' }
      }
    });

    let loaded = await Parent.findById(first.id);
    assert.equal(loaded.get('children.one.name'), 'foo');

    loaded.children.get('one').set('name', 'bar');

    await loaded.save();

    loaded = await Parent.findById(first.id);
    assert.equal(loaded.get('children.one.name'), 'bar');
  });

  it('nested maps (gh-7630)', async function() {
    const schema = new mongoose.Schema({
      describe: {
        type: Map,
        of: Map,
        default: {}
      }
    });

    const GoodsInfo = db.model('Test', schema);

    let goodsInfo = new GoodsInfo();
    goodsInfo.describe = new Map();
    goodsInfo.describe.set('brand', new Map([['en', 'Hermes']]));

    await goodsInfo.save();

    goodsInfo = await GoodsInfo.findById(goodsInfo);
    assert.equal(goodsInfo.get('describe.brand.en'), 'Hermes');
  });

  it('get full path in validator with `propsParameter` (gh-7447)', function() {
    const calls = [];
    const schema = new mongoose.Schema({
      myMap: {
        type: Map,
        of: {
          type: String,
          validate: {
            validator: (v, props) => {
              calls.push(props.path);
              return v === 'bar';
            },
            propsParameter: true
          }
        }
      }
    });
    const Model = db.model('Test', schema);

    const doc = new Model({ myMap: { foo: 'bar' } });
    assert.equal(calls.length, 0);

    assert.ifError(doc.validateSync());
    assert.deepEqual(calls, ['myMap.foo']);

    return doc.validate().
      then(() => {
        assert.deepEqual(calls, ['myMap.foo', 'myMap.foo']);
      });
  });

  it('treats `of` as a schema if typeKey is not set (gh-7859)', function() {
    const schema = new mongoose.Schema({
      myMap: {
        type: Map,
        of: {
          test: { type: String, required: true }
        }
      }
    });
    const Model = db.model('Test', schema);

    const doc = new Model({ myMap: { foo: {} } });

    const err = doc.validateSync();
    assert.ok(err);
    assert.ok(err.errors['myMap.foo.test'].message.indexOf('required') !== -1,
      err.errors['myMap.foo.test'].message);
  });

  it('works with clone() (gh-8357)', function() {
    const childSchema = mongoose.Schema({ name: String });
    const schema = mongoose.Schema({
      myMap: {
        type: Map,
        of: childSchema
      }
    });
    const Model = db.model('Test', schema.clone());

    const doc = new Model({ myMap: { foo: { name: 'bar' } } });

    const err = doc.validateSync();
    assert.ifError(err);
  });

  it('maps of single nested docs with inline _id (gh-8424)', function() {
    const childSchema = mongoose.Schema({ name: String });
    const schema = mongoose.Schema({
      myMap: {
        type: Map,
        of: {
          type: childSchema,
          _id: false
        }
      }
    });
    const Model = db.model('Test', schema);

    const doc = new Model({ myMap: { foo: { name: 'bar' } } });

    assert.equal(doc.myMap.get('foo').name, 'bar');
    assert.ok(!doc.myMap.get('foo')._id);
  });

  it('avoids marking path as modified if setting to same value (gh-8652)', async function() {
    const childSchema = mongoose.Schema({ name: String }, { _id: false });
    const schema = mongoose.Schema({
      numMap: {
        type: Map,
        of: Number
      },
      docMap: {
        type: Map,
        of: childSchema
      }
    });
    const Model = db.model('Test', schema);

    await Model.create({
      numMap: {
        answer: 42,
        powerLevel: 9001
      },
      docMap: {
        captain: { name: 'Jean-Luc Picard' },
        firstOfficer: { name: 'Will Riker' }
      }
    });
    const doc = await Model.findOne();

    doc.numMap.set('answer', 42);
    doc.numMap.set('powerLevel', 9001);
    doc.docMap.set('captain', { name: 'Jean-Luc Picard' });
    doc.docMap.set('firstOfficer', { name: 'Will Riker' });

    assert.deepEqual(doc.modifiedPaths(), []);
  });

  it('handles setting map value to spread document (gh-8652)', async function() {
    const childSchema = mongoose.Schema({ name: String }, { _id: false });
    const schema = mongoose.Schema({
      docMap: {
        type: Map,
        of: childSchema
      }
    });
    const Model = db.model('Test', schema);

    await Model.create({
      docMap: {
        captain: { name: 'Jean-Luc Picard' },
        firstOfficer: { name: 'Will Riker' }
      }
    });
    const doc = await Model.findOne();

    doc.docMap.set('captain', Object.assign({}, doc.docMap.get('firstOfficer')));
    await doc.save();

    const fromDb = await Model.findOne();
    assert.equal(fromDb.docMap.get('firstOfficer').name, 'Will Riker');
  });

  it('runs getters on map values (gh-8730)', function() {
    const schema = mongoose.Schema({
      name: String,
      books: {
        type: Map,
        of: {
          type: String,
          get: function(v) { return `${v}, by ${this.name}`; }
        }
      }
    });
    const Model = db.model('Test', schema);

    const doc = new Model({
      name: 'Ian Fleming',
      books: {
        'casino-royale': 'Casino Royale'
      }
    });

    assert.equal(doc.books.get('casino-royale'), 'Casino Royale, by Ian Fleming');
    assert.equal(doc.get('books.casino-royale'), 'Casino Royale, by Ian Fleming');
  });

  it('applies getters to map values in toObject({ getters: true })', function() {
    const schema = mongoose.Schema({
      prices: { type: Map, of: { type: Number, get: v => v / 100 } },
      nested: {
        prices: { type: Map, of: { type: Number, get: v => v / 100 } }
      },
      empty: { type: Map, of: { type: Number, get: v => v / 100 } },
      history: { type: Map, of: [{ type: Number, get: v => v / 100 }] }
    });
    const Model = db.model('Test', schema);

    const doc = Model.hydrate({
      prices: { us: 1000 },
      nested: { prices: { eu: 500 } },
      history: { us: [100, 200] }
    });
    const obj = doc.toObject({ getters: true });

    assert.ok(obj.prices instanceof Map);
    assert.deepStrictEqual([...obj.prices.entries()], [['us', 10]]);
    assert.deepStrictEqual([...obj.nested.prices.entries()], [['eu', 5]]);
    assert.deepStrictEqual([...obj.history.entries()], [['us', [1, 2]]]);
    assert.ok(!obj.history.get('us').isMongooseArray);
    assert.deepStrictEqual(doc.toObject({ getters: true, flattenMaps: true }).history, { us: [1, 2] });
    assert.deepStrictEqual(doc.history.get('us', { getters: false }).toObject(), [100, 200]);
    assert.strictEqual(obj.empty, undefined);
    // `$*` is the schema path for map values, it must not be added as a key
    assert.ok(!Object.hasOwn(obj.prices, '$*'));

    // Getters are applied once, and the document keeps the raw values
    assert.deepStrictEqual(doc.toObject({ getters: true, flattenMaps: true }).prices, { us: 10 });
    assert.strictEqual(doc.prices.get('us', { getters: false }), 1000);
  });

  it('runs setters declared on the map path', function() {
    const schema = mongoose.Schema({
      books: {
        type: Map,
        of: String,
        set: v => {
          const res = {};
          for (const key of Object.keys(v)) {
            res[key.toLowerCase()] = v[key];
          }
          return res;
        }
      }
    });
    const Model = db.model('Test', schema);

    const doc = new Model({ books: { 'Casino-Royale': 'Casino Royale' } });
    assert.deepStrictEqual(Array.from(doc.books.keys()), ['casino-royale']);

    doc.books = { 'Live-And-Let-Die': 'Live and Let Die' };
    assert.deepStrictEqual(Array.from(doc.books.keys()), ['live-and-let-die']);
  });

  it('handles validation of document array with maps and nested paths (gh-8767)', function() {
    const subSchema = Schema({
      _id: Number,
      level2: {
        type: Map,
        of: Schema({
          _id: Number,
          level3: {
            type: Map,
            of: Number,
            required: true
          }
        })
      },
      otherProps: { test: Number }
    });
    const mainSchema = Schema({ _id: Number, level1: [subSchema] });
    const Test = db.model('Test', mainSchema);

    const doc = new Test({
      _id: 1,
      level1: [
        { _id: 10, level2: { answer: { _id: 101, level3: { value: 42 } } } },
        { _id: 20, level2: { powerLevel: { _id: 201, level3: { value: 9001 } } } }
      ]
    });
    return doc.validate();
  });

  it('persists `.clear()` (gh-9493)', async function() {
    const BoardSchema = new Schema({
      _id: { type: String },
      elements: { type: Map, default: new Map() }
    });

    const BoardModel = db.model('Test', BoardSchema);

    let board = new BoardModel({ _id: 'test' });
    board.elements.set('a', 1);
    await board.save();

    board = await BoardModel.findById('test').exec();
    board.elements.clear();
    await board.save();

    board = await BoardModel.findById('test').exec();
    assert.equal(board.elements.size, 0);
  });

  it('casts and tracks changes made with `getOrInsert()` and `getOrInsertComputed()`', async function() {
    if (typeof Map.prototype.getOrInsert !== 'function') {
      return this.skip();
    }

    const schema = new Schema({ scores: { type: Map, of: Number } });
    const Test = db.model('Test', schema);

    const { _id } = await Test.create({ scores: { a: 1 } });

    const doc = await Test.findById(_id);
    assert.strictEqual(doc.scores.getOrInsert('b', '2'), 2);
    assert.strictEqual(doc.scores.getOrInsertComputed('c', key => key === 'c' ? '3' : null), 3);
    assert.deepStrictEqual(doc.modifiedPaths(), ['scores', 'scores.b', 'scores.c']);
    await doc.save();

    const fromDb = await Test.findById(_id);
    assert.deepStrictEqual(fromDb.toObject({ flattenMaps: true }).scores, { a: 1, b: 2, c: 3 });
  });

  it('does not overwrite existing keys with `getOrInsert()` and `getOrInsertComputed()`', function() {
    if (typeof Map.prototype.getOrInsert !== 'function') {
      return this.skip();
    }

    const schema = new Schema({ scores: { type: Map, of: Number } });
    const Test = db.model('Test', schema);

    const doc = Test.hydrate({ _id: new mongoose.Types.ObjectId(), scores: { a: 1 } });
    let called = false;

    assert.strictEqual(doc.scores.getOrInsert('a', 5), 1);
    assert.strictEqual(doc.scores.getOrInsertComputed('a', () => { called = true; return 5; }), 1);
    assert.strictEqual(called, false);
    assert.deepStrictEqual(doc.modifiedPaths(), []);
  });

  it('uses native behavior for `getOrInsert()` and `getOrInsertComputed()`', function() {
    const schema = new Schema({ scores: { type: Map, of: Number } });
    const Test = db.model('Test', schema);
    const doc = new Test({ scores: { a: 1 } });

    for (const method of ['getOrInsert', 'getOrInsertComputed']) {
      assert.strictEqual(typeof doc.scores[method], typeof Map.prototype[method]);
    }

    if (typeof Map.prototype.getOrInsertComputed !== 'function') {
      return;
    }
    assert.throws(() => doc.scores.getOrInsertComputed('b', 'not a function'), TypeError);
    assert.strictEqual(doc.scores.has('b'), false);
  });

  it('supports `null` in map of subdocuments (gh-9628)', async function() {
    const testSchema = new Schema({
      messages: { type: Map, of: new Schema({ _id: false, text: String }) }
    });

    const Test = db.model('Test', testSchema);

    let doc = await Test.create({
      messages: { prop1: { text: 'test' }, prop2: null }
    });

    doc = await Test.findById(doc);

    assert.deepEqual(doc.messages.get('prop1').toObject(), { text: 'test' });
    assert.strictEqual(doc.messages.get('prop2'), null);
    assert.ifError(doc.validateSync());
  });

  it('tracks changes correctly (gh-9811)', async function() {
    const SubSchema = Schema({
      myValue: {
        type: String
      }
    }, { _id: false });
    const schema = Schema({
      myMap: {
        type: Map,
        of: {
          type: SubSchema
        }
        // required: true
      }
    }, { minimize: false, collection: 'test' });
    const Model = db.model('Test', schema);
    const doc = await Model.create({
      myMap: new Map()
    });
    doc.myMap.set('abc', { myValue: 'some value' });
    const changes = doc.getChanges();

    assert.ok(!changes.$unset);
    assert.deepEqual(changes, { $set: { 'myMap.abc': { myValue: 'some value' } } });
  });

  it('handles map of arrays (gh-9813)', async function() {
    const BudgetSchema = new mongoose.Schema({
      budgeted: {
        type: Map,
        of: [Number]
      }
    });

    const Budget = db.model('Test', BudgetSchema);

    const _id = await Budget.create({
      budgeted: new Map([['2020', [100, 200, 300]]])
    }).then(doc => doc._id);

    const doc = await Budget.findById(_id);
    doc.budgeted.get('2020').set(2, 10);
    assert.deepEqual(doc.getChanges(), { $set: { 'budgeted.2020.2': 10 } });
    await doc.save();

    const res = await Budget.findOne();
    assert.deepEqual(res.toObject().budgeted.get('2020'), [100, 200, 10]);
  });

  it('can populate map of subdocs with doc array using ref function (gh-10584)', async function() {
    const Person = db.model('Person', Schema({ name: String }));
    const Book = db.model('Book', Schema({ title: String }));

    const schema = new Schema({
      myMap: {
        type: Map,
        of: {
          modelId: String,
          data: [{
            _id: {
              type: mongoose.ObjectId,
              ref: doc => doc.$parent().modelId
            }
          }]
        }
      }
    });
    const Test = db.model('Test', schema);

    const people = await Person.create({ name: 'John' });
    const book = await Book.create({ title: 'Intro to CS' });

    await Test.create({
      myMap: {
        key1: { modelId: 'Person', data: [{ _id: people._id }] },
        key2: { modelId: 'Book', data: [{ _id: book._id }] }
      }
    });

    const res = await Test.findOne().populate('myMap.$*.data._id');
    assert.equal(res.myMap.get('key1').data.length, 1);
    assert.equal(res.myMap.get('key1').data[0]._id.name, 'John');
    assert.equal(res.myMap.get('key2').data.length, 1);
    assert.equal(res.myMap.get('key2').data[0]._id.title, 'Intro to CS');
  });

  it('propagates `flattenMaps` to nested maps (gh-10653)', function() {
    const NestedChildSchema = Schema({ value: String }, { _id: false });
    const L2Schema = Schema({
      l2: {
        type: Map,
        of: NestedChildSchema
      }
    }, { _id: false });

    const schema = Schema({
      l1: {
        type: Map,
        of: L2Schema
      }
    }, { minimize: false });

    const Test = db.model('Test', schema);

    const nestedChild = { value: 'abc' };
    const child = {
      l2: new Map().set('l2key', nestedChild)
    };
    const parent = {
      l1: new Map().set('l1key', child)
    };
    const doc = new Test(parent);

    const res = doc.toObject({ flattenMaps: true });
    assert.equal(res.l1.l1key.l2.l2key.value, 'abc');
  });

  it('handles populating map of arrays (gh-12494)', async function() {
    const User = new mongoose.Schema({
      name: String,
      addresses: {
        type: Map,
        of: [{
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Address'
        }],
        default: {}
      }
    });

    const Address = new mongoose.Schema({
      city: String
    });

    const UserModel = db.model('User', User);
    const AddressModel = db.model('Address', Address);

    const address = await AddressModel.create({ city: 'London' });

    const { _id } = await UserModel.create({
      name: 'Name',
      addresses: {
        home: [address._id]
      }
    });

    // Using `.$*`
    let query = UserModel.findById(_id);
    query.populate({
      path: 'addresses.$*'
    });

    let doc = await query.exec();
    assert.ok(Array.isArray(doc.addresses.get('home')));
    assert.equal(doc.addresses.get('home').length, 1);
    assert.equal(doc.addresses.get('home')[0].city, 'London');

    // Populating just one path in the map
    query = UserModel.findById(_id);
    query.populate({
      path: 'addresses.home'
    });

    doc = await query.exec();
    assert.ok(Array.isArray(doc.addresses.get('home')));
    assert.equal(doc.addresses.get('home').length, 1);
    assert.equal(doc.addresses.get('home')[0].city, 'London');
  });

  it('clears nested changes in subdocs (gh-15108)', async function() {
    const CarSchema = new mongoose.Schema({
      owners: {
        type: Map,
        of: {
          name: String
        }
      }
    });
    const CarModel = db.model('Car', CarSchema);
    const car = await CarModel.create({
      owners: { abc: { name: 'John' } }
    });

    car.owners.get('abc').name = undefined;
    car.owners.delete('abc');
    assert.deepStrictEqual(car.getChanges(), { $unset: { 'owners.abc': 1 } });
    await car.save();

    const doc = await CarModel.findById(car._id);
    assert.strictEqual(doc.owners.get('abc'), undefined);
  });

  it('clears nested changes in doc arrays (gh-15108)', async function() {
    const CarSchema = new mongoose.Schema({
      owners: {
        type: Map,
        of: [{
          _id: false,
          name: String
        }]
      }
    });
    const CarModel = db.model('Car', CarSchema);
    const car = await CarModel.create({
      owners: { abc: [{ name: 'John' }] }
    });

    car.owners.get('abc')[0].name = undefined;
    car.owners.set('abc', [{ name: 'Bill' }]);
    assert.deepStrictEqual(car.getChanges(), { $inc: { __v: 1 }, $set: { 'owners.abc': [{ name: 'Bill' }] } });
    await car.save();

    const doc = await CarModel.findById(car._id);
    assert.deepStrictEqual(doc.owners.get('abc').toObject(), [{ name: 'Bill' }]);
  });

  it('handles loading and modifying map of document arrays (gh-15196)', async function() {
    const schema = new Schema({
      name: { type: String, required: true },
      test_map: {
        type: Map,
        of: [{
          _id: false,
          num: { type: Number, required: true },
          bool: { type: Boolean, required: true }
        }]
      }
    });
    const Test = db.model('Test', schema);

    let doc1 = new Test({ name: 'name1', test_map: new Map() });
    await doc1.save();

    doc1 = await Test.findOne({ _id: doc1._id });

    doc1.test_map.set('key1', []);
    await doc1.save();

    doc1 = await Test.findOne({ _id: doc1._id });
    assert.deepStrictEqual(doc1.toObject().test_map, new Map([['key1', []]]));

    doc1 = await Test.findOne({ _id: doc1._id }).lean();
    assert.deepStrictEqual(doc1.test_map, { key1: [] });
  });

  it('handles modifying array in map of primitives (gh-15350)', async function() {
    const DocSchema = new mongoose.Schema({
      map: {
        type: Map,
        of: [{ type: Number }],
        default: new Map()
      }
    });
    const Doc = db.model('Test', DocSchema);

    const doc = await Doc.create({});
    assert.ok(doc.map instanceof Map);
    assert.equal(doc.map.size, 0);

    doc.map.set('key', [1, 2]);
    await doc.save();
    assert.deepEqual(Array.from(doc.map.get('key')), [1, 2]);

    const list = doc.map.get('key');
    list.push(3);
    assert.deepStrictEqual(doc.getChanges().$push, { 'map.key': { $each: [3] } });
    await doc.save();

    const fromDb = await Doc.findById(doc._id);
    assert.deepEqual(Array.from(fromDb.map.get('key')), [1, 2, 3]);
  });

  it('saves the replaced array when set() is followed by push(), pull() or addToSet() on a map of arrays (gh-16539)', async function() {
    const Test = db.model('Test', new Schema({
      arrays: { type: Map, of: [Number] }
    }));

    const cases = [
      { method: 'push', arg: 8, initial: [1], replacement: [7], expected: [7, 8] },
      { method: 'pull', arg: 1, initial: [1, 2], replacement: [7, 1], expected: [7] },
      { method: 'addToSet', arg: 8, initial: [1], replacement: [7], expected: [7, 8] }
    ];

    for (const { method, arg, initial, replacement, expected } of cases) {
      const { _id } = await Test.create({ arrays: { x: initial } });

      const doc = await Test.findById(_id);
      doc.arrays.set('x', replacement);
      doc.arrays.get('x')[method](arg);
      const changes = doc.$getChanges();
      await doc.save();
      assert.deepStrictEqual(doc.arrays.get('x').toObject(), expected, method);

      const raw = await Test.collection.findOne({ _id });
      assert.deepStrictEqual(raw.arrays.x, expected, method);
      assert.deepStrictEqual(changes.$set, { 'arrays.x': expected }, method);
      assert.strictEqual(changes.$push, undefined, method);
      assert.strictEqual(changes.$pullAll, undefined, method);
      assert.strictEqual(changes.$addToSet, undefined, method);
    }
  });

  it('keeps pending array changes when set() is called with an equal value on a map of arrays (gh-17006)', async function() {
    const Test = db.model('Test', new Schema({
      scores: { type: Map, of: [Number] }
    }));

    const doc = await Test.create({ scores: { p: [1, 2] } });
    const arr = doc.scores.get('p');
    arr.push(3);
    doc.scores.set('p', arr);
    doc.scores.get('p').push(4);
    await doc.save();
    let raw = await Test.collection.findOne({ _id: doc._id });
    assert.deepStrictEqual(raw.scores.p, [1, 2, 3, 4]);

    const doc2 = await Test.create({ scores: { p: [1, 2] } });
    doc2.scores.set('p', [7]);
    doc2.scores.set('p', [7]);
    doc2.scores.get('p').push(3);
    await doc2.save();
    raw = await Test.collection.findOne({ _id: doc2._id });
    assert.deepStrictEqual(raw.scores.p, [7, 3]);
  });

  it('saves the replaced document array when set() is followed by push() on a map of document arrays', async function() {
    const Test = db.model('Test', new Schema({
      arrays: { type: Map, of: [new Schema({ n: Number }, { _id: false })] }
    }));

    const { _id } = await Test.create({ arrays: { x: [{ n: 1 }] } });

    const doc = await Test.findById(_id);
    doc.arrays.set('x', [{ n: 7 }]);
    doc.arrays.get('x').push({ n: 8 });
    await doc.save();

    const raw = await Test.collection.findOne({ _id });
    assert.deepStrictEqual(raw.arrays.x, [{ n: 7 }, { n: 8 }]);
  });

  it('handles maps of maps of numbers (gh-15350)', async function() {
    const DocSchema = new mongoose.Schema({
      map: {
        type: Map,
        of: {
          type: Map,
          of: Number
        },
        default: new Map()
      }
    });
    const Doc = db.model('Test', DocSchema);

    const doc = await Doc.create({});
    assert.ok(doc.map instanceof Map);
    assert.equal(doc.map.size, 0);

    const innerMap = new Map();
    innerMap.set('inner', 42);
    doc.map.set('outer', innerMap);
    await doc.save();

    assert.equal(doc.map.get('outer').get('inner'), 42);

    doc.map.get('outer').set('inner2', 43);
    assert.deepStrictEqual(doc.getChanges(), { $set: { 'map.outer.inner2': 43 } });
    await doc.save();

    const fromDb = await Doc.findById(doc._id);
    assert.equal(fromDb.map.get('outer').get('inner'), 42);
    assert.equal(fromDb.map.get('outer').get('inner2'), 43);
  });

  it('handles deeply nested maps with numbers (gh-15447)', async function() {
    // Arrange
    const userSchema = new Schema({
      a: {
        b: {
          c: {
            type: Schema.Types.Map,
            of: new Schema({
              e: { type: Number, required: true }
            })
          }
        }
      }
    });
    const User = db.model('User', userSchema);

    const user = new User({
      a: {
        b: {
          c: {
            d: {
              e: 2
            }
          }
        }
      }
    });

    // Act
    const error = await user.validate().then(() => null, err => err);

    // Assert
    assert.strictEqual(error, null);
  });

  it('handles deeply nested maps with even more nesting depth (gh-15447)', async function() {
    // Arrange
    const userSchema = new Schema({
      a: {
        b: {
          c: {
            d: {
              type: Schema.Types.Map,
              of: new Schema({
                e: { type: String, required: true },
                f: { type: Number, default: 100 }
              })
            }
          }
        }
      }
    });
    const User = db.model('User', userSchema);

    const user = new User({
      a: {
        b: {
          c: {
            d: {
              item1: {
                e: 'test string',
                f: 42
              },
              item2: {
                e: 'another string'
                // f will use default value
              }
            }
          }
        }
      }
    });

    // Act
    const error = await user.validate().then(() => null, err => err);

    // Assert
    assert.strictEqual(error, null);
  });

  it('throws an error when validation fails with nested maps', async function() {
    // Arrange
    const userSchema = new Schema({
      a: {
        b: {
          c: {
            type: Schema.Types.Map,
            of: new Schema({
              e: { type: Number, required: true }
            })
          }
        }
      }
    });
    const User = db.model('User', userSchema);

    const user = new User({
      a: { b: { c: { d: { } } } }
    });

    // Act
    const error = await user.validate().then(() => null, err => err);

    // Assert
    assert.ok(error);
    assert.strictEqual(error.errors['a.b.c.d.e'].message.includes('Path `e`'), true);
  });

  it('handles setting then unsetting the same map (gh-15519)', async function() {
    const debugSchema = new Schema({
      settings: {
        type: Map,
        of: String
      }
    });

    const Debug = db.model('Test', debugSchema);
    const empty = new Debug();
    await empty.save();

    let doc = await Debug.findById(empty._id);
    doc.settings = new Map();

    doc.settings.set('test', 'value');

    doc.settings = undefined;
    assert.deepStrictEqual(doc.getChanges(), { $unset: { settings: 1 } });

    await doc.save();

    // reload and check settings is undefined
    doc = await Debug.findById(empty._id);
    assert.strictEqual(doc.settings, undefined);
  });

  it('handles setting then unsetting the same map of subdocs with a required field (gh-15519)', async function() {
    const debugSchema = new Schema({
      settings: {
        type: Map,
        of: new Schema({
          value: { type: String, required: true }
        }, { _id: false })
      }
    });

    const Debug = db.model('Test', debugSchema);
    const empty = new Debug();
    await empty.save();

    let doc = await Debug.findById(empty._id);
    doc.settings = new Map();

    doc.settings.set('test', { value: 'abc' });

    doc.settings = undefined;
    assert.deepStrictEqual(doc.getChanges(), { $unset: { settings: 1 } });

    // Should not throw, even though the subdoc has a required field
    await doc.save();

    // reload and check settings is undefined
    doc = await Debug.findById(empty._id);
    assert.strictEqual(doc.settings, undefined);
  });

  it('handles maps with document arrays and maps of maps with document arrays (gh-15678)', async function() {
    const itemSchema = new Schema({
      name: String,
      itemNum: Number,
      itemTags: [String]
    }, { _id: false });

    const groupSchema = new Schema({
      items: { type: Map, of: itemSchema, default: {} },
      groupNum: Number,
      groupTags: [String]
    }, { _id: false });

    const parentSchema = new Schema({
      groups: { type: Map, of: groupSchema, default: {} }
    });

    const M = db.model('Test', parentSchema);

    // as if read from M.findOne() etc
    const x = new M().init({
      groups: {
        g1: {
          items: {
            i1: {
              name: 'my item'
            }
          },
          groupTags: ['hi']
        }
      }
    });

    // after each test below in isolation (others commented)
    // console.log(x.getChanges())

    x.groups.get('g1').items.set('i2', { name: 'second item' });
    assert.deepStrictEqual(x.getChanges(), {
      $set: { 'groups.g1.items.i2': { name: 'second item', itemTags: [] } }
    });

    x.groups.get('g1').groupNum = 42;
    assert.deepStrictEqual(x.getChanges(), {
      $set: {
        'groups.g1.items.i2': { name: 'second item', itemTags: [] },
        'groups.g1.groupNum': 42
      }
    }
    );

    x.groups.get('g1').items.get('i1').name = 'different item';
    assert.deepStrictEqual(x.getChanges(), {
      $set: {
        'groups.g1.items.i2': { name: 'second item', itemTags: [] },
        'groups.g1.groupNum': 42,
        'groups.g1.items.i1.name': 'different item'
      }
    }
    );

    x.groups.get('g1').items.get('i1').itemNum = 20;
    assert.deepStrictEqual(x.getChanges(), {
      $set: {
        'groups.g1.items.i2': { name: 'second item', itemTags: [] },
        'groups.g1.groupNum': 42,
        'groups.g1.items.i1.name': 'different item',
        'groups.g1.items.i1.itemNum': 20
      }
    }
    );

    x.groups.get('g1').items.get('i1').itemTags.push('foo');
    assert.deepStrictEqual(x.getChanges(), {
      $inc: { __v: 1 },
      $push: {
        'groups.g1.items.i1.itemTags': { $each: ['foo'] }
      },
      $set: {
        'groups.g1.items.i2': { name: 'second item', itemTags: [] },
        'groups.g1.groupNum': 42,
        'groups.g1.items.i1.itemNum': 20,
        'groups.g1.items.i1.name': 'different item'
      }
    });
  });

  it('handles push() on arrays in subdocuments and maps correctly (gh-15678)', async function() {
    const itemSchema = new Schema({
      numField: Number,
      arrayField: [String]
    }, { _id: false });

    const groupSchema = new Schema({
      items: { type: Map, of: itemSchema },
      numField: Number,
      arrayField: [String]
    }, { _id: false });

    const parentSchema = new Schema({
      groups: { type: Map, of: groupSchema },
      singleItem: { type: itemSchema }
    });

    const M = db.model('Test', parentSchema);

    const x = new M().init({
      groups: {
        g1: {
          items: {
            i1: {
              numField: 1,
              arrayField: ['a']
            }
          },
          numField: 2,
          arrayField: ['b']
        }
      },
      singleItem: {
        numField: 3,
        arrayField: ['c']
      }
    });

    // Test 1: push to singleItem.arrayField should use $push, not $set on entire subdoc
    x.singleItem.arrayField.push('val1');
    assert.deepStrictEqual(x.getChanges(), {
      $push: { 'singleItem.arrayField': { $each: ['val1'] } },
      $inc: { __v: 1 }
    });

    // Test 2: push to groups.g1.arrayField should use $push, not $set on entire subdoc
    x.groups.get('g1').arrayField.push('val2');
    assert.deepStrictEqual(x.getChanges(), {
      $push: {
        'singleItem.arrayField': { $each: ['val1'] },
        'groups.g1.arrayField': { $each: ['val2'] }
      },
      $inc: { __v: 1 }
    });

    // Test 3: push to groups.g1.items.i1.arrayField should use $push
    x.groups.get('g1').items.get('i1').arrayField.push('val3');
    assert.deepStrictEqual(x.getChanges(), {
      $push: {
        'singleItem.arrayField': { $each: ['val1'] },
        'groups.g1.arrayField': { $each: ['val2'] },
        'groups.g1.items.i1.arrayField': { $each: ['val3'] }
      },
      $inc: { __v: 1 }
    });

    // Test 4: pull from singleItem.arrayField
    x.singleItem.arrayField.pull('c');
    assert.deepStrictEqual(x.getChanges(), {
      $set: { 'singleItem.arrayField': ['val1'] },
      $push: {
        'groups.g1.arrayField': { $each: ['val2'] },
        'groups.g1.items.i1.arrayField': { $each: ['val3'] }
      },
      $inc: { __v: 1 }
    });
  });

  it('handles various array operations on subdocument arrays correctly (gh-15678)', async function() {
    const itemSchema = new Schema({
      tags: [String]
    }, { _id: false });

    const schema = new Schema({
      items: { type: Map, of: itemSchema },
      directItem: itemSchema
    });

    const M = db.model('Test', schema);

    // Test non-atomic operations (pop, shift, unshift, splice) fall back to $set
    const doc1 = new M().init({
      items: { i1: { tags: ['a', 'b', 'c'] } },
      directItem: { tags: ['x', 'y', 'z'] }
    });

    // pop() should use $set
    doc1.items.get('i1').tags.pop();
    assert.deepStrictEqual(doc1.getChanges(), {
      $set: { 'items.i1.tags': ['a', 'b'] },
      $inc: { __v: 1 }
    });

    // shift() should use $set
    const doc2 = new M().init({
      items: { i1: { tags: ['a', 'b', 'c'] } }
    });
    doc2.items.get('i1').tags.shift();
    assert.deepStrictEqual(doc2.getChanges(), {
      $set: { 'items.i1.tags': ['b', 'c'] },
      $inc: { __v: 1 }
    });

    // unshift() should use $set
    const doc3 = new M().init({
      items: { i1: { tags: ['a', 'b'] } }
    });
    doc3.items.get('i1').tags.unshift('z');
    assert.deepStrictEqual(doc3.getChanges(), {
      $set: { 'items.i1.tags': ['z', 'a', 'b'] },
      $inc: { __v: 1 }
    });

    // splice() should use $set
    const doc4 = new M().init({
      items: { i1: { tags: ['a', 'b', 'c'] } }
    });
    doc4.items.get('i1').tags.splice(1, 1);
    assert.deepStrictEqual(doc4.getChanges(), {
      $set: { 'items.i1.tags': ['a', 'c'] },
      $inc: { __v: 1 }
    });

    // addToSet() should use $addToSet
    const doc5 = new M().init({
      items: { i1: { tags: ['a', 'b'] } }
    });
    doc5.items.get('i1').tags.addToSet('c');
    assert.deepStrictEqual(doc5.getChanges(), {
      $addToSet: { 'items.i1.tags': { $each: ['c'] } },
      $inc: { __v: 1 }
    });

    // Test direct subdocument (not in map)
    const doc6 = new M().init({
      directItem: { tags: ['x', 'y'] }
    });
    doc6.directItem.tags.push('z');
    assert.deepStrictEqual(doc6.getChanges(), {
      $push: { 'directItem.tags': { $each: ['z'] } },
      $inc: { __v: 1 }
    });

    // Test mixing operations: push is atomic, then pop makes it $set
    const doc7 = new M().init({
      items: { i1: { tags: ['a', 'b'] } }
    });
    doc7.items.get('i1').tags.push('c');
    let changes = doc7.getChanges();
    assert.ok(changes.$push);
    assert.deepStrictEqual(changes.$push['items.i1.tags'], { $each: ['c'] });

    doc7.items.get('i1').tags.pop();
    changes = doc7.getChanges();
    // After pop(), should fall back to $set
    assert.deepStrictEqual(changes, {
      $set: { 'items.i1.tags': ['a', 'b'] },
      $inc: { __v: 1 }
    });
  });

  it('handles empty arrays and save/reload for subdocument arrays (gh-15678)', async function() {
    const itemSchema = new Schema({
      tags: [String]
    }, { _id: false });

    const schema = new Schema({
      items: { type: Map, of: itemSchema }
    });

    const M = db.model('Test', schema);

    // Test with empty array
    const doc = await M.create({
      items: new Map([['i1', { tags: [] }]])
    });

    doc.items.get('i1').tags.push('first');
    assert.deepStrictEqual(doc.getChanges(), {
      $push: { 'items.i1.tags': { $each: ['first'] } },
      $inc: { __v: 1 }
    });

    await doc.save();

    // After save, changes should be cleared
    assert.deepStrictEqual(doc.getChanges(), {});

    // Reload and modify again
    const reloaded = await M.findById(doc._id);
    assert.deepStrictEqual(Array.from(reloaded.items.get('i1').tags), ['first']);

    reloaded.items.get('i1').tags.push('second');
    assert.deepStrictEqual(reloaded.getChanges(), {
      $push: { 'items.i1.tags': { $each: ['second'] } },
      $inc: { __v: 1 }
    });

    await reloaded.save();

    const final = await M.findById(doc._id);
    assert.deepStrictEqual(Array.from(final.items.get('i1').tags), ['first', 'second']);
  });

  it('handles map of subdocument with map of arrays (gh-15678)', async function() {
    // Map -> Subdoc -> Map -> Array
    const innerSchema = new Schema({
      lists: { type: Map, of: [String] },
      name: String
    }, { _id: false });

    const outerSchema = new Schema({
      containers: { type: Map, of: innerSchema }
    });

    const M = db.model('Test', outerSchema);

    const doc = new M().init({
      containers: {
        c1: {
          name: 'container1',
          lists: {
            list1: ['a', 'b'],
            list2: ['x', 'y']
          }
        }
      }
    });

    // Push to array in map within subdoc within map
    doc.containers.get('c1').lists.get('list1').push('c');
    assert.deepStrictEqual(doc.getChanges(), {
      $push: { 'containers.c1.lists.list1': { $each: ['c'] } },
      $inc: { __v: 1 }
    });

    // Push to different array in same nested structure
    doc.containers.get('c1').lists.get('list2').push('z');
    assert.deepStrictEqual(doc.getChanges(), {
      $push: {
        'containers.c1.lists.list1': { $each: ['c'] },
        'containers.c1.lists.list2': { $each: ['z'] }
      },
      $inc: { __v: 1 }
    });

    // Modify subdoc scalar field alongside array operations
    doc.containers.get('c1').name = 'updated';
    assert.deepStrictEqual(doc.getChanges(), {
      $push: {
        'containers.c1.lists.list1': { $each: ['c'] },
        'containers.c1.lists.list2': { $each: ['z'] }
      },
      $set: {
        'containers.c1.name': 'updated'
      },
      $inc: { __v: 1 }
    });

    // Test with element modification instead of push
    const doc2 = new M().init({
      containers: {
        c1: {
          lists: {
            list1: ['a', 'b', 'c']
          }
        }
      }
    });

    doc2.containers.get('c1').lists.get('list1').set(1, 'modified');
    assert.deepStrictEqual(doc2.getChanges(), {
      $set: { 'containers.c1.lists.list1.1': 'modified' }
    });

    // Test pop on deeply nested array
    const doc3 = new M().init({
      containers: {
        c1: {
          lists: {
            list1: ['a', 'b', 'c']
          }
        }
      }
    });

    doc3.containers.get('c1').lists.get('list1').pop();
    assert.deepStrictEqual(doc3.getChanges(), {
      $set: { 'containers.c1.lists.list1': ['a', 'b'] },
      $inc: { __v: 1 }
    });
  });

  it('does not apply map value defaults when setting the map\'s nested parent', async function() {
    const schema = new Schema({
      nested: {
        counts: { type: Map, of: { type: Number, default: 5 } },
        tags: { type: Map, of: [String] },
        mapOfMaps: { type: Map, of: { type: Map, of: { type: Number, default: 6 } } },
        mapOfSubdocs: { type: Map, of: new Schema({ v: { type: Number, default: 7 } }) },
        other: Number
      }
    });
    const M = db.model('Test', schema);

    const doc = new M({ nested: { other: 1 } });
    assert.strictEqual(doc.nested.counts, undefined);
    assert.strictEqual(doc.nested.tags, undefined);
    assert.strictEqual(doc.nested.mapOfMaps, undefined);
    assert.strictEqual(doc.nested.mapOfSubdocs, undefined);
    await doc.save();

    const loaded = await M.findById(doc._id);
    loaded.set({ nested: { other: 2 } });
    await loaded.save();
    const loadedFromDb = await M.findById(doc._id).lean();
    assert.deepStrictEqual(loadedFromDb.nested, { other: 2 });

    const empty = await M.create({ nested: {} });
    const emptyFromDb = await M.findById(empty._id).lean();
    // `nested` is empty, so `minimize` strips it
    assert.strictEqual(emptyFromDb.nested, undefined);

    doc.set('nested.counts.a', 1);
    doc.set('nested.tags.b', ['x']);
    await doc.save();

    const fromDb = await M.findById(doc._id).lean();
    assert.deepStrictEqual(fromDb.nested, { other: 2, counts: { a: 1 }, tags: { b: ['x'] } });
  });

  it('casts objects with a null prototype', async function() {
    const schema = new Schema({
      tags: { type: Map, of: [String] }
    });
    const M = db.model('Test', schema);

    // `querystring.parse()` and `Object.groupBy()` return objects with a null prototype
    const tags = require('querystring').parse('a=apple&a=avocado&b=banana');
    assert.strictEqual(Object.getPrototypeOf(tags), null);

    const doc = new M({ tags });
    assert.ifError(doc.validateSync());
    assert.ok(doc.tags instanceof Map);
    assert.deepStrictEqual(doc.tags.get('a'), ['apple', 'avocado']);
    await doc.save();

    const fromDb = await M.findById(doc._id).lean();
    assert.deepStrictEqual(fromDb.tags, { a: ['apple', 'avocado'], b: ['banana'] });

    doc.tags = Object.assign(Object.create(null), { c: ['cherry'] });
    assert.ifError(doc.validateSync());
    assert.deepStrictEqual(doc.tags.get('c'), ['cherry']);
  });

  describe('nested map subdocuments loaded via init() (gh-15957) (gh-15969)', function() {
    it('fails validation for invalid data (gh-15957)', async function() {
      // Arrange
      const { company } = createTestContext({ employeeNameMinLength: 2, employeeName: 'X' });

      // Act
      const error = await company.validate().then(() => null, err => err);

      // Assert
      assert.ok(error);
      assert.ok(error.errors['teams.engineering.employees.X.name']);
    });

    it('passes validation for valid data (gh-15957)', async function() {
      // Arrange
      const { company } = createTestContext({ employeeNameMinLength: 2, employeeName: 'John' });

      // Act
      const error = await company.validate().then(() => null, err => err);

      // Assert
      assert.strictEqual(error, null);
    });

    it('works with validateSync() (gh-15957)', function() {
      // Arrange
      const { company } = createTestContext({ employeeNameMinLength: 2, employeeName: 'X' });

      // Act
      const error = company.validateSync();

      // Assert
      assert.ok(error);
      assert.ok(error.errors['teams.engineering.employees.X.name']);
    });

    it('deleteOne() removes subdocument from nested map and tracks change (gh-15969)', function() {
      // Arrange
      const { company } = createTestContext();
      const john = company.teams.get('engineering').employees.get('john');

      // Act
      john.deleteOne();

      // Assert
      assert.strictEqual(company.teams.get('engineering').employees.get('john'), null);
      assert.deepStrictEqual(company.getChanges(), {
        $set: { 'teams.engineering.employees.john': null }
      });
    });

    it('clear() on nested map produces correct update path (gh-15969)', function() {
      // Arrange
      const { company } = createTestContext();
      const employeesMap = company.teams.get('engineering').employees;

      // Act
      employeesMap.clear();

      // Assert
      assert.strictEqual(employeesMap.size, 0);
      assert.deepStrictEqual(company.getChanges(), {
        $set: { 'teams.engineering.employees': new Map() }
      });
    });

    function createTestContext({ employeeNameMinLength, employeeName = 'john' } = {}) {
      const employeeSchema = new Schema({
        name: { type: String, minlength: employeeNameMinLength }
      });
      const teamSchema = new Schema({
        employees: { type: Map, of: employeeSchema }
      });
      const companySchema = new Schema({
        teams: { type: Map, of: teamSchema }
      });

      const Company = db.model('Company', companySchema);

      const company = new Company();
      company.init({
        _id: new mongoose.Types.ObjectId(),
        teams: {
          engineering: {
            employees: {
              [employeeName]: { name: employeeName },
              sarah: { name: 'Sarah' }
            }
          }
        }
      });

      return { Company, company };
    }
  });

  describe('nested Maps inside DocumentArray elements loaded via init() (gh-15678)', function() {
    it('map.set() on a Map inside a DocumentArray element produces correct paths', function() {
      // Arrange
      const { company } = createTestContext();

      // Act
      company.events.get('techConf')[0].ratings.set('content', 5);

      // Assert
      assert.deepStrictEqual(company.getChanges(), {
        $set: { 'events.techConf.0.ratings.content': 5 }
      });
    });

    it('map.set() with subdocument value inside a DocumentArray element produces correct paths', function() {
      // Arrange
      const { company } = createTestContext();

      // Act
      company.events.get('techConf')[0].speakers.set('panelist', { name: 'Bob' });

      // Assert
      assert.deepStrictEqual(company.getChanges(), {
        $set: { 'events.techConf.0.speakers.panelist': { name: 'Bob' } }
      });
    });

    it('validation reports correct paths for nested Maps inside DocumentArray elements', async function() {
      // Arrange
      const { company } = createTestContext({ speakerNameMinLength: 2 });

      // Act
      company.events.get('techConf')[0].speakers.set('guest', { name: 'X' });
      const error = await company.validate().then(() => null, err => err);

      // Assert
      assert.ok(error);
      assert.ok(error.errors['events.techConf.0.speakers.guest.name']);
    });

    function createTestContext({ speakerNameMinLength } = {}) {
      const speakerSchema = new Schema({
        name: { type: String, minlength: speakerNameMinLength }
      }, { _id: false });

      const sessionSchema = new Schema({
        title: String,
        speakers: { type: Map, of: speakerSchema },
        ratings: { type: Map, of: Number }
      }, { _id: false });

      const companySchema = new Schema({
        events: { type: Map, of: [sessionSchema] }
      });

      const Company = db.model('Company', companySchema);

      const company = new Company();
      company.init({
        _id: new mongoose.Types.ObjectId(),
        events: {
          techConf: [
            { title: 'Keynote', speakers: { host: { name: 'Alice' } }, ratings: { overall: 4 } }
          ]
        }
      });

      return { Company, company };
    }
  });
});
