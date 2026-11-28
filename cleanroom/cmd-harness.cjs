'use strict';
// Shared harness for the clean-room command layer (MIN_GAP, Cmd, Manual) and Ticker. Runs scripted
// steps against an implementation on top of the clean-room helpers and World, with a fake worker hook,
// fake timers and a fake Worker/Blob, and observes everything they do.
// record-commands.cjs runs it on the reference build; test/commands.test.cjs on core-commands.js + core-ticker.js.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { enc, makeEnv } = require('./harness.cjs');
const { dec } = require('./world-harness.cjs');

const root = path.resolve(__dirname, '..');
const deps = ['core-util.js', 'core-geometry.js', 'core-world.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');

// What the worker hook offers the command layer (defined before it in the real script).
const HOOK_STUB = `
const Display = { rewriters: [], gameplayRewriters: [], apply(e) { return e; }, applyGameplay(s) { return s; } };
const Hook = { post: null, guards: [], observers: [], NativeWorker: undefined };
Log.command = function (command, text) { globalThis.__logged.push(['command', command, text]); };`;

function load(source) {
  const env = makeEnv();
  env.intervals = [];
  const setInterval = (fn, ms, ...a) => { const id = env.nextId++; env.intervals.push({ id, every: Number(ms) || 0, next: env.clock + (Number(ms) || 0), fn, a }); env.calls.push(['setInterval', ms]); return id; };
  const clearInterval = (id) => { env.intervals = env.intervals.filter(t => t.id !== id); };
  env.advance = (ms) => {
    const end = env.clock + ms;
    for (;;) {
      const due = [...env.timers.map(t => ({ t, at: t.at, kind: 'timeout' })), ...env.intervals.map(t => ({ t, at: t.next, kind: 'interval' }))]
        .filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.t.id - b.t.id)[0];
      if (!due) break;
      env.clock = due.at;
      env.perf = 1000 + env.clock;
      if (due.kind === 'timeout') { env.timers = env.timers.filter(t => t !== due.t); due.t.fn(...due.t.a); }
      else { due.t.next += Math.max(1, due.t.every); due.t.fn(...due.t.a); }
    }
    env.clock = end;
    env.perf = 1000 + env.clock;
  };
  env.perf = 1000;
  const ctx = {
    W: { localStorage: env.localStorage }, performance: { now: () => env.perf },
    setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, setInterval, clearInterval, console: env.console,
    __logged: [],
  };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  vm.runInContext(deps + '\n' + HOOK_STUB + '\n' + source + '\n;globalThis.__x = { World, Hook, Log, bus, Cmd: typeof Cmd === "undefined" ? undefined : Cmd, Manual: typeof Manual === "undefined" ? undefined : Manual, MIN_GAP: typeof MIN_GAP === "undefined" ? undefined : MIN_GAP, Ticker: typeof Ticker === "undefined" ? undefined : Ticker };', ctx, { filename: 'commands.js' });
  return { env, ctx, x: ctx.__x };
}

// ---------------------------------------------------------------- commands
const LOCAL = 100;
const ent = (gid, kind, o = {}) => ({ gid, kind, regionId: 0x5a87, x: 500, y: 0, z: 500, appearanceState: [1], name: 'E' + gid, ...o });
function baseWorld() {
  return {
    phase: 'world', failure: null, berserkGauge: 0, simOffset: 0,
    gp: {
      localGid: LOCAL, target: 0, targetPending: false, inventoryPending: false, pendingMoves: 0,
      pose: { regionId: 0x5a87, x: 400, y: 12.7, z: 410, angle: 300 },
      vitals: [{ gid: LOCAL, hp: 800, maxHp: 1000 }, { gid: 205, hp: 0, maxHp: 100 }],
      skills: [11, 12, 13, 14, 15],
      skillCooldowns: [{ skill: 12, startedAtMs: 1000, durationMs: 5000 }],
      inventory: [{ slot: 13, typeFlags: 236 | (1 << 11), name: 'HP potion' }, { slot: 14, typeFlags: 12 | 96 | 128 | (6 << 11), refObjId: 77 }, { slot: 15, typeFlags: 108, refObjId: 78 }, { slot: 16, typeFlags: 108, name: '' , refObjId: 0 }],
    },
    ents: [ent(LOCAL, 'player'), ent(201, 'monster'), ent(202, 'monster', { name: '' }), ent(203, 'ground-item', { name: 'Gold' }), ent(204, 'player'), ent(205, 'monster'), ent(206, 'monster', { appearanceState: [2] }), ent(207, 'npc')],
    catalog: [{ id: 11, name: 'Strike', targetRequired: true }, { id: 12, name: 'Cooling', targetRequired: true }, { id: 13, name: 'Self buff' }, { id: 14, name: 'Ground', groundTarget: true }, { id: 15, name: 'Res', targetRequired: true, targets: 128 }],
  };
}

