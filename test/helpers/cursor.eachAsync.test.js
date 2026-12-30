'use strict';

const assert = require('assert');
const { getEventListeners } = require('events');
const eachAsync = require('../../lib/helpers/cursor/eachAsync');

describe('eachAsync()', function() {
  it('exhausts large cursor without parallel calls (gh-8235)', function() {
    this.timeout(10000);

    let numInProgress = 0;
    let num = 0;
    const max = 1000;
    let processed = 0;

    function next(cb) {
      assert.equal(numInProgress, 0);
      ++numInProgress;
      setTimeout(function() {
        --numInProgress;
        if (num++ >= max) {
          return cb(null, null);
        }
        cb(null, { name: `doc${num}` });
      }, 0);
    }

    return eachAsync(next, () => Promise.resolve(++processed), { parallel: 8 }).
      then(() => assert.equal(processed, max));
  });

  it('waits until the end before resolving the promise (gh-8352)', function() {
    const max = 2;
    let numCalled = 0;
    let numDone = 0;
    function next(cb) {
      setImmediate(() => {
        if (++numCalled > max) {
          return cb(null, null);
        }
        cb(null, { num: numCalled });
      });
    }

    function fn() {
      return new Promise(resolve => {
        setTimeout(() => {
          ++numDone;
          resolve();
        }, 100);
      });
    }

    return eachAsync(next, fn, { parallel: 3 }).
      then(() => assert.equal(numDone, max)).
      then(() => {
        numCalled = 0;
        numDone = 0;
      }).
      then(() => eachAsync(next, fn, { parallel: 2 })).
      then(() => assert.equal(numDone, max));
  });

  it('it processes the documents in batches successfully', () => {
    const batchSize = 3;
    let numberOfDocuments = 0;
    const maxNumberOfDocuments = 9;
    let numberOfBatchesProcessed = 0;

    function next(cb) {
      setTimeout(() => {
        if (++numberOfDocuments > maxNumberOfDocuments) {
          cb(null, null);
        }
        return cb(null, { id: numberOfDocuments });
      }, 0);
    }

    const fn = (docs, index) => {
      assert.equal(docs.length, batchSize);
      assert.equal(index, numberOfBatchesProcessed++);
    };

    return eachAsync(next, fn, { batchSize });
  });

  it('it processes the documents in batches even if the batch size % document count is not zero successfully', () => {
    const batchSize = 3;
    let numberOfDocuments = 0;
    const maxNumberOfDocuments = 10;
    let numberOfBatchesProcessed = 0;

    function next(cb) {
      setTimeout(() => {
        if (++numberOfDocuments > maxNumberOfDocuments) {
          cb(null, null);
        }
        return cb(null, { id: numberOfDocuments });
      }, 0);
    }

    const fn = (docs, index) => {
      assert.equal(index, numberOfBatchesProcessed++);
      if (index == 3) {
        assert.equal(docs.length, 1);
      }
      else {
        assert.equal(docs.length, batchSize);
      }
    };

    return eachAsync(next, fn, { batchSize });
  });

  it('it processes the documents in batches with the parallel option provided', () => {
    const batchSize = 3;
    const parallel = 3;
    let numberOfDocuments = 0;
    const maxNumberOfDocuments = 9;
    let numberOfBatchesProcessed = 0;

    function next(cb) {
      setTimeout(() => {
        if (++numberOfDocuments > maxNumberOfDocuments) {
          cb(null, null);
        }
        return cb(null, { id: numberOfDocuments });
      }, 0);
    }

    const fn = (docs, index) => {
      assert.equal(index, numberOfBatchesProcessed++);
      assert.equal(docs.length, batchSize);
    };

    return eachAsync(next, fn, { batchSize, parallel });
  });

  it('executes all documents and aggregates errors if continueOnError set (gh-6355)', async() => {
    const max = 3;
    let numCalled = 0;
    function next(cb) {
      setImmediate(() => {
        if (++numCalled > max) {
          return cb(null, null);
        }
        cb(null, { num: numCalled });
      });
    }

    function fn(doc) {
      return doc.num % 2 === 1 ? Promise.reject(new Error(`Doc number ${doc.num}`)) : null;
    }

    const err = await eachAsync(next, fn, { continueOnError: true }).then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.name, 'EachAsyncMultiError');
    assert.ok(err.message.includes('Doc number 1'));
    assert.ok(err.message.includes('Doc number 3'));
    assert.equal(err.errors.length, 2);
    assert.equal(err.errors[0].message, 'Doc number 1');
    assert.equal(err.errors[1].message, 'Doc number 3');
  });

  it('returns aggregated error fetching documents with continueOnError (gh-6355)', async() => {
    const max = 3;
    let numCalled = 0;
    function next(cb) {
      setImmediate(() => {
        if (++numCalled > max) {
          return cb(null, null);
        }
        if (numCalled % 2 === 1) {
          return cb(new Error(`Fetching doc ${numCalled}`));
        }
        cb(null, { num: numCalled });
      });
    }

    function fn() {
      return null;
    }

    const err = await eachAsync(next, fn, { continueOnError: true }).then(() => null, err => err);
    assert.ok(err);
    assert.equal(err.name, 'EachAsyncMultiError', err);
    assert.ok(err.message.includes('Fetching doc 1'));
    assert.equal(err.errors.length, 1);
    assert.equal(err.errors[0].message, 'Fetching doc 1');
    assert.equal(numCalled, 1);
  });

  it('avoids mutating document batch with parallel (gh-12652)', async() => {
    const max = 100;
    let numCalled = 0;
    function next(cb) {
      setImmediate(() => {
        if (++numCalled > max) {
          return cb(null, null);
        }
        cb(null, { num: numCalled });
      });
    }

    let numDocsProcessed = 0;
    async function fn(batch) {
      numDocsProcessed += batch.length;
      const length = batch.length;
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(batch.length, length);
    }

    await eachAsync(next, fn, { parallel: 7, batchSize: 10 });
    assert.equal(numDocsProcessed, max);
  });

  it('using AbortSignal (gh-12173)', async function() {
    if (typeof AbortController === 'undefined') {
      return this.skip();
    }

    const ac = new AbortController();
    const signal = ac.signal;

    let numCalled = 0;
    const abortAfter = 2;
    let numNextCalls = 0;
    let numFnCalls = 0;
    function next(cb) {
      ++numNextCalls;
      setImmediate(() => {
        if (numCalled++ === abortAfter) {
          ac.abort();

          return setImmediate(() => {
            cb(null, { num: numCalled });
          });
        }

        cb(null, { num: numCalled });
      });
    }

    await eachAsync(next, () => ++numFnCalls, { signal });

    assert.equal(numNextCalls, 3);
    assert.equal(numCalled, 3);
    assert.equal(numFnCalls, 2);
  });

  it('removes its abort listener from `signal` when done', async function() {
    const { signal } = new AbortController();
    const createNext = () => {
      let numCalled = 0;
      return cb => setImmediate(() => cb(null, ++numCalled > 2 ? null : { num: numCalled }));
    };

    await eachAsync(createNext(), () => {}, { signal });
    assert.strictEqual(getEventListeners(signal, 'abort').length, 0);

    await assert.rejects(eachAsync(createNext(), () => { throw new Error('Oops'); }, { signal }), /Oops/);
    assert.strictEqual(getEventListeners(signal, 'abort').length, 0);
  });

  it('resolves without fetching if `signal` is already aborted', async function() {
    const ac = new AbortController();
    ac.abort();
    let numNextCalls = 0;

    const res = await eachAsync(() => ++numNextCalls, () => {}, { signal: ac.signal });

    assert.strictEqual(res, null);
    assert.strictEqual(numNextCalls, 0);
  });

  it('validates batchSize and parallel', async function() {
    const next = cb => cb(null, null);
    await assert.rejects(eachAsync(next, () => {}, { batchSize: '2' }), /batchSize must be a number/);
    await assert.rejects(eachAsync(next, () => {}, { batchSize: 1.5 }), /batchSize must be an integer/);
    await assert.rejects(eachAsync(next, () => {}, { batchSize: 0 }), /batchSize must be at least 1/);
    await assert.rejects(eachAsync(next, () => {}, { batchSize: 0, signal: AbortSignal.abort() }), /batchSize must be at least 1/);
    await assert.rejects(eachAsync(next, () => {}, { parallel: -1 }), /parallel must be a positive number/);
    await assert.rejects(eachAsync(next, () => {}, { parallel: 'abc' }), /parallel must be a positive number/);
  });

  it('rejects with the error from `next()`', async function() {
    let numFnCalls = 0;
    const next = cb => setImmediate(() => cb(new Error('fetch failed')));

    await assert.rejects(eachAsync(next, () => ++numFnCalls, {}), /fetch failed/);
    assert.strictEqual(numFnCalls, 0);
  });

  it('treats MongoCursorExhaustedError as the end of the cursor', async function() {
    let numNextCalls = 0;
    const docs = [];
    function next(cb) {
      setImmediate(() => {
        if (++numNextCalls === 1) {
          return cb(null, { num: 1 });
        }
        const err = new Error('Cursor is exhausted');
        err.name = 'MongoCursorExhaustedError';
        cb(err);
      });
    }

    await eachAsync(next, doc => docs.push(doc.num), {});
    assert.deepStrictEqual(docs, [1]);
  });

  it('stops fetching after `fn` throws with parallel', async function() {
    let numNextCalls = 0;
    let numFnCalls = 0;
    // First doc arrives immediately, later fetches are slower than `fn` rejecting
    const next = cb => setTimeout(() => cb(null, { num: ++numNextCalls }), numNextCalls === 0 ? 0 : 20);

    // Synchronous throw: the second worker's fetch runs after the error is set
    await assert.rejects(eachAsync(next, () => { ++numFnCalls; throw new Error('sync'); }, { parallel: 2 }), /sync/);
    assert.strictEqual(numNextCalls, 1);
    assert.strictEqual(numFnCalls, 1);

    // Async rejection: the second worker's `next()` is in flight when the error is set
    numNextCalls = 0;
    numFnCalls = 0;
    const fn = () => {
      ++numFnCalls;
      return new Promise((resolve, reject) => setTimeout(() => reject(new Error('async')), 5));
    };
    await assert.rejects(eachAsync(next, fn, { parallel: 2 }), /async/);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.strictEqual(numNextCalls, 2);
    assert.strictEqual(numFnCalls, 1);
  });

  it('rejects with a default error if `fn` rejects without an error', async function() {
    const next = cb => setImmediate(() => cb(null, { num: 1 }));

    await assert.rejects(
      eachAsync(next, () => Promise.reject(), {}),
      /`eachAsync\(\)` promise rejected without error/
    );
  });

  it('resolves with continueOnError and batchSize if there are no errors', async function() {
    let numNextCalls = 0;
    const batches = [];
    const next = cb => setImmediate(() => cb(null, ++numNextCalls > 3 ? null : { num: numNextCalls }));

    const res = await eachAsync(next, async docs => { batches.push(docs.map(doc => doc.num)); }, { batchSize: 2, continueOnError: true });

    assert.strictEqual(res, undefined);
    assert.deepStrictEqual(batches, [[1, 2], [3]]);
  });

  it('stops all workers on a fetch error with continueOnError and parallel', async function() {
    let numNextCalls = 0;
    let numFnCalls = 0;
    const next = cb => setImmediate(() => ++numNextCalls === 1 ? cb(new Error('fetch failed')) : cb(null, { num: numNextCalls }));

    const err = await eachAsync(next, () => ++numFnCalls, { continueOnError: true, parallel: 2 }).then(() => null, err => err);
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.equal(err.name, 'EachAsyncMultiError');
    assert.deepStrictEqual(err.errors.map(e => e.message), ['fetch failed']);
    assert.strictEqual(numNextCalls, 1);
    assert.strictEqual(numFnCalls, 0);
  });

  it('does not call `fn` with a document fetched after abort', async function() {
    const ac = new AbortController();
    let numFnCalls = 0;
    function next(cb) {
      setImmediate(() => {
        ac.abort();
        setImmediate(() => cb(null, { num: 1 }));
      });
    }

    await eachAsync(next, () => ++numFnCalls, { signal: ac.signal });
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.strictEqual(numFnCalls, 0);
  });

  it('rejects if `fn` returns a thenable whose `then()` throws', async function() {
    const next = cb => setImmediate(() => cb(null, { num: 1 }));
    const fn = () => ({ then() { throw new Error('bad then'); } });

    await assert.rejects(eachAsync(next, fn, {}), /bad then/);
  });
});
