'use strict';

module.exports = function prepareDiscriminatorPipeline(pipeline, schema, prefix) {
  const discriminatorMapping = schema?.discriminatorMapping;
  prefix = prefix || '';

  if (discriminatorMapping && !discriminatorMapping.isRoot) {
    const originalPipeline = pipeline;
    const filterKey = (prefix.length > 0 ? prefix + '.' : prefix) + discriminatorMapping.key;
    const discriminatorValue = discriminatorMapping.value;

    // If the first pipeline stage is a match and it doesn't specify a `__t`
    // key, add the discriminator key to it. This allows for potential
    // aggregation query optimizations not to be disturbed by this feature.
    // Replace stages rather than modifying them in place, because the stage
    // objects belong to the caller and may be reused with other models.
    if (originalPipeline[0] != null &&
        originalPipeline[0].$match &&
        (originalPipeline[0].$match[filterKey] === undefined || originalPipeline[0].$match[filterKey] === discriminatorValue)) {
      originalPipeline[0] = {
        ...originalPipeline[0],
        $match: { ...originalPipeline[0].$match, [filterKey]: discriminatorValue }
      };
      // `originalPipeline` is a ref, so there's no need for
      // aggregate._pipeline = originalPipeline
    } else if (originalPipeline[0]?.$geoNear) {
      const $geoNear = originalPipeline[0].$geoNear;
      originalPipeline[0] = {
        ...originalPipeline[0],
        $geoNear: { ...$geoNear, query: { ...$geoNear.query, [filterKey]: discriminatorValue } }
      };
    } else if (originalPipeline[0]?.$searchMeta ||
        originalPipeline[0]?.$collStats ||
        originalPipeline[0]?.$indexStats ||
        originalPipeline[0]?.$planCacheStats ||
        originalPipeline[0]?.$listSearchIndexes) {
      // These stages must be first in the pipeline and return metadata rather
      // than documents, so there is no discriminator key to filter by.
      return;
    } else if (originalPipeline[0]?.$search ||
        originalPipeline[0]?.$vectorSearch ||
        originalPipeline[0]?.$rankFusion ||
        originalPipeline[0]?.$scoreFusion) {
      // These stages must be first in the pipeline, so filter their results
      if (originalPipeline[1]?.$match != null) {
        const $match = originalPipeline[1].$match;
        originalPipeline[1] = {
          ...originalPipeline[1],
          $match: { ...$match, [filterKey]: $match[filterKey] || discriminatorValue }
        };
      } else {
        const match = {};
        match[filterKey] = discriminatorValue;
        originalPipeline.splice(1, 0, { $match: match });
      }
    } else {
      const match = {};
      match[filterKey] = discriminatorValue;
      originalPipeline.unshift({ $match: match });
    }
  }
};
