'use strict';

const CastError = require('../../error/cast');
const MongooseError = require('../../error/mongooseError');
const SchemaString = require('../../schema/string');
const StrictModeError = require('../../error/strict');
const ValidationError = require('../../error/validation');
const castNumber = require('../../cast/number');
const cast = require('../../cast');
const getDiscriminatorByKey = require('../discriminator/getDiscriminatorByKey');
const getDiscriminatorByValue = require('../discriminator/getDiscriminatorByValue');
const getDiscriminatorValueFromFilter = require('../discriminator/getDiscriminatorValueFromFilter');
const getEmbeddedDiscriminatorPath = require('./getEmbeddedDiscriminatorPath');
const getOwnProperty = require('../getOwnProperty');
const getSchemaDiscriminatorByValue = require('../discriminator/getSchemaDiscriminatorByValue');
const handleImmutable = require('./handleImmutable');
const isMongooseDocument = require('../isMongooseDocument');
const isOperator = require('./isOperator');
const moveImmutableProperties = require('../update/moveImmutableProperties');
const schemaMixedSymbol = require('../../schema/symbols').schemaMixedSymbol;
const setDottedPath = require('../path/setDottedPath');
const trackObjectPath = require('../trackObjectPath');
const utils = require('../../utils');
const { internalToObjectOptions } = require('../../options');

const mongodbUpdateOperators = new Set([
  '$currentDate',
  '$inc',
  '$min',
  '$max',
  '$mul',
  '$rename',
  '$set',
  '$setOnInsert',
  '$unset',
  '$addToSet',
  '$pop',
  '$pull',
  '$push',
  '$pullAll',
  '$bit'
]);

/**
 * Casts an update op based on the given schema
 *
 * @param {Schema} schema
 * @param {object} obj
 * @param {object} [options]
 * @param {boolean|'throw'} [options.strict] defaults to true
 * @param {Query} context passed to setters
 * @return {boolean} true iff the update is non-empty
 * @api private
 */
module.exports = function castUpdate(schema, obj, options, context, filter) {
  if (obj == null) {
    return undefined;
  }
  options = options || {};
  // Update pipeline
  if (Array.isArray(obj)) {
    const len = obj.length;
    for (let i = 0; i < len; ++i) {
      const ops = Object.keys(obj[i]);
      for (const op of ops) {
        obj[i][op] = castPipelineOperator(op, obj[i][op]);
      }
    }
    return obj;
  }

  // The MongoDB driver only sends own properties, so ignore inherited discriminator keys
  const filterDiscriminatorValue = getOwnProperty(filter, schema?.options.discriminatorKey);
  if (schema?.discriminators != null &&
      filterDiscriminatorValue != null &&
      typeof filterDiscriminatorValue !== 'object') {
    const byValue = getDiscriminatorByValue(context.model.discriminators, filterDiscriminatorValue);
    schema = getDiscriminatorByKey(schema.discriminators, filterDiscriminatorValue) ||
      byValue?.schema ||
      schema;
  } else if (schema != null &&
      options.overwriteDiscriminatorKey &&
      utils.hasUserDefinedProperty(obj, schema.options.discriminatorKey) &&
      schema.discriminators != null) {
    const discriminatorValue = obj[schema.options.discriminatorKey];
    const byValue = getDiscriminatorByValue(context.model.discriminators, discriminatorValue);
    schema = getDiscriminatorByKey(schema.discriminators, discriminatorValue) ||
      byValue?.schema ||
      schema;
  } else if (schema != null &&
      options.overwriteDiscriminatorKey &&
      obj.$set != null &&
      utils.hasUserDefinedProperty(obj.$set, schema.options.discriminatorKey) &&
      schema.discriminators != null) {
    const discriminatorValue = obj.$set[schema.options.discriminatorKey];
    const byValue = getDiscriminatorByValue(context.model.discriminators, discriminatorValue);
    schema = getDiscriminatorByKey(schema.discriminators, discriminatorValue) ||
      byValue?.schema ||
      schema;
  } else if (schema?.discriminators != null && filterDiscriminatorValue != null) {
    // The filter may also select a single discriminator using `$eq` or a one-element `$in`
    const discriminatorValue = getDiscriminatorValueFromFilter(filterDiscriminatorValue);
    schema = getSchemaDiscriminatorByValue(schema, discriminatorValue) || schema;
  }

  if (options.upsert && !options.overwriteImmutable) {
    moveImmutableProperties(schema, obj, context);
  }

  if (isMongooseDocument(obj) && typeof obj.toObject === 'function') {
    obj = obj.toObject(internalToObjectOptions);
  }

  const ops = Object.keys(obj);
  let i = ops.length;
  const ret = {};
  let val;
  let hasDollarKey = false;

  filter = filter || {};
  while (i--) {
    const op = ops[i];
    if (!mongodbUpdateOperators.has(op)) {
      // fix up $set sugar
      if (!ret.$set) {
        if (obj.$set) {
          ret.$set = obj.$set;
        } else {
          ret.$set = {};
        }
      }
      ret.$set[op] = obj[op];
      ops.splice(i, 1);
      if (!~ops.indexOf('$set')) ops.push('$set');
    } else if (op === '$set') {
      if (!ret.$set) {
        ret[op] = obj[op];
      }
    } else {
      ret[op] = obj[op];
    }
  }
  // cast each value
  const root = trackObjectPath(obj);
  i = ops.length;
  while (i--) {
    const op = ops[i];
    val = ret[op];
    hasDollarKey = hasDollarKey || op.startsWith('$');
    if (isMongooseDocument(val)) {
      val = val.toObject(internalToObjectOptions);
      ret[op] = val;
    }
    if (val &&
        typeof val === 'object' &&
        !Buffer.isBuffer(val) &&
        mongodbUpdateOperators.has(op)) {
      walkUpdatePath(schema, val, op, options, context, filter, trackObjectPath(val, root, op));
    } else {
      const msg = 'Invalid atomic update value for ' + op + '. '
          + 'Expected an object, received ' + typeof val;
      throw new Error(msg);
    }

    if (op.startsWith('$') && utils.isEmptyObject(val)) {
      delete ret[op];
    }
  }

  if (utils.hasOwnKeys(ret) === false &&
      options.upsert &&
      utils.hasOwnKeys(filter)) {
    // The driver throws "Update document requires atomic operators" on an empty update,
    // see https://github.com/mongodb/node-mongodb-native/pull/2490. An empty operator
    // gets past that check, and MongoDB allows empty operators starting in 5.0:
    // https://www.mongodb.com/docs/manual/reference/operator/update/setOnInsert/#behavior
    // MongoDB copies the filter's equality conditions into the upserted doc.
    return { $setOnInsert: {} };
  }
  return ret;
};

