'use strict';

const get = require('../get');
const utils = require('../../utils');

const simpleCollation = Object.freeze({ locale: 'simple' });

/**
 * Given a Mongoose index definition (key + options objects) and a MongoDB server
 * index definition, determine if the two indexes are equal.
 *
 * @param {object} schemaIndexKeysObject the Mongoose index spec
 * @param {object} options the Mongoose index definition's options
 * @param {object} dbIndex the index in MongoDB as returned by `listIndexes()`
 * @api private
 */

module.exports = function isIndexEqual(schemaIndexKeysObject, options, dbIndex) {
  // Special case: text indexes have a special format in the db. For example,
  // `{ name: 'text' }` becomes:
  // {
  //   v: 2,
  //   key: { _fts: 'text', _ftsx: 1 },
  //   name: 'name_text',
  //   ns: 'test.tests',
  //   weights: { name: 1 },
  //   default_language: 'english',
  //   language_override: 'language',
  //   textIndexVersion: 3
  // }
  if (dbIndex.textIndexVersion != null) {
    delete dbIndex.key._fts;
    delete dbIndex.key._ftsx;
    const weights = { ...dbIndex.weights, ...dbIndex.key };
    if (Object.keys(weights).length !== Object.keys(schemaIndexKeysObject).length) {
      return false;
    }
    for (const prop of Object.keys(weights)) {
      if (!(prop in schemaIndexKeysObject)) {
        return false;
      }
      const weight = weights[prop];
      if (weight !== get(options, 'weights.' + prop) && !(weight === 1 && get(options, 'weights.' + prop) == null)) {
        return false;
      }
    }

    // MongoDB uses "language" when the schema omits `languageOverride`. The MongoDB driver renames
    // `languageOverride` to `language_override` when creating the index
    const languageOverride = options['language_override'] ?? options['languageOverride'] ?? 'language';
    if (languageOverride !== (dbIndex['language_override'] ?? 'language')) {
      return false;
    }

    // The MongoDB driver renames `defaultLanguage` to `default_language` when creating the index
    const defaultLanguage = options['default_language'] ?? options['defaultLanguage'];
    if (defaultLanguage !== dbIndex['default_language']) {
      return dbIndex['default_language'] === 'english' && defaultLanguage == null;
    }

    return true;
  }

  const optionKeys = [
    'unique',
    'partialFilterExpression',
    'sparse',
    'expireAfterSeconds',
    'collation'
  ];
  for (const key of optionKeys) {
    if (!(key in options) && !(key in dbIndex)) {
      continue;
    }
    if (key === 'collation') {
      // No collation is equivalent to { locale: 'simple' }. MongoDB server 9
      // reports { locale: 'simple' } for indexes created with no collation,
      // older versions omit it.
      const schemaCollation = options.collation ?? simpleCollation;
      const dbCollation = dbIndex.collation ?? simpleCollation;
      for (const opt of Object.keys(schemaCollation)) {
        if (schemaCollation[opt] !== dbCollation[opt]) {
          return false;
        }
      }
    } else if (!utils.deepEqual(options[key], dbIndex[key])) {
      return false;
    }
  }

  const schemaIndexKeys = Object.keys(schemaIndexKeysObject);
  const dbIndexKeys = Object.keys(dbIndex.key);
  if (schemaIndexKeys.length !== dbIndexKeys.length) {
    return false;
  }
  for (let i = 0; i < schemaIndexKeys.length; ++i) {
    if (schemaIndexKeys[i] !== dbIndexKeys[i]) {
      return false;
    }
    if (!utils.deepEqual(schemaIndexKeysObject[schemaIndexKeys[i]], dbIndex.key[dbIndexKeys[i]])) {
      return false;
    }
  }

  return true;
};
