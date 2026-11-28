'use strict';
// Shared harness for the clean-room Potion, Combat and Hunt. Runs scripted steps against an implementation
// on top of the clean-room helpers, World and Cmd, with stand-ins for the settings, stats, UI, sound, loot,
// restock and walk-back modules, and observes what each call does: its result, the commands that reach
// the game, the calls into the stand-ins, log lines, bus events and the objects' state.
// record-fight.cjs runs it on the reference build; test/fight.test.cjs on core-potion.js, core-combat.js, core-hunt.js.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { enc, makeEnv } = require('./harness.cjs');
const { dec } = require('./world-harness.cjs');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const deps = ['core-util.js', 'core-geometry.js', 'core-world.js'].map(read).join('\n');
const STUBS = `
const Display = { rewriters: [], gameplayRewriters: [], apply(e) { return e; }, applyGameplay(s) { return s; } };
const Hook = { post: null, guards: [], observers: [], NativeWorker: undefined };
Log.command = function () {};
const __calls = [];
const Settings = { profile: {}, saveProfile() { __calls.push(['Settings.saveProfile']); } };
const Stats = {
  potion(item) { __calls.push(['Stats.potion', item && item.slot]); },
  count(k) { __calls.push(['Stats.count', k]); },
  huntStart() { __calls.push(['Stats.huntStart']); }, huntStop() { __calls.push(['Stats.huntStop']); },
};
const UI = { toast(text, kind, ms) { __calls.push(['UI.toast', text, kind, ms]); return 'toast-result'; } };
const Sound = { play(s) { __calls.push(['Sound.play', s]); } };
const Loot = { reset() { __calls.push(['Loot.reset']); }, suspend() { __calls.push(['Loot.suspend']); } };
const Restock = { trip: null };
const WalkBack = { active: false, cancel() { __calls.push(['WalkBack.cancel']); return 'cancel-result'; } };`;
const after = ['core-commands.js', 'core-attackable.js'].map(read).join('\n');

function load(source) {
  const env = makeEnv();
  env.perf = 1000;
  const ctx = { W: { localStorage: env.localStorage }, performance: { now: () => env.perf }, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, console: env.console };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  vm.runInContext(deps + '\n' + STUBS + '\n' + after + '\n' + source +
    '\n;globalThis.__x = { World, Hook, Log, bus, Cmd, Settings, Restock, WalkBack, calls: __calls, Potion, Combat, Hunt };', ctx, { filename: 'fight.js' });
  return { env, ctx, x: ctx.__x };
}

// ------------------------------------------------------------------ fixtures
const LOCAL = 100;
const HP = 236 | (1 << 11), MP = 236 | (2 << 11), VIGOR = 236 | (3 << 11), CURE = 364 | (1 << 11), PETCURE = 364 | (7 << 11);
const ent = (gid, kind, o = {}) => ({ gid, kind, regionId: 0x5a87, x: 500, y: 0, z: 500, appearanceState: [1, 0, 0], name: 'Mob ' + gid, level: 20, attackFlags: 16, ...o });
const tip = (hp = 0, hpPct = 0, mp = 0, mpPct = 0) => ({ fields: { itemParam1_29c: hp, itemParam2_2a0: hpPct, itemParam3_2a4: mp, itemParam4_2a8: mpPct } });
function profile() {
  return {
    hunt: {
      center: { regionId: 0x5a87, x: 500, y: 0, z: 500 }, radius: 300, chase: 400,
      classes: { normal: true, champion: true, giant: true, party: false, unique: false, titan: false, elite: true },
      include: '', exclude: '', levelMin: 0, levelMax: 0, avoidKs: false, avoidKsScope: 'all', avoidKsBelow: 0,
      priority: 'nearest', targetTimeoutS: 10, playerAlert: { enabled: false, radius: 200, pause: false },
    },
    macro: {
      castGapMs: 250, buffs: [], imbue: null, imbueBeforeAttack: false, berserk: 'off', fallbackToNormal: true, minMpPct: 0, normalAttack: true,
      rotations: { normal: [{ id: 11, group: 1 }, { id: 21, group: 2 }], champion: [{ id: 31, group: 3 }], giant: [], unique: [{ id: 21, group: 2 }], party: [] },
    },
    potion: {
      enabled: true, delayMs: 500, prefer: { hp: 0, mp: 0, vigor: 0, cure: 0 },
      hp: { on: true, pct: 50 }, mp: { on: true, pct: 30 }, vigor: { on: false, hpPct: 20, mpPct: 20 }, cure: { on: true },
    },
  };
}
const catalog = [
  { id: 11, name: 'Slash', group: 1, level: 1, targetRequired: true, range: 50, mp: 20 },
  { id: 12, name: 'Slash II', group: 1, level: 2, targetRequired: true, range: 50, mp: 40, mpPercent: 5 },
  { id: 21, name: 'Burst', group: 2, level: 1, targetRequired: true, range: 300, mp: 10, mpPercent: 10 },
  { id: 31, name: 'Pierce', group: 3, level: 1, targetRequired: true, range: 0 },
  { id: 41, name: 'Guard', group: 4, level: 1, durationMs: 60000, mp: 30 },
  { id: 42, name: 'Bless', group: 5, level: 1, targetRequired: true, targets: 1, durationMs: 1000000 },
  { id: 43, name: 'Aim', group: 6, level: 1, targetRequired: true, targets: 2 },
  { id: 44, name: 'Imbue', group: 7, level: 1, mp: 5 },
  { id: 45, name: 'Aura', group: 8, level: 1 },
];
function world() {
  return {
    phase: 'world', failure: null, berserkGauge: 0, simOffset: 0,
    gp: {
      localGid: LOCAL, target: 0, targetPending: false, inventoryPending: false, pendingMoves: 0,
      pose: { regionId: 0x5a87, x: 500, y: 0, z: 500, angle: 0 },
      vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 0 }],
      skills: [11, 21, 31, 41, 42, 43, 44, 45], skillCooldowns: [], itemCooldowns: [], casts: [], buffSlots: [], attachedEffects: [],
      equipmentSlotCount: 13, inventorySlotCount: 45,
      inventory: [
        { slot: 13, typeFlags: HP, refObjId: 1, quantity: 5, tooltip: tip(100) },
        { slot: 14, typeFlags: HP, refObjId: 2, quantity: 3, tooltip: tip(50, 10) },
        { slot: 15, typeFlags: MP, refObjId: 3, tooltip: tip(0, 0, 80) },
        { slot: 16, typeFlags: VIGOR, refObjId: 4, quantity: 2, tooltip: tip(40, 0, 40) },
        { slot: 17, typeFlags: CURE, refObjId: 5, quantity: 1 },
        { slot: 18, typeFlags: PETCURE, refObjId: 6, quantity: 9 },
        { slot: 19, typeFlags: HP, refObjId: 7, quantity: 0, tooltip: tip(999) },
        { slot: 2, typeFlags: HP, refObjId: 8, quantity: 9, tooltip: tip(5000) },
      ],
      social: { members: [{ name: 'Friend' }] },
    },
    ents: [ent(LOCAL, 'player', { name: 'Me' }), ent(201, 'monster', { x: 520 }), ent(202, 'monster', { x: 700, name: 'Big Tiger', rarity: 4, level: 30 }),
      ent(203, 'monster', { x: 560, rarity: 1, name: 'Wolf' }), ent(204, 'monster', { x: 900 }), ent(205, 'monster', { x: 510, rarity: 3, name: 'Tiger Girl' }),
      ent(206, 'monster', { x: 530, attackFlags: 0 }), ent(300, 'player', { x: 600, name: 'Stranger' }), ent(301, 'player', { x: 520, name: 'Friend' }),
      ent(302, 'player', { x: 950, name: 'Far' }), ent(500, 'npc', { x: 505 })],
    catalog,
  };
}

