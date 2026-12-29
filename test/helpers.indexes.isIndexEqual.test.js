'use strict';

const assert = require('assert');
const isIndexEqual = require('../lib/helpers/indexes/isIndexEqual');

describe('isIndexEqual', function() {
  function textIndex(languageOverride) {
    return {
      key: { _fts: 'text', _ftsx: 1 },
      weights: { title: 1 },
      textIndexVersion: 3,
      default_language: 'english',
      language_override: languageOverride
    };
  }

  it('detects changes to the language override field of a text index', function() {
    const keys = { title: 'text' };
    assert.strictEqual(isIndexEqual(keys, { language_override: 'lang' }, textIndex('language')), false);
    assert.strictEqual(isIndexEqual(keys, {}, textIndex('lang')), false);
    assert.strictEqual(isIndexEqual(keys, { language_override: 'locale' }, textIndex('lang')), false);
  });

  it('matches implicit and explicit language override defaults and identical custom fields', function() {
    const keys = { title: 'text' };
    assert.strictEqual(isIndexEqual(keys, {}, textIndex('language')), true);
    assert.strictEqual(isIndexEqual(keys, { language_override: 'lang' }, textIndex('lang')), true);
  });
});
