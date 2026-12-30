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
    const len = path.length;
    if (path.includes('$*')) {
      continue;
    }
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

function applyDefaultsToValue(value, type) {
  if (type.$isSingleNested) {
    applyDefaultsToPOJO(value, type.schema);
  } else if (type.$isMongooseDocumentArray && Array.isArray(value)) {
    value.forEach(el => applyDefaultsToPOJO(el, type.schema));
  } else if (type.$isSchemaMap && value != null && typeof value === 'object') {
    const values = value instanceof Map ? value.values() : Object.values(value);
    for (const el of values) {
      applyDefaultsToValue(el, type.$__schemaType);
    }
  }
}
