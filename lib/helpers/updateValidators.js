'use strict';

/*!
 * Module dependencies.
 */

const cleanPositionalOperators = require('./schema/cleanPositionalOperators');
const flatten = require('./common').flatten;
const isMongooseDocument = require('./isMongooseDocument');

/**
 * Applies validators and defaults to update and findOneAndUpdate operations,
 * specifically passing a null doc as `this` to validators and defaults
 *
 * @param {Query} query
 * @param {Schema} schema
 * @param {object} castedDoc
 * @param {object} options
 * @method runValidatorsOnUpdate
 * @api private
 */

module.exports = async function updateValidators(query, schema, castedDoc, options) {
  const keys = Object.keys(castedDoc || {});
  let updatedKeys = {};
  let updatedValues = {};
  const isPull = {};
  const arrayAtomicUpdates = {};
  const numKeys = keys.length;
  let hasDollarUpdate = false;
  let currentUpdate;
  let key;

  // Paths that aren't in the model's schema may be in the discriminator schema that `castUpdate()` used
  const updateSchema = query._updateSchema ?? schema;
  const getSchemaForPath = path => schema._getSchema(path) == null ? updateSchema : schema;

  for (let i = 0; i < numKeys; ++i) {
    if (keys[i].startsWith('$')) {
      hasDollarUpdate = true;
      if (keys[i] === '$push' || keys[i] === '$addToSet') {
        const _keys = Object.keys(castedDoc[keys[i]]);
        for (let ii = 0; ii < _keys.length; ++ii) {
          currentUpdate = castedDoc[keys[i]][_keys[ii]];
          if (currentUpdate?.$each) {
            arrayAtomicUpdates[_keys[ii]] = (arrayAtomicUpdates[_keys[ii]] || []).
              concat(currentUpdate.$each);
          } else {
            arrayAtomicUpdates[_keys[ii]] = (arrayAtomicUpdates[_keys[ii]] || []).
              concat([currentUpdate]);
          }
        }
        continue;
      }
      const flat = flatten(castedDoc[keys[i]], null, null, updateSchema);
      const paths = Object.keys(flat);
      const numPaths = paths.length;
      for (let j = 0; j < numPaths; ++j) {
        const updatedPath = cleanPositionalOperators(paths[j]);
        key = keys[i];
        // With `$pull` we might flatten `$in`. Skip stuff nested under `$in`
        // for the rest of the logic, it will get handled later.
        if (updatedPath.includes('$')) {
          continue;
        }
        if (key === '$set' || key === '$setOnInsert' ||
            key === '$pull' || key === '$pullAll') {
          updatedValues[updatedPath] = flat[paths[j]];
          isPull[updatedPath] = key === '$pull' || key === '$pullAll';
        } else if (key === '$unset') {
          updatedValues[updatedPath] = undefined;
        }
        updatedKeys[updatedPath] = true;
      }
    }
  }

  if (!hasDollarUpdate) {
    updatedValues = flatten(castedDoc, null, null, schema);
    updatedKeys = Object.keys(updatedValues);
  }

  // Setting a whole map: validate its values as if they were set key by key
  for (const path of Object.keys(updatedValues)) {
    if (!isPull[path]) {
      addMapValues(getSchemaForPath(path), path, updatedValues[path], updatedValues);
    }
  }

  const updates = Object.keys(updatedValues);
  const numUpdates = updates.length;
  const validatorsToExecute = [];
  const validationErrors = [];

  let alreadyValidated = null;

  const context = query;
  for (let i = 0; i < numUpdates; ++i) {
    const v = updatedValues[updates[i]];
    const pathSchema = getSchemaForPath(updates[i]);
    const schemaPath = pathSchema._getSchema(updates[i]);
    if (schemaPath == null) {
      continue;
    }
    if (schemaPath.instance === 'Mixed' && schemaPath.path !== updates[i] && isUnderneathMixed(pathSchema, updates[i])) {
      continue;
    }
    if (isPull[updates[i]] && schemaPath.$isMongooseArray) {
      continue;
    }

    if (v && Array.isArray(v.$in)) {
      v.$in.forEach((value, index) => {
        validatorsToExecute.push(
          schemaPath.doValidate(value, context, { updateValidator: true }).catch(err => {
            err.path = updates[i] + '.$in.' + index;
            validationErrors.push(err);
          })
        );
      });
    } else {
      if (alreadyValidated != null && hasValidatedAncestor(alreadyValidated, updates[i])) {
        continue;
      }

      if (schemaPath.$isMongooseDocumentArrayElement && isMongooseDocument(v)) {
        alreadyValidated ??= new Set();
        alreadyValidated.add(updates[i]);
        validatorsToExecute.push(
          schemaPath.doValidate(v, context, { updateValidator: true }).catch(err => {
            if (err.errors) {
              for (const key of Object.keys(err.errors)) {
                const _err = err.errors[key];
                _err.path = updates[i] + '.' + key;
                validationErrors.push(_err);
              }
            } else {
              err.path = updates[i];
              validationErrors.push(err);
            }
          })
        );
      } else {
        if (schemaPath.$isSingleNested) {
          alreadyValidated ??= new Set();
          alreadyValidated.add(updates[i]);
        }
        validatorsToExecute.push(
          schemaPath.doValidate(v, context, { updateValidator: true }).catch(err => {
            if (err) {
              err.path = updates[i];
              validationErrors.push(err);
            }
          })
        );
      }
    }
  }

  const arrayUpdates = Object.keys(arrayAtomicUpdates);
  for (const arrayUpdate of arrayUpdates) {
    const pathSchema = getSchemaForPath(arrayUpdate);
    let schemaPath = pathSchema._getSchema(arrayUpdate);
    if (schemaPath && schemaPath.$isMongooseDocumentArray) {
      validatorsToExecute.push(
        schemaPath.doValidate(
          arrayAtomicUpdates[arrayUpdate],
          options?.context === 'query' ? query : null
        ).catch(err => {
          err.path = arrayUpdate;
          validationErrors.push(err);
        })
      );
    } else {
      schemaPath = pathSchema._getSchema(arrayUpdate + '.0');
      for (const atomicUpdate of arrayAtomicUpdates[arrayUpdate]) {
        validatorsToExecute.push(
          schemaPath.doValidate(
            atomicUpdate,
            options?.context === 'query' ? query : null,
            { updateValidator: true }
          ).catch(err => {
            err.path = arrayUpdate;
            validationErrors.push(err);
          })
        );
      }
    }
  }

  await Promise.all(validatorsToExecute);
  return validationErrors;
};

