'use strict';
// Spec side only. Replays the World scenarios (and any live captures in cleanroom/traces/) through the
// World mirror in the current build (TSK's reference code, as shipped) and saves what it observed.
//   node cleanroom/record-world.cjs
// Synthetic results go to vectors/world.json (committed). Live captures hold character and player names,
// so their results go to vectors/live/ (git-ignored, like traces/).
const fs = require('fs');
const path = require('path');
const { run } = require('./world-harness.cjs');
const { scenarios } = require('./world-scenarios.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const start = 'const TRANSIENT_PHASES =', end = 'const MIN_GAP =';
const i = built.indexOf(start);
if (i < 0 || built.indexOf(start, i + 1) >= 0) throw new Error('World section not found once in the build');
// World ends where the next part begins: the capture module (lean-capture.js) or TSK's command layer.
const captureHead = fs.readFileSync(path.join(root, 'lean-capture.js'), 'utf8').split(/\r?\n/)[0];
const ends = [built.indexOf(captureHead, i), built.indexOf(end, i)].filter(n => n > 0);
const source = built.slice(i, Math.min(...ends));
if (source.includes('core-world: clean-room')) throw new Error('the build already uses the clean-room World; record from a reference build');

const out = {};
for (const [name, steps] of Object.entries(scenarios)) {
  const json = JSON.parse(JSON.stringify(steps)); // the stored form is what both sides replay
  out[name] = { steps: json, obs: run(source, json) };
}
fs.mkdirSync(path.join(__dirname, 'vectors'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'vectors', 'world.json'), JSON.stringify(out) + '\n');
console.log('Recorded', Object.keys(out).length, 'World scenarios,', Object.values(out).reduce((n, s) => n + s.steps.length, 0), 'steps');

const traces = path.join(__dirname, 'traces');
if (fs.existsSync(traces)) {
  fs.mkdirSync(path.join(__dirname, 'vectors', 'live'), { recursive: true });
  for (const f of fs.readdirSync(traces).filter(f => f.endsWith('.json'))) {
    const trace = JSON.parse(fs.readFileSync(path.join(traces, f), 'utf8'));
    const steps = trace.steps || trace;
    fs.writeFileSync(path.join(__dirname, 'vectors', 'live', f), JSON.stringify({ steps, obs: run(source, steps) }) + '\n');
    console.log('Recorded live trace', f + ':', steps.length, 'steps');
  }
}
