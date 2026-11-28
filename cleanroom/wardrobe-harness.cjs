'use strict';
// Shared harness for the clean-room Wardrobe core (WdData, Wardrobe and the wd* helpers the bot's own
// lean-wardrobe.js uses). Runs scripted steps on top of the clean-room helpers, World and Display, with a
// synthetic catalogue and stand-ins for Settings, UI, Items, Assets and LeanWardrobe, and observes results,
// the outfit settings, what the game is handed (and whether the same arrays are updated in place), log
// lines, toasts and saves.
// record-wardrobe.cjs runs it on the reference build; test/wardrobe.test.cjs on core-wardrobe.js.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { enc, makeEnv } = require('./harness.cjs');
const { dec } = require('./world-harness.cjs');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const deps = ['core-util.js', 'core-geometry.js', 'core-world.js', 'core-display.js'].map(read).join('\n');

const tf = (t4, t3) => ((t4 << 11) | (t3 << 7) | 32 | 12) >>> 0;
// ------------------------------------------------------------------ catalogue
const B = 'CH_M,CH_W', E = 'EU_M,EU_W', ALL = 'CH_M,CH_W,EU_M,EU_W';
const ITEMS = [
  [1014, 'ITEM_CH_M_HEAVY_05_FA_A', 5, -1, 'CH_M', 0, 3], [1201, 'ITEM_MALL_CHEST_ODD_05_X', 1, -1, 'CH_M', 0, 2], [1202, 'ITEM_MALL_HANDS_ODD_02_X', 3, -1, 'CH_M', 0, 7],
  [1001, 'ITEM_CH_M_HEAVY_05_HA_A', 0, -1, 'CH_M', 0, 3], [1002, 'ITEM_CH_M_HEAVY_05_BA_A', 1, -1, 'CH_M', 5, 3], [1003, 'ITEM_CH_M_HEAVY_05_SA_A', 2, -1, 'CH_M', 0, 3],
  [1004, 'ITEM_CH_M_HEAVY_05_AA_A', 3, -1, 'CH_M', 0, 3], [1005, 'ITEM_CH_M_HEAVY_05_LA_A', 4, -1, 'CH_M', 0, 3], [1006, 'ITEM_CH_M_HEAVY_05_FA_A', 5, -1, 'CH_M', 0, 3],
  [1007, 'ITEM_CH_M_HEAVY_05_HA_B_RARE', 0, -1, 'CH_M', 1, 3], [1008, 'ITEM_CH_M_HEAVY_05_HA_C_DEF', 0, -1, 'CH_M', 0, 3], [1009, 'ITEM_CH_M_HEAVY_05_HA_A_SUPER_HONOR', 0, -1, 'CH_M', 0, 3],
  [1010, 'ITEM_CH_M_LIGHT_07_BA_A', 1, -1, 'CH_M', 0, 2], [1011, 'ITEM_CH_W_CLOTHES_03_LA_A_MAGIC', 4, -1, 'CH_W', 0, 1], [1012, 'ITEM_CH_M_HEAVY_05_BA_A_LEGEND', 1, -1, 'CH_M', 1, 3],
  [1013, 'ITEM_CH_M_HEAVY_05_CA_A', 0, -1, 'CH_M', 0, 3],
  [1101, 'ITEM_EU_M_HEAVY_05_HA_A', 0, -1, 'EU_M', 0, 3], [1102, 'ITEM_EU_W_LIGHT_04_BA_A_MYTH', 1, -1, 'EU_W', 0, 2],
  [2001, 'ITEM_CH_SWORD_05_A', 6, -1, B, 0, 0], [2002, 'ITEM_CH_BLADE_04_C_RARE', 6, -1, B, 1, 0], [2003, 'ITEM_CH_BOW_05_A', 6, -1, B, 0, 0], [2004, 'ITEM_CH_SPEAR_03_A', 6, -1, B, 0, 0],
  [2005, 'ITEM_CH_TBLADE_05_B', 6, -1, B, 0, 0], [2006, 'ITEM_EU_SWORD_05_A', 6, -1, E, 0, 0], [2007, 'ITEM_EU_TSWORD_05_A', 6, -1, E, 0, 0], [2008, 'ITEM_EU_CROSSBOW_02_A', 6, -1, E, 0, 0],
  [2009, 'ITEM_EU_DAGGER_05_A', 6, -1, E, 0, 0], [2010, 'ITEM_EU_STAFF_05_A_RARE', 6, -1, E, 0, 0], [2011, 'ITEM_EU_HARP_05_A', 6, -1, E, 0, 0], [2012, 'ITEM_EU_AXE_05_A', 6, -1, E, 0, 0],
  [2013, 'ITEM_FORT_FORTRESS_HAMMER_2', 6, -1, ALL, 0, 0], [2014, 'ITEM_CH_SWORD_03_A', 6, -1, B, 0, 0], [2015, 'ITEM_EU_DARKSTAFF_05_A', 6, -1, E, 0, 0], [2016, 'ITEM_EU_TSTAFF_05_A', 6, -1, E, 0, 0],
  [2101, 'ITEM_CH_SHIELD_05_A', 7, -1, B, 0, 0], [2102, 'ITEM_EU_SHIELD_04_A_RARE', 7, -1, E, 0, 0], [2103, 'ITEM_CH_SHIELD_03_B', 7, -1, B, 0, 0],
  [3001, 'ITEM_ETC_TRADE_TRADER_03', 8, -1, ALL, 0, 0], [3002, 'ITEM_ETC_TRADE_THIEF_05', 8, -1, ALL, 0, 0], [3003, 'ITEM_ETC_TRADE_HUNTER_02', 8, -1, ALL, 0, 0], [3004, 'ITEM_MALL_FRPVP_VOUCHER_B', 8, -1, ALL, 0, 0],
  [3005, 'ITEM_MALL_SPECIAL_DRESS_07_X', 8, -1, ALL, 0, 0],
  [4001, 'ITEM_MALL_AVATAR_M_HAT_01', -1, 0, 'CH_M,EU_M', 0, 0], [4002, 'ITEM_MALL_AVATAR_M_DRESS_02', -1, 1, 'CH_M', 0, 0], [4003, 'ITEM_MALL_AVATAR_ATTACH_03', -1, 2, ALL, 0, 0],
  [4004, 'ITEM_MALL_AVATAR_FLAG', -1, 3, ALL, 0, 0], [4005, 'ITEM_MALL_AVATAR_W_HAT_01', -1, 0, 'CH_W', 0, 0],
  'not a row', [5.5, 'X', 1, -1, B], [5001, 'NOWHERE', 9, 4, B], [5002, null, 3, -1, ''], [5003, 'ITEM_CH_M_HEAVY_05_HA_A', 2.5, 1, 'CH_M', 0, 0],
];
const MODELS = [[9001, 'CHAR_CH_MAN_ADVENTURER', 0], [9002, 'CHAR_CH_WOMAN_ADVENTURER', 0], [9003, 'CHAR_EU_MAN_WARRIOR', 0], [9004, 'CHAR_EU_WOMAN_WIZARD', 0],
  [9010, 'COS_C_HORSE_01', 1], [9011, 'COS_C_CAMEL_02', 1], [9012, 'COS_T_DONKEY', 1], 'x', [9013, 'NPC_OTHER', 0]];