// apply a world description onto World (fields assigned directly; Maps refilled in order)
function setWorld(World, w) {
  if ('phase' in w) World.phase = w.phase;
  if ('failure' in w) World.failure = w.failure;
  if ('berserkGauge' in w) World.berserkGauge = w.berserkGauge;
  if ('simOffset' in w) World.simOffset = w.simOffset;
  if ('gp' in w) World.gp = w.gp;
  if ('gpPatch' in w) World.gp = { ...World.gp, ...w.gpPatch };
  if ('ents' in w) { World.ents.clear(); for (const e of w.ents) World.ents.set(e.gid, e); }
  if ('entPatch' in w) for (const e of w.entPatch) World.ents.set(e.gid, { ...(World.ents.get(e.gid) || {}), ...e });
  if ('catalog' in w) { World.catalog.clear(); for (const s of w.catalog) World.catalog.set(s.id, s); }
}

function runCommands(source, steps) {
  const { env, ctx, x } = load(source);
  const { World, Hook, Log, bus } = x;
  const posted = [], guardArgs = [], emitted = [];
  let postMode = 'ok', guardMode = [];
  bus.on('command', (c) => emitted.push(c));
  const obs = [];
  const hookPost = (msg) => { if (postMode === 'throw') throw new Error('port closed'); posted.push(msg); };
  for (const raw of steps) {
    const step = dec(raw);
    if (step.advance) env.advance(step.advance);
    if (step.world) setWorld(World, step.world);
    if ('simAt' in step) World.simOffset = step.simAt - env.perf; // the game clock reads simAt now
    if ('post' in step) { postMode = step.post; Hook.post = step.post === null ? null : hookPost; }
    if (step.guards) {
      guardMode = step.guards;
      Hook.guards.length = 0;
      for (const g of guardMode) Hook.guards.push((w) => { guardArgs.push(w); if (g === 'throw') throw new Error('guard'); return g === 'block' ? true : g === 'truthy' ? 1 : g === 'zero' ? 0 : false; });
    }
    if (step.gap) Object.assign(x.MIN_GAP, step.gap);
    posted.length = guardArgs.length = emitted.length = ctx.__logged.length = 0;
    const linesBefore = Log.lines.length;
    const o = { step: step.label || (step.call ? step.call.join(' ') : step.observe ? 'observe' : 'set') };
    if (step.call) {
      const [name, ...args] = step.call;
      try { o.ret = enc(x.Cmd[name](...args)); } catch (e) { o.threw = e && e.constructor && e.constructor.name; }
    }
    if (step.observe) {
      for (const c of step.observe) { try { Hook.observers.forEach(fn => fn(c)); } catch (e) { o.observerThrew = true; } }
    }
    o.posted = posted.map(enc);
    o.guards = guardArgs.map(g => enc(g));
    const cmd = posted[0]?.command?.command;
    o.identity = posted.length ? {
      emittedSame: emitted[0] === cmd, loggedSame: ctx.__logged[0]?.[1] === cmd,
      guardSeesSame: guardArgs.length ? guardArgs[guardArgs.length - 1].command === cmd : null,
    } : null;
    o.emitted = emitted.length;
    o.logged = ctx.__logged.map(([k, c, t]) => [k, enc(t)]);
    o.lines = Log.lines.slice(linesBefore).map(l => [l.level, l.text]);
    o.cmd = { last: enc({ ...x.Cmd.last }), sent: x.Cmd.sent, historyLen: x.Cmd.history.length, historyLast: enc(x.Cmd.history[x.Cmd.history.length - 1]), historyFirst: enc(x.Cmd.history[0]) };
    o.manual = enc({ lastAt: x.Manual.lastAt, kind: x.Manual.kind });
    if (o.step === 'shape') {
      const want = ['ready', 'spaced', 'raw', 'entity', 'select', 'attack', 'canCast', 'skill', 'pickup', 'move', 'itemUse', 'action', 'berserk', 'release', 'rebirth', 'last', 'sent', 'history'];
      o.decl = { minGap: enc({ ...x.MIN_GAP }), cmd: Object.fromEntries(want.map(k => [k, typeof x.Cmd[k]])), history: Array.isArray(x.Cmd.history), last: enc({ ...x.Cmd.last }),
        manual: Object.keys(x.Manual).sort(), observers: x.Hook.observers.length, extensible: Object.isExtensible(x.Cmd) && Object.isExtensible(x.MIN_GAP) };
    }
    obs.push(o);
  }
  return obs;
}

