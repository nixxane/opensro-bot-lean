'use strict';
// Shared harness for the clean-room icon loader (assetLoaderMain). The loader is turned into source text and
// run as a worker would run it, in its own context, against a fake origin: a manifest, SROPACK1/2 packs, gzip
// transport files, HTTP errors, hangs, and Cache Storage. Time is simulated, so backoffs and timeouts are exact.
// Observed per scenario: every fetch (with its Range), every cache read/write/delete, and every reply.
// record-icons.cjs runs it on the reference build; test/icons.test.cjs on core-icons.js.
const vm = require('vm');
const zlib = require('zlib');
const crypto = require('crypto');

const ORIGIN = 'https://game.test';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const bytes = (text) => Buffer.from(text, 'utf8');

// ------------------------------------------------------------------ the fake game origin
function buildOrigin(variant = {}) {
  const files = {};
  const assets = [];
  const groups = [{ packs: [] }];
  function pack(path, magic, members, opts = {}) {
    const header = Buffer.from(JSON.stringify({ n: members.length }));
    const parts = [];
    let offset = 0;
    for (const m of members) {
      const raw = m.body;
      const stored = m.gzipStored ? zlib.gzipSync(raw) : raw;
      parts.push(stored);
      const a = { path: m.path, packPath: path, offset, length: raw.length, sha256: m.badSha ? sha(bytes('x')) : sha(raw), mime: m.mime };
      if (m.gzipStored) a.stored = { length: stored.length, encoding: m.encoding || 'gzip' };
      if (m.transport) { const gz = zlib.gzipSync(raw); const tp = '/assets/t/' + m.path.split('/').pop() + '.gz'; files[tp] = gz; a.transport = { path: tp, sha256: m.transportBadSha ? sha(bytes('nope')) : sha(gz) }; }
      if (m.transportOnly) { delete a.packPath; }
      if (m.lengthOff) a.length += m.lengthOff;
      assets.push(a);
      offset += stored.length;
    }
    const head = Buffer.alloc(12);
    head.write(magic, 0, 'latin1');
    head.writeUInt32LE(opts.badLen ? (17 << 20) : header.length, 8);
    const body = Buffer.concat([head, header, ...parts]);
    files[path] = body;
    groups[0].packs.push({ path, sha256: sha(body), bytes: body.length });
    return body;
  }
  const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(n, n % 251)]);
  pack('/assets/packs/icons-001-aaaaaaaaaaaa.bin', 'SROPACK1', [
    { path: 'Icon/Skill/A.png', body: png(40), mime: 'image/png' },
    { path: 'icon/item/b.png', body: png(60) },
    { path: 'icon/item/bad.png', body: png(10), badSha: true },
    { path: 'icon/item/short.png', body: png(12), lengthOff: 3 },
  ]);
  pack('/assets/packs/data-001-bbbbbbbbbbbb.bin', 'SROPACK2', [
    { path: '/assets/data/levelData.json', body: bytes(JSON.stringify({ levels: [1, 2, 3] })), gzipStored: true, mime: 'application/json' },
    { path: '/assets/data/skillData.json.gz', body: zlib.gzipSync(bytes(JSON.stringify({ skills: ['s'] }))) },
    { path: '/assets/text/textdataname.en.json', body: bytes(JSON.stringify({ a: 'b' })), transport: true },
    { path: 'icon/odd.png', body: png(8), gzipStored: true, encoding: 'brotli' },
    { path: 'icon/tp.png', body: png(30), transport: true, transportBadSha: true },
    { path: 'icon/tlen.png', body: png(31), transport: true, lengthOff: 1 },
    { path: 'icon/z.png.gz', body: zlib.gzipSync(png(32)) },
  ]);
  pack('/assets/packs/small-001-cccccccccccc.bin', 'SROPACK1', [{ path: 'icon/cached.png', body: png(25) }]);
  pack('/assets/packs/bad-001-dddddddddddd.bin', 'BADPACK1', [{ path: 'icon/badmagic.png', body: png(5) }]);
  pack('/assets/packs/big-001-eeeeeeeeeeee.bin', 'SROPACK1', [{ path: 'icon/bighead.png', body: png(5) }], { badLen: true });
  pack('/assets/packs/many-001-gggggggggggg.bin', 'SROPACK1', Array.from({ length: 55 }, (_, i) => ({ path: 'icon/many/' + i + '.png', body: png(100 + i) })));
  const tOnly = png(33); const tgz = zlib.gzipSync(tOnly); files['/assets/t/only.gz'] = tgz;
  assets.push({ path: 'icon/transportonly.png', length: tOnly.length, sha256: sha(tOnly), transport: { path: '/assets/t/only.gz' } });
  const manifest = { format: 'sro-manifest-2', generatedAt: '2026-11-20', deliveryVersion: 7, assets: assets.concat(variant.extraAssets || []), groups };
  files['/assets/packs/manifest.json'] = Buffer.from(JSON.stringify(manifest));
  return { files, manifest, png };
}

