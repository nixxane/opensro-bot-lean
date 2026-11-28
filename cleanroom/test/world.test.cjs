'use strict';
// Checks the clean-room World mirror against the recorded answer key: every scenario in
// vectors/world.json, plus live captures in vectors/live/ when present.
//   node cleanroom/test/world.test.cjs [scenario name filter]
const fs = require('fs');
const path = require('path');
const { run } = require('../world-harness.cjs');

const root = path.resolve(__dirname, '..', '..');
const source = fs.readFileSync(path.join(root, 'core-world.js'), 'utf8');
const filter = process.argv[2] || '';
const sets = { ...JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vectors', 'world.json'), 'utf8')) };
const live = path.join(__dirname, '..', 'vectors', 'live');
if (fs.existsSync(live)) for (const f of fs.readdirSync(live).filter(f => f.endsWith('.json'))) sets['live: ' + f] = JSON.parse(fs.readFileSync(path.join(live, f), 'utf8'));

function diff(a, b, at, out) {
  if (out.length >= 8 || JSON.stringify(a) === JSON.stringify(b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`, out);
    if (!out.length) out.push(`${at}: same content, different key order: expected ${JSON.stringify(Object.keys(a))}, got ${JSON.stringify(Object.keys(b))}`);
    return;
  }
  out.push(`${at}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`);
}

let failed = 0, total = 0;
for (const [name, { steps, obs }] of Object.entries(sets)) {
  if (!name.includes(filter)) continue;
  total++;
  let actual;
  try { actual = run(source, steps); } catch (e) { failed++; console.log(`FAIL ${name}\n  could not run: ${e && e.stack}`); continue; }
  const n = obs.findIndex((o, i) => JSON.stringify(o) !== JSON.stringify(actual[i]));
  if (n < 0) { console.log('PASS ' + name); continue; }
  failed++;
  const out = [];
  diff(obs[n], actual[n], 'obs', out);
  console.log(`FAIL ${name}: first difference at step ${n} (${steps[n].op} at t=${steps[n].t})`);
  console.log('  input: ' + JSON.stringify(steps[n].data).slice(0, 300));
  for (const line of out) console.log('  ' + line.slice(0, 400));
}
console.log(`${total - failed}/${total} scenarios match`);
process.exit(failed ? 1 : 0);