/*!
 * If `path` is a map, adds the values of the map `val`, and the paths
 * underneath those values, to `updatedValues`.
 */

function addMapValues(schema, path, val, updatedValues) {
  if (val == null || typeof val !== 'object' || !schema._getSchema(path)?.$isSchemaMap) {
    return;
  }

  const entries = val instanceof Map ? Array.from(val.entries()) : Object.entries(val);
  for (const [key, value] of entries) {
    const flat = flatten({ [key]: value }, path, null, schema);
    for (const subpath of Object.keys(flat)) {
      if (Object.hasOwn(updatedValues, subpath)) {
        continue;
      }
      updatedValues[subpath] = flat[subpath];
      addMapValues(schema, subpath, flat[subpath], updatedValues);
    }
  }
}

/*!
 * Returns true if `path` is underneath a path in `alreadyValidated`. Checks each
 * ancestor of `path` with a Set lookup, so the cost depends on the depth of `path`
 * rather than on the number of subdocuments validated so far.
 */

function hasValidatedAncestor(alreadyValidated, path) {
  for (let i = path.indexOf('.'); i !== -1; i = path.indexOf('.', i + 1)) {
    if (alreadyValidated.has(path.slice(0, i))) {
      return true;
    }
  }
  return false;
}

/*!
 * Returns true if the parent of `path` is a Mixed path, so `path` is a key
 * inside a Mixed value rather than a path in the schema.
 */

function isUnderneathMixed(schema, path) {
  const lastDot = path.lastIndexOf('.');
  if (lastDot === -1) {
    return false;
  }
  return schema._getSchema(path.slice(0, lastDot))?.instance === 'Mixed';
}
