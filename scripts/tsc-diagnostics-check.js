'use strict';

const fs = require('fs');

const stdin = fs.readFileSync(0).toString('utf8');
const maxInstantiations = isNaN(process.argv[2]) ? 200000 : parseInt(process.argv[2], 10);
const maxCheckTimeSeconds = 6;

console.log(stdin);

const numInstantiations = parseInt(stdin.match(/Instantiations:\s+(\d+)/)[1], 10);
if (numInstantiations > maxInstantiations) {
  throw new Error(`Instantiations ${numInstantiations} > max ${maxInstantiations}`);
}

const checkTimeSeconds = parseFloat(stdin.match(/Check time:\s+([\d.]+)s/)[1]);
if (checkTimeSeconds > maxCheckTimeSeconds) {
  throw new Error(`Check time ${checkTimeSeconds}s > max ${maxCheckTimeSeconds}s`);
}

process.exit(0);
