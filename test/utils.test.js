'use strict';

/**
 * Module dependencies.
 */

const start = require('./common');

const MongooseBuffer = require('../lib/types/buffer');
const ObjectId = require('../lib/types/objectid');
const StateMachine = require('../lib/stateMachine');
const assert = require('assert');
const utils = require('../lib/utils');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

/**
 * Test.
 */

describe('utils', function() {
  describe('StateMachine', function() {
    it('should detect a path as required if it has been required', function() {
      const sm = new StateMachine();
      sm.require('hello');
      assert.ok(sm.isInState('require', 'hello'));
    });

    it('should detect a path as inited if it has been inited', function() {
      const sm = new StateMachine();
      sm.init('hello');
      assert.ok(sm.isInState('init', 'hello'));
    });

    it('should detect a path as modified', function() {
      const sm = new StateMachine();
      sm.modify('hello');
      assert.ok(sm.isInState('modify', 'hello'));
      assert.ok(!sm.isInState('init', 'hello'));
    });

    it('should remove a path from an old state upon a state change', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('hello');
      assert.ok(!sm.states.init.hasOwnProperty('hello'));
      assert.ok(sm.states.modify.hasOwnProperty('hello'));

      sm.default('hello');
      assert.deepStrictEqual(Object.keys(sm.getStatePaths('modify')), []);
      assert.deepStrictEqual(Object.keys(sm.getStatePaths('default')), ['hello']);
    });

    it('does not treat Object.prototype properties as paths', function() {
      const sm = new StateMachine();
      sm.init('hello');
      assert.ok(!sm.isInState('init', 'constructor'));
      assert.ok(!sm.isInState('modify', 'toString'));
    });

    it('should be able to detect if at least one path exists in a state', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('world');
      assert.ok(sm.some('init'));
      assert.ok(sm.some('modify'));
      assert.ok(!sm.some('require'));

      sm.init('world');
      assert.ok(!sm.some('modify'));
    });

    it('clear() removes all paths in one state', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('world');
      sm.clear('modify');
      assert.ok(!sm.some('modify'));
      assert.ok(sm.isInState('init', 'hello'));

      sm.modify('world');
      assert.ok(sm.isInState('modify', 'world'));
    });

    it('clearAllExcept() removes all paths not in the given state without mutating existing buckets', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('world');
      sm.default('_id');
      const modifyPaths = sm.getStatePaths('modify');
      sm.clearAllExcept('init');
      assert.deepStrictEqual(Object.keys(sm.getStatePaths('init')), ['hello']);
      assert.ok(!sm.some('modify'));
      assert.ok(!sm.some('default'));
      assert.deepStrictEqual(Object.keys(modifyPaths), ['world']);
    });

    it('clearPath() removes a path from its state', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('world');
      sm.clearPath('world');
      sm.clearPath('notapath');
      assert.ok(!sm.isInState('modify', 'world'));
      assert.ok(sm.isInState('init', 'hello'));
    });

    it('clone() copies every state', function() {
      const sm = new StateMachine();
      sm.init('hello');
      sm.modify('world');
      const copy = sm.clone();
      copy.init('world');
      assert.ok(sm.isInState('modify', 'world'));
      assert.ok(copy.isInState('init', 'world'));
      assert.ok(!copy.isInState('modify', 'world'));
      assert.ok(copy.isInState('init', 'hello'));
    });
  });

  it('deepEquals on ObjectIds', function() {
    const s = (new ObjectId()).toString();

    const a = new ObjectId(s);
    const b = new ObjectId(s);

    assert.ok(utils.deepEqual(a, b));
    assert.ok(utils.deepEqual(a, a));
    assert.ok(!utils.deepEqual(a, new ObjectId()));
  });

  it('deepEquals on maps (gh-9549)', function() {
    const a = new Map([['a', 1], ['b', 2]]);
    let b = new Map([['a', 1], ['b', 2]]);

    assert.ok(utils.deepEqual(a, b));

    b = new Map([['a', 1]]);
    assert.ok(!utils.deepEqual(a, b));

    b = new Map([['b', 2], ['a', 1]]);
    assert.ok(!utils.deepEqual(a, b));
  });

  it('deepEquals on sets', function() {
    const a = new Set([1, 2, 3]);
    let b = new Set([1, 2, 3]);

    assert.ok(utils.deepEqual(a, b));

    b = new Set([1, 2, 4]);
    assert.ok(!utils.deepEqual(a, b));

    b = new Set([1, 2]);
    assert.ok(!utils.deepEqual(a, b));

    b = new Set([1, 2, 3, 4]);
    assert.ok(!utils.deepEqual(a, b));
  });

  it('deepEquals on MongooseDocumentArray works', function() {
    const A = new Schema({ a: String });
    mongoose.deleteModel(/Test/);
    const M = mongoose.model('Test', new Schema({
      a1: [A],
      a2: [A]
    }));

    const m1 = new M({
      a1: [{ a: 'Hi' }, { a: 'Bye' }]
    });

    m1.a2 = m1.a1;
    assert.ok(utils.deepEqual(m1.a1, m1.a2));

    const m2 = new M();
    m2.init(m1.toObject());

    assert.ok(utils.deepEqual(m1.a1, m2.a1));

    m2.set(m1.toObject());
    assert.ok(utils.deepEqual(m1.a1, m2.a1));
  });

  // gh-688
  it('deepEquals with MongooseBuffer', function() {
    const str = 'this is the day';
    const a = new MongooseBuffer(str);
    const b = new MongooseBuffer(str);
    const c = Buffer.from(str);
    const d = Buffer.from('this is the way');
    const e = Buffer.from('other length');

    assert.ok(utils.deepEqual(a, b));
    assert.ok(utils.deepEqual(a, c));
    assert.ok(!utils.deepEqual(a, d));
    assert.ok(!utils.deepEqual(a, e));
    assert.ok(!utils.deepEqual(a, []));
    assert.ok(!utils.deepEqual([], a));
  });

  it('`deepEqual` treats objects with different order of keys as different (gh-9571)', function() {
    const user1 = {
      name: 'Hafez',
      age: 26
    };
    const user2 = {
      age: 26,
      name: 'Hafez'
    };

    assert.equal(utils.deepEqual(user1, user2), false);
  });

  it('deepEqual on arrays and non-arrays (gh-11417)', function() {
    assert.ok(!utils.deepEqual([], 2));
    assert.ok(!utils.deepEqual(2, []));
  });

  it('array.flatten', function() {
    const orig = [0, [1, 2, [3, 4, [5, [6]], 7], 8], 9];
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], utils.array.flatten(orig));
  });

  it('array.unique', function() {
    const case1 = [1, 2, 3, 3, 5, 'a', 6, 'a'];
    assert.deepEqual(utils.array.unique(case1), [1, 2, 3, 5, 'a', 6]);
    const objId = new ObjectId('000000000000000000000001');
    const case2 = [
      1,
      '000000000000000000000001',
      1,
      objId,
      '000000000000000000000001',
      objId,
      1
    ];
    assert.deepEqual(utils.array.unique(case2),
      [1, '000000000000000000000001', objId]);
  });

  describe('merge', function() {
    it('merges two objects together without overriding properties & methods', function() {
      function To() {
        this.name = 'to';
        this.toProperty = true;
      }
      To.prototype.getName = function() {};
      To.prototype.toMethod = function() {};

      function From() {
        this.name = 'from';
        this.fromProperty = true;
      }
      From.prototype.getName = function() {};
      From.prototype.fromMethod = function() {};

      const to = new To();
      const from = new From();

      utils.merge(to, from);

      assert.equal(to.name, 'to');
      assert.equal(to.toProperty, true);
      assert.equal(to.fromProperty, true);
      assert.ok(to.getName === To.prototype.getName);
      assert.ok(to.toMethod === To.prototype.toMethod);
      assert.equal(to.fomMethod, From.prototype.fomMethod);
    });

    it('should skip schema merge when isDiscriminatorSchemaMerge is true (gh-9534)', function() {
      const to = {
        key: { $isSingleNested: true, existingProp: 1 }
      };
      const from = {
        key: { $isMongooseDocumentArray: true, newProp: 2 }
      };

      // When isDiscriminatorSchemaMerge is true, merge SHOULD skip
      // conflicting single-nested vs document-array paths
      utils.merge(to, from, { isDiscriminatorSchemaMerge: true });

      assert.strictEqual(to.key.newProp, undefined);
    });

    it('should not skip schema merge when isDiscriminatorSchemaMerge is false (gh-9534)', function() {
      const to = {
        key: { $isSingleNested: true, existingProp: 1 }
      };
      const from = {
        key: { $isMongooseDocumentArray: true, newProp: 2 }
      };

      // When isDiscriminatorSchemaMerge is false, merge should NOT skip
      // the key even if from/to have $isMongooseDocumentArray/$isSingleNested
      utils.merge(to, from, { isDiscriminatorSchemaMerge: false });

      assert.strictEqual(to.key.newProp, 2);
    });
  });

  describe('mergeClone', function() {
    it('handles object with valueOf() (gh-6059)', function() {
      const from = {
        val: {
          valueOf: function() { return 42; }
        }
      };
      const to = { val: 41 };

      utils.mergeClone(to, from);

      assert.equal(to.val, 42);
    });

    it('copies dates correctly (gh-6145)', function() {
      const from = {
        val: new Date('2011-06-01')
      };
      const to = { val: new Date('2012-06-01') };

      utils.mergeClone(to, from);

      assert.ok(to.val instanceof Date);
    });

  });
  describe('errorToPOJO(...)', () => {
    it('converts an error to a POJO', () => {
      // Arrange
      const err = new Error('Something bad happened.');
      err.metadata = { hello: 'world' };

      // Act
      const pojoError = utils.errorToPOJO(err);

      // Assert
      assert.equal(pojoError.message, 'Something bad happened.');
      assert.ok(pojoError.stack);
      assert.deepEqual(pojoError.metadata, { hello: 'world' });
    });
    it('throws an error when argument is not an error object', () => {
      let errorWhenConverting;
      try {
        utils.errorToPOJO({ message: 'I am a POJO', stack: 'Does not matter' });
      } catch (_err) {
        errorWhenConverting = _err;
      }
      assert.equal(errorWhenConverting.message, '`error` must be `instanceof Error`.');
    });
    it('works with classes that extend `Error`', () => {
      // Arrange
      class OperationalError extends Error {
        constructor(message) {
          super(message);
        }
      }

      const err = new OperationalError('Something bad happened.');
      err.metadata = { hello: 'world' };

      // Act
      const pojoError = utils.errorToPOJO(err);

      // Assert
      assert.equal(pojoError.message, 'Something bad happened.');
      assert.ok(pojoError.stack);
      assert.deepEqual(pojoError.metadata, { hello: 'world' });
    });
  });

  describe('toCollectionName', function() {
    it('returns the same name for system.profile', function() {
      assert.equal(utils.toCollectionName('system.profile'), 'system.profile');
    });

    it('returns the same name for system.indexes', function() {
      assert.equal(utils.toCollectionName('system.indexes'), 'system.indexes');
    });

    it('throws an error when name is not a string', function() {
      assert.throws(() => {
        utils.toCollectionName(123, () => {});
      }, /Collection name must be a string/);
    });

    it('throws an error when name is an empty string', function() {
      assert.throws(() => {
        utils.toCollectionName('', () => {});
      }, /Collection name cannot be empty/);
    });

    it('uses the pluralize function when provided', function() {
      const pluralize = (name) => name + 's';
      assert.equal(utils.toCollectionName('test', pluralize), 'tests');
    });
  });

  describe('null checks', function() {
    // regression test: previously these would crash with "Cannot read property 'length' of null"
    // or similar errors. now they should fail gracefully.
    it('utils.last() handles null/undefined inputs', function() {
      assert.strictEqual(utils.last(null), undefined);
      assert.strictEqual(utils.last(undefined), undefined);
    });

    // merge shouldn't blow up if the source object is missing
    it('utils.merge() returns target if source is null/undefined', function() {
      const target = { foo: 'bar' };
      assert.strictEqual(utils.merge(target, null), target);
      assert.strictEqual(utils.merge(target, undefined), target);
    });

    // just return empty array if we can't get values from nothing
    it('utils.object.vals() returns empty array for null/undefined', function() {
      assert.deepStrictEqual(utils.object.vals(null), []);
      assert.deepStrictEqual(utils.object.vals(undefined), []);
    });
  });
});
