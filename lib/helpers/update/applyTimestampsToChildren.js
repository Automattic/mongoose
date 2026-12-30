'use strict';

const cleanPositionalOperators = require('../schema/cleanPositionalOperators');
const handleTimestampOption = require('../schema/handleTimestampOption');

module.exports = applyTimestampsToChildren;

// Operators other than `$set` that create the path they modify if it is missing
const otherUpdateOperators = [
  '$inc',
  '$mul',
  '$min',
  '$max',
  '$currentDate',
  '$bit',
  '$push',
  '$addToSet'
];

// Matches `0`, `$`, `$[]`, and `$[elem]`: the last segment of a path that points to a whole array element
const arrayElementRE = /^(\d+|\$(\[[^\]]*\])?)$/;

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
        applyTimestampsToUpdateKey(schema, key, update.$set, now);
      }
    }
    if (update.$setOnInsert != null) {
      const keys = Object.keys(update.$setOnInsert);
      for (const key of keys) {
        applyTimestampsToUpdateKey(schema, key, update.$setOnInsert, now);
      }
    }
    for (const op of otherUpdateOperators) {
      if (update[op] == null) {
        continue;
      }
      for (const key of Object.keys(update[op])) {
        applyUpdatedAtToParentSubdocs(schema, key, update, now);
      }
    }
  }

  const updateKeys = Object.keys(update).filter(key => key[0] !== '$');
  for (const key of updateKeys) {
    applyTimestampsToUpdateKey(schema, key, update, now);
  }

  function _applyTimestampToUpdateOperator(op) {
    for (const key of Object.keys(op)) {
      const $path = schema.path(cleanPositionalOperators(key));
      if (op[key] &&
          $path &&
          $path.$isMongooseDocumentArray &&
          $path.schema.options.timestamps) {
        const timestamps = $path.schema.options.timestamps;
        const createdAt = handleTimestampOption(timestamps, 'createdAt');
        const updatedAt = handleTimestampOption(timestamps, 'updatedAt');
        if (op[key].$each) {
          op[key].$each.forEach(function(subdoc) {
            if (subdoc == null) {
              return;
            }
            if (updatedAt != null) {
              subdoc[updatedAt] = now;
            }
            if (createdAt != null) {
              subdoc[createdAt] = now;
            }

            applyTimestampsToChildren(now, subdoc, $path.schema);
          });
        } else {
          if (updatedAt != null) {
            op[key][updatedAt] = now;
          }
          if (createdAt != null) {
            op[key][createdAt] = now;
          }

          applyTimestampsToChildren(now, op[key], $path.schema);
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
    if (arr[i] == null) {
      continue;
    }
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

function applyTimestampsToUpdateKey(schema, key, update, now) {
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

  if (Array.isArray(update[key]) && path.$isMongooseDocumentArray) {
    applyTimestampsToDocumentArray(update[key], path, now);
  } else if (update[key] && path.$isSingleNested) {
    applyTimestampsToSingleNested(update[key], path, now);
  } else if (parentSchemaTypes.length > 0) {
    for (const item of parentSchemaTypes) {
      const parentPath = item.parentPath;
      const parentSchemaType = item.parentSchemaType;
      const timestamps = parentSchemaType.schema.options.timestamps;
      const updatedAt = handleTimestampOption(timestamps, 'updatedAt');

      if (!timestamps || updatedAt == null) {
        continue;
      }

      if (parentSchemaType.$isSingleNested) {
        // Single nested is easy
        update[parentPath + '.' + updatedAt] = now;
      } else if (parentSchemaType.$isMongooseDocumentArray) {
        let childPath = key.substring(parentPath.length + 1);

        // Setting the whole element, so `updatedAt` must go in the element itself. Setting
        // `arr.$.updatedAt` as well as `arr.$` would be a conflict.
        if (arrayElementRE.test(childPath)) {
          if (update[key] != null && typeof update[key] === 'object') {
            update[key][updatedAt] = now;
          }
          continue;
        }

        const firstDot = childPath.indexOf('.');
        childPath = firstDot !== -1 ? childPath.substring(0, firstDot) : childPath;

        update[parentPath + '.' + childPath + '.' + updatedAt] = now;
      }
    }
  } else if (path.schema != null && path.schema != schema && update[key]) {
    const timestamps = path.schema.options.timestamps;
    const createdAt = handleTimestampOption(timestamps, 'createdAt');
    const updatedAt = handleTimestampOption(timestamps, 'updatedAt');

    if (!timestamps) {
      return;
    }

    if (updatedAt != null) {
      update[key][updatedAt] = now;
    }
    if (createdAt != null) {
      update[key][createdAt] = now;
    }
  }
}

/*!
 * `key` is modified by an update operator other than `$set`, like
 * `$inc: { 'child.count': 1 }`. Set `updatedAt` on the subdocuments that
 * contain `key`, as a `$set` of `key` would.
 */

function applyUpdatedAtToParentSubdocs(schema, key, update, now) {
  const keyToSearch = cleanPositionalOperators(key);
  if (!schema.path(keyToSearch)) {
    return;
  }

  const pieces = key.split('.');
  const cleanPieces = keyToSearch.split('.');
  for (let i = pieces.length - 1; i > 0; --i) {
    const schematype = schema.path(cleanPieces.slice(0, i).join('.'));
    if (schematype == null) {
      continue;
    }
    const timestamps = schematype.schema?.options.timestamps;
    const updatedAt = timestamps ? handleTimestampOption(timestamps, 'updatedAt') : null;
    if (updatedAt == null) {
      continue;
    }

    let subdocPath;
    if (schematype.$isSingleNested) {
      subdocPath = pieces.slice(0, i).join('.');
    } else if (schematype.$isMongooseDocumentArray && i + 1 < pieces.length) {
      // `children.0.count` modifies the element `children.0`
      subdocPath = pieces.slice(0, i + 1).join('.');
    } else {
      continue;
    }

    const updatedAtPath = subdocPath + '.' + updatedAt;
    if (_isPathInUpdate(update, updatedAtPath)) {
      continue;
    }
    update.$set = update.$set || {};
    update.$set[updatedAtPath] = now;
  }
}

/*!
 * Returns true if an operator in `update` already modifies `path`, in which
 * case also setting it would make MongoDB reject the update
 */

function _isPathInUpdate(update, path) {
  for (const op of Object.keys(update)) {
    if (op[0] === '$' && update[op] != null && Object.hasOwn(update[op], path)) {
      return true;
    }
  }
  return false;
}
