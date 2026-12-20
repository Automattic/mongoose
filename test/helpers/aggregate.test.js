'use strict';

const assert = require('assert');
const prepareDiscriminatorPipeline = require('../../lib/helpers/aggregate/prepareDiscriminatorPipeline');
const stringifyFunctionOperators = require('../../lib/helpers/aggregate/stringifyFunctionOperators');

describe('stringifyFunctionOperators', function() {
  it('converts accumulator args to strings (gh-9364)', function() {
    const pipeline = [{
      $group: {
        _id: '$author',
        avgCopies: {
          $accumulator: {
            init: function() {
              return { count: 0, sum: 0 };
            },
            accumulate: function(state, numCopies) {
              return {
                count: state.count + 1,
                sum: state.sum + numCopies
              };
            },
            accumulateArgs: ['$copies'],
            merge: function(state1, state2) {
              return {
                count: state1.count + state2.count,
                sum: state1.sum + state2.sum
              };
            },
            finalize: function(state) {
              return (state.sum / state.count);
            },
            lang: 'js'
          }
        }
      }
    }];

    stringifyFunctionOperators(pipeline);

    assert.equal(typeof pipeline[0].$group.avgCopies.$accumulator.init, 'string');
    assert.equal(typeof pipeline[0].$group.avgCopies.$accumulator.accumulate, 'string');
    assert.equal(typeof pipeline[0].$group.avgCopies.$accumulator.merge, 'string');
    assert.equal(typeof pipeline[0].$group.avgCopies.$accumulator.finalize, 'string');
  });

  it('converts function args to strings (gh-9897)', function() {
    const pipeline = [{
      $addFields: {
        newField: {
          $function: {
            body: function() {
              return true;
            },
            args: ['$oldField'],
            lang: 'js'
          }
        }
      }
    }];

    stringifyFunctionOperators(pipeline);

    assert.equal(typeof pipeline[0].$addFields.newField.$function.body, 'string');
  });
});

