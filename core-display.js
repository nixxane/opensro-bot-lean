// core-display: clean-room implementation (see cleanroom/spec/hook.md)
// Display rewriters change what the game is shown without touching the bot's own mirror.

const Display = {
  rewriters: [],
  gameplayRewriters: [],

  add(name, fn) {
    this.rewriters.push({ name, fn });
  },

  addGameplay(name, fn) {
    this.gameplayRewriters.push({ name, fn });
  },

  run(list, value) {
    let out = value;
    for (const { name, fn } of list) {
      try {
        const next = fn(out, value);
        if (next !== null && typeof next === 'object') out = next;
      } catch (error) {
        Log.warn('Display rewriter error (' + name + '): ' + (error && error.message ? error.message : error));
      }
    }
    return out;
  },

  apply(entity) {
    return this.run(this.rewriters, entity);
  },

  applyGameplay(state) {
    return this.run(this.gameplayRewriters, state);
  },
};
