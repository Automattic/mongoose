'use strict';

// Measures the cost of `new Model()` on a wide schema where some of the paths
// are nested objects, re: gh-14719 ("50+ fields of varying types"). Every nested
// path is set after the paths before it are already modified, so any work per
// nested path that grows with the number of modified paths shows up here.

const mongoose = require('../');

const iterations = Number(process.env.MONGOOSE_BENCHMARK_ITERATIONS) || 20000;
const samples = Number(process.env.MONGOOSE_BENCHMARK_SAMPLES) || 7;
const warmupIterations = Number(process.env.MONGOOSE_BENCHMARK_WARMUP_ITERATIONS) || 2000;
const numPaths = Number(process.env.MONGOOSE_BENCHMARK_NUM_PATHS) || 50;

// Every 5th top-level path is a nested object with 3 paths underneath it.
const types = [String, Number, Date, Boolean];
const definition = {};
const rawDoc = {};
for (let i = 0; i < numPaths; ++i) {
  if (i % 5 === 4) {
    definition['nested' + i] = { name: String, count: Number, updatedAt: Date };
    rawDoc['nested' + i] = { name: 'test ' + i, count: i, updatedAt: new Date('2025-06-01') };
    continue;
  }
  const type = types[i % types.length];
  definition['prop' + i] = type;
  rawDoc['prop' + i] = type === String ? 'test ' + i :
    type === Number ? i :
      type === Date ? new Date('2025-06-01') :
        i % 2 === 0;
}

const WideNested = mongoose.model('WideNested', new mongoose.Schema(definition));

function measure(count) {
  let result = 0;
  const start = process.hrtime.bigint();
  for (let i = 0; i < count; ++i) {
    result += new WideNested(rawDoc).nested4.count;
  }
  if (result !== count * 4) {
    throw new Error('Unexpected benchmark result');
  }
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function median(values) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

measure(warmupIterations);

const construct = median(Array.from({ length: samples }, () => measure(iterations)));

console.log(JSON.stringify({
  iterations,
  samples,
  numPaths,
  'new Model() µs/document': +(construct * 1000 / iterations).toFixed(3)
}, null, 2));
