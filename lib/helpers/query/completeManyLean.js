'use strict';

const mpath = require('mpath');

/**
 * Applies the `transform` of `lean()` to the given documents and their subdocuments.
 *
 * @param {Schema} schema
 * @param {Array<object>} docs
 * @param {string|null} path
 * @param {object} opts
 * @return {Array<object>} docs
 * @api private
 */

module.exports = function completeManyLean(schema, docs, path, opts) {
  if (opts.lean && typeof opts.lean.transform === 'function') {
    for (const doc of docs) {
      opts.lean.transform(doc);
    }

    for (let i = 0; i < schema.childSchemas.length; i++) {
      const childPath = path ? path + '.' + schema.childSchemas[i].model.path : schema.childSchemas[i].model.path;
      const _schema = schema.childSchemas[i].schema;
      let doc = mpath.get(childPath, docs);
      if (doc == null) {
        continue;
      }
      doc = doc.flat();
      for (let i = 0; i < doc.length; i++) {
        opts.lean.transform(doc[i]);
      }
      completeManyLean(_schema, doc, childPath, opts);
    }
  }

  return docs;
};
