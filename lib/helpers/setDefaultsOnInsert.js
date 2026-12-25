'use strict';
const get = require('./get');

/**
 * Applies defaults to update and findOneAndUpdate operations.
 *
 * @param {object} filter
 * @param {Schema} schema
 * @param {object} castedDoc
 * @param {object} options
 * @param {object} queryMongooseOptions
 * @param {object | null} [context] the context to pass to default functions as `this`
 * @method setDefaultsOnInsert
 * @api private
 */

module.exports = function(filter, schema, castedDoc, options, queryMongooseOptions, context) {
  const shouldSetDefaultsOnInsert = options?.setDefaultsOnInsert ??
    queryMongooseOptions?.setDefaultsOnInsert ??
    schema.base.options.setDefaultsOnInsert;

  if (!options.upsert || shouldSetDefaultsOnInsert === false) {
    return castedDoc;
  }

  const keys = Object.keys(castedDoc || {});
  const updatedKeys = Object.create(null);
  const updatedValues = {};
  const numKeys = keys.length;

  let hasDollarUpdate = false;

  for (let i = 0; i < numKeys; ++i) {
    if (keys[i].charAt(0) === '$') {
      hasDollarUpdate = true;
      break;
    }
  }

  markFilterEqualityPaths(filter, schema, updatedKeys);

  if (options?.overwrite && !hasDollarUpdate) {
    // Defaults will be set later, since we're overwriting we'll cast
    // the whole update to a document
    return castedDoc;
  }

  schema.eachPath(function(path, schemaType) {
    // Skip single nested paths if underneath a map
    if (schemaType.path === '_id' && schemaType.options.auto) {
      return;
    }
    const def = schemaType.getDefault(null, true, { context });
    if (typeof def === 'undefined') {
      return;
    }
    const pathPieces = schemaType.splitPath();
    if (pathPieces.includes('$*')) {
      // Skip defaults underneath maps. We should never do `$setOnInsert` on a path with `$*`
      return;
    }
    if (isModified(castedDoc, updatedKeys, path, pathPieces, hasDollarUpdate)) {
      return;
    }

    castedDoc = castedDoc || {};
    castedDoc.$setOnInsert = castedDoc.$setOnInsert || {};
    if (get(castedDoc, path) == null) {
      castedDoc.$setOnInsert[path] = def;
    }
    updatedValues[path] = def;
  });

  return castedDoc;
};

/**
 * Marks every path that MongoDB copies from the filter into an upserted
 * document, so we don't overwrite it with a default in `$setOnInsert`.
 * Mirrors the server: equality (`{ a: 1 }`, `{ a: { $eq: 1 } }`, `{ a: { $in: [1] } }`)
 * at the top level or under `$and` or a single-element `$or` or `$_internalSchemaXor`.
 * Multi-element `$or` and `$_internalSchemaXor`, and `$nor`, never contribute fields
 * to the upserted document.
 */

function markFilterEqualityPaths(filter, schema, updatedKeys) {
  const paths = Object.keys(filter);
  const numPaths = paths.length;
  for (let i = 0; i < numPaths; ++i) {
    const path = paths[i];
    const condition = filter[path];
    if (path.charAt(0) === '$') {
      if (Array.isArray(condition) && (path === '$and' || ((path === '$or' || path === '$_internalSchemaXor') && condition.length === 1))) {
        for (let j = 0; j < condition.length; ++j) {
          if (condition[j] != null && typeof condition[j] === 'object') {
            markFilterEqualityPaths(condition[j], schema, updatedKeys);
          }
        }
      }
      continue;
    }
    if (condition && typeof condition === 'object') {
      const conditionKeys = Object.keys(condition);
      const numConditionKeys = conditionKeys.length;
      let hasDollarKey = false;
      for (let j = 0; j < numConditionKeys; ++j) {
        if (conditionKeys[j].charAt(0) === '$') {
          hasDollarKey = true;
          break;
        }
      }
      const isEquality = !hasDollarKey ||
        Object.hasOwn(condition, '$eq') ||
        (Object.hasOwn(condition, '$in') && Array.isArray(condition.$in) && condition.$in.length === 1 && !(condition.$in[0] instanceof RegExp));
      if (!isEquality) {
        continue;
      }
    }
    updatedKeys[path] = true;
    if (path.indexOf('.') === -1) {
      continue;
    }
    // Mark prefixes for O(1) child-path checks. Only an explicit filter
    // path should suppress defaults on its descendants, not a sibling.
    const pieces = schema.paths[path] ?
      // If the SchemaType already split for us, use that to avoid the extra overhead
      schema.paths[path].splitPath() :
      path.split('.');
    let cur = pieces[0];
    for (let j = 1; j < pieces.length; ++j) {
      updatedKeys[cur] ??= false;
      cur += '.' + pieces[j];
    }
  }
}

function isModified(castedDoc, updatedKeys, path, pathPieces, hasDollarUpdate) {
  // Check if the filter specifies this path or a child of this path
  if (Object.hasOwn(updatedKeys, path)) {
    return true;
  }

  // Check if any parent path is in filter
  let cur = pathPieces[0];
  for (let i = 1; i < pathPieces.length; ++i) {
    if (updatedKeys[cur]) {
      return true;
    }
    cur += '.' + pathPieces[i];
  }

  // Check if path is modified in the update
  if (hasDollarUpdate) {
    // Check each update operator
    for (const key in castedDoc) {
      if (key.charAt(0) === '$') {
        if (key === '$rename') {
          if (
            pathExistsInUpdate(castedDoc[key], path, pathPieces) ||
            renameTargetsPath(castedDoc[key], path, pathPieces)
          ) {
            return true;
          }
          continue;
        }
        if (pathExistsInUpdate(castedDoc[key], path, pathPieces)) {
          return true;
        }
      }
    }
  } else {
    // No dollar operators, check the castedDoc directly
    if (pathExistsInUpdate(castedDoc, path, pathPieces)) {
      return true;
    }
  }

  return false;
}

function pathMatchesUpdateKey(candidatePath, targetPath, pathPieces) {
  if (candidatePath === targetPath) {
    return true;
  }

  // Check if candidatePath is a parent of targetPath
  let cur = pathPieces[0];
  for (let i = 1; i < pathPieces.length; ++i) {
    if (candidatePath === cur) {
      return true;
    }
    cur += '.' + pathPieces[i];
  }

  // Check if candidatePath is a child of targetPath (e.g., targetPath is "a" and candidatePath is "a.b")
  return candidatePath.startsWith(targetPath + '.');
}

function renameTargetsPath(renameOp, targetPath, pathPieces) {
  if (renameOp == null || typeof renameOp !== 'object') {
    return false;
  }
  for (const key in renameOp) {
    const dest = renameOp[key];
    if (typeof dest === 'string' && pathMatchesUpdateKey(dest, targetPath, pathPieces)) {
      return true;
    }
  }
  return false;
}

function pathExistsInUpdate(update, targetPath, pathPieces) {
  if (update == null || typeof update !== 'object') {
    return false;
  }

  // Check exact match
  if (Object.hasOwn(update, targetPath)) {
    return true;
  }

  // Check if any parent path exists
  let cur = pathPieces[0];
  for (let i = 1; i < pathPieces.length; ++i) {
    if (Object.hasOwn(update, cur)) {
      return true;
    }
    cur += '.' + pathPieces[i];
  }

  // Check if any child path exists (e.g., path is "a" and update has "a.b")
  const prefix = targetPath + '.';
  for (const key in update) {
    if (key.startsWith(prefix)) {
      return true;
    }
  }

  return false;
}