function setWorld(World, w) {
  if ('phase' in w) World.phase = w.phase;
  if ('failure' in w) World.failure = w.failure;
  if ('berserkGauge' in w) World.berserkGauge = w.berserkGauge;
  if ('simOffset' in w) World.simOffset = w.simOffset;
  if ('gp' in w) World.gp = w.gp;
  if ('gpPatch' in w) World.gp = { ...World.gp, ...w.gpPatch };
  if ('vitals' in w) World.gp = { ...World.gp, vitals: w.vitals };
  if ('ents' in w) { World.ents.clear(); for (const e of w.ents) World.ents.set(e.gid, e); }
  if ('entPatch' in w) for (const e of w.entPatch) World.ents.set(e.gid, { ...(World.ents.get(e.gid) || {}), ...e });
  if ('despawn' in w) for (const g of w.despawn) World.ents.delete(g);
  if ('catalog' in w) { World.catalog.clear(); World.groups.clear(); for (const s of w.catalog) { World.catalog.set(s.id, s); if (!World.groups.has(s.group)) World.groups.set(s.group, []); World.groups.get(s.group).push(s); } }
  for (const key of ['attackers', 'hitByOthers', 'hitByUs', 'hpSeen']) if (key in w) { World[key].clear(); for (const [g, t] of w[key]) World[key].set(g, t); }
}
function setPath(obj, p, value) { const parts = p.split('.'); let o = obj; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = value; }

const short = (v) => crypto.createHash('sha1').update(JSON.stringify(enc(v))).digest('hex').slice(0, 10);
function mapState(m) { return m && typeof m.entries === 'function' ? [...m.entries()].map(([k, v]) => [enc(k), enc(v)]) : enc(m); }

function run(source, steps) {
  const { env, x } = load(source);
  const { World, Hook, Log, bus, Settings } = x;
  const posted = [];
  Hook.post = (m) => posted.push(m.command.command);
  const emits = [];
  const realEmit = bus.emit;
  bus.emit = function (ev, ...args) { if (ev !== 'command' && ev !== 'log') emits.push([ev, ...args.map(a => (a && typeof a === 'object' && 'gid' in a ? { gid: a.gid } : enc(a)))]); return realEmit.call(this, ev, ...args); };
  Settings.profile = profile();
  setWorld(World, world());
  x.Combat.init();
  const gpLabels = new WeakMap(); let gpN = 0;
  const gpTag = (g) => { if (!g || typeof g !== 'object') return enc(g); if (!gpLabels.has(g)) gpLabels.set(g, 'gp' + gpN++); return gpLabels.get(g); };
  const obs = [];
  for (const raw of steps) {
    const step = dec(raw);
    if (step.advance) { env.advance(step.advance); env.perf += step.advance; }
    if (step.world) setWorld(World, step.world);
    if (step.settings) for (const [p, v] of step.settings) setPath(Settings.profile, p, v);
    if ('walkBack' in step) x.WalkBack.active = step.walkBack;
    if ('trip' in step) x.Restock.trip = step.trip;
    if ('set' in step) for (const [p, v] of step.set) setPath(x, p, v); // e.g. Hunt.targetGid
    if ('simAt' in step) World.simOffset = step.simAt - env.perf; // the game clock reads simAt now
    if (step.ban) for (const [g, inMs] of step.ban) x.Hunt.ban.set(g, env.perf + inMs);
    if (step.seen) for (const [g, agoMs] of step.seen) x.Hunt.playerSeen.set(g, env.perf - agoMs);
    posted.length = emits.length = x.calls.length = 0;
    const lines = Log.lines.length;
    const o = { step: step.label || (step.call ? step.call[0] : step.emit ? 'emit ' + step.emit[0] : 'set') };
    if (step.emit) { try { bus.emit(step.emit[0], step.emit[1]); } catch (e) { o.emitThrew = String(e && e.message); } }
    if (step.call) {
      const [name, ...args] = step.call;
      const [objName, method] = name.split('.');
      const real = args.map(a => (a && typeof a === 'object' && '$hunt' in a ? x.Hunt[a.$hunt] : a && typeof a === 'object' && '$ent' in a ? World.ents.get(a.$ent) ?? (a.$ent === null ? null : { gid: a.$ent, kind: 'monster' }) : a));
      try {
        const r = x[objName][method](...real);
        o.ret = r && typeof r === 'object' && 'gid' in r ? { gid: r.gid } : enc(r);
        if (r && typeof r === 'object') o.retSame = { skills: r === World.gp?.skills, pose: r === World.gp?.pose, center: r === Settings.profile.hunt.center, settings: r === Settings.profile.hunt };
      } catch (e) { o.threw = e && e.constructor && e.constructor.name; }
    }
    o.posted = posted.map(enc);
    o.calls = x.calls.map(enc);
    o.emits = emits.slice();
    o.lines = Log.lines.slice(lines).map(l => [l.level, l.text]);
    const P = x.Potion, C = x.Combat, H = x.Hunt;
    o.potion = { lastUse: enc(P.lastUse), lock: enc({ ...P.lock }), warned: enc({ ...P.warned }) };
    o.combat = {
      lastCastAt: enc(C.lastCastAt), lastAttackAt: enc(C.lastAttackAt), lastCastId: enc(C.lastCastId), lastCastGid: enc(C.lastCastGid),
      lastCastState: gpTag(C.lastCastState), buffCastAt: mapState(C.buffCastAt), buffSeen: C.buffSeen && [...C.buffSeen].map(enc), stuck: mapState(C.stuck),
      fallback: enc(C.fallback), fallbackLogAt: enc(C.fallbackLogAt),
    };
    o.hunt = {
      running: enc(H.running), paused: enc(H.paused), state: enc(H.state), targetGid: enc(H.targetGid), targetSince: enc(H.targetSince), targetHpMark: enc(H.targetHpMark),
      selTries: enc(H.selTries), lootGid: enc(H.lootGid), revived: enc(H.revived), ban: mapState(H.ban), lootBan: mapState(H.lootBan), playerSeen: mapState(H.playerSeen),
      center: enc(Settings.profile.hunt.center), trip: enc(x.Restock.trip),
    };
    obs.push(o);
  }
  return obs;
}