/*!
 * ignore
 */

function castPipelineOperator(op, val) {
  if (op === '$unset') {
    if (typeof val !== 'string' && (!Array.isArray(val) || val.find(v => typeof v !== 'string'))) {
      throw new MongooseError('Invalid $unset in pipeline, must be ' +
        ' a string or an array of strings');
    }
    return val;
  }
  if (op === '$project') {
    if (val == null || typeof val !== 'object') {
      throw new MongooseError('Invalid $project in pipeline, must be an object');
    }
    return val;
  }
  if (op === '$addFields' || op === '$set') {
    if (val == null || typeof val !== 'object') {
      throw new MongooseError('Invalid ' + op + ' in pipeline, must be an object');
    }
    return val;
  } else if (op === '$replaceRoot' || op === '$replaceWith') {
    if (val == null || typeof val !== 'object') {
      throw new MongooseError('Invalid ' + op + ' in pipeline, must be an object');
    }
    return val;
  }

  throw new MongooseError('Invalid update pipeline operator: "' + op + '"');
}

/**
 * Walk each path of obj and cast its values
 * according to its schema.
 *
 * @param {Schema} schema
 * @param {object} obj part of a query
 * @param {string} op the atomic operator ($pull, $set, etc)
 * @param {object} [options]
 * @param {boolean|'throw'} [options.strict]
 * @param {Query} context
 * @param {object} filter
 * @param {object} branch Current branch of the update
 * @param {string} pref path prefix (internal only)
 * @param {object} update The full operator payload, which may set the discriminator key alongside a nested object.
 * @return {Bool} true if this path has keys to update
 * @api private
 */

