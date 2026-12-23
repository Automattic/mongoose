'use strict';

const applyVirtuals = require('../document/applyVirtuals');
const mpath = require('mpath');

/**
 * Applies the `virtuals` and `transform` options of `lean()` to the given documents and their subdocuments.
 *
 * @param {Schema} schema
 * @param {Array<object>} docs
 * @param {object} opts
 * @return {Array<object>} docs
 * @api private
 */

module.exports = function completeManyLean(schema, docs, opts) {
  if (opts.lean?.virtuals) {
    applyVirtuals(schema, docs, opts.lean.virtuals, {
      skipPopulateVirtuals: true
    });
  }

  if (opts.lean && typeof opts.lean.transform === 'function') {
    for (const doc of docs) {
      opts.lean.transform(doc);
    }

    // `applyVirtuals()` already handles subdocs, so only recurse with `transform`
    const childOpts = { lean: { transform: opts.lean.transform } };
    for (let i = 0; i < schema.childSchemas.length; i++) {
      const childPath = schema.childSchemas[i].model.path;
      const _schema = schema.childSchemas[i].schema;
      const subdocs = mpath.get(childPath, docs);
      if (subdocs == null) {
        continue;
      }
      completeManyLean(_schema, subdocs.flat(), childOpts);
    }
  }

  return docs;
};
