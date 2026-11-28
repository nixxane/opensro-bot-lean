'use strict';
// Shared harness for the clean-room Restock (potion shopping on a recorded route). Runs scripted steps on
// top of the clean-room helpers, World, Cmd and Manual, with stand-ins for Settings, Hunt, Navigation,
// Alchemy and UI, and observes each call: its result, the commands sent to the game, calls into the
// stand-ins, log lines, Restock's state and the restock settings.
// record-restock.cjs runs it on the reference build; test/restock.test.cjs on core-restock.js.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { enc, makeEnv } = require('./harness.cjs');
const { dec } = require('./world-harness.cjs');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const deps = ['core-util.js', 'core-geometry.js', 'core-world.js', 'core-display.js'].map(read).join('\n');
const STUBS = `
const Hook = { post: null, guards: [], observers: [], NativeWorker: undefined };
Log.command = function () {};
const __calls = [];
const Settings = { profile: {}, saveProfile() { __calls.push(['save']); } };
const UI = { toast(t, k, ms) { __calls.push(['toast', t, k, ms]); return 'toast-result'; } };
const Alchemy = { on: false, active() { return this.on; } };
const Hunt = {
  running: false, state: 'idle', targetGid: 5, lootGid: 6, pauseS: 8,
  cfg() { return { manualPauseS: this.pauseS }; }, setCenter() { __calls.push(['Hunt.setCenter']); return true; }, stop(r) { __calls.push(['Hunt.stop', r]); this.running = false; },
};
const Navigation = {
  plan: [], watchPlan: [],
  next(t, dest, flag) { const r = this.plan.length ? this.plan.shift() : {}; __calls.push(['Navigation.next', dest && dest.x, flag]); return r; },
  watch(t, pose, movedAt, dest) { const r = this.watchPlan.length ? this.watchPlan.shift() : 'ok'; __calls.push(['Navigation.watch', dest && dest.x, r]); return r; },
};`;
const after = read('core-commands.js');

const LOCAL = 100;
const HP = 236 | (1 << 11), MP = 236 | (2 << 11), VIGOR = 236 | (3 << 11), CURE = 364 | (1 << 11), HGP = 236 | (9 << 11), KIT = 236 | (4 << 11);
const P = (x, z = 500, r = 0x5a87) => ({ regionId: r, x, y: 0, z });
function settings() {
  return { potion: { restock: {
    enabled: true, vendor: null, route: [], offers: [],
    hp: { on: true, refObjId: 11, low: 50, target: 200 }, mp: { on: true, refObjId: 12, low: 30, target: 150 }, vigor: { on: false, refObjId: 13, low: 5, target: 20 },
    cure: { on: false, low: 2, target: 10 }, hgp: { on: false, refObjId: 0, low: 1, target: 5 }, kit: { on: false, refObjId: 0, low: 1, target: 5 },
  } } };
}
const OFFERS = [
  { refObjId: 11, name: 'HP Potion', tab: 0, slot: 1, maxStack: 50, price: '20', items: [{ refObjId: 11, typeFlags: HP }] },
  { refObjId: 12, name: 'MP Potion', tab: 0, slot: 2, maxStack: 50, purchaseLimit: 40, price: '30', previews: [{ refObjId: 12, typeFlags: MP }] },
  { refObjId: 13, name: 'Vigor', tab: 0, slot: 3, maxStack: 20, price: '100', items: [{ refObjId: 13, typeFlags: VIGOR }] },
  { refObjId: 58, name: 'Universal Pill', tab: 1, slot: 0, maxStack: 30, price: 0, items: [{ refObjId: 58, typeFlags: CURE }] },
  { refObjId: 21, name: 'HGP', tab: 1, slot: 1, maxStack: 10, price: '5', items: [{ refObjId: 21, typeFlags: HGP }] },
  { refObjId: 22, name: 'Kit', tab: 1, slot: 2, maxStack: 10, price: '5', items: [{ refObjId: 22, typeFlags: KIT }] },
  { refObjId: 3795, name: 'Reverse', tab: 2, slot: 0, maxStack: 5, price: '1000', items: [{ refObjId: 3795, typeFlags: 0 }] },
  { refObjId: 31, name: 'Silk pack', currency: 2, maxStack: 1, items: [{ refObjId: 31, typeFlags: HP }] },
  { refObjId: 32, name: 'Bundle', maxStack: 1, contents: [{ refObjId: 32, quantity: 5 }], items: [{ refObjId: 32, typeFlags: HP }] },
  { refObjId: 33, name: 'Single', currency: 1, maxStack: 1, contents: [{ refObjId: 33, quantity: 1 }], items: [{ refObjId: 33, typeFlags: MP }] },
  { refObjId: 34, name: 'Junk', maxStack: 1, items: [{ refObjId: 34, typeFlags: 108 }] },
  { refObjId: 35, name: 'Odd cure', maxStack: 1, items: [{ refObjId: 35, typeFlags: CURE }] },
];
const shop = (o = {}) => ({ npc: 700, offers: OFFERS, ...o });
function gp(o = {}) {
  return {
    localGid: LOCAL, target: 0, targetPending: false, inventoryPending: false, pendingMoves: 0, pose: P(100), shopCompletionRevision: 1,
    inventorySlotCount: 45, equipmentSlotCount: 13, progression: { gold: '100000' },
    vitals: [{ gid: LOCAL, hp: 900, maxHp: 1000 }],
    inventory: [{ slot: 13, refObjId: 11, quantity: 40 }, { slot: 14, refObjId: 11, quantity: 50 }, { slot: 15, refObjId: 12, quantity: 10 }, { slot: 16, refObjId: 13 }],
    ...o,
  };
}
const ENTS = [{ gid: LOCAL, kind: 'player', ...P(100), appearanceState: [1] }, { gid: 700, kind: 'npc', refObjId: 9100, name: 'Potion seller', ...P(110), appearanceState: [1] },
  { gid: 701, kind: 'npc', refObjId: 9100, name: 'Far twin', ...P(900), appearanceState: [1] }, { gid: 702, kind: 'monster', refObjId: 9100, ...P(105), appearanceState: [1] }];