// ------------------------------------------------------------------ one run
async function run(loaderSource, scenario) {
  const origin = buildOrigin();
  const files = { ...origin.files };
  if (scenario.smallPackBytes) { const m = JSON.parse(files['/assets/packs/manifest.json']); for (const pk of m.groups[0].packs) if (pk.path.includes('small-')) pk.bytes = scenario.smallPackBytes; files['/assets/packs/manifest.json'] = Buffer.from(JSON.stringify(m)); }
  const log = [];
  const clock = { t: 0 };
  const timers = [];
  let tid = 1;
  const setTimeout_ = (fn, ms, ...a) => { const id = tid++; timers.push({ id, at: clock.t + Math.max(0, Number(ms) || 0), fn, a }); return id; };
  const clearTimeout_ = (id) => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); };

  // network behaviour: per-URL rules, consumed in order ({ status }, 'hang', 'network', 'full200', 'short', 'badjson', ...)
  const rules = {};
  for (const [url, list] of Object.entries(scenario.net || {})) rules[url] = list.slice();
  const fetch_ = (url, init = {}) => new Promise((resolve, reject) => {
    const path = String(url).startsWith(ORIGIN) ? String(url).slice(ORIGIN.length) : String(url);
    const range = init.headers && init.headers.Range;
    log.push(['fetch', clock.t, path, range || null, init.cache || null, init.credentials || null]);
    const rule = rules[path] && rules[path].length ? rules[path].shift() : null;
    const body = files[path];
    const respond = (status, buf) => resolve({ ok: status >= 200 && status < 300, status, arrayBuffer: async () => { const b = Buffer.from(buf); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } });
    const onAbort = () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    if (init.signal) { if (init.signal.aborted) return onAbort(); init.signal.addEventListener('abort', onAbort); }
    if (rule === 'hang') return;
    if (rule && rule.delay) { const r = { ...rule }; delete r.delay; rules[path] = rules[path] || []; return setTimeout_(() => { rules[path].unshift(r.status ? r : null); fetch_(url, init).then(resolve, reject); log.pop(); }, rule.delay); }
    const deliver = () => {
      if (rule === 'network') return reject(new TypeError('Failed to fetch'));
      if (rule === 'throwString') return reject('plain failure');
      if (rule && rule.status) return respond(rule.status, Buffer.from('error'));
      if (rule === 'badjson') return respond(200, Buffer.from('{not json'));
      if (rule === 'noassets') return respond(200, Buffer.from(JSON.stringify({ format: 'old-format' })));
      if (rule === 'nullbody') return respond(200, Buffer.from('null'));
      if (rule === 'swapPack') { // the packs were republished: this manifest points at a new pack name
        const m = JSON.parse(files['/assets/packs/manifest.json']);
        for (const a of m.assets) if (a.packPath === '/assets/packs/icons-001-aaaaaaaaaaaa.bin') a.packPath = '/assets/packs/icons-002-ffffffffffff.bin';
        files['/assets/packs/icons-002-ffffffffffff.bin'] = files['/assets/packs/icons-001-aaaaaaaaaaaa.bin'];
        return respond(200, Buffer.from(JSON.stringify(m)));
      }
      if (rule && rule.addAsset) { const m = JSON.parse(files['/assets/packs/manifest.json']); m.assets.push(rule.addAsset); return respond(200, Buffer.from(JSON.stringify(m))); }
      if (!body) return respond(404, Buffer.from('missing'));
      if (range) {
        const [a, b] = range.slice(6).split('-').map(Number);
        if (rule === 'full200') return respond(200, body);
        if (rule === 'short') return respond(206, body.subarray(a, b));
        return respond(206, body.subarray(a, b + 1));
      }
      return respond(200, body);
    };
    if (scenario.latency) setTimeout_(deliver, scenario.latency); else Promise.resolve().then(deliver);
  });

  // Cache Storage. The game's cache ('sro-next-verified-v1') is the game's own: its keys are checked exactly.
  // Any other name is the loader's own cache; its name and key prefix are the loader's choice, so own
  // entries are stored and reported by the last path segment of the key (the SHA-256).
  const GAME = 'sro-next-verified-v1';
  const game = new Map(), own = new Map();
  const shaOf = { A: sha(origin.png(40)), b: sha(origin.png(60)), cached: sha(origin.png(25)), smallpack: sha(files['/assets/packs/small-001-cccccccccccc.bin']) };
  const fill = (k) => String(k).replace('$ORIGIN', ORIGIN).replace(/\$sha:(\w+)/g, (_, n) => shaOf[n]);
  for (const [k, v] of scenario.gameCache || []) game.set(fill(k), v === '$pack:small' ? files['/assets/packs/small-001-cccccccccccc.bin'] : v === '$member:cached' ? origin.png(25) : v === '$member:A' ? origin.png(40) : Buffer.from(String(v)));
  for (const [k, v] of scenario.ownCache || []) own.set(fill(k), v === '$member:A' ? origin.png(40) : v === '$member:b' ? origin.png(60) : Buffer.from(String(v)));
  for (let i = 0; i < (scenario.fillOwn || 0); i++) own.set('old' + String(i).padStart(5, '0'), Buffer.from('x'));
  const ownNames = new Set();
  const last = (k) => String(k).split('/').pop();
  const cacheOf = (name) => {
    const isGame = name === GAME;
    if (!isGame) ownNames.add(name);
    const store = isGame ? game : own;
    const key = (k) => (isGame ? String(k) : last(k));
    const shown = (k) => (isGame ? String(k).replace(ORIGIN, '$ORIGIN') : last(k));
    return {
      async match(k) { const hit = store.get(key(k)); log.push(['cache.match', isGame ? 'game' : 'own', shown(k), !!hit]); if (!hit) return undefined; return { arrayBuffer: async () => { const b = Buffer.from(hit); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }; },
      async put(k, res) { const b = Buffer.from(await res.arrayBuffer()); store.set(key(k), b); log.push(['cache.put', isGame ? 'game' : 'own', shown(k), b.length]); },
      async keys() { return [...store.keys()].map(k => (isGame ? k : ORIGIN + '/own/' + k)); },
      async delete(k) { log.push(['cache.delete', isGame ? 'game' : 'own', shown(k)]); return store.delete(key(k)); },
    };
  };
  const caches_ = scenario.noCaches ? undefined : {
    async has(name) { const yes = name === GAME ? !!scenario.gameCacheExists : true; log.push(['caches.has', name === GAME ? 'game' : 'own']); return yes; },
    async open(name) { if (scenario.openThrows) throw new Error('blocked'); return cacheOf(name); },
  };

  // the worker scope
  const replies = [];
  const self = { postMessage: (m) => replies.push([clock.t, m]) };
  const scope = {
    self, fetch: fetch_, setTimeout: setTimeout_, clearTimeout: clearTimeout_, AbortController, TextDecoder, Blob, Response, crypto: globalThis.crypto,
    DecompressionStream: scenario.noGunzip ? undefined : DecompressionStream, Date: { now: () => 1800000000000 + clock.t }, console: { log() {}, warn() {}, error() {} },
  };
  if (caches_) scope.caches = caches_;
  scope.self = Object.assign(self, scope); // self.onmessage is set by the loader
  vm.createContext(scope);
  // The page script defines assetLoaderMain; the worker runs its source text: '(' + fn + ')(self)'.
  const page = vm.createContext({});
  vm.runInContext(loaderSource + '\n;globalThis.__fn = typeof assetLoaderMain === "function" ? assetLoaderMain.toString() : "";', page);
  vm.runInContext('(' + page.__fn + ')(self)', scope, { filename: 'icons-worker.js' });

  // Real async work (SHA-256 runs on a background thread, gzip in streams) finishes outside the fake clock:
  // the loader counts as idle only when nothing new happened for several real milliseconds.
  const flush = async () => {
    let quiet = 0, sig = '';
    while (quiet < 4) {
      for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r));
      await new Promise(r => global.setTimeout(r, 2));
      const now = log.length + ':' + replies.length;
      if (now === sig) quiet++; else { quiet = 0; sig = now; }
    }
  };
  const sentIds = new Set();
  const send = (m) => { if (m && m.id) sentIds.add(m.id); return scope.self.onmessage({ data: m }); };
  const out = [];
  for (const step of scenario.steps) {
    if (step.advance) {
      const end = clock.t + step.advance;
      for (;;) { await flush(); timers.sort((a, b) => a.at - b.at || a.id - b.id); const t = timers[0]; if (!t || t.at > end) break; timers.shift(); clock.t = t.at; t.fn(...t.a); }
      clock.t = end;
      await flush();
      continue;
    }
    send(step.msg);
    // run until every request sent so far has a reply (or nothing more can happen)
    for (let guard = 0; guard < 2000; guard++) {
      await flush();
      const answered = new Set(replies.map(r => r[1] && r[1].id));
      const waiting = scenario.steps.filter(s => s.msg && s.msg.id && s.wait !== false).map(s => s.msg.id).filter(id => !answered.has(id) && sentIds.has(id));
      if (!waiting.length || step.wait === false) break;
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = timers.shift();
      if (!t) break;
      clock.t = t.at; t.fn(...t.a);
    }
  }
  return { log, replies: await Promise.all(replies.map(async ([t, m]) => [t, await describeReply(m)])), ownCaches: ownNames.size, ownSize: own.size, gameSize: game.size };
}

async function describeReply(m) {
  if (!m || typeof m !== 'object') return m;
  const o = {};
  for (const k of Object.keys(m)) {
    const v = m[k];
    if (v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && 'type' in v) { const b = Buffer.from(await v.arrayBuffer()); o[k] = { blob: true, type: v.type, size: b.length, sha: sha(b).slice(0, 12) }; }
    else o[k] = v === undefined ? { $u: 1 } : JSON.parse(JSON.stringify(v));
  }
  return o;
}

module.exports = { run, ORIGIN };
