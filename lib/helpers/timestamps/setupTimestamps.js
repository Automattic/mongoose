'use strict';

const applyTimestampsToChildren = require('../update/applyTimestampsToChildren');
const applyTimestampsToUpdate = require('../update/applyTimestampsToUpdate');
const handleTimestampOption = require('../schema/handleTimestampOption');
const setDocumentTimestamps = require('./setDocumentTimestamps');
const symbols = require('../../schema/symbols');

const replaceOps = new Set([
  'replaceOne',
  'findOneAndReplace'
]);

module.exports = function setupTimestamps(schema, timestamps) {
  const childHasTimestamp = schema.childSchemas.find(withTimestamp);
  function withTimestamp(s) {
    const ts = s.schema.options.timestamps;
    return !!ts;
  }
  if (!timestamps && !childHasTimestamp) {
    return;
  }
  const createdAt = handleTimestampOption(timestamps, 'createdAt');
  const updatedAt = handleTimestampOption(timestamps, 'updatedAt');
  const currentTime = timestamps != null && Object.hasOwn(timestamps, 'currentTime') ?
    timestamps.currentTime :
    null;
  const schemaAdditions = {};

  schema.$timestamps = { createdAt: createdAt, updatedAt: updatedAt };

  if (createdAt && !schema.paths[createdAt]) {
    const baseImmutableCreatedAt = schema.base?.get('timestamps.createdAt.immutable') ?? null;
    const immutable = baseImmutableCreatedAt ?? true;
    schemaAdditions[createdAt] = { [schema.options.typeKey || 'type']: Date, immutable };
  }

  if (updatedAt && !schema.paths[updatedAt]) {
    schemaAdditions[updatedAt] = Date;
  }

  schema.add(schemaAdditions);

  schema.pre('save', timestampsPreSave);

  schema.methods.initializeTimestamps = function(timestampsOptions) {
    if (timestampsOptions === false) {
      return this;
    }
    const ts = currentTime != null ?
      currentTime() : this.constructor.base.now();

    const initTimestampsCreatedAt = timestampsOptions != null ?
      handleTimestampOption(timestampsOptions, 'createdAt') :
      createdAt;
    const initTimestampsUpdatedAt = timestampsOptions != null ?
      handleTimestampOption(timestampsOptions, 'updatedAt') :
      updatedAt;

    if (createdAt && initTimestampsCreatedAt && !this.$__getValue(createdAt)) {
      this.$set(createdAt, ts);
    }
    if (updatedAt && initTimestampsUpdatedAt && !this.$__getValue(updatedAt)) {
      this.$set(updatedAt, ts);
    }
    if (this.$isSubdocument) {
      return this;
    }

    const subdocs = this.$getAllSubdocs();
    for (const subdoc of subdocs) {
      if (subdoc.initializeTimestamps) {
        subdoc.initializeTimestamps(timestampsOptions);
      }
    }

    return this;
  };

  const opts = { query: true, model: false };
  schema.pre('findOneAndReplace', opts, _setTimestampsOnUpdate);
  schema.pre('findOneAndUpdate', opts, _setTimestampsOnUpdate);
  schema.pre('replaceOne', opts, _setTimestampsOnUpdate);
  schema.pre('update', opts, _setTimestampsOnUpdate);
  schema.pre('updateOne', opts, _setTimestampsOnUpdate);
  schema.pre('updateMany', opts, _setTimestampsOnUpdate);
};

function timestampsPreSave() {
  // Only the top-level document has `saveOptions`, but the option applies to its subdocuments too
  const timestampOption = this.ownerDocument().$__?.saveOptions?.timestamps;
  if (timestampOption === false) {
    return;
  }

  const schema = this.$__schema;
  const { createdAt, updatedAt } = schema.$timestamps;
  const timestamps = schema.options.timestamps;
  const currentTime = timestamps != null && Object.hasOwn(timestamps, 'currentTime') ?
    timestamps.currentTime :
    null;

  setDocumentTimestamps(this, timestampOption, currentTime, createdAt, updatedAt);
}

function _setTimestampsOnUpdate() {
  const schema = this.model.schema;
  const { createdAt, updatedAt } = schema.$timestamps;
  const timestamps = schema.options.timestamps;
  const currentTime = timestamps != null && Object.hasOwn(timestamps, 'currentTime') ?
    timestamps.currentTime :
    null;

  const now = currentTime != null ?
    currentTime() :
    this.model.base.now();
  // Replacing with null update should still trigger timestamps
  if (replaceOps.has(this.op) && this.getUpdate() == null) {
    this.setUpdate({});
  }
  applyTimestampsToUpdate(
    now,
    createdAt,
    updatedAt,
    this.getUpdate(),
    this._mongooseOptions,
    this.options.upsert,
    replaceOps.has(this.op)
  );
  // `timestamps: false` skips the timestamps of subdocuments too, see gh-6980
  if (this._mongooseOptions.timestamps !== false) {
    applyTimestampsToChildren(now, this.getUpdate(), this.model.schema);
  }
}

timestampsPreSave[symbols.builtInMiddleware] = true;
_setTimestampsOnUpdate[symbols.builtInMiddleware] = true;
