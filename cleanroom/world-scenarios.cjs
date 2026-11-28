'use strict';
// Synthetic input for the World mirror: hand-written scenarios for each behaviour, plus seeded random
// sequences. Shapes follow what the game's simulation worker posts to the page. Plain JSON steps;
// {$u:1} stands for undefined (a key a gameplay delta removes).
const U = { $u: 1 };
const LOCAL = 100;

const ent = (gid, kind, o = {}) => ({ gid, kind, regionId: 0x5a87, x: 500, y: 0, z: 500, appearanceState: [1], ...o });
const catalog = [
  { id: 11, name: 'Blade I', group: 1, level: 1, cooldownGroup: 5 },
  { id: 12, name: 'Blade II', group: 1, level: 2, cooldownGroup: 5 },
  { id: 13, name: 'Blade III', group: 1, level: 3 },
  { id: 21, name: 'Guard', groupId: 2, level: 1 },
  { id: 22, name: 'Guard II', groupId: 2 },
  { id: 31, name: 'Lone' },
  { id: 32, group: 3, level: 0, cooldownGroup: 7 },
  { id: 33, group: 3, level: 0, name: 'Tie B' },
  null, { id: 'x' }, { name: 'no id' }, { id: NaN },
];
const gp = (o = {}) => ({
  localGid: LOCAL, target: 0,
  pose: { regionId: 0x5a87, x: 400, y: 0, z: 410, angle: 1.5 },
  vitals: [{ gid: LOCAL, hp: 800, mp: 300, maxHp: 1000, maxMp: 600, abnormal: 0 }, { gid: 201, hp: 50, maxHp: 200 }],
  progression: { stats: { maxHp: 1100, maxMp: 650 } },
  inventorySlotCount: 45, equipmentSlotCount: 13,
  inventory: [{ slot: 0, refObjId: 1 }, { slot: 13, refObjId: 2 }, { slot: 14, refObjId: 3 }, { slot: 14, refObjId: 3 }, { slot: 40, refObjId: 4 }],
  skills: [11, 12, 21, 31, 32],
  skillCatalog: catalog,
  skillCooldowns: [{ skill: 11, group: 5, startedAtMs: 9000, durationMs: 3000 }, { skill: 99, group: 7, startedAtMs: 9500, durationMs: 1000 }],
  itemCooldowns: [{ category: 1, startedAtMs: 9800, durationMs: 1000 }, { category: 2, startedAtMs: 9000, durationMs: 500 }],
  casts: [],
  buffSlots: [
    { state: 'active', effect: { gid: LOCAL, skill: 21, remainingMs: 60000, receivedAtMs: 9000 } },
    { state: 'departing', effect: { gid: LOCAL, skill: 31, remainingMs: 60000, receivedAtMs: 9000 } },
    { state: 'active', effect: { gid: 300, skill: 11, remainingMs: 60000, receivedAtMs: 9000 } },
    { state: 'active', effect: { gid: LOCAL, skill: 13 } },
    { state: 'active' },
  ],
  attachedEffects: [{ gid: LOCAL, skill: 32 }, { gid: 300, skill: 21 }],
  notices: [{ sequence: 1, text: 'a' }, { sequence: 2, text: 'b' }],
  chat: { lines: [{ sequence: 5, text: 'hi' }, { sequence: 'x', text: 'bad' }] },
  gmReplies: [{ sequence: 1, text: 'ok' }],
  social: { members: [{ name: 'Me' }], localName: 'Me' },
  shop: { open: true },
  error: null,
  ...o,
});
const batch = (...events) => ({ events });
const session = (phase, character) => (character === undefined ? { phase } : { phase, character });
const snap = (sim, extra = {}) => ({ sim, bytes: 16, type: 'ab', ...extra });

