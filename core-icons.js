// core-icons: clean-room implementation (see cleanroom/spec/icons.md)
function assetLoaderMain(self) {
  const STORE_NAME = 'nix-icon-store-v1';
  const STORE_PREFIX = '/__nix-icon-store/';
  const GAME_STORE = 'sro-next-verified-v1';
  const MANIFEST_URL = '/assets/packs/manifest.json';
  const MIB = 1024 * 1024;
  const JSON_FILES = new Set([
    '/assets/data/levelData.json', '/assets/data/cosPresentation.json', '/assets/data/skillData.json',
    '/assets/text/textdataname.en.json', '/assets/data/missionPresentation.json', '/assets/data/questData.json',
    '/assets/data/npcpos.json', '/assets/char/roster.json', '/assets/npc/manifest.json',
  ]);

  let origin = '';
  let current = null;          // { assets: Map, packs: Map }
  let loading = null;          // shared manifest download
  let loadedAt = 0;
  let generation = 0;
  let rereading = null;
  let lastForcedAt = -Infinity;
  const packStarts = new Map();
  let running = 0;
  const waiting = [];
  let storeWrites = 0;

  const fail = (code, message, extra) => Object.assign(new Error(message), { code }, extra || {});
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ------------------------------------------------------------ network
  async function download(url, opts) {
    const control = new AbortController();
    let expired = false;
    const timer = setTimeout(() => { expired = true; control.abort(); }, opts.timeout);
    try {
      const init = { cache: opts.cache || 'no-cache', credentials: 'same-origin', signal: control.signal };
      if (opts.range) init.headers = { Range: 'bytes=' + opts.range[0] + '-' + opts.range[1] };
      const res = await fetch(origin + url, init);
      if (!(res.ok || res.status === 206)) throw fail('http', url + ' HTTP ' + res.status, { status: res.status });
      let data = new Uint8Array(await res.arrayBuffer());
      if (opts.range) {
        const want = opts.range[1] - opts.range[0] + 1;
        if (res.status === 200) data = data.subarray(opts.range[0], opts.range[1] + 1);
        if (data.length !== want) throw fail('format', url + ': short response (' + data.length + ' bytes)');
      }
      return data;
    } catch (e) {
      if (e && e.code) throw e;
      if (expired) throw fail('timeout', 'timeout: ' + url);
      throw fail('network', 'network error: ' + url + ' (' + ((e && e.message) || e) + ')');
    } finally {
      clearTimeout(timer);
    }
  }

  function limited(task) {
    return new Promise((resolve, reject) => {
      const start = () => {
        running++;
        Promise.resolve().then(task).then(resolve, reject).finally(() => {
          running--;
          const next = waiting.shift();
          if (next) next();
        });
      };
      if (running < 6) start(); else waiting.push(start);
    });
  }

  // ------------------------------------------------------------ bytes
  async function sha256Hex(data) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    let out = '';
    for (const b of digest) out += (b < 16 ? '0' : '') + b.toString(16);
    return out;
  }

  async function gunzip(data) {
    if (typeof DecompressionStream !== 'function') {
      throw fail('format', 'the browser cannot decompress gzip (DecompressionStream missing)');
    }
    try {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) {
      throw fail('format', 'gzip could not be decompressed: ' + ((e && e.message) || e));
    }
  }

  async function matches(asset, data) {
    if (!data || data.length !== asset.length) return false;
    return (await sha256Hex(data)) === String(asset.sha256 || '').toLowerCase();
  }

  async function decodeMember(asset, data) {
    if (!asset.stored) return data;
    if (asset.stored.encoding !== 'gzip') throw fail('format', 'unknown pack member encoding: ' + asset.path);
    return gunzip(data);
  }

  // ------------------------------------------------------------ caches
  async function openStore(name) {
    if (typeof caches === 'undefined' || !caches) return null;
    return caches.open(name);
  }

  async function readCached(name, key) {
    try {
      const store = await openStore(name);
      if (!store) return null;
      const hit = await store.match(key);
      if (!hit) return null;
      return new Uint8Array(await hit.arrayBuffer());
    } catch (e) {
      return null;
    }
  }

  let gameStoreCheck = null;
  function gameStoreExists() {
    if (!gameStoreCheck) {
      gameStoreCheck = (async () => {
        if (typeof caches === 'undefined' || !caches) return false;
        return !!(await caches.has(GAME_STORE));
      })().catch(() => false);
    }
    return gameStoreCheck;
  }

  function remember(asset, data) {
    const key = origin + STORE_PREFIX + String(asset.sha256 || '').toLowerCase();
    (async () => {
      const store = await openStore(STORE_NAME);
      if (!store) return;
      await store.put(key, new Response(data, { headers: { 'Content-Type': 'application/octet-stream' } }));
    })().catch(() => {});
    storeWrites++;
    if (storeWrites === 50) setTimeout(() => { trimStore().catch(() => {}); }, 20000);
  }

  async function trimStore() {
    const store = await openStore(STORE_NAME);
    if (!store) return;
    const keys = await store.keys();
    if (keys.length <= 6000) return;
    const extra = keys.length - 3000;
    for (let i = 0; i < extra; i++) {
      try { await store.delete(keys[i]); } catch (e) { /* ignored */ }
    }
  }

  // ------------------------------------------------------------ manifest
  function install(data) {
    const assets = new Map();
    for (const a of data.assets) {
      if (a && a.path && a.packPath) assets.set(String(a.path).toLowerCase(), a);
    }
    const packs = new Map();
    for (const g of Array.isArray(data.groups) ? data.groups : []) {
      for (const p of (g && Array.isArray(g.packs)) ? g.packs : []) {
        if (p && p.path) packs.set(p.path, p);
      }
    }
    current = { assets, packs };
    loadedAt = Date.now();
    generation++;
    return current;
  }

  async function fetchManifestOnce() {
    const raw = await download(MANIFEST_URL, { timeout: 90000 });
    let data;
    try { data = JSON.parse(new TextDecoder().decode(raw)); } catch (e) {
      throw fail('format', 'manifest JSON could not be read');
    }
    if (!data || !Array.isArray(data.assets)) {
      throw fail('format', 'manifest format not recognised (' + ((data && data.format) || '?') + ')');
    }
    return install(data);
  }

  function loadManifest() {
    if (loading) return loading;
    const job = (async () => {
      let last = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt === 1) await pause(1500);
        if (attempt === 2) await pause(3000);
        try { return await fetchManifestOnce(); } catch (e) { last = e; }
      }
      if (last && typeof last === 'object') last.manifestError = true;
      if (loading === job) loading = null;
      throw last;
    })();
    loading = job;
    return job;
  }

  function rereadManifest(seenGeneration) {
    if (rereading) return rereading;
    if (generation > seenGeneration || Date.now() - lastForcedAt < 30000) return Promise.resolve(current);
    lastForcedAt = Date.now();
    loading = null;
    const job = loadManifest();
    rereading = job;
    const clear = () => { if (rereading === job) rereading = null; };
    job.then(clear, clear);
    return job;
  }

  function lookup(manifest, key) {
    const direct = manifest.assets.get(key);
    if (direct) return { asset: direct, unzip: /\.gz$/i.test(direct.path) };
    if (key.endsWith('.json')) {
      const zipped = manifest.assets.get(key + '.gz');
      if (zipped) return { asset: zipped, unzip: true };
    }
    return null;
  }

  // ------------------------------------------------------------ one asset
  function packStart(packPath) {
    let job = packStarts.get(packPath);
    if (job) return job;
    job = (async () => {
      const head = await download(packPath, { range: [0, 11], timeout: 30000 });
      const magic = String.fromCharCode.apply(null, Array.from(head.subarray(0, 8)));
      if (magic !== 'SROPACK1' && magic !== 'SROPACK2') throw fail('format', 'bad pack identifier: ' + packPath);
      const size = (head[8] | (head[9] << 8) | (head[10] << 16) | (head[11] << 24)) >>> 0;
      if (size > 16 * MIB) throw fail('format', 'bad pack header: ' + packPath);
      return 12 + size;
    })();
    packStarts.set(packPath, job);
    job.catch(() => { if (packStarts.get(packPath) === job) packStarts.delete(packPath); });
    return job;
  }

  async function fromNetwork(asset) {
    if (asset.transport && asset.transport.path) {
      try {
        const zipped = await download(asset.transport.path, { timeout: 60000, cache: 'default' });
        if (asset.transport.sha256 && (await sha256Hex(zipped)) !== String(asset.transport.sha256).toLowerCase()) {
          throw fail('checksum', 'transport file SHA-256 mismatch: ' + asset.path);
        }
        return await gunzip(zipped);
      } catch (e) {
        if (!asset.packPath) throw e;
      }
    }
    const start = await packStart(asset.packPath);
    const size = asset.stored ? asset.stored.length : asset.length;
    const first = start + asset.offset;
    const data = await download(asset.packPath, { range: [first, first + size - 1], timeout: 45000 });
    return decodeMember(asset, data);
  }

  async function fromCachedPack(manifest, asset) {
    const pack = manifest.packs.get(asset.packPath);
    if (!pack || !pack.sha256 || !(pack.bytes <= 4 * MIB)) return null;
    const whole = await readCached(GAME_STORE, origin + '/assets/.verified/' + pack.sha256);
    if (!whole || whole.length < 12) return null;
    try {
      const size = (whole[8] | (whole[9] << 8) | (whole[10] << 16) | (whole[11] << 24)) >>> 0;
      const first = 12 + size + asset.offset;
      const len = asset.stored ? asset.stored.length : asset.length;
      const member = await decodeMember(asset, whole.subarray(first, first + len));
      return (await matches(asset, member)) ? member : null;
    } catch (e) {
      return null;
    }
  }

  async function obtain(manifest, asset, requested) {
    const own = await readCached(STORE_NAME, origin + STORE_PREFIX + String(asset.sha256 || '').toLowerCase());
    if (own && (await matches(asset, own))) return own;
    if (await gameStoreExists()) {
      const game = await readCached(GAME_STORE, origin + '/assets/.verified/' + asset.sha256);
      if (game && (await matches(asset, game))) return game;
      const cut = await fromCachedPack(manifest, asset);
      if (cut) return cut;
    }
    const data = await limited(() => fromNetwork(asset));
    if (data.length !== asset.length) throw fail('format', 'uzunluk tutmuyor: ' + requested);
    if ((await sha256Hex(data)) !== String(asset.sha256 || '').toLowerCase()) throw fail('checksum', 'SHA-256 tutmuyor: ' + requested);
    remember(asset, data);
    return data;
  }

  function isStale(e) {
    if (!e) return false;
    if (e.code === 'checksum' || e.code === 'format') return true;
    return e.code === 'http' && (e.status === 404 || e.status === 410 || e.status === 416);
  }

  function isTransient(e) {
    if (!e || !e.code) return true;
    if (e.code === 'timeout' || e.code === 'network') return true;
    return e.code === 'http' && e.status >= 500;
  }

  async function readFile(path) {
    const key = String(path).toLowerCase();
    let manifest = await loadManifest();
    let reread = false;
    let waits = 0;
    let delay = 700;
    for (;;) {
      const seen = generation;
      const found = lookup(manifest, key);
      if (!found) {
        if (!reread && Date.now() - loadedAt > 120000) {
          reread = true;
          manifest = (await rereadManifest(seen)) || current;
          continue;
        }
        throw fail('missing', 'not found in the game packs: ' + path);
      }
      try {
        const data = await obtain(manifest, found.asset, path);
        return { asset: found.asset, data: found.unzip ? await gunzip(data) : data };
      } catch (e) {
        if (e && e.manifestError) throw e;
        const stale = isStale(e);
        if (stale && !reread) {
          reread = true;
          try { await rereadManifest(seen); } catch (ignored) { /* keep the current manifest */ }
          manifest = current || manifest;
          continue;
        }
        if ((stale || isTransient(e)) && waits < 3) {
          waits++;
          await pause(delay);
          delay *= 2;
          manifest = current || manifest;
          continue;
        }
        throw e;
      }
    }
  }

  async function handle(msg) {
    if (msg.op === 'blob') {
      const file = await readFile(msg.path);
      return new Blob([file.data], { type: file.asset.mime || 'image/png' });
    }
    if (msg.op === 'json' && JSON_FILES.has(msg.path)) {
      const file = await readFile(msg.path);
      return JSON.parse(new TextDecoder().decode(file.data));
    }
    throw fail('op', 'Unsupported asset request');
  }

  self.onmessage = (event) => {
    const msg = (event && event.data) || {};
    if (msg.op === 'init') {
      origin = String(msg.origin || '');
      self.postMessage({ ready: true });
      return;
    }
    handle(msg).then(
      (result) => self.postMessage({ id: msg.id, ok: true, result }),
      (e) => self.postMessage({ id: msg.id, ok: false, error: (e && e.message) || String(e), code: e && e.code }),
    );
  };
}
