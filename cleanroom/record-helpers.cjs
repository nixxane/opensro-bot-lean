'use strict';
// Spec side only. Records what the helpers in the current build (TSK's reference code, as shipped)
// do, into vectors/helpers.json. Run before the swap; the implementation side never runs or reads this.
//   node cleanroom/record-helpers.cjs
const fs = require('fs');
const path = require('path');
const { probe } = require('./harness.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
const settingsHead = fs.readFileSync(path.join(root, 'lean-settings.js'), 'utf8').split('\n')[0];

function slice(start, end) {
  const i = built.indexOf(start);
  if (i < 0 || built.indexOf(start, i + 1) >= 0) throw new Error('start marker not unique: ' + start);
  const j = built.indexOf(end, i);
  if (j < 0) throw new Error('end marker missing: ' + end);
  return built.slice(i, j);
}

const source = [
  slice('const now = ', settingsHead),
  slice('const SECTOR = ', 'const Hook = '),
  slice('const isAttackableMob', 'const Combat = '),
].join('\n');
if (source.includes('core-helpers: clean-room')) throw new Error('the build already uses the clean-room helpers; record from a reference build');

probe(source).then((out) => {
  const file = path.join(__dirname, 'vectors', 'helpers.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out) + '\n');
  console.log('Recorded', Object.keys(out).length, 'probe groups to', path.relative(root, file));
});