function walkUpdatePath(schema, obj, op, options, context, filter, branch, prefix, update = obj) {
  const strict = options.strict;
  prefix = prefix ? prefix + '.' : '';
  const keys = Object.keys(obj);
  let i = keys.length;
  let hasKeys = false;
  let schematype;
  let key;
  let val;

  let aggregatedError = null;

  const strictMode = strict ?? schema.options.strict;

  while (i--) {
    key = keys[i];
    val = obj[key];

    const fullPath = prefix + key;
    const isTopLevelOperator = !prefix && isOperator(key);
    let fullPathSchema = isTopLevelOperator ? schema._getSchema(fullPath) : null;
    const isTopLevelNestedDollarPath = isTopLevelOperator && Object.hasOwn(schema.nested, key);
    if (isTopLevelOperator &&
        fullPathSchema == null &&
        !isTopLevelNestedDollarPath) {
      throw new MongooseError('Invalid update: Unexpected modifier "' + key + '" as a key in operator "' + op + '". '
        + 'Did you mean something like { ' + op + ': { fieldName: { ' + key + ': [...] } } }? '
        + 'Modifiers must appear under a valid field path.');
    }

    // `$pull` is special because we need to cast the RHS as a query, not as
    // an update.
    if (op === '$pull') {
      if (!isTopLevelOperator) {
        fullPathSchema = schema._getSchema(fullPath);
      }
      schematype = fullPathSchema;
      if (schematype == null) {
        const _res = getEmbeddedDiscriminatorPath(schema, update, filter, prefix + key, options);
        if (_res.schematype != null) {
          schematype = _res.schematype;
        }
      }
      if (schematype?.schema != null) {
        try {
          // Removing a condition makes `$pull` remove more elements, and `$pull` with
          // an empty condition removes every subdocument in the array. So treat
          // `strictQuery: true` as `false` here, but still respect 'throw'.
          const { _userProvidedOptions, options: schemaOptions } = schematype.schema;
          const strictQuery = cast.getStrictQuery({}, _userProvidedOptions, schemaOptions, context);
          options.strictQuery = strictQuery === 'throw' ? 'throw' : false;
          const condition = trackObjectPath(val, branch, key);
          obj[key] = cast(schematype.schema, val, options, context, schematype.schema, condition);
        } catch (error) {
          if (error instanceof CastError) {
            aggregatedError = _appendError(error, context, key, aggregatedError);
            continue;
          } else {
            throw error;
          }
        }
        hasKeys = true;
        continue;
      }
    }

    const discriminatorKey = (prefix ? prefix + key : key);
    if (
      schema.discriminatorMapping != null &&
      discriminatorKey === schema.options.discriminatorKey &&
      schema.discriminatorMapping.value !== obj[key] &&
      !options.overwriteDiscriminatorKey
    ) {
      if (strictMode === 'throw') {
        const err = new Error('Can\'t modify discriminator key "' + discriminatorKey + '" on discriminator model');
        aggregatedError = _appendError(err, context, discriminatorKey, aggregatedError);
        continue;
      } else if (strictMode) {
        delete obj[key];
        continue;
      }
    }

    if (!isTopLevelOperator && op !== '$pull') {
      fullPathSchema = schema._getSchema(fullPath);
    }
    schematype = fullPathSchema;

    if (utils.isPOJO(val)) {
      // watch for embedded doc schemas
      let nestedPath;
      if (schematype == null) {
        const _res = getEmbeddedDiscriminatorPath(schema, update, filter, prefix + key, options);
        if (_res.schematype != null) {
          schematype = _res.schematype;
        } else if (_res.type.pathType === 'nested') {
          nestedPath = _res.type;
        }
      }

      if (op !== '$setOnInsert' &&
          handleImmutable(schematype, strict, obj, key, prefix + key, options, context)) {
        continue;
      }

      if (schematype && (schematype.embeddedSchemaType || schematype.Constructor) && op in castOps) {
        // embedded doc schema
        if ('$each' in val) {
          hasKeys = true;
          try {
            obj[key] = {
              $each: castUpdateVal(schematype, val.$each, op, key, context, prefix + key)
            };
          } catch (error) {
            aggregatedError = _appendError(error, context, key, aggregatedError);
          }

          if (val.$slice != null) {
            obj[key].$slice = val.$slice | 0;
          }

          if (val.$sort) {
            obj[key].$sort = val.$sort;
          }

          if (val.$position != null) {
            obj[key].$position = castNumber(val.$position);
          }
        } else {
          if (schematype?.$isSingleNested) {
            const _strict = strict == null ? schematype.schema.options.strict : strict;
            try {
              obj[key] = schematype.castForQuery(null, val, context, { strict: _strict });
            } catch (error) {
              aggregatedError = _appendError(error, context, key, aggregatedError);
            }
          } else {
            try {
              obj[key] = castUpdateVal(schematype, val, op, key, context, prefix + key);
            } catch (error) {
              aggregatedError = _appendError(error, context, key, aggregatedError);
            }
          }

          if (obj[key] === void 0) {
            delete obj[key];
            continue;
          }

          hasKeys = true;
        }
      } else if ((op === '$currentDate') || (op in castOps && schematype)) {
        // $currentDate can take an object
        try {
          obj[key] = castUpdateVal(schematype, val, op, key, context, prefix + key);
        } catch (error) {
          aggregatedError = _appendError(error, context, key, aggregatedError);
        }

        if (obj[key] === void 0) {
          delete obj[key];
          continue;
        }

        hasKeys = true;
      } else if (op === '$rename') {
        const schematype = new SchemaString(`${prefix}${key}.$rename`);
        try {
          obj[key] = castUpdateVal(schematype, val, op, key, context, prefix + key);
        } catch (error) {
          aggregatedError = _appendError(error, context, key, aggregatedError);
        }

        if (obj[key] === void 0) {
          delete obj[key];
          continue;
        }

        hasKeys = true;
      } else {
        const pathToCheck = (prefix + key);
        const v = nestedPath ?? schema._getPathType(pathToCheck);
        let _strict = strict;
        if (v?.schema && _strict == null) {
          _strict = v.schema.options.strict;
        }

        if (v.pathType === 'undefined') {
          if (_strict === 'throw') {
            throw new StrictModeError(pathToCheck);
          } else if (_strict) {
            delete obj[key];
            continue;
          }
        }

        // gh-2314
        // we should be able to set a schema-less field
        // to an empty object literal
        const child = trackObjectPath(val, branch, key);
        hasKeys |= walkUpdatePath(schema, val, op, options, context, filter, child, prefix + key, update) ||
          (utils.isObject(val) && utils.hasOwnKeys(val) === false);
      }
    } else {
      const isModifier = !isTopLevelNestedDollarPath && schematype == null &&
        (key === '$each' || key === '$or' || key === '$and' || key === '$in');
      const checkPath = isModifier ? prefix : fullPath;
      if (isModifier) {
        schematype = schema._getSchema(checkPath);
      }

      let pathDetails = schema._getPathType(checkPath);

      // If no schema type, check for embedded discriminators because the
      // filter or update may imply an embedded discriminator type. See #8378
      if (schematype == null) {
        const _res = getEmbeddedDiscriminatorPath(schema, update, filter, checkPath, options);
        // A discriminator's nested object may only be unset or nulled here, other values fall through to strict mode.
        if (_res.schematype != null || (_res.type.pathType === 'nested' && (val == null || op in noCastOps))) {
          schematype = _res.schematype;
          pathDetails = _res.type;
        }
      }

      // An immutable field may be defined only on the selected discriminator.
      if (op !== '$setOnInsert' &&
          handleImmutable(schematype, strict, obj, key, prefix + key, options, context)) {
        continue;
      }

      let isStrict = strict;
      if (pathDetails?.schema && strict == null) {
        isStrict = pathDetails.schema.options.strict;
      }

      const skip = isStrict &&
        !schematype &&
        !/real|nested/.test(pathDetails.pathType);

      if (skip) {
        // Even if strict is `throw`, avoid throwing an error because of
        // virtuals because of #6731
        if (isStrict === 'throw' && getOwnProperty(schema.virtuals, checkPath) == null) {
          throw new StrictModeError(prefix + key);
        } else {
          delete obj[key];
        }
      } else {
        if (op === '$rename') {
          try {
            if (obj[key] == null) {
              throw new CastError('String', obj[key], `${prefix}${key}.$rename`);
            }
            const schematype = new SchemaString(`${prefix}${key}.$rename`, null, null, schema);
            obj[key] = schematype.castForQuery(null, obj[key], context);
          } catch (error) {
            aggregatedError = _appendError(error, context, key, aggregatedError);
          }
          continue;
        }

        try {
          if (prefix.length === 0 || key.indexOf('.') === -1) {
            obj[key] = castUpdateVal(schematype, val, op, key, context, prefix + key);
          } else if (isStrict !== false || schematype != null) {
            // Setting a nested dotted path that's in the schema. We don't allow paths with '.' in
            // a schema, so replace the dotted path with a nested object to avoid ending up with
            // dotted properties in the updated object. See (gh-10200)
            setDottedPath(obj, key, castUpdateVal(schematype, val, op, key, context, prefix + key));
            delete obj[key];
          }
        } catch (error) {
          aggregatedError = _appendError(error, context, key, aggregatedError);
        }

        if (Array.isArray(obj[key]) && (op === '$addToSet' || op === '$push') && key !== '$each') {
          if (schematype &&
              schematype.embeddedSchemaType &&
              !schematype.embeddedSchemaType.$isMongooseArray &&
              !schematype.embeddedSchemaType[schemaMixedSymbol]) {
            obj[key] = { $each: obj[key] };
          }
        }

        if (obj[key] === void 0) {
          delete obj[key];
          continue;
        }

        hasKeys = true;
      }
    }
  }

  if (aggregatedError != null) {
    throw aggregatedError;
  }

  return hasKeys;
}

