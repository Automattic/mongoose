/**
 * Test dependencies.
 */

'use strict';

const start = require('./common');

const assert = require('assert');

const mongoose = start.mongoose;

describe('model translate aliases', function() {
  it('should translate correctly', function() {
    const Syntax = new mongoose.Schema({
      s: { type: String, alias: 'syntax' }
    });

    const Character = mongoose.model('Character', new mongoose.Schema({
      d: { type: Syntax, alias: 'dot' },
      noAlias: { type: Syntax },
      name: { type: String, alias: '名' },
      bio: {
        age: { type: Number, alias: '年齢' }
      }
    }));

    assert.deepEqual(
      // Translate aliases
      Character.translateAliases({
        _id: '1',
        名: 'Stark',
        'noAlias.syntax': 'NoAliasSyntax',
        年齢: 30,
        'dot.syntax': 'DotSyntax',
        $and: [{ $or: [{ 名: 'Stark' }, { 年齢: 30 }] }, { 'dot.syntax': 'DotSyntax' }]
      }),
      // How translated aliases suppose to look like
      {
        name: 'Stark',
        _id: '1',
        'bio.age': 30,
        'noAlias.s': 'NoAliasSyntax',
        'd.s': 'DotSyntax',
        $and: [{ $or: [{ name: 'Stark' }, { 'bio.age': 30 }] }, { 'd.s': 'DotSyntax' }]
      }
    );

    assert.deepEqual(
      // Translate aliases
      Character.translateAliases(new Map([
        ['_id', '1'],
        ['名', 'Stark'],
        ['年齢', 30],
        ['dot.syntax', 'DotSyntax'],
        ['noAlias.syntax', 'NoAliasSyntax']
      ])),
      // How translated aliases suppose to look like
      new Map([
        ['name', 'Stark'],
        ['_id', '1'],
        ['bio.age', 30],
        ['d.s', 'DotSyntax'],
        ['noAlias.s', 'NoAliasSyntax']
      ])
    );
  });

  describe('document arrays', function() {
    const tagSchema = new mongoose.Schema({ l: { type: String, alias: 'label' } });
    const itemSchema = new mongoose.Schema({
      n: { type: String, alias: 'name' },
      q: { type: Number, alias: 'qty' },
      tags: [tagSchema]
    });
    const Order = mongoose.model('TranslateAliasesOrder', new mongoose.Schema({
      items: [itemSchema],
      i: { type: [itemSchema], alias: 'lines' },
      c: { type: String, alias: 'customer' },
      codes: [String]
    }));

    it('translates aliases after an array index or a positional operator', function() {
      assert.deepStrictEqual(
        Order.translateAliases({
          'items.0.name': 'a',
          'items.0.tags.1.label': 'b',
          'lines.2.qty': 1,
          $set: { 'items.$.name': 'c', 'items.$[].qty': 2, 'items.$[el].tags.$[tag].label': 'd' }
        }),
        {
          'items.0.n': 'a',
          'items.0.tags.1.l': 'b',
          'i.2.q': 1,
          $set: { 'items.$.n': 'c', 'items.$[].q': 2, 'items.$[el].tags.$[tag].l': 'd' }
        }
      );

      // Not a document array, so nothing to translate after the index
      assert.deepStrictEqual(
        Order.translateAliases({ 'codes.0.name': 'a', 'customer.0.name': 'b' }),
        { 'codes.0.name': 'a', 'c.0.name': 'b' }
      );
    });

    it('translates aliases in `$elemMatch`', function() {
      assert.deepStrictEqual(
        Order.translateAliases({
          customer: 'a',
          items: {
            $elemMatch: {
              name: 'b',
              qty: { $gt: 1 },
              $or: [{ name: 'c' }, { 'tags.label': 'd' }],
              tags: { $elemMatch: { label: 'e' } }
            }
          },
          lines: { $elemMatch: { name: 'f' } },
          codes: { $elemMatch: { $in: ['g'] } }
        }),
        {
          c: 'a',
          items: {
            $elemMatch: {
              n: 'b',
              q: { $gt: 1 },
              $or: [{ n: 'c' }, { 'tags.l': 'd' }],
              tags: { $elemMatch: { l: 'e' } }
            }
          },
          i: { $elemMatch: { n: 'f' } },
          codes: { $elemMatch: { $in: ['g'] } }
        }
      );
    });
  });
});
