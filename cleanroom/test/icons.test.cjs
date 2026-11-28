'use strict';
// Checks the clean-room icon loader against vectors/icons.json.
//   node cleanroom/test/icons.test.cjs [name filter]
const fs = require('fs');
const path = require('path');
const { run } = require('../icons-harness.cjs');

const root = path.resolve(__dirname, '..', '..');
const source = fs.readFileSync(path.join(root, 'core-icons.js'), 'utf8');
const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vectors', 'icons.json'), 'utf8'));
const filter = process.argv[2] || '';

function diff(a, b, at, out) {
  if (out.length >= 8 || JSON.stringify(a) === JSON.stringify(b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`, out);
    if (!out.length) out.push(`${at}: same content, different key order`);
    return;
  }
  out.push(`${at}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`);
}
(async () => {
  let failed = 0, total = 0;
  for (const [name, { scenario, obs }] of Object.entries(v)) {
    if (!name.includes(filter)) continue;
    total++;
    let actual;
    try { actual = await run(source, scenario); } catch (e) { failed++; console.log(`FAIL ${name}\n  could not run: ${e && e.stack}`); continue; }
    if (JSON.stringify(actual) === JSON.stringify(obs)) { console.log('PASS ' + name); continue; }
    failed++;
    const out = [];
    for (const part of ['replies', 'log', 'ownCaches', 'ownSize', 'gameSize']) {
      const a = obs[part], b = actual[part];
      if (Array.isArray(a) && Array.isArray(b)) {
        const k = a.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(b[i]));
        if (k >= 0 || a.length !== b.length) { const at = k >= 0 ? k : Math.min(a.length, b.length); out.push(`${part}[${at}]: expected ${JSON.stringify(a[at])}, got ${JSON.stringify(b[at])}`); }
      } else diff(a, b, part, out);
    }
    console.log(`FAIL ${name}`);
    for (const line of out) console.log('  ' + line.slice(0, 500));
  }
  console.log(`${total - failed}/${total} scenarios match`);
  process.exit(failed ? 1 : 0);
})();