// ------------------------------------------------------------------ scenarios
const E = (gid) => ({ $ent: gid });
const U = { $u: 1 };
const S = {};

S['declarations'] = [{ label: 'shape', call: ['Hunt.stateText'] }];

S['potion: choosing and counting'] = [
  { call: ['Potion.candidates', 'hp'] }, { call: ['Potion.candidates', 'mp'] }, { call: ['Potion.candidates', 'vigor'] }, { call: ['Potion.candidates', 'cure'] }, { call: ['Potion.candidates', 'other'] },
  { call: ['Potion.count', 'hp'] }, { call: ['Potion.count', 'mp'] }, { call: ['Potion.count', 'cure'] },
  { call: ['Potion.pick', 'hp'] }, { call: ['Potion.pick', 'mp'] }, { call: ['Potion.pick', 'vigor'] }, { call: ['Potion.pick', 'cure'] },
  { settings: [['potion.prefer.hp', 1]], call: ['Potion.pick', 'hp'] }, { settings: [['potion.prefer.hp', 2]], call: ['Potion.pick', 'hp'] }, { settings: [['potion.prefer.hp', 99]], call: ['Potion.pick', 'hp'] },
  { world: { vitals: [{ gid: LOCAL, hp: 100, maxHp: 10000, mp: 1, maxMp: 1 }] }, settings: [['potion.prefer.hp', 0]], call: ['Potion.pick', 'hp'] },
  { call: ['Potion.score', { tooltip: tip('12', '50', '7', 'x') }, 'hp', { maxHp: 200, maxMp: 100 }] },
  { call: ['Potion.score', { tooltip: tip(10, 0, 20, 10) }, 'mp', { maxHp: 200, maxMp: 100 }] },
  { call: ['Potion.score', { tooltip: tip(10, 0, 20, 10) }, 'vigor', { maxHp: 200, maxMp: 100 }] },
  { call: ['Potion.score', {}, 'hp', { maxHp: 200, maxMp: 100 }] },
  { world: { gpPatch: { inventory: [{ slot: 20, typeFlags: HP, tooltip: tip(5) }, { slot: 21, typeFlags: HP, tooltip: tip(5) }, { slot: 22, typeFlags: HP, tooltip: tip(5), quantity: -1 }] } }, call: ['Potion.pick', 'hp'] },
  { call: ['Potion.count', 'hp'] }, { world: { gpPatch: { inventory: [] } }, call: ['Potion.pick', 'hp'] },
];

S['potion: using and the tick'] = [
  { advance: 1000, call: ['Potion.use', 'hp'] }, { call: ['Potion.use', 'hp'] }, { advance: 899, call: ['Potion.use', 'hp'] }, { advance: 1, call: ['Potion.use', 'hp'] },
  { advance: 300, call: ['Potion.use', 'mp'] }, { advance: 300, call: ['Potion.use', 'cure'] }, { advance: 300, call: ['Potion.use', 'vigor'] },
  { advance: 1000, world: { gpPatch: { itemCooldowns: [{ category: 1, startedAtMs: 6000, durationMs: 5000 }] } }, call: ['Potion.use', 'hp'] },
  { world: { gpPatch: { itemCooldowns: [{ category: 4, startedAtMs: 6000, durationMs: 50000 }] } }, advance: 1000, call: ['Potion.use', 'cure'] },
  { world: { gpPatch: { itemCooldowns: [], inventory: [] } }, advance: 1000, call: ['Potion.use', 'hp'] }, { call: ['Potion.use', 'hp'] }, { advance: 59999, call: ['Potion.use', 'hp'] }, { advance: 2, call: ['Potion.use', 'hp'] }, { call: ['Potion.use', 'mp'] },
  { world: world(), advance: 1000, label: 'reset world' },
  { world: { gpPatch: { inventoryPending: true } }, call: ['Potion.use', 'hp'] },
  { world: { gpPatch: { inventoryPending: false } }, settings: [['potion.delayMs', 300]], advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 500, maxHp: 1000, mp: 400, maxMp: 500 }] }, advance: 1000, call: ['Potion.tick'] }, { advance: 299, call: ['Potion.tick'] }, { advance: 700, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 501, maxHp: 1000, mp: 150, maxMp: 500 }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 100, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 1 << 5 }] }, advance: 1000, call: ['Potion.tick'] },
  { settings: [['potion.vigor.on', true]], world: { vitals: [{ gid: LOCAL, hp: 100, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 1 << 5 }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 100, maxHp: 1000, mp: 90, maxMp: 500, abnormal: 1 << 5 }] }, settings: [['potion.mp.on', false]], advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 150, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 0 }] }, settings: [['potion.hp.on', false]], advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 1 << 4 }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 400, maxMp: 500, abnormal: (1 << 4) | (1 << 14) }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 400, maxMp: 500, abnormal: 1 << 5 }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 0, maxHp: 0 }], gpPatch: { progression: { stats: {} } } }, advance: 1000, call: ['Potion.tick'] },
  { world: { vitals: [{ gid: LOCAL, hp: 10, maxHp: 1000 }], entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, advance: 1000, call: ['Potion.tick'] },
  { world: { entPatch: [{ gid: LOCAL, appearanceState: [1] }], phase: 'reconnecting' }, advance: 1000, call: ['Potion.tick'] },
  { world: { phase: 'world' }, settings: [['potion.enabled', false]], advance: 1000, call: ['Potion.tick'] },
];

