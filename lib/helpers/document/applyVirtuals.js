'use strict';

const mpath = require('mpath');
const setParent = require('../lean/parent').setParent;
const utils = require('../../utils');

module.exports = applyVirtuals;

/**
 * Apply a given schema's virtuals to a given POJO
 *
 * @param {Schema} schema
 * @param {object} obj
 * @param {boolean|string[]|string[][]} [virtuals] optional virtuals selector; pass `false` to skip, `true` to apply all, or an array of dot-path strings / path segments to whitelist
 * @param {Object} [options]
 * @param {Object} [options.parent]
 * @param {boolean} [options.skipPopulateVirtuals=false]
 * @returns {object} The original object with virtuals applied
 */

function applyVirtuals(schema, obj, virtuals, options) {
  if (virtuals === false || obj == null) {
    return obj;
  }

  if (Array.isArray(virtuals)) {
    virtuals = virtuals.map(virtual => Array.isArray(virtual) ? virtual : virtual.split('.'));
  }

  if (schema.discriminators && utils.hasOwnKeys(schema.discriminators)) {
    // Array elements can have different discriminators, so resolve the schema for each element
    if (Array.isArray(obj)) {
      for (const el of obj) {
        applyVirtuals(schema, el, virtuals);
      }
      return;
    }

    for (const discriminatorKey of Object.keys(schema.discriminators)) {
      const discriminator = schema.discriminators[discriminatorKey];
      const key = discriminator.discriminatorMapping.key;
      const value = discriminator.discriminatorMapping.value;
      if (obj[key] == value) {
        schema = discriminator;
        break;
      }
    }
  }

  let virtualsForChildren = virtuals;
  let toApply = null;

  if (Array.isArray(virtuals)) {
    virtualsForChildren = [];
    toApply = [];
    for (const virtual of virtuals) {
      if (virtual.length === 1) {
        toApply.push(virtual);
      } else {
        virtualsForChildren.push(virtual);
      }
    }
  }

  let called = false;
  const applyVirtualsToResultOnce = () => {
    if (called) {
      return obj;
    }
    called = true;
    return applyVirtualsToDoc(schema, obj, toApply, options);
  };

  addToParentMap(obj, options, applyVirtualsToResultOnce);
  applyVirtualsToChildren(schema, obj, virtualsForChildren, options);
  return applyVirtualsToResultOnce();
}

/**
 * Add the document or documents in `res`
 *
 * @param {object|Array} res subdocument
 * @param {Object} [options]
 * @param {Object|Array} [options.parent = null] the parent document for a particular subdocument. If `res` is an array, `options.parent` should also be an array with same length.
 * @param {Function} [applyVirtualsToResult] the function to call to apply the virtuals
 * @returns void
 */

function addToParentMap(res, options, applyVirtualsToResult) {
  if (res == null) {
    return;
  }

  const parent = options?.parent;
  if (Array.isArray(parent)) {
    for (let i = 0; i < parent.length; ++i) {
      addToParentMap(res[i], { ...options, parent: parent[i] }, applyVirtualsToResult);
    }
    return;
  }

  if (Array.isArray(res)) {
    for (const doc of res) {
      if (doc != null && typeof doc === 'object') {
        setParent(doc, parent, applyVirtualsToResult);
      }
    }
    return;
  }

  if (typeof res === 'object') {
    setParent(res, parent, applyVirtualsToResult);
  }
}

/**
 * Apply virtuals to any subdocuments
 *
 * @param {Schema} schema subdocument schema
 * @param {object} res subdocument
 * @param {string[]} [virtuals] optional whitelist of virtuals to apply
 * @param {Object} [options] optional options passed to `applyVirtuals()` and `applyVirtualsToDoc()`
 * @returns void
 */

function applyVirtualsToChildren(schema, res, virtuals, options) {
  let attachedVirtuals = false;
  for (const childSchema of schema.childSchemas) {
    // Subdocuments in a map have path `<map path>.$*`
    const isMap = childSchema.model.path?.endsWith('.$*');
    const _path = isMap ? childSchema.model.path.slice(0, -3) : childSchema.model.path;
    const _schema = childSchema.schema;
    if (!_path) {
      continue;
    }
    let _obj = mpath.get(_path, res);
    if (isMap && _obj != null) {
      // `_obj` is an array of maps if a parent of the map is an array
      _obj = [_obj].flat(Infinity).flatMap(map => map instanceof Map ?
        Array.from(map.values()) :
        Object.values(map ?? {}));
    }
    if (_obj == null || (Array.isArray(_obj) && _obj.flat(Infinity).length === 0)) {
      continue;
    }

    let virtualsForChild = null;
    if (Array.isArray(virtuals)) {
      virtualsForChild = [];
      for (const virtual of virtuals) {
        if (virtual[0] == _path) {
          virtualsForChild.push(virtual.slice(1));
        }
      }

      if (virtualsForChild.length === 0) {
        continue;
      }
    }

    applyVirtuals(_schema, _obj, virtualsForChild, {
      ...options,
      parent: res
    });
    attachedVirtuals = true;
  }

  if (virtuals?.length && !attachedVirtuals) {
    applyVirtualsToDoc(schema, res, virtuals, options);
  }
}

/**
 * Apply virtuals to a given document. Does not apply virtuals to subdocuments: use `applyVirtualsToChildren` instead
 *
 * @param {Schema} schema
 * @param {object} doc
 * @param {(string|string[])[]} [virtuals] optional whitelist of virtuals to apply
 * @param {Object} [options] optional options passed to `applyVirtuals()`
 * @param {Boolean} [options.skipPopulateVirtuals=false] set to `true` to not apply populated virtuals
 * @returns void
 */

function applyVirtualsToDoc(schema, obj, virtuals, options) {
  if (obj == null || typeof obj !== 'object') {
    return;
  }
  if (Array.isArray(obj)) {
    for (const el of obj) {
      applyVirtualsToDoc(schema, el, virtuals, options);
    }
    return;
  }

  if (virtuals == null) {
    virtuals = Object.keys(schema.virtuals);
  }
  for (const virtual of virtuals) {
    const path = Array.isArray(virtual) ? virtual : virtual.indexOf('.') === -1 ? [virtual] : virtual.split('.');
    const pathKey = Array.isArray(virtual) ? virtual.join('.') : virtual;
    if (schema.virtuals[pathKey] == null) {
      continue;
    }
    const virtualType = schema.virtuals[pathKey];
    let cur = obj;
    for (let i = 0; i < path.length - 1; ++i) {
      // A nested path can be null or missing in a POJO, unlike in a document
      cur[path[i]] = cur[path[i]] ?? {};
      cur = cur[path[i]];
    }
    let val = virtualType.applyGetters(cur[path[path.length - 1]], obj);
    const isPopulateVirtual =
      virtualType.options?.ref || virtualType.options?.refPath;
    if (!options?.skipPopulateVirtuals && isPopulateVirtual && val === undefined) {
      if (virtualType.options.justOne) {
        val = null;
      } else {
        val = [];
      }
    }
    cur[path[path.length - 1]] = val;
  }
}
