'use strict';

const cleanPositionalOperators = require('../schema/cleanPositionalOperators');
const get = require('../get');
const getDiscriminatorByValue = require('../discriminator/getDiscriminatorByValue');
const getDiscriminatorValueFromFilter = require('../discriminator/getDiscriminatorValueFromFilter');

/**
 * Like `schema.path()`, except with a document, because impossible to
 * determine path type without knowing the embedded discriminator key.
 * @param {Schema} schema
 * @param {object} [update]
 * @param {object} [filter]
 * @param {string} path
 * @param {object} [options]
 * @api private
 */

module.exports = function getEmbeddedDiscriminatorPath(schema, update, filter, path, options) {
  const parts = path.indexOf('.') === -1 ? [path] : path.split('.');
  let schematype = null;
  let type = 'adhocOrUndefined';

  filter = filter || {};
  update = update || {};
  const arrayFilters = Array.isArray(options?.arrayFilters) ?
    options.arrayFilters : [];
  let startIndex = 0;

  for (let i = 0; i < parts.length; ++i) {
    const originalSubpath = parts.slice(startIndex, i + 1).join('.');
    const subpath = cleanPositionalOperators(originalSubpath);
    schematype = schema.path(subpath);
    if (schematype == null) {
      continue;
    }

    type = schema.pathType(subpath);
    if ((schematype.$isSingleNested || schematype.$isMongooseDocumentArrayElement) &&
        schematype.schema.discriminators != null) {
      const key = get(schematype, 'schema.options.discriminatorKey');
      const discriminatorValuePath = subpath + '.' + key;
      const discriminatorFilterPath =
        discriminatorValuePath.replace(/\.\d+\./, '.');
      let discriminatorKey = null;

      if (discriminatorValuePath in filter) {
        discriminatorKey = getDiscriminatorValueFromFilter(filter[discriminatorValuePath]);
      }
      if (discriminatorFilterPath in filter) {
        discriminatorKey = getDiscriminatorValueFromFilter(filter[discriminatorFilterPath]);
      }

      const wrapperPath = subpath.replace(/\.\d+$/, '');
      if (schematype.$isMongooseDocumentArrayElement &&
          get(filter[wrapperPath], '$elemMatch.' + key) != null) {
        discriminatorKey = getDiscriminatorValueFromFilter(filter[wrapperPath].$elemMatch[key]);
      }

      const discriminatorKeyUpdatePath = originalSubpath + '.' + key;
      if (discriminatorKeyUpdatePath in update) {
        discriminatorKey = update[discriminatorKeyUpdatePath];
      }

      if (discriminatorValuePath in update) {
        discriminatorKey = update[discriminatorValuePath];
      }

      // Two array filters can select different discriminators on the same array.
      if (parts[i].startsWith('$[') && parts[i].endsWith(']')) {
        const arrayFilterKey = parts[i].slice(2, -1) + '.' + key;
        const arrayFilter = arrayFilters.find(filter => Object.hasOwn(filter, arrayFilterKey));
        if (arrayFilter != null) {
          discriminatorKey = getDiscriminatorValueFromFilter(arrayFilter[arrayFilterKey]);
        }
      }

      if (discriminatorKey == null) {
        continue;
      }

      const discriminator = getDiscriminatorByValue(schematype.Constructor.discriminators, discriminatorKey);
      const discriminatorSchema = discriminator?.schema;
      if (discriminatorSchema == null) {
        continue;
      }

      const rest = parts.slice(i + 1).join('.');
      schematype = discriminatorSchema._getSchema(rest);
      schema = discriminatorSchema;
      startIndex = i + 1;
      // Plain nested objects have a path type but no SchemaType of their own.
      type = discriminatorSchema._getPathType(rest);
      if (schematype != null || type.pathType === 'nested') {
        break;
      }
    }
  }

  return { type: type, schematype: schematype };
};
