'use strict';
// Checks the clean-room helpers against the recorded answer key.
//   node cleanroom/test/helpers.test.cjs
const fs = require('fs');
const path = require('path');
const { probe } = require('../harness.cjs');

const root = path.resolve(__dirname, '..', '..');
const files = ['core-util.js', 'core-geometry.js', 'core-attackable.js'];
const source = files.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const expected = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vectors', 'helpers.json'), 'utf8'));

function diff(a, b, at, out) {
  if (out.length >= 12) return;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${at}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`); return; }
    if (JSON.stringify(Object.keys(a)) !== JSON.stringify(Object.keys(b)) && !Array.isArray(a)) out.push(`${at}: keys expected ${JSON.stringify(Object.keys(a))}, got ${JSON.stringify(Object.keys(b))}`);
    for (const k of keys) diff(a[k], b[k], `${at}.${k}`, out);
    return;
  }
  out.push(`${at}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`);
}

probe(source).then((actual) => {
  let failed = 0;
  for (const group of Object.keys(expected)) {
    const out = [];
    diff(expected[group], actual[group], group, out);
    if (out.length) { failed++; console.log('FAIL ' + group); for (const line of out) console.log('  ' + line.slice(0, 400)); }
    else console.log('PASS ' + group);
  }
  for (const group of Object.keys(actual)) if (!(group in expected)) console.log('NOTE unrecorded group ' + group);
  console.log(`${Object.keys(expected).length - failed}/${Object.keys(expected).length} groups match`);
  process.exit(failed ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
