'use strict';

module.exports = function applyDefaultsToPOJO(doc, schema) {
  const paths = Object.keys(schema.paths);
  const plen = paths.length;

  for (let i = 0; i < plen; ++i) {
    let curPath = '';
    const p = paths[i];

    const type = schema.paths[p];
    const path = type.splitPath();
    // `$*` is the schema path for map values, not a real key. Map values are
    // handled when the map path itself is processed.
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
          if (type.$isSingleNested) {
            applyDefaultsToPOJO(doc_[piece], type.schema);
          } else if (type.$isMongooseDocumentArray && Array.isArray(doc_[piece])) {
            doc_[piece].forEach(el => applyDefaultsToPOJO(el, type.schema));
          } else if (type.$isSchemaMap) {
            applyDefaultsToMapValues(doc_[piece], type);
          }

          break;
        }

        const def = type.getDefault(doc, false, { skipCast: true });
        if (typeof def !== 'undefined') {
          doc_[piece] = def;

          if (type.$isSingleNested) {
            applyDefaultsToPOJO(def, type.schema);
          } else if (type.$isMongooseDocumentArray && Array.isArray(def)) {
            def.forEach(el => applyDefaultsToPOJO(el, type.schema));
          } else if (type.$isSchemaMap) {
            applyDefaultsToMapValues(def, type);
          }
        }
      } else {
        if (doc_[piece] === undefined) {
          doc_[piece] = {};
        }
        doc_ = doc_[piece];
      }
    }
  }
};

const applyDefaultsToPOJO = module.exports;

/**
 * Applies defaults to the subdocuments stored as values of a map.
 *
 * @param {object|Map} map
 * @param {SchemaMap} type
 * @api private
 */

function applyDefaultsToMapValues(map, type) {
  const valueType = type.$__schemaType;
  if (map == null || typeof map !== 'object' || valueType == null) {
    return;
  }
  const values = map instanceof Map ? map.values() : Object.values(map);
  for (const value of values) {
    if (value == null || typeof value !== 'object') {
      continue;
    }
    if (valueType.$isSingleNested) {
      applyDefaultsToPOJO(value, valueType.schema);
    } else if (valueType.$isMongooseDocumentArray && Array.isArray(value)) {
      value.forEach(el => applyDefaultsToPOJO(el, valueType.schema));
    } else if (valueType.$isSchemaMap) {
      applyDefaultsToMapValues(value, valueType);
    }
  }
}