S['combat: failures, rejection keys, cast bookkeeping'] = [
  { call: ['Combat.failureKey', 11] }, { call: ['Combat.failureKey', 11, 201] }, { call: ['Combat.failureKey', 11, 0] },
  { call: ['Combat.resolve', null] }, { call: ['Combat.resolve', { id: 11, group: 1 }] }, { world: { gpPatch: { skills: [11, 12, 21] } }, call: ['Combat.resolve', { id: 11, group: 1 }] }, { call: ['Combat.resolve', { id: 99, group: 99 }] }, { call: ['Combat.resolve', { id: 21, group: 77 }] },
  { call: ['Combat.meta', 11] }, { call: ['Combat.meta', 99] },
  { call: ['Combat.mpOk', 11, { mp: 20, maxMp: 500 }] }, { call: ['Combat.mpOk', 11, { mp: 19, maxMp: 500 }] }, { call: ['Combat.mpOk', 21, { mp: 59, maxMp: 499 }] }, { call: ['Combat.mpOk', 21, { mp: 59, maxMp: 500 }] }, { call: ['Combat.mpOk', 99, { mp: 0, maxMp: 0 }] }, { call: ['Combat.mpOk', 31, { mp: 0, maxMp: 0 }] },
  { call: ['Combat.fail', 11] }, { advance: 100, call: ['Combat.fail', 11, 201] }, { call: ['Combat.fail', 11, 201] }, { call: ['Combat.fail', 11, 201] }, { call: ['Combat.fail', 11, 201] }, { call: ['Combat.fail', 11, 201] },
  { call: ['Combat.blocked', 11] }, { world: { gpPatch: { target: 201 } }, call: ['Combat.blocked', 21] }, { advance: 4900, call: ['Combat.blocked', 11] }, { advance: 1, call: ['Combat.blocked', 11] },
  { world: { gpPatch: { target: 202 } }, call: ['Combat.blocked', 11] }, { world: { gpPatch: { target: 201 } }, advance: 40000, call: ['Combat.blocked', 11] },
  { emit: ['cast', { caster: LOCAL, skill: 11, target: 999, results: [{ target: 201 }, {}] }] }, { call: ['Combat.blocked', 11] },
  { call: ['Combat.fail', 21, 202] }, { emit: ['cast', { caster: 300, skill: 21, target: 202 }] }, { emit: ['cast', { caster: LOCAL, skill: 21, target: 0, results: [] }] }, { emit: ['cast', { caster: LOCAL, skill: 21, target: 202 }] },
  { call: ['Combat.rejectionReady', 11, 0] }, { call: ['Combat.rejectionReady', 11, 201] }, { call: ['Combat.rejectionReady', 21, 201] }, { call: ['Combat.rejectionReady', 21, 202] }, { call: ['Combat.rejectionReady', 31, 201] }, { call: ['Combat.rejectionReady', 21, 999] },
  { world: { gpPatch: { targetPending: true } }, call: ['Combat.rejectionReady', 21, 201] }, { world: { gpPatch: { targetPending: false, pendingMoves: 2 } }, call: ['Combat.rejectionReady', 21, 201] }, { world: { gpPatch: { pendingMoves: 0, inventoryPending: true } }, call: ['Combat.rejectionReady', 21, 201] },
  { world: { gpPatch: { inventoryPending: false } }, call: ['Combat.busy'] }, { advance: 1000, call: ['Combat.cast', 21, 201] }, { call: ['Combat.busy'] }, { advance: 249, call: ['Combat.busy'] }, { advance: 1, call: ['Combat.busy'] },
  { settings: [['macro.castGapMs', U]], advance: 100, call: ['Combat.busy'] }, { world: { gpPatch: { targetPending: true } }, advance: 1000, call: ['Combat.busy'] },
  { world: { gpPatch: { targetPending: false, casts: [{ caster: LOCAL, receivedAtMs: 1e9 }] } }, call: ['Combat.busy'] }, { world: { gpPatch: { casts: [] } }, call: ['Combat.busy'] },
  { advance: 200, emit: ['notice', { key: 'UIIT_MSG_SKILL_USE_FAIL' }] }, { advance: 10, emit: ['notice', { key: 'SKILLUSEFAIL' }] }, { emit: ['notice', { key: 'OTHER' }] }, { emit: ['notice', null] }, { emit: ['notice', { key: 'SKILL_USEFAIL' }] },
  { advance: 2000, emit: ['notice', { key: 'SKILL_USE_FAIL' }] },
];

S['combat: silent rejection'] = [
  { world: { gpPatch: { target: 201 } } },
  { advance: 1000, call: ['Combat.cast', 21, 201] }, { advance: 600, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] },
  { advance: 150, call: ['Combat.cast', 21, 201] }, { advance: 10, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] }, { advance: 710, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] },
  { advance: 1000, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 21, 201] },
  { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 21, 202] },
  { advance: 6000, call: ['Combat.cast', 21, 201] }, { advance: 800, call: ['Combat.cast', 21, 201] },
  { advance: 800, world: { gpPatch: { skillCooldowns: [{ skill: 21, startedAtMs: 1e9, durationMs: 10 }] } }, call: ['Combat.cast', 21, 201] },
  { advance: 3000, world: { gpPatch: { skillCooldowns: [] } }, call: ['Combat.cast', 11, 201] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 11, 201] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 11, 201] },
  { advance: 3000, call: ['Combat.cast', 41, 0] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 41, 0] }, { advance: 800, world: { gpPatch: {} }, call: ['Combat.cast', 41, 0] },
  { advance: 3000, call: ['Combat.cast', 99, 201] }, { advance: 3000, call: ['Combat.cast', 11, 999] },
];

S['combat: stuck cache stays bounded'] = [
  { world: { gpPatch: { target: 201 } } },
  ...Array.from({ length: 270 }, (_, i) => ({ call: ['Combat.fail', 11, 1000 + i] })),
  { advance: 1000, call: ['Combat.cast', 21, 201] },
];