/*!
 * ignore
 */

function _appendError(error, query, key, aggregatedError) {
  // Set the model on cast errors so `{MODEL}` gets replaced, like it is for
  // query filter casting and document validation (gh-8300). `query` is a
  // Query, or the model itself when casting a `bulkWrite()` operation.
  const model = query?.modelName != null ? query : query?.model;
  if (model != null && typeof error.setModel === 'function') {
    error.setModel(model);
  }

  if (typeof query !== 'object' || !query.options.multipleCastError) {
    throw error;
  }
  aggregatedError = aggregatedError || new ValidationError();
  aggregatedError.addError(key, error);
  return aggregatedError;
}

/**
 * These operators should be cast to numbers instead
 * of their path schema type.
 * @api private
 */

const numberOps = {
  $pop: 1,
  $inc: 1
};

/**
 * These ops require no casting because the RHS doesn't do anything.
 * @api private
 */

const noCastOps = {
  $unset: 1
};

/**
 * These operators require casting docs
 * to real Documents for Update operations.
 * @api private
 */

const castOps = {
  $push: 1,
  $addToSet: 1,
  $set: 1,
  $setOnInsert: 1
};

/*!
 * ignore
 */

const overwriteOps = {
  $set: 1,
  $setOnInsert: 1
};

/**
 * Casts `val` according to `schema` and atomic `op`.
 *
 * @param {SchemaType} schema
 * @param {object} val
 * @param {string} op the atomic operator ($pull, $set, etc)
 * @param {string} $conditional
 * @param {Query} context
 * @param {string} path
 * @api private
 */

