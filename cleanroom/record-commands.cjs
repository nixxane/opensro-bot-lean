'use strict';
// Spec side only. Replays the command and ticker scenarios through TSK's command layer and Ticker in
// the current build (as shipped) and saves what they did to vectors/commands.json.
//   node cleanroom/record-commands.cjs
const fs = require('fs');
const path = require('path');
const { runCommands, runTicker, commandScenarios, tickerScenarios } = require('./cmd-harness.cjs');

const root = path.resolve(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'bot.lean.user.js'), 'utf8');
function slice(start, end) {
  const i = built.indexOf(start);
  if (i < 0 || built.indexOf(start, i + 1) >= 0) throw new Error('not found once: ' + start);
  return built.slice(i, built.indexOf(end, i));
}
const commands = slice('const MIN_GAP =', 'const Ticker =');
const ticker = slice('const Ticker =', 'const Potion =');
if ((commands + ticker).includes('clean-room implementation')) throw new Error('the build already uses the clean-room parts; record from a reference build');

const out = { commands: {}, ticker: {} };
for (const [name, steps] of Object.entries(commandScenarios)) {
  const json = JSON.parse(JSON.stringify(steps));
  out.commands[name] = { steps: json, obs: runCommands(commands + '\n' + ticker, json) };
}
for (const [name, sc] of Object.entries(tickerScenarios)) {
  const json = JSON.parse(JSON.stringify(sc));
  out.ticker[name] = { scenario: json, obs: runTicker(commands + '\n' + ticker, json) };
}
fs.writeFileSync(path.join(__dirname, 'vectors', 'commands.json'), JSON.stringify(out) + '\n');
console.log('Recorded', Object.keys(out.commands).length, 'command scenarios and', Object.keys(out.ticker).length, 'ticker scenarios');