function enterWorld(t = 0) {
  return [
    { t: t + 1, op: 'session', data: session('connecting') },
    { t: t + 2, op: 'session', data: session('entering-world', 'Hero') },
    { t: t + 3, op: 'session', data: session('world', 'Hero') },
    { t: t + 4, op: 'snapshot', data: snap(10000) },
    { t: t + 5, op: 'batch', data: batch({ kind: 'bootstrap', value: { character: { name: 'Hero' } } }, { kind: 'gameplay', state: gp() }) },
    { t: t + 6, op: 'batch', data: batch(
      { kind: 'spawn', entity: ent(LOCAL, 'player', { movementMode: 1, heading: 2 }) },
      { kind: 'spawn', entity: ent(201, 'monster', { rarity: 4, maxHp: 200, attackFlags: 16 }) },
      { kind: 'spawn', entity: ent(202, 'monster', { rarity: 1, rarityAuxIcon: 1, maxHp: 300, x: 520 }) },
      { kind: 'spawn', entity: ent(203, 'monster', { regionId: 0x5a88, x: 10, maxHp: 0 }) },
      { kind: 'spawn', entity: ent(300, 'player', { x: 450 }) },
      { kind: 'spawn', entity: ent(400, 'cos', { ownerGid: LOCAL }) },
      { kind: 'spawn', entity: ent(401, 'cos', { ownerGid: 300 }) },
      { kind: 'spawn', entity: ent(500, 'npc', { appearanceState: [4] }) },
    ) },
  ];
}