async function run(source, steps) {
  const env = makeEnv();
  env.perf = 100000; // well past the manual-control pause after load
  const ctx = { W: { localStorage: env.localStorage }, performance: { now: () => env.perf }, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, console: env.console };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  vm.runInContext(deps + '\n' + STUBS + '\n' + after + '\n' + source + '\n;globalThis.__x = { World, Hook, Log, Settings, Hunt, Navigation, Alchemy, Manual, calls: __calls, Restock };', ctx, { filename: 'restock.js' });
  const x = ctx.__x;
  const { World, Settings, Restock } = x;
  const posted = [];
  x.Hook.post = (m) => posted.push(m.command.command);
  const into = (v) => vm.runInContext('(' + JSON.stringify(v) + ')', ctx);
  Settings.profile = into(settings());
  World.phase = 'world';
  World.gp = into(gp());
  for (const e of into(ENTS)) World.ents.set(e.gid, e);
  const plain = (v) => {
    const tag = Object.prototype.toString.call(v);
    if (tag === '[object Set]') return { $set: [...v].map(w => JSON.stringify(enc(w))).sort() };
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = plain(v[k]); return { $obj: o }; }
    return enc(v);
  };
  const obs = [];
  for (const raw of steps) {
    const step = dec(raw);
    if (step.advance) { env.perf += step.advance; env.advance(step.advance); }
    if (step.gp) World.gp = into(step.gp);
    if (step.gpPatch) World.gp = Object.assign(into({}), World.gp, into(step.gpPatch));
    if (step.ents) { World.ents.clear(); for (const e of into(step.ents)) World.ents.set(e.gid, e); }
    if (step.phase) World.phase = step.phase;
    if (step.cfgSet) for (const [p, v] of step.cfgSet) { const parts = p.split('.'); let o = Settings.profile.potion.restock; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = into(v); }
    if (step.set) for (const [p, v] of step.set) { const parts = p.split('.'); let o = x; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = into(v); }
    if (step.nav) x.Navigation.plan = into(step.nav);
    if (step.watch) x.Navigation.watchPlan = into(step.watch);
    posted.length = 0; x.calls.length = 0;
    const lines = x.Log.lines.length;
    const o = { step: step.label || (step.call ? step.call[0] : 'set') };
    if (step.call) {
      const [name, ...args] = step.call;
      try { const r = Restock[name](...args.map(a => (a === undefined ? undefined : into(a)))); o.ret = plain(r); } catch (e) { o.threw = String(e && e.message); }
    }
    o.posted = posted.map(enc);
    o.calls = x.calls.map(enc);
    o.lines = x.Log.lines.slice(lines).map(l => [l.level, l.text]);
    o.restock = { recording: enc(Restock.recording), draft: plain(Restock.draft), trip: plain(Restock.trip), message: enc(Restock.message), unbuyable: plain(Restock.unbuyable) };
    o.cfg = plain(Settings.profile.potion.restock);
    o.hunt = { state: enc(x.Hunt.state), targetGid: enc(x.Hunt.targetGid), lootGid: enc(x.Hunt.lootGid), running: enc(x.Hunt.running) };
    obs.push(o);
  }
  return obs;
}