function castUpdateVal(schema, val, op, $conditional, context, path) {
  if (!schema) {
    // non-existing schema path
    if (op in numberOps) {
      try {
        return castNumber(val);
      } catch {
        throw new CastError('number', val, path);
      }
    }
    return val;
  }

  const cond = schema.$isMongooseArray
    && op in castOps
    && (utils.isObject(val) || Array.isArray(val));
  if (cond && !overwriteOps[op]) {
    // Cast values for ops that add data to MongoDB.
    // Ensures embedded documents get ObjectIds etc.
    let schemaArrayDepth = 0;
    let cur = schema;
    while (cur.$isMongooseArray) {
      ++schemaArrayDepth;
      cur = cur.embeddedSchemaType;
    }
    let arrayDepth = 0;
    let _val = val;
    while (Array.isArray(_val)) {
      ++arrayDepth;
      _val = _val[0];
    }

    const additionalNesting = schemaArrayDepth - arrayDepth;
    while (arrayDepth < schemaArrayDepth) {
      val = [val];
      ++arrayDepth;
    }

    let tmp = schema.applySetters(Array.isArray(val) ? val : [val], context);

    for (let i = 0; i < additionalNesting; ++i) {
      tmp = tmp[0];
    }
    return tmp;
  }

  if (op in noCastOps) {
    return val;
  }
  if (op in numberOps) {
    // Null and undefined not allowed for $pop, $inc
    if (val == null) {
      throw new CastError('number', val, schema.path);
    }
    if (op === '$inc') {
      // Support `$inc` with long, int32, etc. (gh-4283)
      return schema.castForQuery(
        null,
        val,
        context
      );
    }
    try {
      return castNumber(val);
    } catch {
      throw new CastError('number', val, schema.path);
    }
  }
  if (op === '$currentDate') {
    if (typeof val === 'object') {
      return { $type: val.$type };
    }
    return Boolean(val);
  }

  if (mongodbUpdateOperators.has($conditional)) {
    return schema.castForQuery(
      $conditional,
      val,
      context
    );
  }

  if (overwriteOps[op]) {
    const skipQueryCastForUpdate = val != null
      && schema.$isMongooseArray
      && schema.$fullPath != null
      && !schema.$fullPath.match(/\d+$/);
    const applySetters = schema[schemaMixedSymbol] != null;
    if (skipQueryCastForUpdate || applySetters) {
      return schema.applySetters(val, context);
    }
    return schema.castForQuery(
      null,
      val,
      context
    );
  }

  return schema.castForQuery(null, val, context);
}
