'use strict';
// Shared harness for the clean-room worker hook (Hook, installWorkerHook, attachSimulation,
// onSimulationMessage) and Display. Runs scripted steps against an implementation with a fake page Worker
// class and records every native call, what reaches World, log lines, bus events and Hook's state.
// record-hook.cjs runs it on the reference build; test/hook.test.cjs on core-hook.js + core-display.js.
process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { enc, makeEnv } = require('./harness.cjs');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const deps = ['core-util.js', 'core-geometry.js'].map(read).join('\n');

function run(source, steps) {
  const env = makeEnv();
  const log = [];
  let nextId = 1;
  const ctx = { performance: { now: () => env.perf }, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, console: env.console, __log: log };
  vm.createContext(ctx);
  vm.runInContext('Date', ctx).now = () => env.date;
  // The page's own Worker class, built inside the sandbox so instanceof and prototypes behave natively.
  vm.runInContext(`
    class NativeWorker {
      constructor(url, opts) { this.id = globalThis.__nextId(); this.listeners = {}; __log.push(['ctor', this.id, String(url), opts && opts.name]); }
      addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); __log.push(['listen', this.id, type]); }
    }
    NativeWorker.prototype.postMessage = function (msg) { __log.push(['native post', this && this.id, msg && msg.kind, msg && msg.command ? msg.command.kind : undefined, arguments.length]); return 'native-result'; };
    globalThis.W = { Worker: NativeWorker, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {}, key() { return null }, length: 0 } };
    globalThis.__Native = NativeWorker; globalThis.__nativePost = NativeWorker.prototype.postMessage;`, ctx);
  ctx.__nextId = () => nextId++;
  const worldStub = `
const World = {
  failure: null, calls: [],
  onSnapshot(b) { this.calls.push(['onSnapshot', b && b.byteLength]); },
  applyBatch(b) { this.calls.push(['applyBatch', b && b.tag]); if (b && b.throws) throw new Error(b.throws === 'string' ? undefined : 'bad batch'); if (b && b.throwsRaw) throw 'raw problem'; },
  applySession(s) { this.calls.push(['applySession', s && s.phase]); },
};`;
  vm.runInContext(deps + '\n' + worldStub + '\n' + source + '\n;globalThis.__x = { Hook, Display, World, Log, bus, installWorkerHook: typeof installWorkerHook === "function" ? installWorkerHook : undefined };', ctx, { filename: 'hook.js' });
  const x = ctx.__x;
  const Native = ctx.__Native, nativePost = ctx.__nativePost;
  const workers = {};
  const emits = [];
  const realEmit = x.bus.emit;
  x.bus.emit = function (ev, ...a) { if (ev !== 'log') emits.push([ev, ...a.map(enc)]); return realEmit.call(this, ev, ...a); };
  const obs = [];
  for (const step of steps) {
    log.length = 0; emits.length = 0; x.World.calls.length = 0;
    const lines = x.Log.lines.length;
    const o = { op: step.op };
    try {
      switch (step.op) {
        case 'install': o.ret = enc(x.installWorkerHook()); break;
        case 'new': { const w = new ctx.W.Worker(step.url, step.name === undefined ? undefined : { name: step.name }); workers[step.as] = w; o.isNative = w instanceof Native; o.isPageClass = Object.getPrototypeOf(w) === ctx.W.Worker.prototype; break; }
        case 'post': {
          const w = workers[step.to];
          const msg = vm.runInContext('(' + JSON.stringify(step.msg) + ')', ctx);
          o.ret = enc(step.via === 'native' ? Native.prototype.postMessage.call(w, msg) : step.transfer ? w.postMessage(msg, []) : w.postMessage(msg));
          break;
        }
        case 'message': {
          const w = workers[step.from];
          let data = step.data;
          if (step.buffer) { data = vm.runInContext(`({ ${step.kind ? "kind: '" + step.kind + "', " : ''}buffer: new ${step.buffer.type || 'ArrayBuffer'}(${step.buffer.bytes}) })`, ctx); }
          else data = vm.runInContext('(' + JSON.stringify(data) + ')', ctx);
          for (const fn of (w.listeners.message || [])) fn({ data });
          o.listeners = (w.listeners.message || []).length;
          break;
        }
        case 'hookPost': o.ret = enc(x.Hook.post ? x.Hook.post(vm.runInContext('(' + JSON.stringify(step.msg) + ')', ctx)) : 'no post'); break;
        case 'guards':
          x.Hook.guards.length = 0;
          for (const g of step.list) x.Hook.guards.push(vm.runInContext(`(c => { __log.push(['guard', '${g}', c && c.kind]); ${g === 'throw' ? "throw new Error('g')" : g === 'block' ? 'return true' : 'return false'}; })`, ctx));
          break;
        case 'observers':
          x.Hook.observers.length = 0;
          for (const g of step.list) x.Hook.observers.push(vm.runInContext(`(c => { __log.push(['observer', '${g}', c && c.kind]); ${g === 'throw' ? "throw new Error('o')" : ''} })`, ctx));
          break;
        case 'probe': x.Hook.probe = step.on ? vm.runInContext('[]', ctx) : null; break;
        case 'lock': Object.defineProperty(workers[step.worker], 'postMessage', { configurable: true, get() { return Native.prototype.postMessage; }, set() { throw new Error('locked'); } }); break;
        case 'emit': x.bus.emit(step.event, step.arg); break;
        case 'foreign-wrap': { // another page script wraps the worker's postMessage
          const prev = Native.prototype.postMessage;
          Native.prototype.postMessage = vm.runInContext('(prev => function (m) { __log.push(["foreign", m && m.kind]); return prev.apply(this, arguments); })', ctx)(prev);
          break;
        }
        case 'display-add': {
          const fn = vm.runInContext(`((out, orig) => { __log.push(['rewriter', '${step.name}', out && out.n, out === orig]); ${{
            copy: "return { ...out, n: (out.n || 0) + 1, by: '" + step.name + "' };", none: 'return undefined;', nul: 'return null;', prim: 'return 5;',
            throw: "throw new Error('rw " + step.name + "');", throwRaw: "throw 'raw';", throwNoMsg: 'throw {};', mutate: "out.touched = '" + step.name + "';", arr: 'return [1, 2];',
          }[step.how]} })`, ctx);
          x.Display[step.gameplay ? 'addGameplay' : 'add'](step.name, fn);
          break;
        }
        case 'display-apply': {
          const v = vm.runInContext('(' + JSON.stringify(step.value) + ')', ctx);
          const r = x.Display[step.gameplay ? 'applyGameplay' : 'apply'](v);
          o.ret = enc(r); o.same = r === v;
          break;
        }
        case 'display-run': { const v = vm.runInContext('({ n: 0 })', ctx); const r = x.Display.run(x.Display.rewriters, v); o.ret = enc(r); o.same = r === v; break; }
        default: throw new Error('unknown op ' + step.op);
      }
    } catch (e) { o.threw = String(e && e.message); }
    o.log = log.slice();
    o.world = x.World.calls.slice();
    o.failure = enc(x.World.failure);
    o.emits = emits.slice();
    o.lines = x.Log.lines.slice(lines).map(l => [l.level, l.text]);
    o.console = env.calls.splice(0).filter(c => c[0].startsWith('console'));
    const H = x.Hook;
    o.hook = {
      sim: H.sim ? H.sim.id : enc(H.sim), late: enc(H.late), post: typeof H.post, nativePost: H.nativePost === nativePost ? 'native' : enc(H.nativePost && 'other'),
      NativeWorker: H.NativeWorker === Native ? 'native' : enc(H.NativeWorker && 'other'), simUrl: enc(H.simUrl), assetUrl: enc(H.assetUrl),
      observers: Array.isArray(H.observers), guards: Array.isArray(H.guards), probe: enc(H.probe), keys: Object.keys(H).sort(),
      pageWorker: ctx.W.Worker === Native ? 'native' : 'replaced', protoPost: Native.prototype.postMessage === nativePost ? 'native' : 'patched',
    };
    o.display = { rewriters: x.Display.rewriters.map(r => r.name), gameplayRewriters: x.Display.gameplayRewriters.map(r => r.name), rewriterKeys: x.Display.rewriters[0] ? Object.keys(x.Display.rewriters[0]) : null };
    obs.push(o);
  }
  return obs;
}

