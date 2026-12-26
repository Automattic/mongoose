'use strict';

module.exports = applyDefaultsToPOJO;

function applyDefaultsToPOJO(doc, schema) {
  const paths = Object.keys(schema.paths);
  const plen = paths.length;

  for (let i = 0; i < plen; ++i) {
    let curPath = '';
    const p = paths[i];

    const type = schema.paths[p];
    const path = type.splitPath();
    // A path under a map (`myMap.$*`) describes the values of the map, it is not
    // a key of the document. Map values are handled with the path of the map.
    if (path.includes('$*')) {
      continue;
    }
    const len = path.length;
    let doc_ = doc;
    for (let j = 0; j < len; ++j) {
      if (doc_ == null) {
        break;
      }

      const piece = path[j];
      curPath += (!curPath.length ? '' : '.') + piece;

      if (j === len - 1) {
        if (typeof doc_[piece] !== 'undefined') {
          applyDefaultsToValue(doc_[piece], type);
          break;
        }

        const def = type.getDefault(doc, false, { skipCast: true });
        if (typeof def !== 'undefined') {
          doc_[piece] = def;
          applyDefaultsToValue(def, type);
        }
      } else {
        if (doc_[piece] == null) {
          doc_[piece] = {};
        }
        doc_ = doc_[piece];
      }
    }
  }
}

/**
 * Apply defaults to the subdocuments in a value: a subdocument, a document
 * array, or a map of these.
 *
 * @param {any} val
 * @param {SchemaType} type the schema type of `val`
 * @api private
 */

function applyDefaultsToValue(val, type) {
  if (val == null) {
    return;
  }
  if (type.$isSingleNested) {
    applyDefaultsToPOJO(val, type.schema);
  } else if (type.$isMongooseDocumentArray) {
    if (Array.isArray(val)) {
      val.forEach(el => applyDefaultsToPOJO(el, type.schema));
    }
  } else if (type.$isSchemaMap && typeof val === 'object') {
    const valueType = type.getEmbeddedSchemaType();
    if (valueType == null) {
      return;
    }
    const values = val instanceof Map ? val.values() : Object.values(val);
    for (const value of values) {
      applyDefaultsToValue(value, valueType);
    }
  }
}
