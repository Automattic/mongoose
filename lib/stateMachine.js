
'use strict';

/**
 * Tracks which state each of a document's paths is in. The states are
 * `require`, `modify`, `init`, `default`, and `ignore`, and a path is in
 * at most one state at a time.
 *
 * Each state is an object whose keys are the paths in that state, or `null`
 * if no path has been in that state yet. There is no reverse map from path
 * to state, so changing a path's state looks for the path in each of the
 * other states. That's cheaper than keeping a second map in sync, because
 * most paths only ever enter one state.
 *
 * The transition methods are written out per state rather than generated, so
 * each one reads and writes a fixed property of `states`.
 *
 * @api private
 */

class StateMachine {
  constructor() {
    this.states = createStates();
  }

  require(path) {
    const states = this.states;
    let bucket = states.require;
    if (bucket === null) {
      bucket = states.require = {};
    } else if (bucket[path] === true) {
      return;
    }
    removePath(states, path);
    bucket[path] = true;
  }

  modify(path) {
    const states = this.states;
    let bucket = states.modify;
    if (bucket === null) {
      bucket = states.modify = {};
    } else if (bucket[path] === true) {
      return;
    }
    removePath(states, path);
    bucket[path] = true;
  }

  init(path) {
    const states = this.states;
    let bucket = states.init;
    if (bucket === null) {
      bucket = states.init = {};
    } else if (bucket[path] === true) {
      return;
    }
    removePath(states, path);
    bucket[path] = true;
  }

  default(path) {
    const states = this.states;
    let bucket = states.default;
    if (bucket === null) {
      bucket = states.default = {};
    } else if (bucket[path] === true) {
      return;
    }
    removePath(states, path);
    bucket[path] = true;
  }

  ignore(path) {
    const states = this.states;
    let bucket = states.ignore;
    if (bucket === null) {
      bucket = states.ignore = {};
    } else if (bucket[path] === true) {
      return;
    }
    removePath(states, path);
    bucket[path] = true;
  }

  /**
   * Returns true if `path` is in `state`.
   *
   * @param {string} state
   * @param {string} path
   * @return {boolean}
   * @api private
   */

  isInState(state, path) {
    const bucket = this.states[state];
    return bucket !== null && bucket[path] === true;
  }

  /**
   * Removes every path from every state except `state`.
   *
   * Replaces `states` rather than mutating it, so objects previously returned
   * from `getStatePaths()` are unaffected.
   *
   * @param {string} state
   * @api private
   */

  clearAllExcept(state) {
    const bucket = this.states[state];
    this.states = createStates();
    this.states[state] = bucket;
  }

  /**
   * Removes every path from `state`.
   *
   * @param {string} state
   * @api private
   */

  clear(state) {
    this.states[state] = null;
  }

  /**
   * Removes `path` from whatever state it is in.
   *
   * @param {string} path
   * @api private
   */

  clearPath(path) {
    removePath(this.states, path);
  }

  /**
   * Gets the paths for the given state, or empty object `{}` if none.
   *
   * @param {string} state
   * @return {object}
   * @api private
   */

  getStatePaths(state) {
    return this.states[state] ?? {};
  }

  /**
   * Returns true if at least one path is in `state`.
   *
   * @param {string} state
   * @return {boolean}
   * @api private
   */

  some(state) {
    const bucket = this.states[state];
    if (bucket === null) {
      return false;
    }
    for (const path in bucket) {
      return true;
    }
    return false;
  }

  /**
   * Returns a copy of this state machine.
   *
   * @return {StateMachine}
   * @api private
   */

  clone() {
    const result = new StateMachine();
    const states = this.states;
    const resultStates = result.states;
    if (states.require !== null) resultStates.require = { ...states.require };
    if (states.modify !== null) resultStates.modify = { ...states.modify };
    if (states.init !== null) resultStates.init = { ...states.init };
    if (states.default !== null) resultStates.default = { ...states.default };
    if (states.ignore !== null) resultStates.ignore = { ...states.ignore };
    return result;
  }
}

/*!
 * Create an empty `states` object. Every state is always present, so all
 * `states` objects share one shape.
 */

function createStates() {
  return { require: null, modify: null, init: null, default: null, ignore: null };
}

/*!
 * Remove `path` from whichever state it is in. A path is in at most one
 * state, so stop at the first match.
 */

function removePath(states, path) {
  if (states.init !== null && states.init[path] === true) {
    delete states.init[path];
  } else if (states.modify !== null && states.modify[path] === true) {
    delete states.modify[path];
  } else if (states.default !== null && states.default[path] === true) {
    delete states.default[path];
  } else if (states.require !== null && states.require[path] === true) {
    delete states.require[path];
  } else if (states.ignore !== null && states.ignore[path] === true) {
    delete states.ignore[path];
  }
}

module.exports = StateMachine;
