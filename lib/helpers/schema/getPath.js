'use strict';

const getDiscriminatorByKey = require('../discriminator/getDiscriminatorByKey');
const getSchemaDiscriminatorByValue = require('../discriminator/getSchemaDiscriminatorByValue');

const numberRE = /^\d+$/;

/**
 * Behaves like `Schema#path()`, except for it also digs into arrays without
 * needing to put `.0.`, so `getPath(schema, 'docArr.elProp')` works.
 * @api private
 */

module.exports = function getPath(schema, path, discriminatorValueMap) {
  let schematype = schema.path(path);
  if (schematype != null) {
    return schematype;
  }
  const pieces = path.split('.');
  let cur = '';
  let isArray = false;

  for (const piece of pieces) {
    if (isArray && numberRE.test(piece)) {
      continue;
    }
    cur = cur.length === 0 ? piece : cur + '.' + piece;

    schematype = schema.path(cur);
    if (schematype?.schema) {
      schema = schematype.schema;
      if (!isArray && schematype.$isMongooseDocumentArray) {
        isArray = true;
      }
      if (discriminatorValueMap && discriminatorValueMap[cur]) {
        schema = getDiscriminatorByKey(schema.discriminators, discriminatorValueMap[cur]) ??
          getSchemaDiscriminatorByValue(schema, discriminatorValueMap[cur]) ??
          schema;
      }
      cur = '';
    } else if (schematype?.instance === 'Mixed') {
      // If we found a mixed path, no point in digging further, the end result is always Mixed
      break;
    }
  }

  return schematype;
};
