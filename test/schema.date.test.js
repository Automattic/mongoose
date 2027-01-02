'use strict';

const start = require('./common');

const assert = require('assert');

const mongoose = start.mongoose;
const Schema = mongoose.Schema;

describe('SchemaDate', function() {
  let M;

  before(function() {
    const schema = new Schema({ x: Date });
    mongoose.deleteModel(/Test/);
    M = mongoose.model('Test', schema);
  });

  it('accepts a Date', function() {
    const doc = new M({ x: new Date('2017-01-01') });
    assert.ok(doc.x instanceof Date);
    assert.equal(doc.x.getUTCFullYear(), 2017);
  });

  it('casts a date string to a string', function() {
    const doc = new M({ x: '2017-10-01' });
    assert.ok(doc.x instanceof Date);
  });

  it('interprets a number as a unix timestamp', function() {
    const doc = new M({ x: 2017 });
    assert.equal(doc.x.getUTCFullYear(), 1970);
  });

  it('attempts to interpret a string as a Date, not a timestamo (gh-5395)', function() {
    const doc = new M({ x: '2017' });
    assert.equal(doc.x.getUTCFullYear(), 2017);
  });

  it('casts any object with a `.valueOf` function to a date', function() {
    const mockDate = Date.now();
    const doc = new M({ x: { valueOf: function() { return mockDate; } } });
    assert.ok(doc.x instanceof Date);
    assert.equal(doc.x.valueOf(), mockDate);
  });

  it('casts string representation of unix timestamps (gh-6443)', function() {
    const timestamp = Date.now();
    const stringTimestamp = timestamp.toString();
    const doc = new M({ x: stringTimestamp });
    assert.ok(doc.x instanceof Date);
    assert.equal(doc.x.getTime(), timestamp);
  });

  it('min/max validators accept 0 as a boundary', function() {
    const schema = new Schema({ d: { type: Date, min: 0, max: 0 } });
    mongoose.deleteModel(/TestDateMinMaxZero/);
    const M2 = mongoose.model('TestDateMinMaxZero', schema);
    assert.strictEqual(schema.path('d').validators.filter(v => v.type === 'min').length, 1);
    assert.strictEqual(schema.path('d').validators.filter(v => v.type === 'max').length, 1);
    assert.ifError(new M2({ d: new Date(0) }).validateSync());
    assert.ok(new M2({ d: new Date(-1) }).validateSync().errors.d);
    assert.ok(new M2({ d: new Date(1) }).validateSync().errors.d);
  });
});
