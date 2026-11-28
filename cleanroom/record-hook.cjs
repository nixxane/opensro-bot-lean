'use strict';
// Spec side only. Replays the worker-hook and Display scenarios through TSK's Hook and Display in the
// current build (as shipped) and saves what they did to vectors/hook.json.
//   node cleanroom/record-hook.cjs
const fs = require('fs');
const path = require('path');
const { run, scenarios } = require('./hook-harness.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const i = built.indexOf('const Hook =');
const j = built.indexOf('// core-world: clean-room', i);
if (i < 0 || j < 0 || built.indexOf('const Hook =', i + 1) >= 0) throw new Error('Hook/Display not found once');
const source = built.slice(i, j);
if (source.includes('clean-room implementation')) throw new Error('the build already uses the clean-room parts; record from a reference build');
const out = {};
for (const [name, steps] of Object.entries(scenarios)) {
  const json = JSON.parse(JSON.stringify(steps));
  out[name] = { steps: json, obs: run(source, json) };
}
fs.writeFileSync(path.join(__dirname, 'vectors', 'hook.json'), JSON.stringify(out) + '\n');
console.log('Recorded', Object.keys(out).length, 'scenarios,', Object.values(out).reduce((n, s) => n + s.steps.length, 0), 'steps');
