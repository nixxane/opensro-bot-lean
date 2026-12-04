// Lazy, shared image cache using the game's verified packs. No catalogue downloads.
const Icons = {
  port: null, ready: null, forcePage: false, seq: 0,
  pending: new Map(), urls: new Map(), failures: new Map(),
  iconPath(ddj) {
    if (!ddj) return '';
    let path = String(ddj).replace(/\\/g, '/').toLowerCase().replace(/^\/+/, '').replace(/^icon\//, '').replace(/\.ddj$/, '.png');
    if (!/\.[a-z0-9]+$/.test(path)) path += '.png'; // setup rows name icons without an extension
    if (!path.endsWith('.png') || path.split('/').includes('..') || !/^[a-z0-9_./ -]+$/.test(path)) return '';
    return '/assets/images/Media_extracted/icon/' + path;
  },
  boot() {
    if (this.ready) return this.ready;
    this.ready = new Promise(resolve => {
      let worker = null, url = '', timer = 0, settled = false;
      const finish = port => {
        if (settled) return;
        settled = true; clearTimeout(timer); this.port = port;
        port.post({ op: 'init', origin: W.location.origin });
        resolve(port);
      };
      const page = () => {
        if (settled) return;
        if (worker) worker.terminate();
        if (url) URL.revokeObjectURL(url);
        const host = { postMessage: result => this.reply(result) };
        assetLoaderMain(host);
        finish({ post: msg => host.onmessage({ data: msg }) });
      };
      if (this.forcePage) { page(); return; }
      try {
        url = URL.createObjectURL(new Blob(['(' + assetLoaderMain.toString() + ')(self)'], { type: 'text/javascript' }));
        worker = new (Hook.NativeWorker || W.Worker)(url, { name: 'sro-lean-icons' });
        const port = { post: msg => worker.postMessage(msg) };
        worker.onmessage = e => {
          if (e.data?.ready) { if (!settled) { URL.revokeObjectURL(url); finish(port); } }
          else this.reply(e.data);
        };
        worker.onerror = e => {
          e.preventDefault();
          if (!settled) { page(); return; }
          worker.terminate(); this.forcePage = true; this.ready = null; this.port = null;
          for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('Icon worker stopped')); this.pending.delete(id); }
        };
        timer = setTimeout(page, 8000);
        port.post({ op: 'init', origin: W.location.origin });
      } catch { page(); }
    });
    return this.ready;
  },
  reply(result) {
    if (!result?.id) return;
    const pending = this.pending.get(result.id);
    if (!pending) return;
    clearTimeout(pending.timer); this.pending.delete(result.id);
    result.ok ? pending.resolve(result.result) : pending.reject(new Error(result.error || 'Icon unavailable'));
  },
  async request(path, op = 'blob') {
    const port = await this.boot();
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Icon request timed out')); }, 120000);
      this.pending.set(id, { resolve, reject, timer });
      port.post({ id, op, path });
    });
  },
  // An image as a Blob. The game now publishes many .png files as .texture (NTX1) instead: when the .png is not in
  // the packs the .texture is read and turned back into a PNG here, so every icon works whichever one is published.
  async blob(path) {
    try { return await this.request(path); }
    catch (e) {
      if (!/\.png$/i.test(path) || !/not found in the game packs/i.test(e?.message || '')) throw e;
      const texture = await this.request(path.replace(/\.png$/i, '.texture'));
      return this.pngBlob(this.ntxData(new Uint8Array(await texture.arrayBuffer())));
    }
  },
  pngBlob(data) {
    if (typeof OffscreenCanvas === 'function') {
      const c = new OffscreenCanvas(data.width, data.height); c.getContext('2d').putImageData(data, 0, 0);
      return c.convertToBlob({ type: 'image/png' });
    }
    const c = document.createElement('canvas'); c.width = data.width; c.height = data.height; c.getContext('2d').putImageData(data, 0, 0);
    return new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(Error('could not encode the image')), 'image/png'));
  },
  // NTX1 header (20 bytes, little endian): magic, width, height, format (21 = BGRA, DXT1/3/5 four-cc), mip count;
  // then the mips, largest first. Only the first mip is drawn. Same layout as the game client's native textures.
  ntxData(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 20 || v.getUint32(0, true) !== 0x3158544e) throw Error('not a native texture');
    const w = v.getUint32(4, true), h = v.getUint32(8, true), code = v.getUint32(12, true);
    if (!w || !h || w > 2048 || h > 2048) throw Error('bad texture size');
    const out = new ImageData(w, h), px = out.data, blocks = { 0x31545844: 8, 0x33545844: 16, 0x35545844: 16 }[code];
    if (code === 21) {
      if (bytes.length < 20 + w * h * 4) throw Error('truncated texture');
      for (let i = 0; i < w * h * 4; i += 4) { px[i] = bytes[20 + i + 2]; px[i + 1] = bytes[20 + i + 1]; px[i + 2] = bytes[20 + i]; px[i + 3] = bytes[20 + i + 3]; }
      return out;
    }
    if (!blocks) throw Error('unsupported texture format');
    const cols = Math.ceil(w / 4), rows = Math.ceil(h / 4);
    if (bytes.length < 20 + cols * rows * blocks) throw Error('truncated texture');
    const pal = new Uint8Array(16);
    for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
      const at = 20 + (by * cols + bx) * blocks, color = at + (blocks === 16 ? 8 : 0);
      const c0 = v.getUint16(color, true), c1 = v.getUint16(color + 2, true), three = blocks === 8 && c0 <= c1;
      for (let k = 0; k < 2; k++) {
        const c = k ? c1 : c0, r = c >> 11, g = (c >> 5) & 63, b = c & 31;
        pal[k * 4] = (r << 3) | (r >> 2); pal[k * 4 + 1] = (g << 2) | (g >> 4); pal[k * 4 + 2] = (b << 3) | (b >> 2); pal[k * 4 + 3] = 255;
      }
      for (let ch = 0; ch < 3; ch++) {
        const a = pal[ch], b = pal[4 + ch];
        pal[8 + ch] = Math.floor(three ? (a + b) / 2 : (2 * a + b) / 3);
        pal[12 + ch] = three ? 0 : Math.floor((a + 2 * b) / 3);
      }
      pal[11] = 255; pal[15] = three ? 0 : 255;
      const sel = v.getUint32(color + 4, true);
      for (let p = 0; p < 16; p++) {
        const x = bx * 4 + (p & 3), y = by * 4 + (p >> 2);
        if (x >= w || y >= h) continue;
        const s = ((sel >>> (p * 2)) & 3) * 4, o = (y * w + x) * 4;
        px[o] = pal[s]; px[o + 1] = pal[s + 1]; px[o + 2] = pal[s + 2]; px[o + 3] = pal[s + 3];
        if (code === 0x33545844) px[o + 3] = ((bytes[at + (p >> 1)] >>> ((p & 1) * 4)) & 15) * 17;
        else if (code === 0x35545844) px[o + 3] = this.dxt5Alpha(bytes, at, p);
      }
    }
    return out;
  },
  dxt5Alpha(bytes, at, p) {
    const a0 = bytes[at], a1 = bytes[at + 1], bit = p * 3, byte = at + 2 + (bit >> 3);
    const s = ((bytes[byte] | ((bytes[byte + 1] ?? 0) << 8)) >>> (bit & 7)) & 7;
    if (s === 0) return a0;
    if (s === 1) return a1;
    if (a0 > a1) return Math.floor(((8 - s) * a0 + (s - 1) * a1) / 7);
    if (s === 6) return 0;
    if (s === 7) return 255;
    return Math.floor(((6 - s) * a0 + (s - 1) * a1) / 5);
  },
  url(path) {
    if (!path) return Promise.resolve('');
    if (this.urls.has(path)) return this.urls.get(path);
    if ((this.failures.get(path) || 0) > now()) return Promise.resolve('');
    const result = this.blob(path).then(blob => { this.failures.delete(path); return URL.createObjectURL(blob); }, error => {
      this.urls.delete(path); this.failures.set(path, now() + 30000);
      Log.warn('Skill icon unavailable: ' + path + ' (' + error.message + ')');
      return '';
    });
    this.urls.set(path, result);
    return result;
  },
  paint(node, icon, attempt = 0) {
    const path = this.iconPath(icon);
    node.dataset.iconPath = path;
    if (!path) return;
    this.url(path).then(url => {
      if (node.dataset.iconPath !== path || !node.isConnected) return;
      if (url) {
        const image = document.createElement('img'); image.alt = ''; image.draggable = false;
        image.src = url; image.addEventListener('load', () => { node.dataset.iconLoaded = 'true'; });
        node.prepend(image);
      } else if (attempt < 2) setTimeout(() => { if (node.isConnected) this.paint(node, icon, attempt + 1); }, 31000);
    });
  },
};