// ------------------------------------------------------------------ scenarios
const ROUTE = [P(110), P(150), P(200), P(260), P(330)];
const VENDOR = { refObjId: 9100, name: 'Potion seller', ...P(110) };
const RECORDED = [['vendor', VENDOR], ['route', ROUTE], ['offers', [{ refObjId: 11, name: 'HP Potion', kind: 'hp' }, { refObjId: 12, name: 'MP Potion', kind: 'mp' }]]];
const AT = (x) => ({ gpPatch: { pose: P(x) } });
const S = {};
S['offers and shops'] = [
  ...OFFERS.map((o, i) => ({ label: 'offerKind ' + o.refObjId, call: ['offerKind', OFFERS[i]] })),
  { call: ['offerKind', { refObjId: 40, items: [] }] }, { call: ['offerKind', { refObjId: 58, items: [{ refObjId: 58, typeFlags: 364 | (7 << 11) }] }] }, { call: ['offerKind', { refObjId: 3795 }] },
  { call: ['offerKind', { refObjId: 11, contents: [], items: [{ refObjId: 11, typeFlags: HP }] }] }, { call: ['offerKind', { refObjId: 11, contents: [{ refObjId: 12, quantity: 1 }], items: [{ refObjId: 11, typeFlags: HP }] }] },
  { call: ['activeShop'] }, { gpPatch: { shop: shop(), target: 700 }, call: ['activeShop'] }, { gpPatch: { targetPending: true }, call: ['activeShop'] }, { gpPatch: { targetPending: false, target: 701 }, call: ['activeShop'] },
  { call: ['count', 11] }, { call: ['count', 13] }, { call: ['count', 99] }, { call: ['pose'] }, { gpPatch: { pose: null }, ents: [], call: ['pose'] }, { call: ['cfg'] },
];
S['recording a route'] = [
  { set: [['Alchemy.on', true]], call: ['beginRecording'] }, { set: [['Alchemy.on', false], ['Hunt.running', true]], call: ['beginRecording'] }, { set: [['Hunt.running', false]], call: ['beginRecording'] },
  { gpPatch: { shop: shop(), target: 700 }, phase: 'teleporting', call: ['beginRecording'] }, { phase: 'world', gpPatch: { shop: shop({ npc: 702 }), target: 702 }, call: ['beginRecording'] },
  { gpPatch: { shop: shop({ offers: [OFFERS[10]] }), target: 700 }, call: ['beginRecording'] }, { gpPatch: { shop: shop(), target: 700 }, call: ['beginRecording'] },
  { call: ['sample'] }, { ...AT(130), call: ['sample'] }, { ...AT(141), call: ['sample'] }, { ...AT(141.5), call: ['sample', true] }, { call: ['sample', true] },
  { ...AT(150), call: ['finishRecording'] }, { ...AT(240), call: ['sample'] }, { ...AT(330), call: ['finishRecording'] }, { call: ['finishRecording'] },
  { gpPatch: { shop: shop(), target: 700, pose: P(110) }, call: ['beginRecording'] }, { ...AT(500), call: ['sample'] },
  { gpPatch: { pose: P(110) }, call: ['beginRecording'] }, { ...AT(150), entsDead: true, ents: [{ ...ENTS[0], appearanceState: [2] }, ENTS[1]], call: ['sample'] },
  { ents: ENTS, gpPatch: { pose: P(110) }, call: ['beginRecording'] }, { gpPatch: { pose: P(150, 500, 0x5a88) }, call: ['sample'] },
  { gpPatch: { pose: P(110) }, call: ['beginRecording'] }, { cfgSet: [['hp.refObjId', 99], ['mp.refObjId', 12]], ...AT(260), call: ['finishRecording'] },
  { set: [['Restock.trip', { phase: 'vendor' }]], call: ['beginRecording'] }, { set: [['Restock.trip', null]], call: ['cancelRecording'] },
];
S['supplies and validation'] = [
  { call: ['supplies'] }, { call: ['validate'] }, { cfgSet: RECORDED, call: ['validate'] },
  { cfgSet: [['cure.on', true], ['hgp.on', true], ['kit.on', true], ['kit.refObjId', 22]], call: ['supplies'] }, { call: ['validate'] },
  { cfgSet: [['hgp.refObjId', 21]], call: ['supplies'] },
  { cfgSet: [['hp.low', 200]], call: ['validate'] }, { cfgSet: [['hp.low', -1]], call: ['validate'] }, { cfgSet: [['hp.low', 50], ['hp.target', 10001]], call: ['validate'] },
  { cfgSet: [['hp.target', 1.5]], call: ['validate'] }, { cfgSet: [['hp.target', 200], ['hp.refObjId', 0]], call: ['validate'] },
  { cfgSet: [['hp.refObjId', 11], ['route', [P(110)]]], call: ['validate'] }, { cfgSet: [['hp.on', false], ['mp.on', false], ['cure.on', false], ['kit.on', false], ['hgp.on', false], ['route', ROUTE]], call: ['validate'] },
];
// one full trip: walk to the merchant, open, buy, walk back
const TRIP = [
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, label: 'setup' },
  { call: ['tick'] },
  ...[260, 200, 150, 110].flatMap(x => [{ advance: 1000, call: ['tick'] }, { ...AT(x), advance: 100, call: ['tick'] }]),
  { advance: 300, call: ['tick'] }, { advance: 300, gpPatch: { target: 700 }, call: ['tick'] }, { advance: 300, call: ['tick'] },
  { advance: 300, gpPatch: { shop: shop(), shopCompletionRevision: 2 }, call: ['tick'] },
  { advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] }, { advance: 300, gpPatch: { inventoryPending: true }, call: ['tick'] },
  { advance: 300, gpPatch: { inventoryPending: false, inventory: [{ slot: 13, refObjId: 11, quantity: 50 }, { slot: 14, refObjId: 11, quantity: 50 }, { slot: 17, refObjId: 11, quantity: 50 }, { slot: 18, refObjId: 11, quantity: 50 }, { slot: 15, refObjId: 12, quantity: 10 }] }, call: ['tick'] },
  { advance: 600, call: ['tick'] },
  { advance: 600, gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 200 }, { slot: 15, refObjId: 12, quantity: 50 }] }, call: ['tick'] },
  { advance: 600, call: ['tick'] }, { advance: 600, gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 200 }, { slot: 15, refObjId: 12, quantity: 150 }] }, call: ['tick'] },
  { advance: 600, call: ['tick'] },
  ...[150, 200, 260, 330].flatMap(x => [{ advance: 1000, call: ['tick'] }, { ...AT(x), advance: 100, call: ['tick'] }]),
  { advance: 1000, call: ['tick'] }, { advance: 1000, call: ['tick'] },
];
S['a full trip'] = TRIP;
S['tick: when a trip starts'] = [
  { set: [['Restock.recording', true]], call: ['tick'] }, { set: [['Restock.recording', false]], call: ['tick'] }, { cfgSet: RECORDED, call: ['tick'] },
  { gpPatch: { pose: P(1000) }, call: ['tick'] }, { cfgSet: [['enabled', false]], gpPatch: { pose: P(330) }, call: ['tick'] }, { cfgSet: [['enabled', true]], phase: 'teleporting', call: ['tick'] },
  { phase: 'world', gpPatch: { storage: {} }, call: ['tick'] }, { gpPatch: { storage: null, inventoryPending: true }, call: ['tick'] }, { gpPatch: { inventoryPending: false, shop: shop(), target: 700 }, call: ['tick'] },
  { gpPatch: { shop: null, target: 0 }, set: [['Manual.lastAt', 1000]], advance: 7000, call: ['tick'] }, { advance: 1001, call: ['tick'] },
  { gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 51 }, { slot: 15, refObjId: 12, quantity: 31 }] }, call: ['tick'] },
  { gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 51 }, { slot: 15, refObjId: 12, quantity: 30 }] }, call: ['tick'] },
];
S['trip interruptions'] = [
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, call: ['tick'] }, { set: [['Manual.lastAt', 99999]], advance: 1000, call: ['tick'] },
  { set: [['Manual.lastAt', 0]], call: ['tick'] }, { cfgSet: [['enabled', false]], advance: 1000, call: ['tick'] },
  { cfgSet: [['enabled', true]], call: ['tick'] }, { ents: [{ ...ENTS[0], appearanceState: [2] }, ENTS[1]], advance: 1000, call: ['tick'] },
  { ents: ENTS, call: ['tick'] }, { phase: 'reconnecting', advance: 1000, call: ['tick'] }, { phase: 'world', advance: 1000, call: ['tick'] },
];
S['walking problems'] = [
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, call: ['begin'] },
  { nav: [{ error: 'No path', waiting: true }], advance: 1000, call: ['walk'] }, { nav: [{ waiting: true }], advance: 1000, call: ['walk'] }, { nav: [{}, { point: P(300, 510) }], advance: 1000, call: ['walk'] },
  { nav: [{}, {}], advance: 500, call: ['walk'] }, { nav: [{}, {}], advance: 500, call: ['walk'] }, { gpPatch: { pose: P(331) }, nav: [{}, {}], advance: 19000, call: ['walk'] },
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, nav: [], call: ['begin'] }, { nav: [{}, {}], advance: 15000, call: ['walk'] }, { gpPatch: { pose: P(334) }, nav: [{}, {}], advance: 15000, call: ['walk'] },
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, nav: [], call: ['begin'] }, { nav: [{ error: 'Wall' }], advance: 100, call: ['walk'] },
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, nav: [], call: ['begin'] },
  { ents: [{ ...ENTS[0], ...P(330), movementMode: 4 }, ENTS[1]], nav: [{}], advance: 3000, call: ['walk'] }, { nav: [{}], advance: 1000, call: ['walk'] }, { nav: [{}], advance: 1600, call: ['walk'] },
  { ents: ENTS, nav: [{}, {}], watch: ['giveup'], advance: 1000, call: ['walk'] },
  { cfgSet: RECORDED, gpPatch: { pose: P(330) }, nav: [], call: ['begin'] }, { gpPatch: { pose: P(330, 500, 0x8001) }, call: ['walk'] },
  { set: [['Restock.trip', { phase: 'vendor', route: [], index: 0 }]], call: ['walk'] },
  { set: [['Restock.trip', { phase: 'return', route: [P(110), P(330)], index: 1, movedAt: 0, progressAt: 100000 }]], gpPatch: { pose: P(325) }, nav: [{}, {}], call: ['walk'] },
];
S['opening the shop'] = [
  { cfgSet: RECORDED, gpPatch: { pose: P(110) }, call: ['begin'] }, { advance: 1000, call: ['tick'] }, { advance: 1000, call: ['tick'] },
  { ents: [ENTS[0], { ...ENTS[1], ...P(400) }, ENTS[2]], advance: 300, call: ['tick'] }, { ents: [ENTS[0], ENTS[1], { ...ENTS[1], gid: 703, ...P(105) }], advance: 300, call: ['tick'] },
  { gpPatch: { targetPending: true }, advance: 300, call: ['tick'] }, { gpPatch: { targetPending: false, target: 700 }, advance: 300, call: ['tick'] },
  { gpPatch: { inventoryPending: true }, advance: 300, call: ['tick'] }, { gpPatch: { inventoryPending: false, shop: shop({ npc: 703 }) }, advance: 300, call: ['tick'] }, { gpPatch: { shop: shop(), shopCompletionRevision: 5 }, advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] },
  { advance: 15000, call: ['tick'] },
];
function buyFrom(o = {}) {
  return [{ cfgSet: [...RECORDED, ...(o.cfg || [])], gp: gp({ pose: P(110), shop: shop(o.shop), target: 700, ...(o.gp || {}) }), set: [['Restock.trip', { phase: 'buy', route: [P(110), P(330)], index: 0, at: 1000, movedAt: 0, best: null, progressAt: 1000, manualAt: 0, vendor: VENDOR, supplies: o.supplies || [{ kind: 'hp', on: true, refObjId: 11, low: 50, target: 200 }, { kind: 'mp', on: true, refObjId: 12, low: 30, target: 150 }], pending: null }]], label: 'in the shop' }];
}
S['buying: quantities and gold'] = [
  ...buyFrom(), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { inventorySlotCount: 17 } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { inventorySlotCount: 16, inventory: [{ slot: 13, refObjId: 11, quantity: 50 }, { slot: 14, refObjId: 11, quantity: 50 }, { slot: 15, refObjId: 12, quantity: 10 }] } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { progression: { gold: '1000' } } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { progression: { gold: '10' } } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { progression: { gold: '10' }, inventory: [{ slot: 15, refObjId: 12, quantity: 10 }] } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { progression: {} } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ supplies: [{ kind: 'mp', refObjId: 12, low: 30, target: 150 }] }), { advance: 300, call: ['tick'] },
  ...buyFrom({ supplies: [{ kind: 'cure', refObjId: 58, low: 2, target: 10 }], gp: { progression: { gold: '0' } } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ supplies: [{ kind: 'cure', refObjId: 58, low: 2, target: 10 }], shop: { offers: OFFERS.slice(0, 3) } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ supplies: [{ kind: 'vigor', refObjId: 99, low: 2, target: 10 }] }), { advance: 300, call: ['tick'] },
];
S['buying: pet supplies and pending purchases'] = [
  ...buyFrom({ supplies: [{ kind: 'hgp', refObjId: 21, low: 1, target: 5 }, { kind: 'kit', refObjId: 22, low: 1, target: 5 }, { kind: 'reverse', refObjId: 3795, low: 0, target: 1 }, { kind: 'hp', refObjId: 11, low: 50, target: 200 }], shop: { offers: OFFERS.slice(0, 1) } }),
  { advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] },
  { advance: 11000, call: ['tick'] }, { advance: 1001, call: ['tick'] },
  ...buyFrom(), { advance: 300, call: ['tick'] }, { advance: 100, gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 200 }, { slot: 15, refObjId: 12, quantity: 10 }] }, call: ['tick'] },
  { advance: 500, call: ['tick'] }, { advance: 300, call: ['tick'] },
  ...buyFrom({ shop: { error: 'closed' } }), { advance: 300, call: ['tick'] }, ...buyFrom({ gp: { error: 'busy' } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { target: 0 } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { inventoryPending: true } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ gp: { inventory: [{ slot: 13, refObjId: 11, quantity: 200 }, { slot: 15, refObjId: 12, quantity: 150 }] } }), { advance: 300, call: ['tick'] }, { advance: 50, call: ['tick'] },
];