const scenarios = {
  'enter world, every query': enterWorld(),

  'phases: transient keep gp, leaving drops it, resets clear world': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch({ kind: 'hp-seed', gid: 201, hp: 40 }) },
    { t: 21, op: 'session', data: session('reconnecting') },
    { t: 22, op: 'batch', data: batch() },
    { t: 23, op: 'batch', data: batch() },
    { t: 24, op: 'session', data: session('world') },
    { t: 25, op: 'session', data: { character: 'Hero' } },
    { t: 26, op: 'session', data: session('teleporting') },
    { t: 27, op: 'session', data: session('world', 'Other') },
    { t: 28, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ notices: [{ sequence: 3 }] }) }) },
    { t: 29, op: 'session', data: session('character-select') },
    { t: 30, op: 'session', data: session('signed-out', '') },
    { t: 31, op: 'session', data: session('world', 'Hero') },
    { t: 32, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ notices: [{ sequence: 2 }, { sequence: 4 }] }) }) },
    { t: 33, op: 'session', data: session('', 'Hero') },
    { t: 34, op: 'session', data: { phase: 'world', character: 7 } },
  ],

  'connecting after the world keeps gp': [
    ...enterWorld(),
    { t: 20, op: 'session', data: session('connecting') },
    { t: 21, op: 'session', data: session('entering-world') },
    { t: 22, op: 'session', data: session('world') },
    { t: 23, op: 'session', data: session('loading') },
  ],

  'never in world: leaving phases do not drop gp': [
    { t: 1, op: 'batch', data: batch({ kind: 'gameplay', state: gp() }) },
    { t: 2, op: 'session', data: session('character-select') },
    { t: 3, op: 'session', data: session('signed-out') },
    { t: 4, op: 'batch', data: batch() },
  ],

  'entities: spawn, state, death, despawn, display copies': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch(
      { kind: 'state', entity: ent(201, 'monster', { rarity: 4, maxHp: 200, appearanceState: [2] }) },
      { kind: 'state', entity: ent(201, 'monster', { rarity: 4, maxHp: 200, appearanceState: [2] }) },
      { kind: 'state', entity: ent(600, 'monster', { appearanceState: [2] }) },
      { kind: 'spawn', entity: ent(202, 'monster', { appearanceState: [2] }) },
      { kind: 'state', entity: ent(300, 'player', { appearanceState: undefined }) },
      { kind: 'state', entity: ent(300, 'player', { appearanceState: [2] }) },
      { kind: 'spawn', entity: { kind: 'monster' } },
      { kind: 'spawn' },
      { kind: 'state', entity: ent(0, 'monster') },
    ) },
    { t: 21, op: 'display', data: { ents: true, gp: false } },
    { t: 22, op: 'batch', data: batch({ kind: 'spawn', entity: ent(700, 'monster') }, { kind: 'gameplay', state: gp({ target: 201 }) }) },
    { t: 23, op: 'display', data: { ents: false, gp: true } },
    { t: 24, op: 'batch', data: batch({ kind: 'state', entity: ent(700, 'monster', { x: 9 }) }, { kind: 'gameplay', delta: true, state: { target: 700 } }) },
    { t: 25, op: 'display', data: { ents: false, gp: false } },
    { t: 26, op: 'batch', data: batch(
      { kind: 'despawn', gid: 201 }, { kind: 'despawn', gid: 201 }, { kind: 'despawn', gid: 12345 },
      { kind: 'hp-seed', gid: 202, hp: 5 }, { kind: 'despawn', gid: 202 },
    ) },
    { t: 27, op: 'batch', data: batch({ kind: 'travel', travel: { to: 'Jangan' } }, { kind: 'travel' }, { kind: 'mystery', gid: 1 }, {}) },
    { t: 28, op: 'batch', data: {} },
  ],

  'reset, bootstrap, hp and berserk events': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch(
      { kind: 'hp-seed', gid: 202, hp: 120 }, { kind: 'hp-refresh', gid: 203, hp: 0 }, { kind: 'hp-seed', gid: 300, hp: 'x' },
      { kind: 'hp-refresh', gid: 300, hp: { $num: 'NaN' } }, { kind: 'hp-seed', gid: 999, hp: 7 },
    ) },
    { t: 21, op: 'batch', data: batch({ kind: 'hp-revive', gid: 203 }, { kind: 'hp-revive', gid: 4242 }) },
    { t: 22, op: 'batch', data: batch({ kind: 'orb-gauge', value: 3 }, { kind: 'orb-gauge', value: '4' }, { kind: 'orb-gauge', value: { $num: 'Infinity' } }, { kind: 'orb-gauge', value: 0 }) },
    { t: 23, op: 'batch', data: batch({ kind: 'bootstrap', value: { character: { name: 'Hero' } } }, { kind: 'bootstrap', value: { character: { name: '' } } }, { kind: 'bootstrap', value: {} }, { kind: 'bootstrap' }) },
    { t: 24, op: 'batch', data: batch({ kind: 'reset', epoch: 7 }, { kind: 'spawn', entity: ent(800, 'monster') }) },
    { t: 25, op: 'batch', data: batch({ kind: 'reset' }, { kind: 'reset', epoch: null }, { kind: 'reset', epoch: 0 }) },
    { t: 26, op: 'batch', data: batch({ kind: 'level-up', gid: LOCAL }, { kind: 'level-up', gid: 300 }, { kind: 'level-up' }, { kind: 'level-up', gid: 0 }) },
  ],

  'casts: who hit whom, wrapped methods': [
    ...enterWorld(),
    { t: 20, op: 'wrap' },
    { t: 21, op: 'batch', data: batch(
      { kind: 'cast-finalize', cast: { caster: LOCAL, target: 201, results: [{ target: 202 }, null, { target: 201 }, {}] } },
      { kind: 'cast-finalize', cast: { caster: 201, target: LOCAL } },
      { kind: 'cast-finalize', cast: { caster: 202, target: 300, results: [{ target: LOCAL }] } },
      { kind: 'cast-finalize', cast: { caster: 203, target: 300 } },
      { kind: 'cast-finalize', cast: { caster: 300, target: 201, results: [{ target: 400 }, { target: 203 }] } },
      { kind: 'cast-finalize', cast: { caster: 400, target: 202 } },
      { kind: 'cast-finalize', cast: { caster: 401, target: 203, results: [{ target: 500 }] } },
      { kind: 'cast-finalize', cast: { caster: 9999, target: 201 } },
      { kind: 'cast-finalize', cast: { caster: 500, target: 201 } },
      { kind: 'cast-finalize' },
    ) },
    { t: 22, op: 'snapshot', data: snap(20000) },
    { t: 30, op: 'batch', data: batch({ kind: 'cast-finalize', cast: { caster: LOCAL, results: [{ target: 203 }] } }, { kind: 'gameplay', state: gp({ skillCatalog: catalog.slice(0, 4) }) }) },
    { t: 31, op: 'batch', data: batch({ kind: 'gameplay', delta: true, state: { target: 202 } }) },
  ],

  'casts before a clock and without a local character': [
    { t: 5, op: 'batch', data: batch({ kind: 'spawn', entity: ent(201, 'monster') }, { kind: 'spawn', entity: ent(300, 'player') }) },
    { t: 6, op: 'batch', data: batch(
      { kind: 'cast-finalize', cast: { caster: 201, target: 0 } },
      { kind: 'cast-finalize', cast: { caster: 300, target: 201 } },
      { kind: 'cast-finalize', cast: { caster: undefined, target: 201 } },
    ) },
  ],

  'gameplay: merge rules, deltas, sequences, errors': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch({ kind: 'gameplay', state: { localGid: LOCAL, notices: [{ sequence: 3 }, { sequence: 2 }, { sequence: 'n' }], chat: { lines: [{ sequence: 6 }, { sequence: 6 }] }, gmReplies: [{ sequence: 2 }, {}], error: 'busy' } }) },
    { t: 21, op: 'batch', data: batch({ kind: 'gameplay', state: { localGid: LOCAL, error: 'busy', social: null, shop: null } }) },
    { t: 22, op: 'batch', data: batch({ kind: 'gameplay', state: { localGid: LOCAL, error: 'other', social: { members: [] } } }) },
    { t: 23, op: 'batch', data: batch({ kind: 'gameplay', state: { localGid: LOCAL, error: '' } }) },
    { t: 24, op: 'batch', data: batch({ kind: 'gameplay', delta: true, state: { error: 'late', shop: U, social: U, notices: [{ sequence: 9 }] } }) },
    { t: 25, op: 'batch', data: batch({ kind: 'gameplay', delta: true, state: { skillCatalog: catalog.slice(4), vitals: U, pose: U } }) },
    { t: 26, op: 'batch', data: batch({ kind: 'gameplay', delta: false, state: { localGid: LOCAL } }) },
    { t: 27, op: 'batch', data: batch({ kind: 'gameplay', delta: 1, state: { target: 201 } }) },
    { t: 28, op: 'batch', data: batch({ kind: 'gameplay' }, { kind: 'gameplay', state: null }) },
    { t: 29, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ skillCatalog: [] }) }) },
    { t: 30, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ skillCatalog: null }) }) },
  ],

  'first gameplay is a delta': [
    { t: 1, op: 'batch', data: batch({ kind: 'gameplay', delta: true, state: { localGid: LOCAL, notices: [{ sequence: 1 }] } }) },
    { t: 2, op: 'batch', data: batch({ kind: 'gameplay', delta: true, state: { notices: [{ sequence: 2 }], error: 'x' } }) },
  ],

  'vitals, pose fallback, bag and death': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ pose: undefined, vitals: [{ gid: LOCAL, hp: 0, maxHp: 1000, mp: 'x', abnormal: -1 }], inventory: [], inventorySlotCount: 10, equipmentSlotCount: 0 }) }) },
    { t: 21, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ pose: { x: 'no' }, vitals: [{ gid: LOCAL, hp: 0, maxHp: 0 }], inventory: [{ slot: 20 }, { slot: 12 }], inventorySlotCount: 0, progression: undefined }) }) },
    { t: 22, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ pose: null, vitals: [], progression: { stats: {} } }) }, { kind: 'state', entity: ent(LOCAL, 'player', { movementMode: 4, appearanceState: [2], heading: undefined }) }) },
    { t: 23, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ vitals: undefined, inventory: undefined, localGid: 0, target: 999 }) }) },
    { t: 24, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ localGid: 300, target: 300 }) }) },
    { t: 25, op: 'failure', data: 'worker crashed' },
    { t: 26, op: 'failure', data: null },
  ],

  'cooldowns, casting and buffs over time': [
    ...enterWorld(),
    { t: 20, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ casts: [
      { caster: LOCAL, receivedAtMs: 9990 },
      { caster: LOCAL, receivedAtMs: 9990, results: [] },
    ] }) }) },
    { t: 21, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ casts: [
      { caster: LOCAL, receivedAtMs: 9990, results: [{ target: 1 }] }, { caster: 300 }, { caster: LOCAL, cancelledAtMs: 1 },
      { caster: LOCAL, resultOnly: true }, { caster: LOCAL, receivedAtMs: 'x' },
    ] }) }) },
    { t: 1000, op: 'batch', data: batch() },
    { t: 3000, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ casts: [{ caster: LOCAL, receivedAtMs: 6000 }, { caster: LOCAL, receivedAtMs: 7000 }] }) }) },
    { t: 3002, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 22, remainingMs: 2000, receivedAtMs: 10000 } }], attachedEffects: [{ gid: LOCAL, skill: 21 }] }) }) },
    { t: 3003, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 22, remainingMs: 2999.5, receivedAtMs: 10000 } }], attachedEffects: [] }) }) },
    { t: 3004, op: 'snapshot', data: snap(0, { bytes: 8 }) },
    { t: 3005, op: 'snapshot', data: snap(0, { type: 'u8' }) },
    { t: 3006, op: 'snapshot', data: { type: 'none', value: null } },
    { t: 3007, op: 'snapshot', data: snap({ $num: 'NaN' }) },
    { t: 3008, op: 'snapshot', data: snap(50000, { bytes: 64 }) },
    { t: 3009, op: 'batch', data: batch() },
  ],

  'no clock: cooldowns and buffs without a snapshot': [
    { t: 1, op: 'session', data: session('world', 'Hero') },
    { t: 2, op: 'batch', data: batch({ kind: 'gameplay', state: gp({ casts: [{ caster: LOCAL, receivedAtMs: 1 }] }) }, { kind: 'spawn', entity: ent(LOCAL, 'player') }) },
  ],
};

