'use strict';

const isMongooseDocument = require('../isMongooseDocument');
const utils = require('../../utils');

/**
 * If populating a path within a document array or a map, make sure each
 * subdoc within the array or map knows its subpaths are populated.
 *
 * #### Example:
 *
 *     const doc = await Article.findOne().populate('comments.author');
 *     doc.comments[0].populated('author'); // Should be set
 *
 * @param {Document} doc
 * @param {object} [populated]
 * @api private
 */

module.exports = function markArraySubdocsPopulated(doc, populated) {
  if (doc._doc._id == null || populated == null || populated.length === 0) {
    return;
  }

  const id = String(doc._doc._id);
  for (const item of populated) {
    if (item.isVirtual) {
      continue;
    }
    markPath(doc, item.path, item._docs[id], item);
  }
};

function markPath(doc, path, ids, item) {
  const pieces = path.split('.');
  for (let i = 0; i < pieces.length - 1; ++i) {
    const subpath = pieces.slice(0, i + 1).join('.');
    const rest = pieces.slice(i + 1).join('.');
    const val = doc.get(subpath);
    if (val == null) {
      continue;
    }

    if (utils.isMongooseDocumentArray(val)) {
      markSubdocs(val, rest, ids, item);
      break;
    }
    if (val instanceof Map && rest.startsWith('$*.')) {
      markSubdocs(Array.from(val.values()), rest.slice(3), ids, item);
      break;
    }
  }
}

function markSubdocs(subdocs, path, ids, item) {
  for (let i = 0; i < subdocs.length; ++i) {
    const subdoc = subdocs[i];
    const subdocIds = ids == null ? void 0 : ids[i];
    if (utils.isMongooseDocumentArray(subdoc)) {
      markSubdocs(subdoc, path, subdocIds, item);
    } else if (isMongooseDocument(subdoc)) {
      subdoc.populated(path, subdocIds, item);
      if (path.includes('.$*.')) {
        markPath(subdoc, path, subdocIds, item);
      }
    }
  }
}