describe('prepareDiscriminatorPipeline', function() {
  it('handles case where initial $match includes the discriminator key (gh-12478)', function() {
    const pipeline = [
      {
        $match: {
          partition: 'Child',
          $text: {
            $search: 'test'
          }
        }
      }
    ];
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: 'partition', value: 'Child' } };

    prepareDiscriminatorPipeline(pipeline, fakeSchema);

    assert.deepStrictEqual(pipeline, [
      {
        $match: {
          partition: 'Child',
          $text: {
            $search: 'test'
          }
        }
      }
    ]);
  });

  it('does not modify the original stage objects', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };

    const match = { $match: { name: 'test' } };
    const matchPipeline = [match];
    prepareDiscriminatorPipeline(matchPipeline, fakeSchema);
    assert.deepStrictEqual(matchPipeline, [{ $match: { name: 'test', __t: 'Child' } }]);
    assert.deepStrictEqual(match, { $match: { name: 'test' } });

    const geoNear = { $geoNear: { distanceField: 'd', query: { name: 'test' } } };
    const geoNearPipeline = [geoNear];
    prepareDiscriminatorPipeline(geoNearPipeline, fakeSchema);
    assert.deepStrictEqual(geoNearPipeline, [{ $geoNear: { distanceField: 'd', query: { name: 'test', __t: 'Child' } } }]);
    assert.deepStrictEqual(geoNear, { $geoNear: { distanceField: 'd', query: { name: 'test' } } });

    const search = { $search: { text: { query: 'test', path: 'name' } } };
    const searchPipeline = [search, match];
    prepareDiscriminatorPipeline(searchPipeline, fakeSchema);
    assert.deepStrictEqual(searchPipeline, [search, { $match: { name: 'test', __t: 'Child' } }]);
    assert.deepStrictEqual(match, { $match: { name: 'test' } });
  });

  it('adds discriminator filter after stages that must be first and return documents', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };

    const vectorSearch = { $vectorSearch: { index: 'test', path: 'embedding', queryVector: [1], numCandidates: 10, limit: 5 } };
    const vectorSearchPipeline = [vectorSearch, { $project: { name: 1 } }];
    prepareDiscriminatorPipeline(vectorSearchPipeline, fakeSchema);
    assert.deepStrictEqual(vectorSearchPipeline, [vectorSearch, { $match: { __t: 'Child' } }, { $project: { name: 1 } }]);

    const vectorSearchMatchPipeline = [vectorSearch, { $match: { name: 'test' } }];
    prepareDiscriminatorPipeline(vectorSearchMatchPipeline, fakeSchema);
    assert.deepStrictEqual(vectorSearchMatchPipeline, [vectorSearch, { $match: { name: 'test', __t: 'Child' } }]);
  });

  it('preserves conflicting discriminator filters after $search and $vectorSearch', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };
    const search = { $search: { text: { query: 'test', path: 'name' } } };
    const searchPipeline = [search, { $match: { __t: 'Other' } }];
    prepareDiscriminatorPipeline(searchPipeline, fakeSchema);
    assert.deepStrictEqual(searchPipeline, [search, { $match: { __t: 'Child' } }, { $match: { __t: 'Other' } }]);

    const vectorSearch = { $vectorSearch: { index: 'test', path: 'embedding', queryVector: [1], numCandidates: 10, limit: 5 } };
    const vectorSearchPipeline = [vectorSearch, { $match: { __t: null } }];
    prepareDiscriminatorPipeline(vectorSearchPipeline, fakeSchema);
    assert.deepStrictEqual(vectorSearchPipeline, [vectorSearch, { $match: { __t: 'Child' } }, { $match: { __t: null } }]);
  });

  it('adds the discriminator filter to each fusion input without modifying the original pipelines', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };
    const match = { $match: { __t: 'Child' } };
    const byName = [{ $sort: { name: 1 } }, { $limit: 1 }];
    const search = { $search: { text: { query: 'test', path: 'name' } } };

    const rankFusion = { $rankFusion: { input: { pipelines: { byName, byText: [search] } } } };
    const rankFusionPipeline = [rankFusion];
    prepareDiscriminatorPipeline(rankFusionPipeline, fakeSchema);
    assert.deepStrictEqual(rankFusionPipeline, [{ $rankFusion: { input: { pipelines: { byName: [match, ...byName], byText: [search, match] } } } }, match]);
    assert.deepStrictEqual(rankFusion.$rankFusion.input.pipelines, { byName: [{ $sort: { name: 1 } }, { $limit: 1 }], byText: [search] });

    const score = { $score: { score: '$age' } };
    const scoreFusion = { $scoreFusion: { input: { pipelines: { byAge: [score] }, normalization: 'none' } } };
    const scoreFusionPipeline = [scoreFusion];
    prepareDiscriminatorPipeline(scoreFusionPipeline, fakeSchema);
    assert.deepStrictEqual(scoreFusionPipeline, [{ $scoreFusion: { input: { pipelines: { byAge: [match, score] }, normalization: 'none' } } }, match]);
  });

  it('filters fusion pipelines passed as a Map', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };
    const byName = [{ $sort: { name: 1 } }, { $limit: 1 }];
    const pipelines = new Map([['byName', byName]]);
    const pipeline = [{ $rankFusion: { input: { pipelines } } }];

    prepareDiscriminatorPipeline(pipeline, fakeSchema);

    assert.deepStrictEqual(pipeline[0].$rankFusion.input.pipelines, { byName: [{ $match: { __t: 'Child' } }, ...byName] });
    assert.deepStrictEqual(pipelines.get('byName'), [{ $sort: { name: 1 } }, { $limit: 1 }]);
  });

  it('filters fusion results when the driver serializes the input pipelines', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };

    for (const key of ['stage', 'fusion', 'input', 'pipelines', 'byName']) {
      const byName = [{ $sort: { name: 1 } }];
      const pipelines = { byName };
      const input = { pipelines };
      const fusion = { input };
      const stage = { $rankFusion: fusion };
      const target = { stage, fusion, input, pipelines, byName }[key];
      Object.defineProperty(target, 'toBSON', { value: () => assert.fail('Only the driver should call toBSON()') });

      const pipeline = [stage, { $match: { __t: 'Other' } }];
      prepareDiscriminatorPipeline(pipeline, fakeSchema);
      assert.strictEqual(pipeline[0], stage, key);
      assert.deepStrictEqual(pipeline.slice(1), [{ $match: { __t: 'Child' } }, { $match: { __t: 'Other' } }]);
    }
  });

  it('leaves invalid fusion inputs for MongoDB to validate', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };
    const stages = [
      { $rankFusion: {} },
      { $scoreFusion: { input: {} } },
      { $rankFusion: { input: { pipelines: [[{ $sort: { name: 1 } }]] } } },
      { $rankFusion: { input: { pipelines: { byName: {} } } } },
      { $rankFusion: { input: { pipelines: { byName: [{ $sort: { name: 1 } }], byAge: [] } } } },
      { $rankFusion: { input: { pipelines: new Date(0) } } }
    ];

    for (const stage of stages) {
      const pipeline = [stage];
      prepareDiscriminatorPipeline(pipeline, fakeSchema);
      assert.deepStrictEqual(pipeline, [stage, { $match: { __t: 'Child' } }]);
    }
  });

  it('does not add discriminator filter to stages that return metadata', function() {
    const fakeSchema = { discriminatorMapping: { isRoot: false, key: '__t', value: 'Child' } };

    const searchMetaPipeline = [{ $searchMeta: { exists: { path: 'name' } } }];
    prepareDiscriminatorPipeline(searchMetaPipeline, fakeSchema);
    assert.deepStrictEqual(searchMetaPipeline, [{ $searchMeta: { exists: { path: 'name' } } }]);

    const collStatsPipeline = [{ $collStats: { count: {} } }];
    prepareDiscriminatorPipeline(collStatsPipeline, fakeSchema);
    assert.deepStrictEqual(collStatsPipeline, [{ $collStats: { count: {} } }]);

    const indexStatsPipeline = [{ $indexStats: {} }];
    prepareDiscriminatorPipeline(indexStatsPipeline, fakeSchema);
    assert.deepStrictEqual(indexStatsPipeline, [{ $indexStats: {} }]);

    const planCacheStatsPipeline = [{ $planCacheStats: {} }];
    prepareDiscriminatorPipeline(planCacheStatsPipeline, fakeSchema);
    assert.deepStrictEqual(planCacheStatsPipeline, [{ $planCacheStats: {} }]);

    const listSearchIndexesPipeline = [{ $listSearchIndexes: {} }];
    prepareDiscriminatorPipeline(listSearchIndexesPipeline, fakeSchema);
    assert.deepStrictEqual(listSearchIndexesPipeline, [{ $listSearchIndexes: {} }]);

    const listCatalogPipeline = [{ $listCatalog: {} }];
    prepareDiscriminatorPipeline(listCatalogPipeline, fakeSchema);
    assert.deepStrictEqual(listCatalogPipeline, [{ $listCatalog: {} }]);
  });
});
