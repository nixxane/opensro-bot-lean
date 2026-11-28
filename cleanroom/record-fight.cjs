'use strict';
// Spec side only. Replays the Potion, Combat and Hunt scenarios through those parts of the current build
// (TSK's code plus the build's edits, as shipped) and saves what they did to vectors/fight.json.
//   node cleanroom/record-fight.cjs
const fs = require('fs');
const path = require('path');
const { run, scenarios } = require('./fight-harness.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const firstLine = (f) => fs.readFileSync(path.join(root, f), 'utf8').split(/\r?\n/)[0];
function slice(start, end) {
  const i = built.indexOf(start);
  if (i < 0 || built.indexOf(start, i + 1) >= 0) throw new Error('not found once: ' + start);
  const j = built.indexOf(end, i);
  if (j < 0) throw new Error('end not found: ' + end);
  return built.slice(i, j);
}
const source = [
  slice('const Potion =', firstLine('core-attackable.js')),
  slice('const Combat =', firstLine('restock.js')),
  slice('const Hunt =', firstLine('lean-clipper.js')),
].join('\n');
if (source.includes('clean-room implementation')) throw new Error('the build already uses the clean-room parts; record from a reference build');

const out = {};
for (const [name, steps] of Object.entries(scenarios)) {
  const json = JSON.parse(JSON.stringify(steps));
  out[name] = { steps: json, obs: run(source, json) };
}
fs.writeFileSync(path.join(__dirname, 'vectors', 'fight.json'), JSON.stringify(out) + '\n');
console.log('Recorded', Object.keys(out).length, 'scenarios,', Object.values(out).reduce((n, s) => n + s.steps.length, 0), 'steps');
