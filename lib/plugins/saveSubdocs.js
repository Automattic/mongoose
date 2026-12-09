'use strict';

const Kareem = require('kareem');
const symbols = require('../schema/symbols');

/*!
 * ignore
 */

module.exports = function saveSubdocs(schema) {
  const unshift = true;

  schema.s.hooks.pre('save', false, saveSubdocsPreSave, null, unshift);
  schema.s.hooks.post('save', saveSubdocsPostSave, null, unshift);
  schema.s.hooks.pre('save', saveSubdocsPreDeleteOne);
  schema.s.hooks.post('save', saveSubdocsPostDeleteOne);
};


// A skip thrown from a subdoc's pre('save') or pre('deleteOne') should not skip the parent's save
function ignoreSkip(err) {
  if (!(err instanceof Kareem.skipWrappedFunction)) {
    throw err;
  }
}

// These hooks are deliberately not `async` so that they don't allocate a
// promise and force an extra microtask hop on every `save()` when there are
// no subdocuments. kareem only awaits hooks that return a promise.
function saveSubdocsPreSave() {
  if (this.$isSubdocument) {
    return;
  }

  const subdocs = this.$getAllSubdocs({ useCache: true });

  if (!subdocs.length) {
    return;
  }

  const options = this.$__.saveOptions;
  return Promise.all(subdocs.map(subdoc => subdoc._execDocumentPreHooks('save', options, [options]).catch(ignoreSkip))).then(() => {
    // Invalidate subdocs cache because subdoc pre hooks can add new subdocuments
    if (this.$__.saveOptions) {
      this.$__.saveOptions.__subdocs = null;
    }
  });
}

function saveSubdocsPostSave() {
  if (this.$isSubdocument) {
    return;
  }

  const subdocs = this.$getAllSubdocs({ useCache: true });

  if (!subdocs.length) {
    return;
  }

  const options = this.$__.saveOptions;
  const promises = [];
  for (const subdoc of subdocs) {
    promises.push(subdoc._execDocumentPostHooks('save', options));
  }

  return Promise.all(promises);
}

function saveSubdocsPreDeleteOne() {
  const removedSubdocs = this.$__.removedSubdocs;
  if (!removedSubdocs?.length) {
    return;
  }

  const options = this.$__.saveOptions;
  const promises = [];
  for (const subdoc of removedSubdocs) {
    promises.push(subdoc._execDocumentPreHooks('deleteOne', options).catch(ignoreSkip));
  }

  return Promise.all(promises);
}

function saveSubdocsPostDeleteOne() {
  const removedSubdocs = this.$__.removedSubdocs;
  if (!removedSubdocs?.length) {
    return;
  }

  const options = this.$__.saveOptions;
  const promises = [];
  for (const subdoc of removedSubdocs) {
    promises.push(subdoc._execDocumentPostHooks('deleteOne', options));
  }

  this.$__.removedSubdocs = null;
  return Promise.all(promises);
}


saveSubdocsPreSave[symbols.builtInMiddleware] = true;
saveSubdocsPreSave[symbols.skipOnSubdocuments] = true;
saveSubdocsPostSave[symbols.builtInMiddleware] = true;
saveSubdocsPostSave[symbols.skipOnSubdocuments] = true;
saveSubdocsPreDeleteOne[symbols.builtInMiddleware] = true;
saveSubdocsPreDeleteOne[symbols.skipOnSubdocuments] = true;
saveSubdocsPostDeleteOne[symbols.builtInMiddleware] = true;
saveSubdocsPostDeleteOne[symbols.skipOnSubdocuments] = true;
