'use strict';
// Spec side only. Replays the Wardrobe scenarios through the Wardrobe core in the current build (the
// part build-wardrobe.py retains from TSK's code, as shipped) and saves what it did to vectors/wardrobe.json.
//   node cleanroom/record-wardrobe.cjs
const fs = require('fs');
const path = require('path');
const { run } = require('./wardrobe-harness.cjs');
const { scenarios } = require('./wardrobe-scenarios.cjs');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'lean-wardrobe-core.js'), 'utf8');
if (source.includes('clean-room implementation')) throw new Error('the wardrobe core is already the clean-room one; record from a reference build');
(async () => {
  const out = {};
  for (const [name, steps] of Object.entries(scenarios)) {
    const json = JSON.parse(JSON.stringify(steps));
    out[name] = { steps: json, obs: await run(source, json) };
  }
  fs.writeFileSync(path.join(__dirname, 'vectors', 'wardrobe.json'), JSON.stringify(out) + '\n');
  console.log('Recorded', Object.keys(out).length, 'scenarios,', Object.values(out).reduce((n, s) => n + s.steps.length, 0), 'steps');
})().catch(e => { console.error(e); process.exit(1); });