S['combat: buffs and imbue'] = [
  { settings: [['macro.buffs', [{ id: 41, group: 4, enabled: true }, { id: 42, group: 5, enabled: true, mode: 'hunt', refreshS: 10 }, { id: 43, group: 6, enabled: true }, { id: 45, group: 8, enabled: false }]]] },
  { advance: 1000, call: ['Combat.buffs', false] }, { advance: 300, call: ['Combat.buffs', false] }, { advance: 300, call: ['Combat.buffs', true] },
  { advance: 300, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 41, remainingMs: 2500, receivedAtMs: 0 } }] } }, call: ['Combat.buffs', true] },
  { advance: 300, call: ['Combat.buffs', true] }, { advance: 1500, call: ['Combat.buffs', true] },
  { advance: 300, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 41 } }, { state: 'active', effect: { gid: LOCAL, skill: 42, remainingMs: 20000, receivedAtMs: 1e9 } }] } }, call: ['Combat.buffs', true] },
  { advance: 300, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 41 } }] } }, call: ['Combat.buffs', true] },
  { advance: 3700, call: ['Combat.buffs', true] }, { advance: 51000, call: ['Combat.buffs', true] }, { advance: 300, world: { gpPatch: { buffSlots: [] } }, call: ['Combat.buffs', true] },
  { advance: 2000, call: ['Combat.buffs', true] },
  { world: { vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 10, maxMp: 500 }] }, advance: 60000, call: ['Combat.buffs', true] },
  { world: { gpPatch: { casts: [{ caster: LOCAL, receivedAtMs: 1e12 }] } }, call: ['Combat.buffs', true] },
  { world: { gpPatch: { casts: [] }, entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, call: ['Combat.buffs', true] },
  { world: { entPatch: [{ gid: LOCAL, appearanceState: [1] }] }, settings: [['macro.buffs', []]], call: ['Combat.buffs', true] },
  { call: ['Combat.imbue'] }, { settings: [['macro.imbue', { id: 44, group: 7 }]], advance: 1000, call: ['Combat.imbue'] }, { advance: 300, call: ['Combat.imbue'] }, { advance: 900, call: ['Combat.imbue'] },
  { advance: 300, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 44, remainingMs: 401, receivedAtMs: 1e9 } }] }, simOffset: 0 }, call: ['Combat.imbue'] },
  { world: { simOffset: 1e9 - 2300 - 0 }, advance: 1000, call: ['Combat.imbue'] },
  { settings: [['macro.imbue', { id: 99, group: 99 }]], call: ['Combat.imbue'] },
];

S['combat: berserk, rotations, fallback notes'] = [
  { call: ['Combat.berserk', 'normal'] }, { settings: [['macro.berserk', 'any']], call: ['Combat.berserk', 'normal'] }, { world: { berserkGauge: 5 }, call: ['Combat.berserk', 'normal'] },
  { advance: 2000, world: { entPatch: [{ gid: LOCAL, appearanceState: [1, 0, 1] }] }, call: ['Combat.berserk', 'normal'] },
  { world: { entPatch: [{ gid: LOCAL, appearanceState: [1, 0, 0] }] }, settings: [['macro.berserk', 'strong']], advance: 2000, call: ['Combat.berserk', 'normal'] },
  ...['champion', 'giant', 'party', 'unique', 'titan', 'elite'].map(c => ({ advance: 2000, call: ['Combat.berserk', c] })),
  { settings: [['macro.berserk', 'off']], advance: 2000, call: ['Combat.berserk', 'giant'] },
  { call: ['Combat.rotation', 'normal'] }, { call: ['Combat.rotation', 'giant'] }, { call: ['Combat.rotation', 'titan'] }, { call: ['Combat.rotation', 'elite'] },
  { settings: [['macro.fallbackToNormal', false]], call: ['Combat.rotation', 'giant'] }, { call: ['Combat.rotation', 'elite'] },
  { call: ['Combat.fallbackNote'] }, { call: ['Combat.noteFallback', { cooldown: 2, mp: 1 }, 3] }, { call: ['Combat.fallbackNote'] }, { advance: 8000, call: ['Combat.fallbackNote'] }, { advance: 1, call: ['Combat.fallbackNote'] }, { call: ['Combat.fallbackNote', true] },
  { advance: 10000, call: ['Combat.noteFallback', { lowMp: 1 }, 2] }, { call: ['Combat.fallbackNote'] }, { advance: 21000, call: ['Combat.noteFallback', {}, 2] }, { call: ['Combat.fallbackNote'] },
  { call: ['Combat.noteFallback', { unlearned: 1, blocked: 2, refused: 1 }, 0] }, { call: ['Combat.fallbackNote'] }, { call: ['Combat.noteFallback', { unlearned: 3, refused: 1, blocked: 1 }, 4] }, { call: ['Combat.fallbackNote'] },
];

S['combat: fighting'] = [
  { call: ['Combat.fight', E(201)] }, { call: ['Combat.fight', E(null)] },
  { world: { gpPatch: { target: 201 } }, advance: 1000, call: ['Combat.fight', E(201)] }, { advance: 300, call: ['Combat.fight', E(201)] }, { advance: 300, call: ['Combat.fight', E(201)] },
  { world: { gpPatch: { skillCooldowns: [{ skill: 21, startedAtMs: 0, durationMs: 1e12 }] } }, advance: 300, call: ['Combat.fight', E(201)] },
  { world: { gpPatch: { skillCooldowns: [{ skill: 21, startedAtMs: 0, durationMs: 1e12 }, { skill: 11, startedAtMs: 0, durationMs: 1e12 }] } }, advance: 2300, call: ['Combat.fight', E(201)] },
  { advance: 300, call: ['Combat.fight', E(201)] }, { advance: 1300, call: ['Combat.fight', E(201)] }, { advance: 1700, world: { hitByUs: [[201, 1e12]] }, call: ['Combat.fight', E(201)] },
  { world: { hitByUs: [] }, settings: [['macro.normalAttack', false]], advance: 3000, call: ['Combat.fight', E(201)] },
  { settings: [['macro.normalAttack', true], ['macro.minMpPct', 90]], world: { gpPatch: { skillCooldowns: [] } }, advance: 3000, call: ['Combat.fight', E(201)] },
  { settings: [['macro.minMpPct', 0], ['macro.imbueBeforeAttack', true], ['macro.imbue', { id: 44, group: 7 }]], advance: 3000, call: ['Combat.fight', E(201)] }, { advance: 300, call: ['Combat.fight', E(201)] },
  { world: { gpPatch: { target: 203, skills: [11, 44] } }, advance: 3000, call: ['Combat.fight', E(203)] }, { advance: 2000, call: ['Combat.fight', E(203)] },
  { settings: [['macro.imbueBeforeAttack', false], ['macro.berserk', 'any']], world: { berserkGauge: 5, gpPatch: { target: 202 } }, advance: 3000, call: ['Combat.fight', E(202)] },
  { world: { berserkGauge: 0, vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 5, maxMp: 500 }], gpPatch: { skills: [11, 21, 44] } }, advance: 3000, call: ['Combat.fight', E(202)] },
  { world: { gpPatch: { target: 201 } }, advance: 3000, call: ['Combat.fight', E(201)] },
  { world: { vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000, mp: 400, maxMp: 500 }] }, advance: 3000, call: ['Combat.fight', E(201)] },
  { world: { gpPatch: { target: 205 } }, advance: 3000, call: ['Combat.fight', E(205)] },
];

