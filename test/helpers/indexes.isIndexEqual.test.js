'use strict';

const assert = require('assert');

require('../common'); // required for side-effect setup (so that the default driver is set-up)
const isIndexEqual = require('../../lib/helpers/indexes/isIndexEqual');

describe('isIndexEqual', function() {
  it('ignores default collation options when comparing collations (gh-8994)', function() {
    const key = { username: 1 };
    const options = {
      unique: true,
      collation: {
        locale: 'en',
        strength: 2
      }
    };
    const dbIndex = {
      unique: true,
      key: { username: 1 },
      name: 'username_1',
      collation: {
        locale: 'en',
        caseLevel: false,
        caseFirst: 'off',
        strength: 2,
        numericOrdering: false,
        version: '57.1'
      }
    };

    assert.ok(isIndexEqual(key, options, dbIndex));

    dbIndex.collation.locale = 'de';
    assert.ok(!isIndexEqual(key, options, dbIndex));
  });

  it('works when MongoDB index has collation but Mongoose index doesn\'t (gh-9224)', function() {
    const key = { username: 1 };
    const options = {};
    const dbIndex = {
      unique: true,
      key: { username: 1 },
      name: 'username_1',
      collation: {
        locale: 'en',
        caseLevel: false,
        caseFirst: 'off',
        strength: 2,
        numericOrdering: false,
        version: '57.1'
      }
    };

    assert.ok(!isIndexEqual(key, options, dbIndex));
  });

  it('treats simple collation as equivalent to an omitted collation', function() {
    const withSimple = {
      key: { username: 1 },
      name: 'username_1',
      collation: { locale: 'simple' }
    };
    const withoutCollation = {
      key: { username: 1 },
      name: 'username_1'
    };
    const simpleOptions = { collation: { locale: 'simple' } };

    assert.ok(isIndexEqual({ username: 1 }, {}, withSimple));
    assert.ok(!isIndexEqual({ email: 1 }, {}, withSimple));
    assert.ok(isIndexEqual({ username: 1 }, simpleOptions, withoutCollation));
    assert.ok(isIndexEqual({ username: 1 }, simpleOptions, withSimple));
    assert.ok(!isIndexEqual({ username: 1 }, { collation: { locale: 'en' } }, withoutCollation));
    assert.ok(!isIndexEqual({ username: 1 }, simpleOptions, {
      ...withoutCollation,
      collation: { locale: 'en', strength: 2 }
    }));
  });

  it('handles text indexes (gh-9225)', function() {
    const key = { name: 'text' };
    const options = {};
    const dbIndex = {
      v: 2,
      key: { _fts: 'text', _ftsx: 1 },
      name: 'name_text',
      ns: 'test.tests',
      weights: { name: 1 },
      default_language: 'english',
      language_override: 'language',
      textIndexVersion: 3
    };

    assert.ok(isIndexEqual(key, options, dbIndex));

    key.otherProp = 'text';
    assert.ok(!isIndexEqual(key, options, dbIndex));

    delete key.otherProp;
    options.weights = { name: 2 };
    assert.ok(!isIndexEqual(key, options, dbIndex));

    options.weights.name = 1;
    assert.ok(isIndexEqual(key, options, dbIndex));
  });

  it('handles both spellings of default language on text indexes', function() {
    const key = { name: 'text' };
    const dbIndex = {
      v: 2,
      key: { _fts: 'text', _ftsx: 1 },
      name: 'name_text',
      weights: { name: 1 },
      default_language: 'french',
      language_override: 'language',
      textIndexVersion: 3
    };

    assert.ok(isIndexEqual(key, { default_language: 'french' }, dbIndex));
    assert.ok(isIndexEqual(key, { defaultLanguage: 'french' }, dbIndex));

    assert.ok(!isIndexEqual(key, { default_language: 'spanish' }, dbIndex));
    assert.ok(!isIndexEqual(key, { defaultLanguage: 'spanish' }, dbIndex));
    assert.ok(!isIndexEqual(key, {}, dbIndex));
  });

  it('handles both spellings of language override on text indexes', function() {
    const key = { name: 'text' };
    const dbIndex = {
      v: 2,
      key: { _fts: 'text', _ftsx: 1 },
      name: 'name_text',
      weights: { name: 1 },
      default_language: 'english',
      language_override: 'lang',
      textIndexVersion: 3
    };

    assert.ok(isIndexEqual(key, { languageOverride: 'lang' }, dbIndex));
    assert.ok(isIndexEqual(key, { language_override: 'lang' }, dbIndex));

    assert.ok(!isIndexEqual(key, { languageOverride: 'locale' }, dbIndex));
    assert.ok(!isIndexEqual(key, { language_override: 'locale' }, dbIndex));
    assert.ok(!isIndexEqual(key, {}, dbIndex));

    // MongoDB defaults to 'language'
    dbIndex.language_override = 'language';
    assert.ok(isIndexEqual(key, {}, dbIndex));
    assert.ok(isIndexEqual(key, { languageOverride: 'language' }, dbIndex));
    assert.ok(!isIndexEqual(key, { languageOverride: 'lang' }, dbIndex));
  });
});
