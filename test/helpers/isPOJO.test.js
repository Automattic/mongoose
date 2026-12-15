'use strict';

const assert = require('assert');
const isPOJO = require('../../lib/helpers/isPOJO');
const vm = require('vm');

describe('isPOJO', function() {
  it('returns true for plain objects from other realms', function() {
    assert.strictEqual(isPOJO(vm.runInNewContext('({ a: 1 })')), true);
  });

  it('returns true for objects with a null prototype', function() {
    assert.strictEqual(isPOJO(Object.create(null)), true);
  });

  it('returns false for instances of a class named `Object`', function() {
    const FakeObject = class Object {};
    assert.strictEqual(isPOJO(new FakeObject()), false);
  });

  it('returns false for class instances', function() {
    class MyClass {}
    assert.strictEqual(isPOJO(new MyClass()), false);
  });
});
