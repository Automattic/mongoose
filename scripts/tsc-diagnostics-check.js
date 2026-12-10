'use strict';

const fs = require('fs');

const stdin = fs.readFileSync(0).toString('utf8');
const maxInstantiations = isNaN(process.argv[2]) ? 180000 : parseInt(process.argv[2], 10);
const maxCheckTimeSeconds = 3;
// `Memory used` is heap in use when tsc exits, so it varies with GC timing and Node version
const maxMemoryUsedKB = 300000;

console.log(stdin);

const numInstantiations = parseInt(stdin.match(/Instantiations:\s+(\d+)/)[1], 10);
if (numInstantiations > maxInstantiations) {
  throw new Error(`Instantiations ${numInstantiations} > max ${maxInstantiations}`);
}

const checkTimeSeconds = parseFloat(stdin.match(/Check time:\s+([\d.]+)s/)[1]);
if (checkTimeSeconds > maxCheckTimeSeconds) {
  throw new Error(`Check time ${checkTimeSeconds}s > max ${maxCheckTimeSeconds}s`);
}

const memoryUsedKB = parseInt(stdin.match(/Memory used:\s+(\d+)K/)[1], 10);
if (memoryUsedKB > maxMemoryUsedKB) {
  throw new Error(`Memory used ${memoryUsedKB}K > max ${maxMemoryUsedKB}K`);
}

process.exit(0);