const SESSION = (kind, extra = {}) => ({ kind: 'session', command: { kind: 'gameplay', command: { kind, ...extra } } });
const S = {};
S['declarations'] = [{ op: 'display-apply', value: { n: 0 } }];
S['early attach on creation'] = [
  { op: 'install' }, { op: 'install' },
  { op: 'new', as: 'a', url: 'blob:assets', name: 'sro-assets' }, { op: 'new', as: 'o', url: 'blob:other', name: 'something' }, { op: 'new', as: 'n', url: 'blob:noname' },
  { op: 'new', as: 's', url: 'https://x/sim.js', name: 'sro-simulation' }, { op: 'new', as: 's2', url: 'blob:sim2', name: 'sro-simulation' },
  { op: 'post', to: 's', msg: { kind: 'input', x: 1 } }, { op: 'post', to: 's', msg: SESSION('move') }, { op: 'post', to: 's', msg: SESSION('select'), transfer: true },
  { op: 'post', to: 's', msg: { kind: 'session' } }, { op: 'post', to: 's', msg: null }, { op: 'post', to: 'a', msg: { kind: 'load' } },
  { op: 'post', to: 'o', msg: { kind: 'world-ack' } }, { op: 'post', to: 'o', msg: { kind: 'world-ack' }, via: 'native' },
  { op: 'hookPost', msg: SESSION('attack', { gid: 5 }) },
];
S['late attach by message kind'] = [
  { op: 'install' }, { op: 'new', as: 'a', url: 'blob:a', name: 'sro-assets' }, { op: 'post', to: 'a', msg: { kind: 'decode' } }, { op: 'post', to: 'a', msg: 'text' }, { op: 'post', to: 'a', msg: null },
  { op: 'new', as: 'g', url: 'blob:game' }, { op: 'post', to: 'g', msg: { kind: 'recycle' } }, { op: 'post', to: 'g', msg: { kind: 'input' } },
  { op: 'post', to: 'g', msg: SESSION('pickup') }, { op: 'new', as: 's', url: 'blob:sim', name: 'sro-simulation' }, { op: 'hookPost', msg: { kind: 'x' } },
];
for (const k of ['world-ack', 'input', 'session', 'recycle']) S['late attach on ' + k] = [{ op: 'install' }, { op: 'new', as: 'g', url: 'blob:g' }, { op: 'post', to: 'g', msg: { kind: k } }, { op: 'post', to: 'g', msg: { kind: k } }];
S['no worker class'] = [{ op: 'hookPost', msg: {} }];
S['guards, observers and probe'] = [
  { op: 'install' }, { op: 'new', as: 's', url: 'blob:s', name: 'sro-simulation' },
  { op: 'observers', list: ['one', 'throw', 'two'] }, { op: 'post', to: 's', msg: SESSION('move') }, { op: 'post', to: 's', msg: { kind: 'session' } }, { op: 'post', to: 's', msg: { kind: 'session', command: null } },
  { op: 'guards', list: ['pass', 'throw', 'block', 'pass'] }, { op: 'post', to: 's', msg: SESSION('select') },
  { op: 'guards', list: ['throw', 'pass'] }, { op: 'post', to: 's', msg: SESSION('attack') },
  { op: 'guards', list: [] }, { op: 'probe', on: true }, { op: 'post', to: 's', msg: SESSION('skill') }, { op: 'post', to: 's', msg: { kind: 'input' } },
  { op: 'guards', list: ['block'] }, { op: 'post', to: 's', msg: SESSION('move') }, { op: 'probe', on: false }, { op: 'post', to: 's', msg: SESSION('move') },
  { op: 'hookPost', msg: SESSION('move') },
];
S['messages from the simulation'] = [
  { op: 'install' }, { op: 'new', as: 's', url: 'blob:s', name: 'sro-simulation' },
  { op: 'message', from: 's', buffer: { bytes: 32 }, kind: 'snapshot' }, { op: 'message', from: 's', buffer: { bytes: 32 } }, { op: 'message', from: 's', buffer: { bytes: 16 } },
  { op: 'message', from: 's', buffer: { bytes: 32, type: 'Uint8Array' } }, { op: 'message', from: 's', buffer: { bytes: 64 }, kind: 'snapshot' }, { op: 'message', from: 's', buffer: { bytes: 32 }, kind: 'world' },
  { op: 'message', from: 's', data: { kind: 'snapshot' } },
  { op: 'message', from: 's', data: { kind: 'world', batch: { tag: 'b1' } } }, { op: 'message', from: 's', data: { kind: 'world' } },
  { op: 'message', from: 's', data: { kind: 'session', state: { phase: 'world' } } }, { op: 'message', from: 's', data: { kind: 'session' } },
  { op: 'message', from: 's', data: { kind: 'failure', message: 'worker died' } }, { op: 'message', from: 's', data: { kind: 'failure' } }, { op: 'message', from: 's', data: { kind: 'failure', message: 7 } },
  { op: 'message', from: 's', data: { kind: 'world', batch: { tag: 'b2', throws: true } } }, { op: 'message', from: 's', data: { kind: 'world', batch: { tag: 'b3', throws: 'string' } } },
  { op: 'message', from: 's', data: { kind: 'world', batch: { tag: 'b4', throwsRaw: true } } },
  { op: 'message', from: 's', data: null }, { op: 'message', from: 's', data: 'text' }, { op: 'message', from: 's', data: 12 }, { op: 'message', from: 's', data: { kind: 'other' } },
];
S['observer install fails'] = [
  { op: 'install' }, { op: 'new', as: 'g', url: 'blob:g' }, { op: 'lock', worker: 'g' }, { op: 'post', to: 'g', msg: { kind: 'input' }, via: 'native' }, { op: 'post', to: 'g', msg: SESSION('move') },
];
S['attached restores the prototype'] = [
  { op: 'install' }, { op: 'emit', event: 'attached', arg: { late: false } }, { op: 'new', as: 'g', url: 'blob:g' }, { op: 'post', to: 'g', msg: { kind: 'input' } },
];
S['another script wraps the worker first'] = [
  { op: 'install' }, { op: 'foreign-wrap' }, { op: 'new', as: 's', url: 'blob:s', name: 'sro-simulation' }, { op: 'hookPost', msg: SESSION('move') }, { op: 'post', to: 's', msg: { kind: 'input' } },
];
S['another script wraps, then late attach'] = [
  { op: 'install' }, { op: 'foreign-wrap' }, { op: 'new', as: 'g', url: 'blob:g' }, { op: 'post', to: 'g', msg: { kind: 'input' } }, { op: 'hookPost', msg: SESSION('move') },
];
S['display rewriters'] = [
  { op: 'display-apply', value: { n: 0 } }, { op: 'display-apply', gameplay: true, value: { n: 0 } },
  { op: 'display-add', name: 'a', how: 'copy' }, { op: 'display-add', name: 'b', how: 'none' }, { op: 'display-add', name: 'c', how: 'copy' }, { op: 'display-add', name: 'd', how: 'throw' },
  { op: 'display-add', name: 'e', how: 'nul' }, { op: 'display-add', name: 'f', how: 'prim' }, { op: 'display-add', name: 'g', how: 'mutate' }, { op: 'display-add', name: 'h', how: 'throwRaw' }, { op: 'display-add', name: 'i', how: 'throwNoMsg' },
  { op: 'display-add', name: 'j', how: 'arr' }, { op: 'display-add', name: 'k', how: 'copy' },
  { op: 'display-apply', value: { n: 0, keep: true } },
  { op: 'display-add', name: 'gp1', how: 'mutate', gameplay: true }, { op: 'display-add', name: 'gp2', how: 'copy', gameplay: true }, { op: 'display-add', name: 'gp1', how: 'throw', gameplay: true },
  { op: 'display-apply', gameplay: true, value: { n: 3 } }, { op: 'display-apply', value: null },
];

module.exports = { run, scenarios: S };
