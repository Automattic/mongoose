'use strict';

const assert = require('assert');

const mongoose = require('../../');
const getModelsMapForPopulate = require('../../lib/helpers/populate/getModelsMapForPopulate');

describe('getModelsMapForPopulate', function() {
  // No database: this calls the helper directly. Avoid test/common so the
  // file does not open a connection or register dropDatabase hooks.
  it('queues every document ref under a single nested embedded discriminator (gh-16868)', function() {
    const db = mongoose.createConnection();
    const lockId1 = new mongoose.Types.ObjectId();
    const lockId2 = new mongoose.Types.ObjectId();
    const lockId3 = new mongoose.Types.ObjectId();

    db.model('gh16868_Lock', new mongoose.Schema({ name: String }));

    const accessSchema = new mongoose.Schema({ kind: String }, {
      discriminatorKey: 'kind',
      _id: false
    });
    const roomSchema = new mongoose.Schema({
      name: String,
      access: accessSchema
    });
    roomSchema.path('access').discriminator('lock', new mongoose.Schema({
      lock: { type: mongoose.Schema.Types.ObjectId, ref: 'gh16868_Lock' }
    }, { _id: false }));
    roomSchema.path('access').discriminator('code', new mongoose.Schema({
      code: String
    }, { _id: false }));

    const Room = db.model('gh16868_Room', roomSchema);
    const docs = [
      { _id: new mongoose.Types.ObjectId(), name: 'room 1', access: { kind: 'lock', lock: lockId1 } },
      { _id: new mongoose.Types.ObjectId(), name: 'room 2', access: { kind: 'lock', lock: lockId2 } },
      { _id: new mongoose.Types.ObjectId(), name: 'room 3', access: { kind: 'lock', lock: lockId3 } }
    ];

    const map = getModelsMapForPopulate(Room, docs, { path: 'access.lock', _docs: {} });
    if (map instanceof Error) {
      throw map;
    }

    assert.equal(map.length, 1);
    assert.equal(map[0].model.modelName, 'gh16868_Lock');
    assert.deepStrictEqual(map[0].docs.map(doc => doc.name), ['room 1', 'room 2', 'room 3']);
    assert.deepStrictEqual(
      map[0].ids.map(id => String(id)),
      [String(lockId1), String(lockId2), String(lockId3)]
    );
  });
});
