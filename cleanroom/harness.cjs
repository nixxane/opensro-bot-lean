'use strict';
// Shared harness for the clean-room helpers: loads helper source into a sandbox with fake browser
// pieces (localStorage, timers, clock, console, World) and runs the same probes on any implementation.
// record-helpers.cjs runs it on the reference build to write vectors/helpers.json;
// test/helpers.test.cjs runs it on core-*.js and compares. Behaviour only: nothing here is helper code.
process.env.TZ = 'UTC';
const vm = require('vm');

const NAMES = [
  'now', 'clamp', 'isNum', 'sleep', 'fmtInt', 'fmtBig', 'fmtDuration', 'fmtClock', 'toBigInt', 'splitList',
  'deepMerge', 'debounce', 'Emitter', 'bus', 'Log', 'Store',
  'SECTOR', 'DUNGEON', 'regionDelta', 'dist2D', 'displayCoords', 'RARITY', 'RARITY_HP', 'monsterClass',
  'rotationKey', 'effectiveMaxHp', 'ItemType', 'ABNORMAL_NAMES', 'CURABLE_MASK', 'isAttackableMob',
];

function makeEnv() {
  const env = { calls: [], clock: 0, perf: 1000.25, date: 1767225600000, timers: [], nextId: 1, storageMode: 'ok' };
  const store = new Map();
  env.store = store;
  env.localStorage = {
    get length() { if (env.storageMode === 'throw-all' || env.storageMode === 'throw-length') throw new Error('denied'); return store.size; },
    key(i) { if (env.storageMode === 'throw-all') throw new Error('denied'); if (env.storageMode === 'throw-key' && i === 1) throw new Error('denied'); return [...store.keys()][i] ?? null; },
    getItem(k) { if (env.storageMode === 'throw-all') throw new Error('denied'); return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (env.storageMode === 'throw-all' || env.storageMode === 'throw-set') throw new Error('QuotaExceededError'); store.set(k, String(v)); },
    removeItem(k) { if (env.storageMode === 'throw-all') throw new Error('denied'); store.delete(k); },
  };
  env.setTimeout = (fn, ms, ...a) => { const id = env.nextId++; env.timers.push({ id, at: env.clock + (Number(ms) || 0), fn, a }); env.calls.push(['setTimeout', ms]); return id; };
  env.clearTimeout = (id) => { env.calls.push(['clearTimeout', id]); env.timers = env.timers.filter(t => t.id !== id); };
  env.advance = (ms) => {
    const end = env.clock + ms;
    for (;;) {
      env.timers.sort((x, y) => x.at - y.at || x.id - y.id);
      const t = env.timers[0];
      if (!t || t.at > end) break;
      env.timers.shift();
      env.clock = t.at;
      t.fn(...t.a);
    }
    env.clock = end;
  };
  env.console = {
    error: (...a) => env.calls.push(['console.error', ...a.map(describe)]),
    warn: (...a) => env.calls.push(['console.warn', ...a.map(describe)]),
    log: (...a) => env.calls.push(['console.log', ...a.map(describe)]),
  };
  env.World = {};
  return env;
}

function describe(v) {
  if (v instanceof Error || (v && typeof v === 'object' && 'message' in v && 'stack' in v)) return 'Error:' + v.message;
  return enc(v);
}

// JSON-safe encoding that keeps undefined, BigInt, NaN, ±Infinity and -0 distinct.
function enc(v) {
  if (v === undefined) return { $u: 1 };
  if (typeof v === 'bigint') return { $big: v.toString() };
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return { $num: 'NaN' };
    if (v === Infinity) return { $num: 'Infinity' };
    if (v === -Infinity) return { $num: '-Infinity' };
    if (Object.is(v, -0)) return { $num: '-0' };
    return v;
  }
  if (typeof v === 'function') return { $fn: 1 };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object') {
    if (typeof v.then === 'function') return { $promise: 1 };
    const o = {};
    for (const k of Object.keys(v)) o[k] = enc(v[k]);
    return { $obj: o };
  }
  return v;
}

