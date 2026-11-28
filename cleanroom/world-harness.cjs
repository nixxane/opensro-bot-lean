'use strict';
// Shared harness for the clean-room World mirror. Feeds a list of steps (session updates, event batches,
// snapshot clocks, ...) to a World implementation and observes, after every step: each bus event it
// emitted (with which object it passed), its public state, and the answer to every query.
// record-world.cjs runs it on the reference build; test/world.test.cjs on core-world.js.
// Steps are plain JSON so live captures (cleanroom/traces/) replay the same way.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { enc, makeEnv } = require('./harness.cjs');

const root = path.resolve(__dirname, '..');
const deps = ['core-util.js', 'core-geometry.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');

// Stand-in for the display layer: World hands the game a display copy when rewriters are registered.
const DISPLAY_STUB = `
const Display = {
  rewriters: [], gameplayRewriters: [], calls: [],
  apply(e) { this.calls.push(['apply', e && e.gid]); return { ...e, displayCopy: true }; },
  applyGameplay(s) { this.calls.push(['applyGameplay']); return { ...s, displayCopy: true }; },
};`;

// Decode the tagged JSON of a step ({$u:1} = undefined, {$num:'NaN'} ...) into plain values.
function dec(v) {
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === 'object') {
    if (v.$u === 1 && Object.keys(v).length === 1) return undefined;
    if ('$num' in v && Object.keys(v).length === 1) return Number(v.$num === '-0' ? -0 : v.$num);
    const o = {};
    for (const k of Object.keys(v)) o[k] = dec(v[k]);
    return o;
  }
  return v;
}

const hash = (v) => crypto.createHash('sha1').update(JSON.stringify(enc(v))).digest('hex').slice(0, 12);

function run(worldSource, steps) {
  const env = makeEnv();
  const ctx = {
    W: { localStorage: env.localStorage }, performance: { now: () => env.perf },
    setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, console: env.console,
  };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  vm.runInContext(deps + '\n' + DISPLAY_STUB + '\n' + worldSource + '\n;globalThis.__w = { World, bus, Display };', ctx, { filename: 'world.js' });
  const { World, bus, Display } = ctx.__w;

  // identity labels: every input object (to depth 3) and every gp the mirror produces
  const labels = new WeakMap();
  const label = (o, name) => { if (o && typeof o === 'object' && !labels.has(o)) labels.set(o, name); };
  const tag = (o) => (o && typeof o === 'object' ? (labels.get(o) || 'new:' + hash(o)) : enc(o));
  const register = (o, name, depth) => {
    if (!o || typeof o !== 'object' || depth < 0) return;
    label(o, name);
    for (const k of Object.keys(o)) register(o[k], name + '.' + k, depth - 1);
  };

  const emits = [];
  const realEmit = bus.emit;
  bus.emit = function (ev, ...args) { emits.push([ev, args]); return realEmit.call(this, ev, ...args); };

  const wrapped = { onCast: 0, rebuildCatalog: 0 };
  const obs = [];
  steps.forEach((step, n) => {
    env.perf = step.t;
    const data = dec(step.data);
    register(data, 's' + n, 4);
    emits.length = 0;
    Display.calls.length = 0;
    let threw = null;
    try {
      if (step.op === 'session') World.applySession(data);
      else if (step.op === 'batch') World.applyBatch(data);
      else if (step.op === 'snapshot') {
        const d = data || {};
        let buf;
        if (d.type === 'u8') buf = vm.runInContext(`new Uint8Array(${d.bytes ?? 16})`, ctx);
        else if (d.type === 'none') buf = d.value;
        else {
          buf = vm.runInContext(`new ArrayBuffer(${d.bytes ?? 16})`, ctx);
          if ((d.bytes ?? 16) >= 16) new DataView(buf).setFloat64(8, d.sim, true);
        }
        World.onSnapshot(buf);
      } else if (step.op === 'failure') World.failure = data;
      else if (step.op === 'display') { Display.rewriters.length = data.ents ? 1 : 0; Display.gameplayRewriters.length = data.gp ? 1 : 0; }
      else if (step.op === 'wrap') {
        // as the party and skills modules do after load: replace the method, call the original with this
        const cast = World.onCast, rebuild = World.rebuildCatalog;
        World.onCast = function (c) { wrapped.onCast++; return cast.call(this, c); };
        World.rebuildCatalog = function (l) { wrapped.rebuildCatalog++; return rebuild.call(this, l); };
      } else throw new Error('unknown op ' + step.op);
    } catch (e) { threw = String(e && e.message); }
    label(World.gp, 'gp@' + n);
    obs.push(observe(World, Display, data, step, emits, tag, threw, wrapped));
  });
  return obs;
}

