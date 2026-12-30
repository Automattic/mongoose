'use strict';

const hasDollarKeys = require('../query/hasDollarKeys');

function getRelatedSchemaIndexes(model, schemaIndexes) {
  const relatedIndexes = getRelatedIndexes({
    baseModelName: model.baseModelName,
    discriminatorMapping: model.schema.discriminatorMapping,
    indexes: schemaIndexes,
    indexesType: 'schema'
  });
  if (!model.baseModelName || !model.schema._baseSchema) {
    return relatedIndexes;
  }

  // `schema.indexes()` does not add the discriminator's partial filter to path-level indexes, so
  // compare with the base schema. Falsy discriminator values and `sparse: false` never get a filter.
  const baseIndexNames = new Set(model.schema._baseSchema.indexes().map(getIndexName));
  return schemaIndexes.filter(index => relatedIndexes.includes(index) || (
    model.schema.discriminatorMapping.value &&
    index[1].sparse !== false &&
    !baseIndexNames.has(getIndexName(index))
  ));
}

function getIndexName([fields, options]) {
  return options.name ?? Object.entries(fields).flat().join('_');
}

function getRelatedDBIndexes(model, dbIndexes) {
  return getRelatedIndexes({
    baseModelName: model.baseModelName,
    discriminatorMapping: model.schema.discriminatorMapping,
    indexes: dbIndexes,
    indexesType: 'db'
  });
}

module.exports = {
  getRelatedSchemaIndexes,
  getRelatedDBIndexes
};

function getRelatedIndexes({
  baseModelName,
  discriminatorMapping,
  indexes,
  indexesType
}) {
  const discriminatorKey = discriminatorMapping?.key;
  const discriminatorValue = discriminatorMapping?.value;

  if (!discriminatorKey) {
    return indexes;
  }

  const isChildDiscriminatorModel = Boolean(baseModelName);
  if (isChildDiscriminatorModel) {
    return indexes.filter(index => {
      const partialFilterExpression = getPartialFilterExpression(index, indexesType);
      return partialFilterExpression && partialFilterExpression[discriminatorKey] === discriminatorValue;
    });
  }

  return indexes.filter(index => {
    const partialFilterExpression = getPartialFilterExpression(index, indexesType);
    return !partialFilterExpression
      || !partialFilterExpression[discriminatorKey]
      || (hasDollarKeys(partialFilterExpression[discriminatorKey]) && !('$eq' in partialFilterExpression[discriminatorKey]));
  });
}

function getPartialFilterExpression(index, indexesType) {
  if (indexesType === 'schema') {
    const options = index[1];
    return options?.partialFilterExpression;
  }
  return index.partialFilterExpression;
}