// Exact edges the scenarios above don't pin down.
const TRIP_AT = (x, extra = {}) => ({ phase: 'vendor', route: [P(110), P(200), P(330), P(x)], index: 2, at: 100000, movedAt: 0, best: null, progressAt: 100000, manualAt: 0, vendor: VENDOR, supplies: [{ kind: 'hp', on: true, refObjId: 11, low: 50, target: 200 }], pending: null, ...extra });
S['edges: offers, validation, starting'] = [
  { call: ['offerKind', { refObjId: 11, contents: [{ refObjId: 11, quantity: 1 }, { refObjId: 12, quantity: 1 }], items: [{ refObjId: 11, typeFlags: HP }] }] },
  { cfgSet: [...RECORDED, ['hp.target', 10000]], call: ['validate'] },
  { cfgSet: [['hp.target', 200]], gpPatch: { pose: P(780) }, call: ['begin'] }, { set: [['Restock.trip', null]], gpPatch: { pose: P(331) }, label: 'reset' },
  { set: [['Manual.lastAt', 100000 - 7500]], call: ['tick'] }, { set: [['Manual.lastAt', 0]], gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 50 }, { slot: 15, refObjId: 12, quantity: 31 }] }, call: ['tick'] },
];
S['edges: walking'] = [
  { cfgSet: RECORDED, set: [['Restock.trip', TRIP_AT(345)]], gpPatch: { pose: P(342) }, nav: [], call: ['walk'] },
  { set: [['Restock.trip', TRIP_AT(345)]], gpPatch: { pose: P(345) }, nav: [{ error: 'Wall' }], call: ['walk'] },
  { set: [['Restock.trip', TRIP_AT(345)]], gpPatch: { pose: P(345) }, nav: [{}, {}], call: ['walk'] }, { gpPatch: { pose: P(348.5) }, nav: [{}, {}], advance: 15000, call: ['walk'] }, { nav: [{}, {}], advance: 6000, call: ['walk'] },
  { set: [['Restock.trip', TRIP_AT(345)]], gpPatch: { pose: P(345) }, ents: [{ ...ENTS[0], ...P(345), movementMode: 4 }, ENTS[1]], nav: [{}], advance: 3000, call: ['walk'] },
  { nav: [{}], advance: 2200, call: ['walk'] }, { nav: [{}], advance: 400, call: ['walk'] }, { ents: ENTS, label: 'stand up' },
];
S['edges: opening'] = [
  { cfgSet: RECORDED, set: [['Restock.trip', TRIP_AT(345, { phase: 'open', at: 100000, openSent: false })]], gpPatch: { pose: P(110) },
    ents: [ENTS[0], { ...ENTS[1], gid: 703, ...P(250) }, ENTS[1]], call: ['tick'] },
  { gpPatch: { target: 700, targetPending: true }, advance: 300, call: ['tick'] },
  { gpPatch: { targetPending: false, shop: shop(), shopCompletionRevision: 1 }, advance: 300, call: ['tick'] }, { advance: 300, call: ['tick'] },
  { advance: 14000, call: ['tick'] }, { advance: 400, call: ['tick'] }, { advance: 500, call: ['tick'] },
];
S['edges: buying'] = [
  ...buyFrom(), { advance: 300, call: ['tick'] }, { advance: 450, gpPatch: { inventory: [{ slot: 13, refObjId: 11, quantity: 140 }, { slot: 14, refObjId: 11, quantity: 50 }, { slot: 15, refObjId: 12, quantity: 10 }] }, call: ['tick'] }, { advance: 60, call: ['tick'] },
  ...buyFrom({ gp: { inventorySlotCount: 14, inventory: [{ slot: 13, refObjId: 11 }] } }), { advance: 300, call: ['tick'] },
  ...buyFrom({ supplies: [{ kind: 'hgp', refObjId: 21, low: 1, target: 5 }, { kind: 'hp', refObjId: 11, low: 50, target: 200 }], shop: { offers: OFFERS.slice(0, 1) } }), { advance: 300, call: ['tick'] },
  { set: [['Restock.trip', null]], gp: gp({ shop: shop(), target: 700, pose: P(110) }), call: ['beginRecording'] }, { gpPatch: { pose: P(330) }, call: ['sample', true] }, { call: ['finishRecording'] },
];

module.exports = { run, scenarios: S };
