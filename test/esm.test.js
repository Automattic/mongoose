'use strict';

const mongoose = require('../');
const assert = require('assert');

describe('esm:', function() {
  it('should have default export', function() {
    assert.deepEqual(mongoose, mongoose.default);
  });
  it('should have mongoose export', function() {
    assert.deepEqual(mongoose, mongoose.mongoose);
  });
  it('should have named exports when imported from ESM', async function() {
    const esm = await import('../index.js');
    const names = [
      'ConnectionStates',
      'BaseCollection',
      'BaseConnection',
      'overwriteMiddlewareArguments',
      'omitUndefined'
    ];
    for (const name of names) {
      assert.ok(mongoose[name] != null, name);
      assert.strictEqual(esm[name], mongoose[name], name);
    }
  });
});
