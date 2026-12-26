'use strict';

/**
 * Returns true if the given SchemaType is required in every document, so not if `required` is a
 * function that decides it for each document. Reads `isRequired` rather than `options.required`
 * because `required` also accepts `[function, message]` and an object, and can be set with `required()`.
 *
 * @param {SchemaType} schemaType
 * @returns {boolean}
 * @api private
 */

module.exports = function isAlwaysRequired(schemaType) {
  return schemaType.isRequired === true && typeof schemaType.originalRequiredValue !== 'function';
};
