'use strict';

const cleanPositionalOperators = require('../schema/cleanPositionalOperators');
const handleTimestampOption = require('../schema/handleTimestampOption');

module.exports = applyTimestampsToChildren;

/*!
 * ignore
 */

function applyTimestampsToChildren(now, update, schema) {
  if (update == null) {
    return;
  }

  const keys = Object.keys(update);
  const hasDollarKey = keys.some(key => key[0] === '$');

  if (hasDollarKey) {
    if (update.$push) {
      _applyTimestampToUpdateOperator(update.$push);
    }
    if (update.$addToSet) {
      _applyTimestampToUpdateOperator(update.$addToSet);
    }
    if (update.$set != null) {
      const keys = Object.keys(update.$set);
      for (const key of keys) {
        applyTimestampsToUpdateKey(schema, key, update.$set, now, update);
      }
    }
  }

  const updateKeys = Object.keys(update).filter(key => key[0] !== '$');
  for (const key of updateKeys) {
    applyTimestampsToUpdateKey(schema, key, update, now, update);
  }

  // Must be last: skips parents' `updatedAt` if already in `$set`, because `$set` also applies on insert
  if (hasDollarKey && update.$setOnInsert != null) {
    const keys = Object.keys(update.$setOnInsert);
    for (const key of keys) {
      if (update.$set?.[key] === now || update[key] === now) {
        // User explicitly set a timestamp that Mongoose already added to `$set`
        delete update.$setOnInsert[key];
        continue;
      }
      applyTimestampsToUpdateKey(schema, key, update.$setOnInsert, now, update);
    }
  }

  function _applyTimestampToUpdateOperator(op) {
    for (const key of Object.keys(op)) {
      const $path = schema.path(cleanPositionalOperators(key));
      if (op[key] &&
          $path &&
          $path.$isMongooseDocumentArray &&
          $path.schema.options.timestamps) {
        // Same as setting the array to just the new subdocs, except parents' `updatedAt` goes in `$set`
        const $set = update.$set || {};
        applyTimestampsToUpdateKey(schema, key, { [key]: op[key].$each || [op[key]] }, now, update, $set);
        if (update.$set == null && Object.keys($set).length > 0) {
          update.$set = $set;
        }
      }
    }
  }
}

function applyTimestampsToDocumentArray(arr, schematype, now) {
  const timestamps = schematype.schema.options.timestamps;

  const len = arr.length;

  if (!timestamps) {
    for (let i = 0; i < len; ++i) {
      applyTimestampsToChildren(now, arr[i], schematype.schema);
    }
    return;
  }

  const createdAt = handleTimestampOption(timestamps, 'createdAt');
  const updatedAt = handleTimestampOption(timestamps, 'updatedAt');
  for (let i = 0; i < len; ++i) {
    if (updatedAt != null) {
      arr[i][updatedAt] = now;
    }
    if (createdAt != null) {
      arr[i][createdAt] = now;
    }

    applyTimestampsToChildren(now, arr[i], schematype.schema);
  }
}

function applyTimestampsToSingleNested(subdoc, schematype, now) {
  const timestamps = schematype.schema.options.timestamps;
  if (!timestamps) {
    applyTimestampsToChildren(now, subdoc, schematype.schema);
    return;
  }

  const createdAt = handleTimestampOption(timestamps, 'createdAt');
  const updatedAt = handleTimestampOption(timestamps, 'updatedAt');
  if (updatedAt != null) {
    subdoc[updatedAt] = now;
  }
  if (createdAt != null) {
    subdoc[createdAt] = now;
  }

  applyTimestampsToChildren(now, subdoc, schematype.schema);
}

/*!
 * Apply timestamps to the value of `op[key]`, and set `updatedAt` on all parents of `key` in `parentOp`.
 * `update` is the whole update, used to avoid setting the same `updatedAt` in multiple operators.
 */

function applyTimestampsToUpdateKey(schema, key, op, now, update, parentOp = op) {
  // Replace positional operator `$` and array filters `$[]` and `$[.*]`
  const keyToSearch = cleanPositionalOperators(key);
  const path = schema.path(keyToSearch);
  if (!path) {
    return;
  }

  const parentSchemaTypes = [];
  const pieces = keyToSearch.split('.');
  for (let i = pieces.length - 1; i > 0; --i) {
    const s = schema.path(pieces.slice(0, i).join('.'));
    if (s != null &&
      (s.$isMongooseDocumentArray || s.$isSingleNested)) {
      parentSchemaTypes.push({ parentPath: key.split('.').slice(0, i).join('.'), parentSchemaType: s });
    }
  }

  if (Array.isArray(op[key]) && path.$isMongooseDocumentArray) {
    applyTimestampsToDocumentArray(op[key], path, now);
  } else if (op[key] && path.$isSingleNested) {
    applyTimestampsToSingleNested(op[key], path, now);
  }

  if (parentSchemaTypes.length > 0) {
    for (const item of parentSchemaTypes) {
      const parentPath = item.parentPath;
      const parentSchemaType = item.parentSchemaType;
      const timestamps = parentSchemaType.schema.options.timestamps;
      const updatedAt = handleTimestampOption(timestamps, 'updatedAt');

      if (!timestamps || updatedAt == null) {
        continue;
      }

      let updatedAtPath;
      if (parentSchemaType.$isSingleNested) {
        // Single nested is easy
        updatedAtPath = parentPath + '.' + updatedAt;
      } else if (parentSchemaType.$isMongooseDocumentArray) {
        let childPath = key.substring(parentPath.length + 1);

        if (/^\d+$/.test(childPath)) {
          op[parentPath + '.' + childPath][updatedAt] = now;
          continue;
        }

        const firstDot = childPath.indexOf('.');
        childPath = firstDot !== -1 ? childPath.substring(0, firstDot) : childPath;

        updatedAtPath = parentPath + '.' + childPath + '.' + updatedAt;
      }

      // MongoDB does not allow the same path in multiple operators
      if (update.$currentDate?.[updatedAtPath] ||
          (op === update.$setOnInsert && (update.$set?.[updatedAtPath] ?? update[updatedAtPath]) != null)) {
        continue;
      }
      parentOp[updatedAtPath] = now;
    }
  } else if (path.schema != null && path.schema != schema && op[key] && !path.$isSingleNested && !Array.isArray(op[key])) {
    const timestamps = path.schema.options.timestamps;
    const createdAt = handleTimestampOption(timestamps, 'createdAt');
    const updatedAt = handleTimestampOption(timestamps, 'updatedAt');

    if (!timestamps) {
      return;
    }

    if (updatedAt != null) {
      op[key][updatedAt] = now;
    }
    if (createdAt != null) {
      op[key][createdAt] = now;
    }
  }
}
