'use strict';

module.exports = function prepareDiscriminatorPipeline(pipeline, schema, prefix) {
  const discriminatorMapping = schema?.discriminatorMapping;
  prefix = prefix || '';

  if (discriminatorMapping && !discriminatorMapping.isRoot) {
    const originalPipeline = pipeline;
    const filterKey = (prefix.length > 0 ? prefix + '.' : prefix) + discriminatorMapping.key;
    const discriminatorValue = discriminatorMapping.value;

    // Search and fusion stages must come first. Keep the result filter even
    // when the driver serializes the fusion inputs using a custom toBSON().
    const fusion = originalPipeline[0]?.$rankFusion || originalPipeline[0]?.$scoreFusion;
    const matchIndex = originalPipeline[0]?.$search || originalPipeline[0]?.$vectorSearch || fusion ? 1 : 0;
    const $match = originalPipeline[matchIndex]?.$match;

    // Merge the discriminator filter unless the caller specified a different value.
    // Replace stages rather than modifying them in place, because the stage
    // objects belong to the caller and may be reused with other models.
    if ($match && ($match[filterKey] === undefined || $match[filterKey] === discriminatorValue)) {
      originalPipeline[matchIndex] = {
        ...originalPipeline[matchIndex],
        $match: { ...$match, [filterKey]: discriminatorValue }
      };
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
        originalPipeline[0]?.$listCatalog ||
        originalPipeline[0]?.$listSearchIndexes) {
      // These stages must be first in the pipeline and return metadata rather
      // than documents, so there is no discriminator key to filter by.
      return;
    } else {
      originalPipeline.splice(matchIndex, 0, { $match: { [filterKey]: discriminatorValue } });
    }

    if (fusion) {
      // Filter each input before it ranks or limits documents across discriminators.
      const key = originalPipeline[0].$rankFusion ? '$rankFusion' : '$scoreFusion';
      const inputs = fusion.input?.pipelines;
      // Copying these objects can drop custom toBSON() methods.
      if (typeof originalPipeline[0].toBSON === 'function' ||
          typeof fusion.toBSON === 'function' ||
          typeof fusion.input?.toBSON === 'function' ||
          typeof inputs?.toBSON === 'function') {
        return;
      }
      const pipelines = inputs instanceof Map ? Object.fromEntries(inputs) : { ...inputs };
      const names = Object.keys(pipelines);
      // Leave malformed inputs for MongoDB to validate.
      if (Array.isArray(inputs) || names.length === 0) {
        return;
      }
      for (const name of names) {
        if (!Array.isArray(pipelines[name]) || pipelines[name].length === 0 || typeof pipelines[name].toBSON === 'function') {
          return;
        }
        pipelines[name] = pipelines[name].slice();
        prepareDiscriminatorPipeline(pipelines[name], schema, prefix);
      }
      originalPipeline[0] = {
        ...originalPipeline[0],
        [key]: { ...fusion, input: { ...fusion.input, pipelines } }
      };
    }
  }
};
