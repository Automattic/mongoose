'use strict';

// Like insertManySimple.js, but with a flat schema of 50 paths of mixed types,
// some of them required, re: gh-14719 ("50+ fields of varying types").

const mongoose = require('../');
const { MongoClient } = require('mongodb');

run().catch(err => {
  console.error(err);
  process.exit(-1);
});

async function run() {
  const uri = 'mongodb://127.0.0.1:27017/mongoose_benchmark';

  await mongoose.connect(uri);
  const types = [String, Number, Date, Boolean, mongoose.Schema.Types.ObjectId];
  const schemaDefinition = {};
  for (let i = 0; i < 50; ++i) {
    const type = types[i % types.length];
    schemaDefinition['prop' + i] = i % 10 === 0 ? { type, required: true } : type;
  }
  const WideSchema = new mongoose.Schema(schemaDefinition, { versionKey: false });
  const WideModel = mongoose.model('Wide', WideSchema, 'wides');

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const wideCollection = db.collection('wides');

  if (!process.env.MONGOOSE_BENCHMARK_SKIP_SETUP) {
    await WideModel.deleteMany({});
    await wideCollection.deleteMany({});
  }

  const numDocs = 1500;
  const createDocs = iteration => {
    const docs = [];
    for (let i = 0; i < numDocs; ++i) {
      const doc = {};
      for (let j = 0; j < 50; ++j) {
        const type = types[j % types.length];
        if (type === String) {
          doc['prop' + j] = 'test ' + iteration + ' ' + i;
        } else if (type === Number) {
          doc['prop' + j] = i + j;
        } else if (type === Date) {
          doc['prop' + j] = new Date(1700000000000 + i);
        } else if (type === Boolean) {
          doc['prop' + j] = (i + j) % 2 === 0;
        } else {
          doc['prop' + j] = new mongoose.Types.ObjectId();
        }
      }
      docs.push(doc);
    }
    return docs;
  };

  for (let i = 0; i < 10; ++i) {
    // Warm up
    await WideModel.insertMany(createDocs(i));
  }

  const numIterations = 100;

  for (let round = 0; round < 3; ++round) {
    const driverInsertManyStart = Date.now();
    for (let i = 0; i < numIterations; ++i) {
      await wideCollection.insertMany(createDocs(i));
    }
    const driverInsertManyEnd = Date.now();

    const mongooseInsertManyStart = Date.now();
    for (let i = 0; i < numIterations; ++i) {
      await WideModel.insertMany(createDocs(i));
    }
    const mongooseInsertManyEnd = Date.now();

    const results = {
      'Average mongoose insertMany time ms': +((mongooseInsertManyEnd - mongooseInsertManyStart) / numIterations).toFixed(2),
      'Average driver insertMany time ms': +((driverInsertManyEnd - driverInsertManyStart) / numIterations).toFixed(2)
    };

    console.log(JSON.stringify(results, null, '  '));
  }

  await client.close();
  process.exit(0);
}
