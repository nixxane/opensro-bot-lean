'use strict';
// Spec side only. Replays the Restock scenarios through the Restock in the current build (restock.js
// up to build(), with the build's edits, as shipped) and saves what it did to vectors/restock.json.
//   node cleanroom/record-restock.cjs
const fs = require('fs');
const path = require('path');
const { run, scenarios } = require('./restock-harness.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const first = fs.readFileSync(path.join(root, 'restock.js'), 'utf8').split(/\r?\n/)[0];
const i = built.indexOf(first), j = built.indexOf('// core-hunt: clean-room', i);
if (i < 0 || j < 0) throw new Error('Restock not found in the build');
const source = built.slice(i, j);
if (source.includes('clean-room implementation')) throw new Error('the build already uses the clean-room Restock; record from a reference build');
(async () => {
  const out = {};
  for (const [name, steps] of Object.entries(scenarios)) {
    const json = JSON.parse(JSON.stringify(steps));
    out[name] = { steps: json, obs: await run(source, json) };
  }
  fs.writeFileSync(path.join(__dirname, 'vectors', 'restock.json'), JSON.stringify(out) + '\n');
  console.log('Recorded', Object.keys(out).length, 'scenarios,', Object.values(out).reduce((n, s) => n + s.steps.length, 0), 'steps');
})().catch(e => { console.error(e); process.exit(1); });
