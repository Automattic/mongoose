'use strict';

const assert = require('assert');
const castDecimal128 = require('../lib/cast/decimal128');

describe('castDecimal128()', function() {
  it('casts a BigInt without losing precision', function() {
    assert.strictEqual(castDecimal128(9007199254740993n).toString(), '9007199254740993');
    assert.strictEqual(castDecimal128(-42n).toString(), '-42');
  });
});
