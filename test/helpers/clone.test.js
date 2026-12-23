'use strict';

const assert = require('assert');
const vm = require('vm');

require('../common'); // required for side-effect setup (so that the default driver is set-up)
const clone = require('../../lib/helpers/clone');
const symbols = require('../../lib/helpers/symbols');
const ObjectId = require('../../lib/types/objectid');
const Decimal = require('../../lib/types/decimal128');

describe('clone', () => {
  describe('falsy', () => {
    it('is null when null', () => {
      assert.deepStrictEqual(clone(null), null);
    });

    it('is false when false', () => {
      assert.deepStrictEqual(clone(false), false);
    });

    it('is undefined when undefined', () => {
      assert.deepStrictEqual(clone(undefined), undefined);
    });

    it('is 0 when 0', () => {
      assert.deepStrictEqual(clone(0), 0);
    });
  });

  describe('Array', () => {
    it('clones first level', () => {
      const base = [1, 2];
      const cloned = clone(base);
      assert.deepStrictEqual(cloned, base);
      cloned[0] = 2;
      assert.deepStrictEqual(base, [1, 2]);
      assert.deepStrictEqual(cloned, [2, 2]);
    });

    it('clones deeper', () => {
      const base = [0, [1], { 2: 2 }];
      const cloned = clone(base);
      assert.deepStrictEqual(cloned, base);
      cloned[0] = 1;
      cloned[1][0] = 2;
      cloned[2][2] = 3;
      assert.deepStrictEqual(cloned, [1, [2], { 2: 3 }]);
      assert.deepStrictEqual(base, [0, [1], { 2: 2 }]);
    });
  });

  describe('mongoose object', () => {
    // Stand-in for `Document.prototype`, so these objects count as documents
    const documentPrototype = { $isMongooseDocumentPrototype: true };

    it('use toObject', () => {
      const base = Object.assign(Object.create(documentPrototype), {
        myAttr: 'myAttrVal',
        toObject() {
          return { myAttr: base.myAttr };
        }
      });
      const cloned = clone(base);
      assert.deepStrictEqual(cloned, { myAttr: 'myAttrVal' });
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'myAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
    });

    it('use toJSON', () => {
      const base = Object.assign(Object.create(documentPrototype), {
        myAttr: 'myAttrVal',
        toJSON: () => JSON.stringify({ myAttr: 'myAttrVal' })
      });
      const cloned = JSON.parse(clone(base, { json: true }));
      assert.equal(cloned.myAttr, 'myAttrVal');
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'myAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
    });

    it('skipSingleNestedGetters', () => {
      const baseOpts = { _skipSingleNestedGetters: true, $isSingleNested: true };
      const base = Object.assign(Object.create(documentPrototype), {
        myAttr: 'myAttrVal',
        $isSingleNested: true,
        toObject(cloneOpts) {
          assert.deepStrictEqual(
            Object.assign({}, baseOpts),
            cloneOpts
          );
          return { myAttr: base.myAttr, $isSingleNested: true };
        }
      });
      const cloned = clone(base, baseOpts);
      assert.deepStrictEqual(cloned, { myAttr: 'myAttrVal', $isSingleNested: true });
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'myAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
    });
  });

  it('does not treat user data with a `$__` key as a document', () => {
    const base = JSON.parse('{"$__":1,"_doc":{"name":"test"},"other":2}');
    const cloned = clone(base);
    assert.deepStrictEqual(cloned, { $__: 1, _doc: { name: 'test' }, other: 2 });
    assert.notStrictEqual(cloned._doc, base._doc);

    assert.deepStrictEqual(clone({ $__: { strictMode: true }, _doc: {} }), { $__: { strictMode: true }, _doc: {} });
  });

  describe('global objects', () => {
    describe('constructor is Object', () => {
      it('!minimize || isArrayChild', () => {
        const base = { myAttr: 'myAttrVal' };
        const cloned = clone(base);
        assert.deepStrictEqual(cloned, base);
        cloned.myAttr = 'otherAttrVal';
        assert.equal(base.myAttr, 'myAttrVal');
        assert.equal(cloned.myAttr, 'otherAttrVal');
      });

      it('!constructor && !minimize || isArrayChild', () => {
        const base = Object.create(null);
        base.myAttr = 'myAttrVal';
        const cloned = clone(base);
        assert.equal(base.myAttr, cloned.myAttr);
        cloned.myAttr = 'otherAttrVal';
        assert.equal(base.myAttr, 'myAttrVal');
        assert.equal(cloned.myAttr, 'otherAttrVal');
      });

      it('minimize && !isArrayChild && hasKey', () => {
        const base = { myAttr: 'myAttrVal', otherAttr: undefined, prototype: 'p' };
        const cloned = clone(base, { minimize: true }, true);
        assert.equal(base.myAttr, cloned.myAttr);
        assert.deepStrictEqual(Object.keys(base), ['myAttr', 'otherAttr', 'prototype']);
        assert.deepStrictEqual(Object.keys(cloned), ['myAttr']);
      });

      it('minimize and !isArrayChild && !hasKey', () => {
        const base = { otherAttr: undefined, prototype: 'p' };
        const cloned = clone(base, { minimize: true }, false);
        assert.equal(cloned, null);
      });
    });

    describe('constructor is Data', () => {
      it('return new equal date ', () => {
        const base = new Date();
        const cloned = clone(base);
        assert.deepStrictEqual(base, cloned);
      });
    });

    describe('constructor is RegExp', () => {
      it('return new equal date ', () => {
        const base = new RegExp(/A-Z.*/g);
        base.lastIndex = 2;
        const cloned = clone(base);
        assert.deepStrictEqual(base, cloned);
        assert.ok(base.lastIndex === cloned.lastIndex);
      });
    });

    it('does not convert plain objects with a spoofed constructor name into RegExps or Dates', () => {
      const regexpLike = JSON.parse('{"constructor":{"name":"RegExp"},"source":".*","flags":"i"}');
      const dateLike = JSON.parse('{"constructor":{"name":"Date"}}');

      const clonedRegExpLike = clone(regexpLike);
      const clonedDateLike = clone(dateLike);

      assert.ok(!(clonedRegExpLike instanceof RegExp));
      assert.deepStrictEqual(clonedRegExpLike, regexpLike);
      assert.ok(!(clonedDateLike instanceof Date));
      assert.deepStrictEqual(clonedDateLike, dateLike);
    });

    it('clones Dates and RegExps from other realms', () => {
      const obj = vm.runInNewContext('({ date: new Date(0), regexp: /abc/gi })');

      const cloned = clone(obj);

      assert.ok(cloned.date instanceof Date);
      assert.equal(cloned.date.getTime(), 0);
      assert.ok(cloned.regexp instanceof RegExp);
      assert.equal(cloned.regexp.source, 'abc');
      assert.equal(cloned.regexp.flags, 'gi');
    });
  });

  describe('mongo object', () => {
    it('is instance of ObjectId', () => {
      const base = new ObjectId();
      const cloned = clone(base);
      assert.deepStrictEqual(base, cloned);
    });
  });

  describe('schema type', () => {
    it('have schemaTypeSymbol property', () => {
      const base = {
        myAttr: 'myAttrVal',
        [symbols.schemaTypeSymbol]: 'MyType',
        clone() {
          return {
            myAttr: this.myAttr
          };
        }
      };
      const cloned = clone(base);
      assert.deepStrictEqual(base.myAttr, cloned.myAttr);
    });
  });

  describe('bson', () => {
    it('Decimal128', () => {
      const base = {
        _bsontype: 'Decimal128',
        toString() { return '128'; }
      };
      base.constructor = undefined;
      const cloned = clone(base);
      const expected = Decimal.fromString(base.toString());
      assert.deepStrictEqual(cloned, expected);
    });

    it('Decimal128 (flatternDecimal)', () => {
      const base = {
        _bsontype: 'Decimal128',
        toJSON() { return 128; }
      };
      base.constructor = undefined;
      const cloned = clone(base, { flattenDecimals: true });
      assert.deepStrictEqual(cloned, base.toJSON());
    });

    it('does nothing', () => {
      class BeeSon {
        constructor() { this.myAttr = 'myAttrVal'; }
        toBSON() {}
      }
      const base = new BeeSon();
      const cloned = clone(base, { bson: true });
      assert.equal(base.myAttr, cloned.myAttr);
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'otherAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
    });
  });

  describe('any else', () => {
    it('valueOf', () => {
      let called = false;
      class Wrapper {
        constructor(myAttr) {
          this.myAttr = myAttr;
        }
        valueOf() {
          called = true;
          return new Wrapper(this.myAttr);
        }
      }
      const base = new Wrapper('myAttrVal');
      const cloned = clone(base);
      assert.ok(called);
      assert.deepStrictEqual(cloned, base);
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'myAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
    });

    it('cloneObject', () => {
      class CloneMe {
        constructor(myAttr) {
          this.myAttr = myAttr;
        }
      }
      const base = new CloneMe('myAttrVal');
      base.valueOf = undefined;
      const cloned = clone(base);
      assert.equal(base.myAttr, cloned.myAttr);
      cloned.myAttr = 'otherAttrVal';
      assert.equal(base.myAttr, 'myAttrVal');
      assert.equal(cloned.myAttr, 'otherAttrVal');
      // I can't say it's expected behavior, but is how it's behave.
      assert.equal(typeof cloned, 'object');
      assert.equal(cloned.constructor, Object);
    });
  });

  it('retains RegExp options gh-1355', function() {
    const a = new RegExp('hello', 'igm');
    assert.ok(a.global);
    assert.ok(a.ignoreCase);
    assert.ok(a.multiline);

    const b = clone(a);
    assert.equal(b.source, a.source);
    assert.equal(a.global, b.global);
    assert.equal(a.ignoreCase, b.ignoreCase);
    assert.equal(a.multiline, b.multiline);
  });

  it('clones objects created with Object.create(null)', function() {
    const o = Object.create(null);
    o.a = 0;
    o.b = '0';
    o.c = 1;
    o.d = '1';

    const out = clone(o);
    assert.strictEqual(0, out.a);
    assert.strictEqual('0', out.b);
    assert.strictEqual(1, out.c);
    assert.strictEqual('1', out.d);
    assert.equal(Object.keys(out).length, 4);
  });

  it('doesnt minimize empty objects in arrays to null (gh-7322)', function() {
    const o = { arr: [{ a: 42 }, {}, {}] };

    const out = clone(o, { minimize: true });
    assert.deepEqual(out.arr[0], { a: 42 });
    assert.deepEqual(out.arr[1], {});
    assert.deepEqual(out.arr[2], {});
  });

  it('skips cloning types that have `toBSON()` if `bson` is set (gh-8299)', function() {
    const o = {
      toBSON() {
        return 'toBSON';
      },
      valueOf() {
        return 'valueOf()';
      }
    };

    const out = clone(o, { bson: true });
    assert.deepEqual(out, o);
  });
});