const NPC = [[8001, 'COS_P_WOLF_01', 'cos'], [8003, 'COS_P_WOLF_05', 'cos'], [8002, 'COS_P_WOLF_03', 'cos'], [8004, 'COS_P_FOX', 'cos'], [8005, 'COS_P_PINKPIG_01', 'cos'],
  [8006, 'COS_P_SPOT_RABBIT', 'cos'], [8007, 'COS_P_RAVEN_01', 'cos'], [8009, 'COS_P_RAVEN_02', 'cos'], [8010, 'COS_P_WOLFY_01', 'cos'], [8011, 'COS_P_WOLFY_04', 'cos'], [8008, 'MOB_X', 'mob'], [8.5, 'COS_P_BAD', 'cos'], 'y'];
const TEXTS = { SN_COS_C_HORSE_01: 'Horse', SN_COS_C_CAMEL: 'Camel', SN_COS_P_WOLF_01: 'Wolf', SN_COS_P_FOX_01: 'Silver Fox', SN_COS_P_WOLFY_01: 'Wolf', PARAM_RARE_SECOND: 'Moon seal' };

async function run(source, steps) {
  const env = makeEnv();
  env.perf = 1000;
  const ctx = { W: { localStorage: env.localStorage }, performance: { now: () => env.perf }, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, console: env.console, __data: { ITEMS, MODELS, NPC, TEXTS } };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  vm.runInContext(`(() => { let s = 7; Math.random = () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296); })();`, ctx);
  const STUBS = `
const __calls = [];
const Settings = { profile: { wardrobe: {} }, saveProfile() { __calls.push(['save']); } };
const UI = { toast(t, k, ms) { __calls.push(['toast', t, k, ms]); } };
const Items = {
  name(r) { return 'Item ' + r; }, text(k, f) { return k === 'PARAM_RARE_SECOND' ? 'Moon seal' : ''; }, iconDdj(r) { return r % 2 ? 'icon/item/china/x_' + r + '.ddj' : ''; },
  slotName(s) { return s === 1 ? 'Body armour' : ''; }, ready() { __calls.push(['Items.ready']); return Promise.resolve(true); },
};
const Assets = {
  mode: 'ok',
  wardrobe() { __calls.push(['Assets.wardrobe']); if (this.mode === 'fail') return Promise.reject(new Error('offline')); if (this.mode === 'bad') return Promise.resolve({ items: 'no' }); return Promise.resolve({ items: __data.ITEMS, models: __data.MODELS }); },
  npcModels() { __calls.push(['Assets.npcModels']); if (this.petMode === 'empty') return Promise.resolve([]); if (this.petMode === 'fail') return Promise.reject(new Error('no models')); return Promise.resolve(__data.NPC); },
  texts() { __calls.push(['Assets.texts']); return Promise.resolve(__data.TEXTS); },
};
const LeanWardrobe = { load(force) { __calls.push(['LeanWardrobe.load', !!force]); return 'loading'; } };`;
  vm.runInContext(deps + '\n' + STUBS + '\n' + source + '\n;globalThis.__x = { World, Display, Log, Settings, Assets, calls: __calls, WdData, Wardrobe, wd: { wdAvatarName: typeof wdAvatarName === "function" ? wdAvatarName : null, wdFold: typeof wdFold === "function" ? wdFold : null, wdJobMode: typeof wdJobMode === "function" ? wdJobMode : null, wdKindName: typeof wdKindName === "function" ? wdKindName : null, wdSlotName: typeof wdSlotName === "function" ? wdSlotName : null, wdTid4: typeof wdTid4 === "function" ? wdTid4 : null } };', ctx, { filename: 'wardrobe.js' });
  const x = ctx.__x;
  const { World, Settings, WdData, Wardrobe } = x;
  World.phase = 'world';
  const labels = new WeakMap(); let ln = 0;
  const label = (o) => { if (!o || typeof o !== 'object') return null; if (!labels.has(o)) labels.set(o, 'L' + ln++); return labels.get(o); };
  const plain = (v, depth = 0) => {
    const tag = Object.prototype.toString.call(v);
    if (tag === '[object Set]') return { $set: [...v].map(x => JSON.stringify(enc(x))).sort() };
    if (tag === '[object Map]') return { $map: [...v.entries()].map(([k, w]) => [enc(k), depth > 2 ? '…' : plain(w, depth + 1)]) };
    if (Array.isArray(v)) return v.map(w => plain(w, depth + 1));
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = plain(v[k], depth + 1); return { $obj: o }; }
    return enc(v);
  };
  const rowOut = (r) => (r && typeof r === 'object' && 'code' in r && 'bodies' in r ? { row: r.id } : plain(r));
  const out = (v) => (Array.isArray(v) ? v.map(rowOut) : rowOut(v));
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
  const obs = [];
  for (const raw of steps) {
    const step = dec(raw);
    if (step.advance) { env.perf += step.advance; env.advance(step.advance); }
    if (step.cfg) Settings.profile.wardrobe = vm.runInContext('(' + JSON.stringify(step.cfg) + ')', ctx);
    if (step.cfgSet) for (const [p, v] of step.cfgSet) { const parts = p.split('.'); let o = Settings.profile.wardrobe; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = vm.runInContext('(' + JSON.stringify(v) + ')', ctx); }
    if (step.assets) Object.assign(x.Assets, step.assets);
    if (step.gp) World.gp = vm.runInContext('(' + JSON.stringify(step.gp) + ')', ctx);
    if (step.ents) { World.ents.clear(); for (const [i, e] of vm.runInContext('(' + JSON.stringify(step.ents) + ')', ctx).entries()) World.ents.set(e && e.gid != null ? e.gid : 'null' + i, e); }
    if (step.set) for (const [p, v] of step.set) { const parts = p.split('.'); let o = x; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = vm.runInContext('(' + JSON.stringify(v) + ')', ctx); }
    x.calls.length = 0;
    const lines = x.Log.lines.length;
    const o = { step: step.label || (step.call ? step.call[0] : 'set') };
    if (step.call) {
      const [name, ...args] = step.call;
      const [obj, m] = name.split('.');
      const target = obj === 'wd' ? x.wd : x[obj];
      const real = args.map(a => (a && typeof a === 'object' && '$row' in a ? WdData.byId.get(a.$row) : a && typeof a === 'object' && '$ent' in a ? World.ents.get(a.$ent) : a && typeof a === 'object' && '$inv' in a ? World.gp.inventory : vm.runInContext('(' + JSON.stringify(a === undefined ? null : a) + ')', ctx)));
      try {
        let r = target[m](...real);
        if (r && typeof r.then === 'function') { o.promise = true; r = await r; }
        o.ret = out(r);
        if (r && typeof r === 'object') o.retLabel = label(r);
      } catch (e) { o.threw = String(e && e.message); }
      await flush();
    }
    if (step.flush) await flush();
    o.calls = x.calls.map(enc);
    o.lines = x.Log.lines.slice(lines).map(l => [l.level, l.text]);
    o.cfg = plain(Settings.profile.wardrobe);
    const W = Wardrobe;
    o.wardrobe = {
      inv: W.inv ? [label(W.inv), plain(W.inv)] : enc(W.inv), baseInv: label(W.baseInv), av: W.av ? [label(W.av), plain(W.av)] : enc(W.av), baseAv: label(W.baseAv),
      body: enc(W.body), learned: plain(W.learned), warned: plain(W.warned), applyTimer: !!W.applyTimer, view: plain(W.view), setOpt: plain(W.setOpt),
    };
    if (step.data) o.data = {
      ready: WdData.ready(), rows: WdData.rows ? WdData.rows.map(r => [r.id, r.code, r.slot, r.av, [...r.bodies].sort(), r.glow, r.ac, plain(r.m), Object.keys(r).join()]) : null,
      byId: WdData.byId.size, bodyByModel: plain(WdData.bodyByModel), modelName: plain(WdData.modelName), pets: plain(WdData.pets), mounts: plain(WdData.mounts),
      petIds: plain(WdData.petIds), mountIds: plain(WdData.mountIds), error: enc(WdData.error), petsReady: enc(WdData.petsReady),
    };
    obs.push(o);
  }
  obs.push({ display: { rewriters: x.Display.rewriters.map(r => r.name), gameplay: x.Display.gameplayRewriters.map(r => r.name) } });
  return obs;
}

module.exports = { run, tf };
