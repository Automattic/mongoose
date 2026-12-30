'use strict';

const assert = require('assert');
const parallelLimit = require('../lib/helpers/parallelLimit');

describe('parallelLimit', function() {
  it('works with zero functions', async function() {
    const results = await parallelLimit([], value => Promise.resolve(value), 1);
    assert.deepEqual(results, []);
  });

  it('executes functions in parallel', async function() {
    let started = 0;
    let finished = 0;
    const params = [1, 2, 3];

    const fn = async() => {
      ++started;
      await new Promise(resolve => setTimeout(resolve, 10));
      ++finished;
      return finished;
    };

    const results = await parallelLimit(params, async(param, index) => {
      if (index === 2) {
        assert.equal(started, 2);
        assert.ok(finished > 0);
      }
      return fn();
    }, 2);

    assert.equal(started, 3);
    assert.equal(finished, 3);
    assert.deepStrictEqual(results, [1, 2, 3]);
  });

  it('keeps input order when a worker completes several items before another', async function() {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const values = [1, 2, 3, 4];
    const results = await parallelLimit(values, (value, index) => {
      if (index === 0) {
        return pending;
      }
      if (index === values.length - 1) {
        release('first');
      }
      return value * 2;
    }, 2);

    assert.deepStrictEqual(results, ['first', 4, 6, 8]);
  });

  it('stops taking work after an async rejection and waits for in-flight work', async function() {
    const started = [];
    let finished = false;
    const result = parallelLimit([1, 2, 3, 4], async value => {
      started.push(value);
      if (value === 1) {
        await new Promise(resolve => setImmediate(resolve));
        finished = true;
        throw new Error('later');
      }
      throw new Error('first');
    }, 2);

    await assert.rejects(result, /first/);
    assert.ok(finished);
    assert.deepStrictEqual(started, [1, 2]);
  });

  it('rejects non-positive and NaN limits', async function() {
    await assert.rejects(
      () => parallelLimit([1, 2], value => Promise.resolve(value), NaN),
      /Limit must be positive/
    );
    await assert.rejects(
      () => parallelLimit([1, 2], value => Promise.resolve(value), 0),
      /Limit must be positive/
    );
  });

  it('rejects when fn rejects with null or throws synchronously while other workers are in flight', async function() {
    let rejected = false;
    let rejectionValue = 'unset';
    try {
      await parallelLimit([1, 2, 3], async(val) => {
        if (val === 2) {
          return Promise.reject(null);
        }
        return val;
      }, 2);
    } catch (err) {
      rejected = true;
      rejectionValue = err;
    }
    assert.equal(rejected, true);
    assert.equal(rejectionValue, null);

    let firstFinished = false;
    await assert.rejects(
      () => parallelLimit([1, 2, 3], (val) => {
        if (val === 1) {
          return new Promise(resolve => setTimeout(() => {
            firstFinished = true;
            resolve(val);
          }, 15));
        }
        if (val === 2) {
          throw new Error('sync boom');
        }
        return Promise.resolve(val);
      }, 2),
      /sync boom/
    );
    assert.equal(firstFinished, true);
  });
});
