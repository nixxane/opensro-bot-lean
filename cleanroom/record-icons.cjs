'use strict';
// Spec side only. Replays the icon loader scenarios through the loader in the current build (TSK's
// assetLoaderMain with the build's edits, as shipped) and saves what it did to vectors/icons.json.
//   node cleanroom/record-icons.cjs
const fs = require('fs');
const path = require('path');
const { run } = require('./icons-harness.cjs');
const { scenarios } = require('./icons-scenarios.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const i = built.indexOf('function assetLoaderMain(self)');
const next = fs.readFileSync(path.join(root, 'lean-icons.js'), 'utf8').split(/\r?\n/)[0];
const j = built.indexOf(next, i);
if (i < 0 || j < 0 || built.indexOf('function assetLoaderMain(self)', i + 1) >= 0) throw new Error('icon loader not found once');
const source = built.slice(i, j);
if (source.includes('clean-room implementation')) throw new Error('the build already uses the clean-room loader; record from a reference build');
(async () => {
  const out = {};
  for (const [name, sc] of Object.entries(scenarios)) {
    const json = JSON.parse(JSON.stringify(sc));
    out[name] = { scenario: json, obs: await run(source, json) };
  }
  fs.writeFileSync(path.join(__dirname, 'vectors', 'icons.json'), JSON.stringify(out) + '\n');
  console.log('Recorded', Object.keys(out).length, 'icon loader scenarios');
})().catch(e => { console.error(e); process.exit(1); });
