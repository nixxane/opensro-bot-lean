'use strict';
// Checks the clean-room command layer and Ticker against vectors/commands.json.
//   node cleanroom/test/commands.test.cjs [name filter]
const fs = require('fs');
const path = require('path');
const { runCommands, runTicker } = require('../cmd-harness.cjs');

const root = path.resolve(__dirname, '..', '..');
const source = ['core-commands.js', 'core-ticker.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vectors', 'commands.json'), 'utf8'));
const filter = process.argv[2] || '';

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
const check = (name, expected, actual, describe) => {
  total++;
  const n = expected.findIndex((o, i) => JSON.stringify(o) !== JSON.stringify(actual[i]));
  if (n < 0 && expected.length === actual.length) { console.log('PASS ' + name); return; }
  failed++;
  const out = [];
  diff(expected[n], actual[n], 'obs', out);
  console.log(`FAIL ${name}: first difference at step ${n}${describe ? ' (' + describe(n) + ')' : ''}`);
  for (const line of out) console.log('  ' + line.slice(0, 400));
};
for (const [name, { steps, obs }] of Object.entries(v.commands)) {
  if (!('commands: ' + name).includes(filter)) continue;
  let actual;
  try { actual = runCommands(source, steps); } catch (e) { total++; failed++; console.log(`FAIL commands: ${name}\n  could not run: ${e && e.stack}`); continue; }
  check('commands: ' + name, obs, actual, n => JSON.stringify(steps[n]).slice(0, 200));
}
for (const [name, { scenario, obs }] of Object.entries(v.ticker)) {
  if (!('ticker: ' + name).includes(filter)) continue;
  let actual;
  try { actual = runTicker(source, scenario); } catch (e) { total++; failed++; console.log(`FAIL ticker: ${name}\n  could not run: ${e && e.stack}`); continue; }
  check('ticker: ' + name, [obs], [actual], () => JSON.stringify(scenario).slice(0, 200));
}
console.log(`${total - failed}/${total} scenarios match`);
process.exit(failed ? 1 : 0);