function load(source) {
  const env = makeEnv();
  const ctx = {
    W: { localStorage: env.localStorage },
    performance: { now: () => env.perf },
    setTimeout: env.setTimeout, clearTimeout: env.clearTimeout,
    console: env.console, World: env.World,
  };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  const trailer = '\n;globalThis.__api = {' + NAMES.map(n => `${n}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(', ') + '};';
  vm.runInContext(source + trailer, ctx, { filename: 'helpers.js' });
  return { api: ctx.__api, env, ctx };
}

// Values that cross from this realm into the sandbox are plain data; sandbox objects come back
// through enc(), so realm differences (Array.prototype etc.) never reach the comparison.
const NUMS = [0, -0, 1, -1, 0.5, -0.5, 1.5, 2.5, 999.4, 999.5, 1234.5, -1234.5, 1234567.89, 1e21, -1e21, 2 ** 53, NaN, Infinity, -Infinity];
const ODD = [undefined, null, '', '5', ' 7 ', '0x10', 'abc', '1e3', true, false, [], {}];

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296); }

async function probe(source) {
  const out = {};
  const rec = (name, fn) => { try { out[name] = { ok: enc(fn()) }; } catch (e) { out[name] = { threw: e && e.constructor && e.constructor.name } } };
  const fresh = () => load(source);

  // --- declarations: which names exist and with what kind
  {
    const { api, ctx } = fresh();
    const kinds = {};
    for (const n of NAMES) kinds[n] = typeof api[n];
    out.kinds = kinds;
    // function declarations are hoisted: callable from code placed before them in the same script
    const hoisted = {};
    for (const n of ['fmtInt', 'fmtBig', 'fmtDuration', 'fmtClock', 'toBigInt', 'splitList', 'deepMerge', 'debounce', 'regionDelta', 'dist2D', 'displayCoords', 'monsterClass', 'rotationKey', 'effectiveMaxHp']) {
      const c2 = { W: ctx.W, performance: ctx.performance, setTimeout() {}, clearTimeout() {}, console: ctx.console, World: {} };
      vm.createContext(c2);
      try { vm.runInContext(`globalThis.__h = typeof ${n};\n` + source, c2); hoisted[n] = c2.__h; } catch (e) { hoisted[n] = 'error'; }
    }
    out.hoisted = hoisted;
  }

  // --- small pure helpers
  {
    const { api, env } = fresh();
    env.perf = 4242.125; rec('now', () => api.now());
    const vals = [...NUMS, ...ODD];
    const clampCases = [];
    for (const v of vals) for (const [lo, hi] of [[0, 10], [-5, 5], [10, 0], [NaN, 3], [0, NaN]]) clampCases.push([v, lo, hi]);
    out.clamp = clampCases.map(([v, lo, hi]) => { try { return enc(api.clamp(v, lo, hi)); } catch (e) { return 'threw'; } });
    out.isNum = vals.map(v => api.isNum(v));
    out.fmtInt = vals.map(v => { try { return api.fmtInt(v); } catch { return 'threw'; } });
    const bigs = [...vals, '123456789012345678901234567890', '-42', 12, 7.0, 1.25];
    out.fmtBig = bigs.map(v => { try { return api.fmtBig(v); } catch { return 'threw'; } });
    out.fmtBigBigInt = [0n, 5n, -1234567n, 10n ** 30n].map(v => api.fmtBig(v));
    out.fmtDuration = [...NUMS, ...ODD, 999, 1000, 59999, 60000, 3599999, 3600000, 86399999, 360000000, 1.5e9, -5].map(v => { try { return api.fmtDuration(v); } catch { return 'threw'; } });
    out.fmtClock = [0, 1767225600000, 1767225600000 + 3723004, 1767268799999, -1, 86399999, NaN].map(v => { try { return api.fmtClock(v); } catch { return 'threw'; } });
    out.toBigInt = [...vals, '12', '-3', '1.5', '0b101', '007'].map(v => { try { return enc(api.toBigInt(v)); } catch { return 'threw'; } });
    out.splitList = [undefined, null, '', 'A, b;c\nD', ' , ;; \n', 'Mixed CASE,  spaced  ', 123, 0, 'one', 'a\r\nb', 'x,,y'].map(v => enc(api.splitList(v)));
  }

  // --- deepMerge
  {
    const { api } = fresh();
    const shared = { deep: { v: 1 } };
    const cases = [
      [{ a: 1, b: { c: 2, d: [1, 2] } }, { b: { c: 3 }, e: 4 }],
      [{ a: 1 }, undefined], [{ a: 1 }, null], [{ a: 1 }, 5], [{ 0: 'x', a: 1 }, 'ab'],
      [[1, 2], [3]], [[1, 2], { 0: 9 }], [[1, 2], undefined], [5, undefined], [5, null], [5, 'x'], [null, { a: 1 }],
      [undefined, 3], [{ a: null }, { a: { b: 1 } }], [{ a: { b: 1 } }, { a: null }], [{ a: { b: 1 } }, { a: 7 }],
      [{ list: [{ x: 1 }] }, { list: [{ y: 2 }] }], [{ a: 1, b: 2 }, { b: undefined, c: undefined }],
      [{ n: { m: { k: 1, j: 2 } } }, { n: { m: { j: 3, z: 4 } }, extra: shared }],
      [{ f: 1 }, { f: 'str' }], [{}, { a: 1 }], [{ a: 1 }, {}], [{ a: [1] }, { a: 'no' }], [{ a: 'no' }, { a: [1] }],
    ];
    out.deepMerge = cases.map(([b, o]) => { try { return enc(api.deepMerge(b, o)); } catch (e) { return 'threw'; } });
    // identity: arrays copied, base objects rebuilt, keys only in `over` kept by reference
    const base = { arr: [1, 2], obj: { x: 1 } };
    const over = { only: shared, arr2: [3] };
    const r = api.deepMerge(base, over);
    out.deepMergeIdentity = {
      arrCopied: r.arr !== base.arr, objRebuilt: r.obj !== base.obj, onlyByRef: r.only === shared, arr2ByRef: r.arr2 === over.arr2,
      overArrayCopied: (() => { const oa = [9]; const rr = api.deepMerge({ a: [1] }, { a: oa }); return rr.a !== oa; })(),
      topArrayCopied: (() => { const ba = [1]; return api.deepMerge(ba, undefined) !== ba; })(),
    };
  }

  // --- debounce and sleep (fake timers)
  {
    const { api, env } = fresh();
    const seen = [];
    const d = api.debounce((...a) => seen.push([env.clock, ...a]), 250);
    out.debounceType = typeof d;
    d(1); env.advance(100); d(2, 'x'); env.advance(249); const before = seen.length; env.advance(1); d(3); env.advance(1000);
    out.debounce = { seen, before, pending: env.timers.length };
  }
  {
    const { api, env } = fresh();
    let done = false;
    const p = api.sleep(100);
    out.sleepIsPromise = !!p && typeof p.then === 'function';
    p.then(v => { done = true; out.sleepValue = enc(v); });
    env.advance(99); await null; await null; const early = done;
    env.advance(1); await null; await null;
    out.sleep = { early, done, pending: env.timers.length };
  }

  // --- Emitter and bus
  {
    const { api, env } = fresh();
    const E = api.Emitter; const em = new E(); const log = [];
    const a = (...x) => log.push(['a', ...x]);
    const offA = em.on('ev', a); em.on('ev', a);
    const b = (x) => { log.push(['b', x]); if (x === 1) { em.on('ev', (y) => log.push(['late', y])); offA(); } };
    em.on('ev', b);
    const boom = () => { throw new Error('boom'); };
    em.on('ev', boom);
    em.on('ev', (x) => log.push(['after-boom', x]));
    const r1 = em.emit('ev', 1, 2);
    em.emit('ev', 'second');
    const r3 = em.emit('nothing', 1);
    const offRet = offA(); const offRet2 = em.on('z', a)(); const offMissing = (new E()).on('q', a);
    out.emitter = {
      log, r1: enc(r1), r3: enc(r3), offRet: enc(offRet), offRet2: enc(offRet2), unsubType: typeof offMissing,
      calls: env.calls, busIsEmitter: api.bus instanceof E,
    };
  }

  // --- Log
  {
    const { api, env } = fresh();
    const entries = [];
    api.bus.on('log', (e) => entries.push(enc(e)));
    api.Log.add('info', 42); api.Log.add('error', 'bad'); api.Log.add('warn', { toString() { return 'obj'; } });
    env.date += 5; api.Log.info('i'); api.Log.warn('w'); api.Log.error('e'); api.Log.cmd('c');
    const firstLen = api.Log.lines.length;
    for (let i = 0; i < 405; i++) api.Log.add('info', 'n' + i);
    const capped = { len: api.Log.lines.length, first: enc(api.Log.lines[0]), last: enc(api.Log.lines[api.Log.lines.length - 1]) };
    const routed = [];
    api.Log.add = function (level, text, source) { routed.push([level, String(text), source === undefined]); };
    api.Log.info('ri'); api.Log.warn('rw'); api.Log.error('re'); api.Log.cmd('rc');
    out.log = { entries: entries.slice(0, 8), firstLen, capped, routed, calls: env.calls.filter(c => c[0].startsWith('console')), keys: Object.keys(api.Log).sort() };
  }

  // --- Store
  {
    const { api, env } = fresh();
    const s = api.Store; const res = {};
    res.prefix = s.prefix;
    res.getMissing = enc(s.get('missing', 'def')); res.getMissingNoDef = enc(s.get('missing'));
    res.set1 = s.set('a', { x: [1, 2] }); res.raw1 = env.store.get('sroBotLean:v1:a');
    res.get1 = enc(s.get('a', null));
    res.setNull = s.set('n', null); res.getNull = enc(s.get('n', 'def'));
    res.setUndef = s.set('u', undefined); res.rawUndef = enc(env.store.get('sroBotLean:v1:u')); res.getUndef = enc(s.get('u', 'def'));
    res.setStr = s.set('s', 'text'); res.getStr = enc(s.get('s'));
    env.store.set('sroBotLean:v1:bad', '{not json'); res.getBad = enc(s.get('bad', 'def'));
    env.store.set('other:key', '1');
    res.setBig = s.set('big', 1n);
    env.storageMode = 'throw-set'; res.setThrow = s.set('t', 1); env.storageMode = 'ok';
    res.keys = s.keys();
    s.remove('a'); res.afterRemove = env.store.has('sroBotLean:v1:a');
    env.storageMode = 'throw-all';
    res.getThrow = enc(s.get('s', 'def')); res.removeThrow = enc(s.remove('s')); res.keysThrowAll = s.keys(); res.setThrowAll = s.set('x', 1);
    env.storageMode = 'throw-key'; res.keysThrowKey = s.keys();
    env.storageMode = 'throw-length'; res.keysThrowLength = s.keys();
    env.storageMode = 'ok';
    res.removeRet = enc(s.remove('s'));
    res.calls = env.calls.filter(c => c[0].startsWith('console'));
    res.methods = Object.keys(s).sort();
    out.store = res;
    // Store.set's warning goes through Log.warn (so an override of Log.add sees it)
    const routed = [];
    api.Log.add = (level, text) => routed.push([level, String(text)]);
    env.storageMode = 'throw-set'; api.Store.set('k', 1); env.storageMode = 'ok';
    out.storeWarnRouted = routed;
  }

  // --- geometry
  {
    const { api } = fresh();
    out.consts = enc({ SECTOR: api.SECTOR, DUNGEON: api.DUNGEON, RARITY: api.RARITY, RARITY_HP: api.RARITY_HP, ABNORMAL_NAMES: api.ABNORMAL_NAMES, CURABLE_MASK: api.CURABLE_MASK });
    const r = rng(12345);
    const regions = [0, 1, 255, 256, 0x5a87, 0x5c86, 0x6000, 0x7fff, 0x8000, 0x8001, 0x80a5, 0xffff, 0x10000, 0x5a87 | 0x10000, -1];
    const pts = [];
    for (let i = 0; i < 120; i++) pts.push({ regionId: regions[Math.floor(r() * regions.length)], x: Math.round((r() * 2200 - 140) * 100) / 100, z: Math.round((r() * 2200 - 140) * 100) / 100 });
    pts.push({ regionId: 0x5a87, x: 10 }, { regionId: 0x5a87 }, { x: 1, z: 2 }, { regionId: '23175', x: 1, z: 1 });
    const pairs = [];
    for (let i = 0; i < pts.length; i++) pairs.push([pts[i], pts[(i * 7 + 3) % pts.length]]);
    pairs.push([pts[0], pts[0]], [{ regionId: 0x8001, x: 5, z: 5 }, { regionId: 0x8001, x: 8, z: 9 }], [{ regionId: 0x8001, x: 5, z: 5 }, { regionId: 0x8002, x: 8, z: 9 }], [{ regionId: 0x8001, x: 5, z: 5 }, { regionId: 0x0101, x: 8, z: 9 }]);
    out.regionDelta = pairs.map(([a, b]) => { try { return enc(api.regionDelta(a, b)); } catch { return 'threw'; } });
    out.dist2D = [...pairs, [null, pts[0]], [pts[0], undefined], [null, null]].map(([a, b]) => { try { return enc(api.dist2D(a, b)); } catch { return 'threw'; } });
    out.displayCoords = [...pts, null, undefined, { regionId: 0x8005, x: -15.5, z: 1234.9 }, { regionId: 0x5c87, x: -0.5, z: 19.99 }].map(p => { try { return enc(api.displayCoords(p)); } catch { return 'threw'; } });
    const mobs = [null, undefined, {}, { rarity: undefined }, { rarity: null }];
    for (let ra = 0; ra <= 8; ra++) for (const aux of [undefined, 0, 1, 2, '1']) for (const hp of [undefined, 500, NaN, '500', 0]) mobs.push({ rarity: ra, rarityAuxIcon: aux, maxHp: hp });
    out.monsterClass = mobs.map(m => api.monsterClass(m));
    out.effectiveMaxHp = mobs.map(m => enc(api.effectiveMaxHp(m)));
    out.rotationKey = ['titan', 'unique', 'normal', 'party', 'giant', '', undefined, 'TITAN'].map(c => enc(api.rotationKey(c)));
    // ItemType: every 16-bit value (sparse: only non-falsy answers) plus random and odd values in full
    const preds = ['isPotion', 'potionCategory', 'isCure', 'useTarget', 'isReturnScroll', 'isGold', 'isEquipment', 'isStackable'];
    out.itemTypeKeys = Object.keys(api.ItemType).sort();
    const sweep = {};
    for (const p of preds) { const hits = []; for (let tf = 0; tf < 65536; tf++) { const v = api.ItemType[p](tf); if (v) hits.push([tf, enc(v)]); } sweep[p] = hits; }
    out.itemTypeSweep = sweep;
    const extra = [-1, -2, -236, 2 ** 31, 2 ** 32 + 236, 2 ** 32 - 1, 0x7fffffff, 1.5, 236.9, NaN, undefined, null, '236', 236 + (1 << 16), 364 + (7 << 11), 364 + (39 << 11), 12 + 96 + (1 << 7) + (6 << 11) + (32 << 11), 384 + 108 + (35 << 11)];
    for (let i = 0; i < 300; i++) extra.push(Math.floor(r() * 2 ** 32) - 2 ** 31);
    out.itemTypeExtra = extra.map(tf => preds.map(p => { try { return enc(api.ItemType[p](tf)); } catch { return 'threw'; } }));
  }

  // --- isAttackableMob (World is read when called, not when defined)
  {
    const { api, ctx } = fresh();
    const res = [];
    const mob = (o) => ({ kind: 'monster', ...o });
    const cases = [null, undefined, {}, mob({}), mob({ attackFlags: 0 }), mob({ attackFlags: 16 }), mob({ attackFlags: 48 }), mob({ attackFlags: 15 }), mob({ attackFlags: null }),
      mob({ appearanceState: [4] }), mob({ appearanceState: [3] }), mob({ appearanceState: [] }), mob({ appearanceState: null }), { kind: 'npc' }, { kind: 'player', attackFlags: 16 }];
    for (const alive of [true, false, 0, 1, undefined, 'yes']) {
      ctx.World.isAlive = () => alive; delete ctx.World.isAttackable;
      for (const c of cases) { try { res.push(enc(api.isAttackableMob(c))); } catch { res.push('threw'); } }
    }
    const seenArgs = [];
    ctx.World.isAttackable = (e) => { seenArgs.push(e === cases[3]); return 'delegated'; };
    ctx.World.isAlive = () => { throw new Error('should not be called'); };
    res.push(enc(api.isAttackableMob(cases[3])), enc(api.isAttackableMob(null)));
    ctx.World.isAttackable = 'not a function'; ctx.World.isAlive = () => true;
    res.push(enc(api.isAttackableMob(cases[3])));
    out.isAttackableMob = { res, seenArgs };
  }
  return out;
}

module.exports = { probe, load, NAMES, enc, makeEnv };
