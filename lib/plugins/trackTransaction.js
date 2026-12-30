'use strict';

const arrayAtomicsSymbol = require('../helpers/symbols').arrayAtomicsSymbol;
const sessionNewDocuments = require('../helpers/symbols').sessionNewDocuments;
const symbols = require('../schema/symbols');
const utils = require('../utils');

module.exports = function trackTransaction(schema) {
  schema.pre('save', trackTransactionPreSave);
  schema.pre('deleteOne', { document: true, query: false }, trackTransactionPreDeleteOne);
};

function trackTransactionPreSave() {
  const state = _getInitialState(this);
  if (state == null) {
    return;
  }

  // Record the changes that this `save()` writes, so `transaction()` can restore them
  // if the transaction is aborted or retried.
  for (const path of Object.keys(this.$__.activePaths.getStatePaths('modify'))) {
    state.modifiedPaths.add(path);
  }
  if (state.savedInAttempt) {
    // An earlier `save()` in this attempt reset change tracking, so add the current
    // atomics to the earlier ones.
    state.atomics = _mergeAtomicsMaps(this, state.atomics, _getAtomics(this));
  } else {
    // First `save()` in this attempt. Change tracking already contains the state that
    // `transaction()` restored from a previous attempt, so replace the atomics to avoid
    // duplicating them (gh-14848).
    state.atomics = _getAtomics(this);
  }
  state.savedInAttempt = true;
}

function trackTransactionPreDeleteOne() {
  const initialState = _getInitialState(this);
  if (initialState != null && !Object.hasOwn(initialState, 'isDeleted')) {
    initialState.isDeleted = this.$isDeleted();
  }
}

function _getInitialState(doc) {
  const session = doc.$session();
  if (session == null) {
    return null;
  }
  if (session.transaction == null || session[sessionNewDocuments] == null) {
    return null;
  }

  if (!session[sessionNewDocuments].has(doc)) {
    const initialState = {};
    if (doc.isNew) {
      initialState.isNew = true;
    }
    if (doc.$__schema.options.versionKey) {
      initialState.versionKey = doc.get(doc.$__schema.options.versionKey);
    }

    initialState.modifiedPaths = new Set(Object.keys(doc.$__.activePaths.getStatePaths('modify')));
    initialState.atomics = _getAtomics(doc);
    if (doc.$__.primitiveAtomics != null) {
      // Copy because `$inc()` in a later pre('save') hook modifies `primitiveAtomics` in place
      initialState.primitiveAtomics = { ...doc.$__.primitiveAtomics };
    }

    session[sessionNewDocuments].set(doc, initialState);
  }

  return session[sessionNewDocuments].get(doc);
}

function _getAtomics(doc, previous) {
  const pathToAtomics = new Map();
  previous = previous || new Map();

  const pathsToCheck = Object.keys(doc.$__.activePaths.init).concat(Object.keys(doc.$__.activePaths.modify));

  for (const path of pathsToCheck) {
    const val = doc.$__getValue(path);
    if (Array.isArray(val) &&
        utils.isMongooseDocumentArray(val) &&
        val.length &&
        val[arrayAtomicsSymbol] != null &&
        utils.hasOwnKeys(val[arrayAtomicsSymbol])) {
      const existing = previous.get(path) || {};
      pathToAtomics.set(path, mergeAtomics(existing, val[arrayAtomicsSymbol]));
    }
  }

  const dirty = doc.$__dirty();
  for (const dirt of dirty) {
    const path = dirt.path;

    const val = dirt.value;
    if (val?.[arrayAtomicsSymbol] != null && utils.hasOwnKeys(val[arrayAtomicsSymbol])) {
      const existing = previous.get(path) || {};
      pathToAtomics.set(path, mergeAtomics(existing, val[arrayAtomicsSymbol]));
    }
  }

  return pathToAtomics;
}

/*!
 * Combine the atomics from two `save()` calls in the same transaction attempt.
 * Returns a new Map, so neither `previous` nor `current` is modified.
 */

function _mergeAtomicsMaps(doc, previous, current) {
  const pathToAtomics = new Map(previous);
  for (const [path, atomics] of current) {
    const existing = previous.get(path);
    if (existing == null || !utils.hasOwnKeys(existing)) {
      pathToAtomics.set(path, atomics);
      continue;
    }
    const existingOps = Object.keys(existing);
    const ops = Object.keys(atomics);
    if (existingOps.length === 1 && ops.length === 1 && existingOps[0] === ops[0] && mergeableOps.has(ops[0])) {
      pathToAtomics.set(path, mergeAtomics(mergeAtomics({}, existing), atomics));
    } else {
      // MongoDB doesn't allow different operators on the same array, so `$set` the
      // whole array instead, like `MongooseArray#_registerAtomic()` does.
      pathToAtomics.set(path, { $set: doc.$__getValue(path) });
    }
  }
  return pathToAtomics;
}

const mergeableOps = new Set(['$push', '$addToSet', '$pullAll']);

function mergeAtomics(destination, source) {
  destination = destination || {};

  if (source.$pullAll != null) {
    destination.$pullAll = (destination.$pullAll || []).concat(source.$pullAll);
  }
  if (source.$push != null) {
    destination.$push = destination.$push || {};
    destination.$push.$each = (destination.$push.$each || []).concat(source.$push.$each);
  }
  if (source.$addToSet != null) {
    destination.$addToSet = (destination.$addToSet || []).concat(source.$addToSet);
  }
  if (source.$set != null) {
    destination.$set = Array.isArray(source.$set) ? [...source.$set] : Object.assign({}, source.$set);
  }

  return destination;
}

trackTransactionPreSave[symbols.builtInMiddleware] = true;
trackTransactionPreDeleteOne[symbols.builtInMiddleware] = true;