// Seeded random sequences over the same small world.
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296); }
function randomRun(seed, length) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const gids = [LOCAL, 201, 202, 203, 204, 300, 301, 400, 401, 500];
  const kinds = { 100: 'player', 300: 'player', 301: 'player', 400: 'cos', 401: 'cos', 500: 'npc' };
  const steps = [...enterWorld()];
  let t = 10;
  for (let i = 0; i < length; i++) {
    t += Math.floor(r() * 400);
    const roll = r();
    if (roll < 0.05) { steps.push({ t, op: 'session', data: session(pick(['world', 'world', 'reconnecting', 'teleporting', 'character-select', 'entering-world']), pick([undefined, 'Hero', 'Alt'])) }); continue; }
    if (roll < 0.08) { steps.push({ t, op: 'snapshot', data: snap(10000 + t + Math.floor(r() * 50)) }); continue; }
    const events = [];
    const n = 1 + Math.floor(r() * 6);
    for (let k = 0; k < n; k++) {
      const gid = pick(gids);
      const kind = kinds[gid] || 'monster';
      const e = r();
      if (e < 0.25) events.push({ kind: pick(['spawn', 'state']), entity: ent(gid, kind, { x: 400 + Math.floor(r() * 200), appearanceState: [pick([1, 1, 1, 2, 4])], rarity: pick([0, 1, 3, 4, 5, 6]), ownerGid: gid === 400 ? LOCAL : gid === 401 ? 300 : undefined, movementMode: pick([1, 4]), maxHp: 500 }) });
      else if (e < 0.33) events.push({ kind: 'despawn', gid });
      else if (e < 0.45) events.push({ kind: pick(['hp-seed', 'hp-refresh']), gid, hp: Math.floor(r() * 3) * 50 });
      else if (e < 0.48) events.push({ kind: 'hp-revive', gid });
      else if (e < 0.62) events.push({ kind: 'cast-finalize', cast: { caster: gid, target: pick(gids), results: r() < 0.5 ? [{ target: pick(gids) }] : undefined } });
      else if (e < 0.66) events.push({ kind: 'reset', epoch: r() < 0.5 ? undefined : Math.floor(r() * 9) });
      else if (e < 0.69) events.push({ kind: 'level-up', gid: pick([LOCAL, 300]) });
      else if (e < 0.72) events.push({ kind: 'orb-gauge', value: Math.floor(r() * 6) });
      else if (e < 0.86) events.push({ kind: 'gameplay', delta: true, state: { target: pick([0, ...gids]), vitals: [{ gid: LOCAL, hp: Math.floor(r() * 1000), maxHp: 1000, mp: 100, maxMp: 600 }, { gid: pick(gids), hp: Math.floor(r() * 2) * 100, maxHp: 400 }], notices: [{ sequence: Math.floor(t / 300) }], ...(r() < 0.2 ? { error: pick([null, 'busy', 'far']) } : {}), ...(r() < 0.1 ? { shop: U } : {}) } });
      else events.push({ kind: 'gameplay', state: gp({ target: pick([0, ...gids]), skills: r() < 0.5 ? [11, 12, 13] : [11, 21], skillCooldowns: [{ skill: pick([11, 12, 21]), group: pick([0, 5]), startedAtMs: 10000 + t - 500, durationMs: 1500 }], casts: r() < 0.5 ? [{ caster: LOCAL, receivedAtMs: 10000 + t - 100 }] : [] }) });
    }
    steps.push({ t, op: 'batch', data: batch(...events) });
  }
  return steps;
}
scenarios['random 1'] = randomRun(1, 120);
scenarios['random 2'] = randomRun(2, 120);
scenarios['random 3'] = randomRun(3, 200);

module.exports = { scenarios };
