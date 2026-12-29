'use strict';

module.exports = class ModifiedPathsSnapshot {
  constructor(subdocSnapshot, activePaths, version, primitiveAtomics) {
    this.subdocSnapshot = subdocSnapshot;
    this.activePaths = activePaths;
    this.version = version;
    this.primitiveAtomics = primitiveAtomics;
  }
};