function mapEntries(m, tag) { return m && typeof m === 'object' && typeof m.entries === 'function' ? [...m.entries()].map(([k, v]) => [enc(k), tag(v)]) : 'not a map'; }

function observe(World, Display, data, step, emits, tag, threw, wrapped) {
  const o = { threw, wrapped: { ...wrapped } };
  o.emits = emits.map(([ev, args]) => [ev, ...args.map(tag)]);
  o.display = Display.calls.slice();
  if (step.op === 'batch' && data && Array.isArray(data.events)) {
    // what the game would be handed: the display copy or the real object
    o.handed = data.events.map(ev => (ev && ev.entity ? tag(ev.entity) : ev && ev.state ? tag(ev.state) : null));
  }
  o.state = {
    phase: enc(World.phase), session: tag(World.session), failure: enc(World.failure), epoch: enc(World.epoch),
    charName: enc(World.charName), simOffset: enc(World.simOffset), berserkGauge: enc(World.berserkGauge),
    gp: World.gp ? [tag(World.gp), hash(World.gp)] : enc(World.gp),
    ents: mapEntries(World.ents, tag), hpSeen: mapEntries(World.hpSeen, tag), attackers: mapEntries(World.attackers, tag),
    hitByOthers: mapEntries(World.hitByOthers, tag), hitByUs: mapEntries(World.hitByUs, tag),
    catalog: mapEntries(World.catalog, tag),
    groups: World.groups && typeof World.groups.entries === 'function' ? [...World.groups.entries()].map(([g, arr]) => [enc(g), arr.map(s => enc(s && s.id))]) : 'not a map',
  };
  const q = {};
  const ask = (name, fn) => { try { q[name] = tagDeep(fn(), tag); } catch (e) { q[name] = { threw: e && e.constructor && e.constructor.name }; } };
  for (const name of ['inWorld', 'localGid', 'local', 'pose', 'me', 'isDead', 'isSitting', 'target', 'freeBagSlots', 'items', 'simNow', 'isCasting']) ask(name, () => World[name]());
  const gids = new Set([0, 1, 100, 999]);
  if (World.ents && World.ents.keys) for (const g of World.ents.keys()) gids.add(g);
  for (const v of World.gp?.vitals || []) if (v && v.gid != null) gids.add(v.gid);
  for (const g of gids) {
    const e = World.ents?.get?.(g) || { gid: g, kind: 'monster', regionId: 0x5a87, x: 10, z: 10, maxHp: 1000 };
    ask('vitalsOf:' + g, () => World.vitalsOf(g));
    ask('hpOf:' + g, () => World.hpOf(g));
    ask('isAlive:' + g, () => World.isAlive(e));
    ask('hpPctOf:' + g, () => World.hpPctOf(e));
    ask('distTo:' + g, () => World.distTo(e));
  }
  ask('isAlive:null', () => World.isAlive(null));
  ask('hpPctOf:null', () => World.hpPctOf(null));
  ask('distTo:null', () => World.distTo(null));
  const ids = new Set([0, 1, 9999]);
  if (World.catalog && World.catalog.keys) for (const id of World.catalog.keys()) ids.add(id);
  for (const id of World.gp?.skills || []) ids.add(id);
  for (const id of ids) {
    for (const name of ['skill', 'learned', 'skillName', 'cooldownLeft', 'buffRemaining']) ask(name + ':' + id, () => World[name](id));
  }
  const groupKeys = new Set([0, 1, 'none']);
  if (World.groups && World.groups.keys) for (const g of World.groups.keys()) groupKeys.add(g);
  for (const g of groupKeys) for (const fb of [0, 11, 12, 9999]) ask(`bestOfGroup:${g}:${fb}`, () => World.bestOfGroup(g, fb));
  for (let c = 0; c <= 6; c++) ask('itemCooldownLeft:' + c, () => World.itemCooldownLeft(c));
  o.queries = q;
  return o;
}

// Results with objects inside: label the objects that are inputs/gp, encode the rest.
function tagDeep(v, tag) {
  if (v && typeof v === 'object') {
    const t = tag(v);
    if (typeof t === 'string' && !t.startsWith('new:')) return { $ref: t };
    if (Array.isArray(v)) return v.map(x => tagDeep(x, tag));
    const out = {};
    for (const k of Object.keys(v)) out[k] = tagDeep(v[k], tag);
    return { $obj: out };
  }
  return enc(v);
}

module.exports = { run, dec };