const B = baseWorld;
const commandScenarios = {
  'declarations': [{ label: 'shape', world: B(), post: 'ok' }],
  'select': [
    { world: B(), post: 'ok' },
    { call: ['select', 201] }, { call: ['select', 202] }, { advance: 219, call: ['select', 202] }, { advance: 1, call: ['select', 202] },
    { world: { gpPatch: { target: 201 } }, call: ['select', 201] },
    { advance: 500, world: { gpPatch: { target: 0, targetPending: true } }, call: ['select', 204] },
    { world: { gpPatch: { targetPending: false } }, call: ['select', 203] }, { call: ['select', LOCAL] }, { call: ['select', 999] }, { call: ['select', 0] }, { call: ['select'] },
    { call: ['select', 207] }, { advance: 300, call: ['select', 206] },
    { advance: 300, world: { gp: null }, call: ['select', 201] },
  ],
  'readiness and the hook': [
    { world: B(), post: null, call: ['select', 201] },
    { post: 'ok', world: { phase: 'teleporting' }, call: ['select', 201] },
    { world: { phase: 'world', failure: 'crashed' }, call: ['select', 201] },
    { world: { failure: null, gpPatch: { localGid: 0 } }, call: ['action', 3] },
    { world: { gpPatch: { localGid: LOCAL } }, post: 'throw', call: ['select', 201] },
    { advance: 300, post: 'ok', guards: ['pass', 'block'], call: ['select', 201] },
    { advance: 300, guards: ['throw', 'pass'], call: ['select', 201] },
    { advance: 300, guards: ['truthy'], call: ['select', 202] },
    { advance: 300, guards: ['zero', 'throw'], call: ['select', 202] },
    { advance: 300, guards: [], call: ['raw', { kind: 'custom', a: 1 }] },
    { call: ['raw', { kind: 'custom', a: 2 }, 'Custom label'] },
    { call: ['raw', { kind: 'custom' }, ''] },
    { call: ['spaced', 'custom'] }, { call: ['spaced', 'never-sent'] }, { call: ['spaced', 'select'] }, { call: ['ready'] },
    { call: ['entity', 201] }, { call: ['entity', 0] }, { call: ['entity', 999] },
  ],
  'attack and mounted attack': [
    { world: B(), post: 'ok' },
    { call: ['attack', 201] }, { advance: 699, call: ['attack', 202] }, { advance: 1, call: ['attack', 202] },
    { advance: 700, call: ['attack', 203] }, { call: ['attack', 204] }, { call: ['attack', 205] }, { call: ['attack', 206] }, { call: ['attack', 999] },
    { world: { entPatch: [{ gid: LOCAL, mountedOn: 400 }] }, call: ['attack', 201] }, { advance: 10, call: ['attack', 202] },
    { advance: 700, world: { entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, call: ['attack', 201] },
  ],
  'skills': [
    { world: B(), post: 'ok' },
    { call: ['canCast', 11] }, { call: ['canCast', 12] }, { call: ['canCast', 13] }, { call: ['canCast', 14] }, { call: ['canCast', 0] }, { call: ['canCast', 99] }, { call: ['canCast', 16] },
    { call: ['skill', 11] }, { world: { gpPatch: { target: 201 } }, call: ['skill', 11] }, { advance: 119, call: ['skill', 13] }, { advance: 1, call: ['skill', 13] },
    { advance: 200, call: ['skill', 11, 202] }, { advance: 200, call: ['skill', 11, 206] }, { advance: 200, call: ['skill', 15, 206] }, { advance: 200, call: ['skill', 15, 999] },
    { advance: 200, call: ['skill', 11, 205] }, { advance: 200, call: ['skill', 12, 201] }, { advance: 200, call: ['skill', 14, 201] },
    { advance: 200, world: { gpPatch: { skills: [11, 12, 13, 14, 15, 16] } }, call: ['skill', 16] },
    { advance: 200, world: { gpPatch: { target: 0 } }, call: ['skill', 16, 201] },
    { advance: 200, world: { simOffset: 5100 }, call: ['skill', 12, 201] },
    { simAt: 5999.5, call: ['canCast', 12] }, { simAt: 6000, call: ['canCast', 12] }, { simAt: 6000.5, call: ['canCast', 12] },
    { advance: 200, world: { simOffset: null }, call: ['canCast', 12] },
    { advance: 200, world: { entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, call: ['skill', 13] },
  ],
  'pickup, item use, action, berserk, release, rebirth': [
    { world: B(), post: 'ok' },
    { call: ['pickup', 203] }, { call: ['pickup', 201] }, { advance: 349, call: ['pickup', 203] }, { advance: 1, call: ['pickup', 203] },
    { call: ['itemUse', 13] }, { advance: 220, call: ['itemUse', 14] }, { call: ['itemUse', 15] }, { advance: 220, call: ['itemUse', 16] }, { advance: 220, call: ['itemUse', 99] },
    { advance: 220, world: { gpPatch: { inventoryPending: true } }, call: ['itemUse', 13] },
    { world: { gpPatch: { inventoryPending: false, inventory: { $u: 1 } } }, call: ['itemUse', 13] },
    { call: ['action', 7] }, { call: ['action', 8] }, { advance: 700, call: ['action'] },
    { call: ['berserk'] }, { world: { berserkGauge: 4 }, call: ['berserk'] }, { world: { berserkGauge: 4.9 }, call: ['berserk'] }, { world: { berserkGauge: 5 }, call: ['berserk'] }, { advance: 1000, call: ['berserk'] }, { advance: 500, call: ['berserk'] },
    { call: ['release'] }, { world: { gpPatch: { target: 201 } }, call: ['release'] }, { call: ['release'] }, { advance: 600, world: { gpPatch: { targetPending: true } }, call: ['release'] },
    { call: ['rebirth', 1] }, { world: { entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, call: ['rebirth', 1] }, { advance: 2999, call: ['rebirth', 2] }, { advance: 1, call: ['rebirth', 2] },
    { advance: 3000, call: ['rebirth'] },
    { advance: 3000, call: ['pickup', 203] }, { call: ['itemUse', 15] }, { advance: 700, call: ['action', 1] }, { world: { berserkGauge: 9 }, advance: 2000, call: ['berserk'] },
  ],
  'moves': [
    { world: B(), post: 'ok' },
    { call: ['move', { regionId: 0x5a87, x: 100.9, z: -0.5, y: 3.99 }] },
    { advance: 549, call: ['move', { regionId: 0x5a87, x: 1, z: 1 }] }, { advance: 1, call: ['move', { regionId: 0x5a87, x: 1, z: 1 }] },
    ...[
      { regionId: 0x5a87, x: 1919.9, z: 0, angle: 70000.7 }, { regionId: 0x5a87, x: 1920, z: 0 }, { regionId: 0x5a87, x: -1, z: 0 }, { regionId: 0, x: 1, z: 1 }, { regionId: 65536, x: 1, z: 1 },
      { regionId: 65535.9, x: 1, z: 1 }, { regionId: '23175', x: '5', z: '6' }, { regionId: 0x8001, x: -5000, z: 40000 }, { regionId: 0x8001, x: -5000, z: 30000, y: -40000 },
      { regionId: 0x8001, x: 30000.5, z: -32767.9, angle: -5 }, { regionId: 0x5a87, x: { $num: 'NaN' }, z: 1 }, { regionId: 0x5a87, x: 5, z: 5, y: null, angle: null }, null, undefined, 0,
      { regionId: 4294967296 + 0x5a87, x: 1, z: 1 }, { regionId: 'abc', x: 1, z: 1 }, { regionId: 0x8001, x: 1, z: 1, y: 32767 }, { regionId: 0x8001, x: 1, z: 1, y: 32768 }, { regionId: 0x8001, x: -32768, z: 1 },
      { regionId: -1, x: 1, z: 1 }, { regionId: 0x5a87 | 0x10000, x: 1, z: 1 }, { regionId: 0x5a87, x: 5, z: 5, angle: 1.9 },
    ].map(d => ({ advance: 550, call: ['move', d] })),
    { advance: 550, world: { gpPatch: { pose: { $u: 1 } } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { gpPatch: { pendingMoves: 24 } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { gpPatch: { pendingMoves: 25 } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { gpPatch: { pendingMoves: new Array(25).fill(0) } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { gpPatch: { pendingMoves: new Array(3).fill(0) } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { gpPatch: { pendingMoves: { $u: 1 } } }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
    { advance: 550, world: { entPatch: [{ gid: LOCAL, appearanceState: [2] }] }, call: ['move', { regionId: 0x5a87, x: 5, z: 5 }] },
  ],
  'gaps: unknown kinds, added kinds, history cap': [
    { world: B(), post: 'ok' },
    { call: ['raw', { kind: 'new-kind' }] }, { advance: 199, call: ['spaced', 'new-kind'] }, { advance: 1, call: ['spaced', 'new-kind'] },
    { gap: { 'cos-pet-attack': 700 }, call: ['raw', { kind: 'cos-pet-attack' }] }, { advance: 699, call: ['spaced', 'cos-pet-attack'] }, { advance: 1, call: ['spaced', 'cos-pet-attack'] },
    { gap: { select: 50 }, call: ['select', 201] }, { advance: 50, call: ['select', 202] },
    ...Array.from({ length: 205 }, (_, i) => ({ advance: 1, call: ['raw', { kind: 'k' + (i % 3) }, 'n' + i] })),
  ],
  'manual play observer': [
    { world: B(), post: 'ok' },
    { advance: 5, observe: [{ kind: 'gameplay', command: { kind: 'move' } }] },
    { advance: 5, observe: [{ kind: 'gameplay', command: { kind: 'ground-move' } }, { kind: 'gameplay', command: { kind: 'chat' } }] },
    { advance: 5, observe: [{ kind: 'session', command: { kind: 'select' } }, { kind: 'gameplay' }, { kind: 'gameplay', command: null }] },
    ...['select', 'attack', 'skill', 'pickup', 'cos-attack', 'item-use', 'release-target', 'Move'].map(k => ({ advance: 5, observe: [{ kind: 'gameplay', command: { kind: k } }] })),
    { advance: 5, call: ['select', 201] },
  ],
};

// seeded random sequences of calls against changing world states
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296); }
function randomCommands(seed, n) {
  const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
  const steps = [{ world: B(), post: 'ok' }];
  const gids = [0, LOCAL, 201, 202, 203, 204, 205, 206, 207, 999];
  for (let i = 0; i < n; i++) {
    const s = { advance: Math.floor(r() * 800) };
    const roll = r();
    if (roll < 0.1) s.world = { gpPatch: { target: pick(gids), targetPending: r() < 0.2, inventoryPending: r() < 0.1, pendingMoves: Math.floor(r() * 30) } };
    else if (roll < 0.13) s.world = { berserkGauge: Math.floor(r() * 7) };
    else if (roll < 0.16) s.world = { entPatch: [{ gid: LOCAL, appearanceState: [pick([1, 1, 2])], mountedOn: r() < 0.3 ? 400 : 0 }] };
    else if (roll < 0.18) s.world = { phase: pick(['world', 'world', 'reconnecting']) };
    else if (roll < 0.2) s.post = pick(['ok', 'ok', 'throw']);
    const c = pick(['select', 'attack', 'skill', 'pickup', 'move', 'itemUse', 'action', 'berserk', 'release', 'rebirth', 'canCast', 'spaced']);
    if (c === 'move') s.call = ['move', { regionId: 0x5a87, x: Math.floor(r() * 2100) - 100, z: Math.floor(r() * 1900), angle: Math.floor(r() * 70000) }];
    else if (c === 'skill') s.call = ['skill', pick([11, 12, 13, 14, 15, 99]), pick([undefined, ...gids])];
    else if (c === 'canCast') s.call = ['canCast', pick([11, 12, 13, 14, 15, 99])];
    else if (c === 'itemUse') s.call = ['itemUse', pick([13, 14, 15, 16, 99])];
    else if (c === 'spaced') s.call = ['spaced', pick(['select', 'attack', 'skill', 'move', 'zzz'])];
    else if (c === 'rebirth' || c === 'action') s.call = [c, pick([1, 2, 7])];
    else s.call = [c, pick(gids)];
    steps.push(s);
  }
  return steps;
}
commandScenarios['random 1'] = randomCommands(11, 250);
commandScenarios['random 2'] = randomCommands(12, 250);

// ---------------------------------------------------------------- ticker
function runTicker(source, scenario) {
  const { env, ctx, x } = load(source);
  const log = [];
  const blobs = new Map();
  let workerProgramRunning = scenario.responds !== false;
  class FakeBlob { constructor(parts, opts) { this.text = parts.join(''); this.type = opts && opts.type; } }
  const URL_ = { createObjectURL(b) { const u = 'blob:' + (blobs.size + 1); blobs.set(u, b); log.push(['createObjectURL', b.type]); return u; } };
  ctx.Blob = FakeBlob; ctx.URL = URL_;
  // runs the worker's own program (the Blob text) in a tiny fake worker scope
  function makeWorker(which) {
    return class FakeWorker {
      constructor(url, opts) {
        log.push(['new ' + which, typeof url, !!(opts && opts.name)]);
        if (scenario.ctorThrows) throw scenario.ctorThrows === 'string' ? 'no workers here' : new Error('blocked by policy');
        this.terminated = false;
        const self = this;
        const scope = { postMessage: (m) => { if (!self.terminated && workerProgramRunning) self.onmessage && self.onmessage({ data: m, fromWorker: true }); }, setInterval: (fn, ms) => ctx.setInterval(fn, ms), clearInterval: (id) => ctx.clearInterval(id), onmessage: null };
        vm.createContext(scope);
        vm.runInContext(blobs.get(url).text, scope);
        this.scope = scope;
      }
      postMessage(m) { log.push(['postMessage', m]); if (this.scope.onmessage) this.scope.onmessage({ data: m }); }
      terminate() { log.push(['terminate']); this.terminated = true; if (scenario.terminateThrows) throw new Error('nope'); }
    };
  }
  x.Hook.NativeWorker = scenario.native ? makeWorker('NativeWorker') : undefined;
  ctx.W.Worker = makeWorker('W.Worker');
  const ticks = [];
  const fn = (...a) => ticks.push([env.clock, a.length, a[0] && a[0].fromWorker ? 'worker-event' : enc(a[0])]);
  try { x.Ticker.start(fn, scenario.ms); } catch (e) { log.push(['start threw', String(e && e.message)]); }
  const worker = x.Ticker.worker;
  const out = { log: [], ticks: [] };
  const snap = (label) => out.log.push([label, log.splice(0), ticks.splice(0), !!x.Ticker.timer, x.Ticker.worker ? 'worker' : enc(x.Ticker.worker), x.Log.lines.splice(0).map(l => [l.level, l.text])]);
  snap('start');
  for (const a of scenario.script || []) {
    if (a.advance) env.advance(a.advance);
    if (a.error && worker && worker.onerror) worker.onerror(a.error === 'bare' ? undefined : a.error === 'nomsg' ? {} : { message: a.error });
    if (a.stop) workerProgramRunning = false;
    if (a.repost && worker) worker.postMessage(a.repost);
    snap(JSON.stringify(a));
  }
  out.keys = Object.keys(x.Ticker).sort();
  return out;
}

const tickerScenarios = {
  'worker ticks': { ms: 100, script: [{ advance: 350 }, { advance: 4000 }, { repost: 250 }, { advance: 600 }] },
  'worker never answers': { ms: 100, responds: false, script: [{ advance: 3999 }, { advance: 1 }, { advance: 350 }] },
  'slow tick waits longer': { ms: 1000, responds: false, script: [{ advance: 7999 }, { advance: 1 }, { advance: 2500 }] },
  'worker errors then times out': { ms: 100, responds: false, script: [{ advance: 50, error: 'boom' }, { advance: 5000 }] },
  'error without a message': { ms: 100, script: [{ advance: 150, error: 'nomsg' }, { advance: 300 }] },
  'error with no event': { ms: 100, script: [{ advance: 150, error: 'bare' }, { advance: 300 }] },
  'error after ticking': { ms: 200, script: [{ advance: 500 }, { error: 'late' }, { advance: 700 }] },
  'worker stops later': { ms: 100, script: [{ advance: 250 }, { stop: true }, { advance: 5000 }] },
  'constructor throws an Error': { ms: 100, ctorThrows: 'error', script: [{ advance: 250 }, { advance: 5000 }] },
  'constructor throws a string': { ms: 100, ctorThrows: 'string', script: [{ advance: 250 }] },
  'native worker preferred': { ms: 100, native: true, script: [{ advance: 250 }] },
  'terminate throws': { ms: 100, responds: false, terminateThrows: true, script: [{ advance: 4000 }, { advance: 250 }] },
  'tiny interval': { ms: 0, responds: false, script: [{ advance: 3999 }, { advance: 1 }, { advance: 3 }] },
};

module.exports = { runCommands, runTicker, commandScenarios, tickerScenarios, load };