S['hunt: start, stop, toggle, center'] = [
  { call: ['Hunt.cfg'] }, { call: ['Hunt.knownSkillIds'] },
  { world: { phase: 'teleporting' }, call: ['Hunt.start'] }, { world: { phase: 'world' }, settings: [['hunt.center', null]], call: ['Hunt.start'] },
  { call: ['Hunt.start'] }, { call: ['Hunt.toggle'] }, { call: ['Hunt.stop'] }, { call: ['Hunt.toggle'] }, { trip: { to: 'town' }, call: ['Hunt.stop', 'out of potions'] },
  { walkBack: true, call: ['Hunt.toggle'] }, { walkBack: false, call: ['Hunt.toggle'] },
  { world: { entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, trip: { to: 'x' }, call: ['Hunt.stop', ''] },
  { set: [['Hunt.running', true]], world: { phase: 'reconnecting' }, call: ['Hunt.stop'] },
  { world: { phase: 'world', entPatch: [{ gid: LOCAL, appearanceState: [1] }], gpPatch: { pose: U } }, call: ['Hunt.setCenter'] },
  { world: { gpPatch: { pose: { regionId: 0x5a88, x: 1, y: 2, z: 3, angle: 9 } } }, call: ['Hunt.setCenter'] },
  { world: { gpPatch: { pose: U }, despawn: [LOCAL] }, call: ['Hunt.setCenter'] },
  { set: [['Hunt.paused', true], ['Hunt.targetGid', 201], ['Hunt.selTries', 2], ['Hunt.lootGid', 203], ['Hunt.revived', true]], world: { gpPatch: { pose: { regionId: 0x5a87, x: 5, y: 0, z: 5 } } }, call: ['Hunt.start'] },
];

S['hunt: bans, area, under attack, classes, anti-KS'] = [
  { call: ['Hunt.banned', { $hunt: 'ban' }, 201] },
  { call: ['Hunt.inArea', E(201)] }, { call: ['Hunt.inArea', E(204)] }, { settings: [['hunt.radius', 400]], call: ['Hunt.inArea', E(204)] }, { settings: [['hunt.center', null]], call: ['Hunt.inArea', E(204)] },
  { call: ['Hunt.underAttack'] }, { world: { attackers: [[201, 5000]] }, advance: 0, call: ['Hunt.underAttack'] }, { call: ['Hunt.underAttack', 100000] },
  { world: { attackers: [[201, 1000], [999, 1000]], simOffset: -0 }, call: ['Hunt.underAttack', 10000] }, { world: { simOffset: null }, call: ['Hunt.underAttack', 1e12] },
  { world: { simOffset: 0, attackers: [[206, 1000], [205, 1000]], entPatch: [{ gid: 205, appearanceState: [2] }] }, call: ['Hunt.underAttack', 1e12] },
  { world: { entPatch: [{ gid: 205, appearanceState: [1] }] }, call: ['Hunt.underAttack', 1e12] },
  ...[201, 202, 203, 205].map(g => ({ call: ['Hunt.classAllowed', E(g)] })),
  { world: { entPatch: [{ gid: 207, kind: 'monster', rarity: 1, rarityAuxIcon: 1, x: 520 }] }, call: ['Hunt.classAllowed', E(207)] },
  { call: ['Hunt.ksAvoids', E(201)] }, { settings: [['hunt.avoidKs', true]], world: { hitByOthers: [[201, 1000], [202, 1000], [207, 1000]], hitByUs: [] }, call: ['Hunt.ksAvoids', E(201)] },
  { call: ['Hunt.ksAvoids', E(201), 9000] }, { call: ['Hunt.ksAvoids', E(201), 8999] }, { world: { hitByUs: [[201, 500]] }, call: ['Hunt.ksAvoids', E(201), 8000] }, { world: { hitByUs: [[201, 600]] }, call: ['Hunt.ksAvoids', E(201), 8000] },
  { settings: [['hunt.avoidKsScope', 'minor']], world: { hitByUs: [] }, call: ['Hunt.ksAvoids', E(201)] }, { call: ['Hunt.ksAvoids', E(202)] }, { call: ['Hunt.ksAvoids', E(207)] },
  { settings: [['hunt.avoidKsBelow', 50]], call: ['Hunt.ksAvoids', E(202)] }, { world: { hpSeen: [[202, 1000], [207, 50]] }, call: ['Hunt.ksAvoids', E(202)] },
  { world: { entPatch: [{ gid: 202, maxHp: 1000 }] }, call: ['Hunt.ksAvoids', E(202)] }, { world: { hpSeen: [[202, 9000]] }, call: ['Hunt.ksAvoids', E(202)] }, { world: { hpSeen: [[202, 10000]] }, call: ['Hunt.ksAvoids', E(202)] },
  { world: { entPatch: [{ gid: 207, maxHp: 10 }] }, call: ['Hunt.ksAvoids', E(207)] }, { call: ['Hunt.ksAvoids', E(205)] }, { call: ['Hunt.ksAvoids', E(203)] },
  { world: { simOffset: null }, call: ['Hunt.ksAvoids', E(201)] },
];

S['hunt: choosing targets'] = [
  { call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.priority', 'attackers']], world: { attackers: [[204, 1000]] }, call: ['Hunt.chooseTarget'] }, { advance: 6000, call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.priority', 'lowhp']], world: { attackers: [], hpSeen: [[203, 10]], entPatch: [{ gid: 203, maxHp: 1000 }] }, call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.priority', 'nearest'], ['hunt.include', 'tiger, wolf']], call: ['Hunt.chooseTarget'] }, { settings: [['hunt.exclude', 'girl;wolf']], call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.include', ''], ['hunt.exclude', ''], ['hunt.levelMin', 25]], call: ['Hunt.chooseTarget'] }, { settings: [['hunt.levelMin', 0], ['hunt.levelMax', 19]], call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.levelMax', 0], ['hunt.chase', 15]], call: ['Hunt.chooseTarget'] }, { world: { attackers: [[204, 1e9]] }, settings: [['hunt.chase', 260]], call: ['Hunt.chooseTarget'] }, { settings: [['hunt.chase', 270]], call: ['Hunt.chooseTarget'] },
  { world: { attackers: [] }, settings: [['hunt.chase', 400], ['hunt.classes.normal', false], ['hunt.classes.champion', false]], call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.classes.normal', true], ['hunt.avoidKs', true]], world: { hitByOthers: [[201, 1e9]] }, call: ['Hunt.chooseTarget'] },
  { world: { gpPatch: { pose: U }, despawn: [LOCAL] }, call: ['Hunt.chooseTarget'] },
];

S['hunt: bans expire'] = [
  { world: { gpPatch: { target: 0 } } },
  { call: ['Hunt.engage', E(201)] }, { advance: 10, world: { gpPatch: { targetPending: true } }, call: ['Hunt.engage', E(201)] }, { world: { gpPatch: { targetPending: false } }, advance: 300, call: ['Hunt.engage', E(201)] },
  { advance: 300, call: ['Hunt.engage', E(201)] }, { advance: 300, call: ['Hunt.engage', E(201)] }, { advance: 300, call: ['Hunt.engage', E(201)] },
  { call: ['Hunt.chooseTarget'] }, { call: ['Hunt.banned', { $hunt: 'ban' }, 201] }, { call: ['Hunt.banned', { $hunt: 'lootBan' }, 201] },
  { advance: 59000, call: ['Hunt.chooseTarget'] }, { advance: 1000, call: ['Hunt.chooseTarget'] }, { advance: 1, call: ['Hunt.chooseTarget'] },
  { world: { gpPatch: { target: 203 } }, call: ['Hunt.engage', E(203)] }, { advance: 500, call: ['Hunt.engage', E(203)] },
];

S['hunt: current target and giving up'] = [
  { call: ['Hunt.currentTarget'] }, { set: [['Hunt.targetGid', 999]], call: ['Hunt.currentTarget'] }, { set: [['Hunt.targetGid', 206]], call: ['Hunt.currentTarget'] },
  { set: [['Hunt.targetGid', 201]], call: ['Hunt.currentTarget'] }, { advance: 5000, call: ['Hunt.currentTarget'] }, { world: { hpSeen: [[201, 400]] }, advance: 5000, call: ['Hunt.currentTarget'] },
  { advance: 10000, call: ['Hunt.currentTarget'] }, { advance: 1, call: ['Hunt.currentTarget'] }, { call: ['Hunt.currentTarget'] },
  { set: [['Hunt.targetGid', 201]], advance: 70000, call: ['Hunt.currentTarget'] }, { advance: 10001, call: ['Hunt.currentTarget'] },
  { set: [['Hunt.targetGid', 203]], world: { entPatch: [{ gid: 203, appearanceState: [2] }] }, call: ['Hunt.currentTarget'] },
];

S['hunt: player alert'] = [
  { call: ['Hunt.playerCheck'] }, { settings: [['hunt.playerAlert.enabled', true]], call: ['Hunt.playerCheck'] }, { call: ['Hunt.playerCheck'] },
  { settings: [['hunt.playerAlert.pause', true]], advance: 60000, call: ['Hunt.playerCheck'] }, { advance: 1, call: ['Hunt.playerCheck'] },
  { settings: [['hunt.playerAlert.radius', 50]], call: ['Hunt.playerCheck'] }, { settings: [['hunt.playerAlert.radius', 500]], world: { gpPatch: { social: U } }, advance: 61000, call: ['Hunt.playerCheck'] },
  { world: { entPatch: [{ gid: 303, kind: 'player', x: 510, name: undefined }] }, advance: 61000, call: ['Hunt.playerCheck'] },
];

S['hunt: state text'] = ['restock', 'idle', 'start', 'waiting', 'dead', 'manual', 'player', 'resting', 'standing', 'buff', 'loot', 'search', 'return', 'select', 'fight', 'lure', 'follow', ''].map(s => ({ set: [['Hunt.state', s]], call: ['Hunt.stateText'] }));

// Exact edges: boundaries, ties and windows the scenarios above don't pin down.
const far = [{ gid: 208, kind: 'monster', regionId: 0x5a87, x: 800, y: 0, z: 500, appearanceState: [1], attackFlags: 16, name: 'At range', level: 20 },
  { gid: 209, kind: 'monster', regionId: 0x5a87, x: 1600, y: 0, z: 500, appearanceState: [1], attackFlags: 16, name: 'Far attacker', level: 20 },
  { gid: 210, kind: 'monster', regionId: 0x5a87, x: 600, y: 0, z: 500, appearanceState: [1], attackFlags: 16, name: 'Half', level: 20, maxHp: 1000 },
  { gid: 211, kind: 'monster', regionId: 0x5a87, x: 480, y: 0, z: 500, appearanceState: [1], attackFlags: 16, name: 'Twin', level: 20 }];
S['edges: potion tick'] = [
  { world: { vitals: [{ gid: LOCAL, hp: 100, maxHp: 1000, mp: 400, maxMp: 500 }], gpPatch: { inventoryPending: true } }, advance: 2000, call: ['Potion.tick'] },
  { world: { gpPatch: { inventoryPending: false }, vitals: [{ gid: LOCAL, hp: 0, maxHp: 0, mp: 10, maxMp: 500 }] }, advance: 2000, call: ['Potion.tick'] },
  { world: { gpPatch: { inventoryPending: true, inventory: [] }, vitals: [{ gid: LOCAL, hp: 100, maxHp: 1000, mp: 400, maxMp: 500 }] }, advance: 70000, call: ['Potion.tick'] },
];
S['edges: combat'] = [
  { advance: 1000, world: { gpPatch: { target: 201 } }, call: ['Combat.cast', 21, 201] }, { emit: ['notice', { key: 'XSKILLUSE_FAILX' }] },
  { call: ['Combat.fail', 31] }, { call: ['Combat.blocked', 31] },
  { world: { entPatch: far, gpPatch: { target: 208 } }, call: ['Combat.rejectionReady', 21, 208] },
  { world: { gpPatch: { pose: { regionId: 0x5a87, x: 499.5, y: 0, z: 500, angle: 0 } } }, call: ['Combat.rejectionReady', 21, 208] },
  { world: { gpPatch: { pose: { regionId: 0x5a87, x: 500, y: 0, z: 500, angle: 0 }, target: 201 } }, settings: [['macro.castGapMs', U]], advance: 3000, call: ['Combat.cast', 11, 201] },
  { advance: 260, call: ['Combat.busy'] },
  { settings: [['macro.castGapMs', 0], ['macro.rotations.normal', [{ id: 11, group: 1 }]]], advance: 3000, call: ['Combat.fight', E(201)] },
  { advance: 50, call: ['Combat.fight', E(201)] }, { call: ['Combat.fallbackNote'] },
  { settings: [['macro.rotations.normal', []], ['macro.fallbackToNormal', false]], simAt: 100000, world: { hitByUs: [[201, 100000 - 2100]] }, advance: 1000, label: 'clock' },
  { set: [['Combat.lastAttackAt', 0]], call: ['Combat.fight', E(201)] }, { world: { hitByUs: [[201, 100000 - 2300]] }, call: ['Combat.fight', E(201)] },
];
S['edges: buffs and imbue timing'] = [
  { settings: [['macro.buffs', [{ id: 42, group: 5, enabled: true, mode: 'hunt' }]]], simAt: 50000, label: 'clock' },
  { world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 42, remainingMs: 100, receivedAtMs: 50000 } }] } }, call: ['Combat.buffs', false] }, { call: ['Combat.buffs', true] },
  { settings: [['macro.buffs', [{ id: 41, group: 4, enabled: true }]]], world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 41, remainingMs: 3500, receivedAtMs: 50000 } }] } }, simAt: 50000, advance: 1000, call: ['Combat.buffs', true] },
  { advance: 2000, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 41, remainingMs: 100, receivedAtMs: 50000 } }] } }, simAt: 50000, call: ['Combat.buffs', true] },
  { world: { gpPatch: { buffSlots: [] } }, advance: 1200, call: ['Combat.buffs', true] }, { advance: 400, call: ['Combat.buffs', true] },
  { settings: [['macro.imbue', { id: 44, group: 7 }]], advance: 2000, world: { gpPatch: { buffSlots: [{ state: 'active', effect: { gid: LOCAL, skill: 44, remainingMs: 450, receivedAtMs: 70000 } }] } }, simAt: 70000, call: ['Combat.imbue'] },
  { world: { gpPatch: { buffSlots: [] } }, advance: 2000, call: ['Combat.imbue'] }, { advance: 1100, call: ['Combat.imbue'] }, { advance: 200, call: ['Combat.imbue'] },
];
S['edges: hunt'] = [
  { ban: [[201, 5000]], call: ['Hunt.start'] }, { call: ['Hunt.banned', { $hunt: 'ban' }, 201] },
  { call: ['Hunt.knownSkillIds'] }, { call: ['Hunt.cfg'] },
  { ban: [[201, 0]], call: ['Hunt.banned', { $hunt: 'ban' }, 201] }, { ban: [[201, -1]], call: ['Hunt.banned', { $hunt: 'ban' }, 201] },
  { simAt: 200000, world: { attackers: [[201, 200000 - 5000]] }, call: ['Hunt.underAttack'] }, { advance: 1, call: ['Hunt.underAttack'] },
  { settings: [['hunt.avoidKs', true], ['hunt.avoidKsScope', 'minor'], ['hunt.avoidKsBelow', 50]], world: { hitByOthers: [[205, 1e12]], hpSeen: [[205, 10]], entPatch: [{ gid: 205, maxHp: 1000 }] }, call: ['Hunt.ksAvoids', E(205), 1e12] },
  { settings: [['hunt.avoidKs', false]], simAt: 300000, world: { attackers: [[205, 300000 - 5500]] }, call: ['Hunt.chooseTarget'] },
  { world: { attackers: [[204, 1e12]] }, settings: [['hunt.priority', 'attackers'], ['hunt.chase', 100]], call: ['Hunt.chooseTarget'] },
  { world: { entPatch: far, attackers: [[209, 1e12]] }, settings: [['hunt.chase', 800], ['hunt.radius', 300]], simAt: 1e12, call: ['Hunt.chooseTarget'] },
  { world: { attackers: [], hpSeen: [[201, 510], [210, 500]], entPatch: [{ gid: 201, maxHp: 1000 }] }, settings: [['hunt.priority', 'lowhp'], ['hunt.chase', 400]], call: ['Hunt.chooseTarget'] },
  { world: { hpSeen: [] }, settings: [['hunt.priority', 'nearest']], call: ['Hunt.chooseTarget'] },
  { settings: [['hunt.playerAlert.enabled', true]], seen: [[300, 60000], [301, 70000]], call: ['Hunt.playerCheck'] }, { seen: [[300, 60001]], call: ['Hunt.playerCheck'] },
  { world: { gpPatch: { target: 0, targetPending: true } }, set: [['Hunt.targetGid', 203], ['Hunt.selTries', 3]], call: ['Hunt.engage', E(203)] },
];

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296); }
function randomFight(seed, n) {
  const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
  const mobs = [201, 202, 203, 204, 205, 206];
  const steps = [{ settings: [['macro.buffs', [{ id: 41, group: 4, enabled: true }, { id: 42, group: 5, enabled: true, mode: 'hunt' }]], ['macro.imbue', { id: 44, group: 7 }], ['macro.berserk', 'strong'], ['hunt.avoidKs', true], ['hunt.avoidKsScope', 'minor'], ['hunt.avoidKsBelow', 40], ['hunt.playerAlert.enabled', true]] }];
  for (let i = 0; i < n; i++) {
    const s = { advance: Math.floor(r() * 900) };
    const roll = r();
    if (roll < 0.1) s.world = { gpPatch: { target: pick([0, ...mobs]), targetPending: r() < 0.15 } };
    else if (roll < 0.16) s.world = { vitals: [{ gid: LOCAL, hp: Math.floor(r() * 1000), maxHp: 1000, mp: Math.floor(r() * 500), maxMp: 500, abnormal: pick([0, 0, 16, 32, 16 | (1 << 14)]) }] };
    else if (roll < 0.2) s.world = { berserkGauge: Math.floor(r() * 6) };
    else if (roll < 0.25) s.world = { gpPatch: { skillCooldowns: r() < 0.5 ? [] : [{ skill: pick([11, 21, 31, 41]), startedAtMs: 1000 + Math.floor(r() * 1e5), durationMs: 2000 }] } };
    else if (roll < 0.3) s.world = { hitByOthers: [[pick(mobs), Math.floor(r() * 1e5)]], attackers: r() < 0.5 ? [] : [[pick(mobs), Math.floor(r() * 1e5)]], hpSeen: [[pick(mobs), Math.floor(r() * 3) * 300]] };
    else if (roll < 0.33) { s.emit = ['cast', { caster: pick([LOCAL, 300]), skill: pick([11, 21, 41]), target: pick(mobs) }]; steps.push(s); continue; }
    else if (roll < 0.35) { s.emit = ['notice', { key: 'SKILL_USE_FAIL' }]; steps.push(s); continue; }
    else if (roll < 0.38) s.world = { entPatch: [{ gid: pick(mobs), appearanceState: [pick([1, 1, 2])] }] };
    const c = pick(['Combat.fight', 'Combat.fight', 'Combat.buffs', 'Combat.imbue', 'Hunt.chooseTarget', 'Hunt.engage', 'Hunt.currentTarget', 'Potion.tick', 'Hunt.playerCheck', 'Hunt.underAttack']);
    if (c === 'Combat.fight' || c === 'Hunt.engage') s.call = [c, E(pick(mobs))];
    else if (c === 'Combat.buffs') s.call = [c, r() < 0.5];
    else if (c === 'Hunt.currentTarget') { s.set = [['Hunt.targetGid', r() < 0.5 ? pick(mobs) : 0]]; s.call = [c]; }
    else s.call = [c];
    steps.push(s);
  }
  return steps;
}
S['random 1'] = randomFight(21, 300);
S['random 2'] = randomFight(22, 300);

module.exports = { run, scenarios: S };
