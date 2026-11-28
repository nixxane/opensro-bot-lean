// Session capture for the clean-room rewrite: records what the game's worker hands the World mirror
// (session updates, event batches, snapshot clocks, simulation failures), so a real session can be
// replayed through both World versions in tests (cleanroom/traces/, never committed: it holds names).
// Off unless armed from the browser console, and it starts on the next page load so the capture
// begins with a fresh world:
//   SROLean.capture.arm(10)       record the first 10 minutes after the next reload (1 to 60)
//   SROLean.capture.status()
//   SROLean.capture.download()    save what has been recorded so far as a .json file
const Capture = {
  parts: null, until: 0, bytes: 0, count: 0, limit: 150e6, full: false, wrapped: false,

  arm(minutes = 10) {
    const m = Math.max(1, Math.min(60, Math.round(Number(minutes) || 10)));
    Store.set('capture', { minutes: m });
    return 'Capture armed for ' + m + ' min: reload the page; recording starts at load.';
  },
  disarm() { Store.remove('capture'); return 'Capture disarmed.'; },

  boot() {
    const armed = Store.get('capture', null);
    if (!armed) return;
    Store.remove('capture'); // one capture per arming, so a forgotten arm can't record every session
    this.start(armed.minutes);
  },

  start(minutes) {
    this.parts = []; this.bytes = 0; this.count = 0; this.full = false;
    this.until = now() + minutes * 60000;
    if (!this.wrapped) {
      this.wrapped = true;
      const self = this;
      for (const [name, op] of [['applySession', 'session'], ['applyBatch', 'batch'], ['onSnapshot', 'snapshot']]) {
        const original = World[name];
        World[name] = function (input) {
          // recorded before World runs: the display layer may swap objects inside the batch
          if (self.parts) self.push(op, op === 'snapshot' ? self.clock(input) : input);
          return original.call(this, input);
        };
      }
      bus.on('failure', (message) => { if (this.parts) this.push('failure', message); });
    }
    Log.info('Capture: recording ' + minutes + ' min of game input. SROLean.capture.download() saves it.');
  },

  clock(buf) {
    if (!(buf instanceof ArrayBuffer)) return { type: 'none', value: null };
    if (buf.byteLength < 16) return { type: 'ab', bytes: buf.byteLength, sim: 0 };
    return { type: 'ab', bytes: buf.byteLength, sim: new DataView(buf).getFloat64(8, true) };
  },

  push(op, data) {
    if (this.full) return;
    if (now() > this.until || this.bytes > this.limit) {
      this.full = true;
      Log.info('Capture finished (' + this.count + ' steps). SROLean.capture.download() saves it.');
      return;
    }
    // undefined (a key a gameplay delta removes) and non-finite numbers survive as tags
    const json = JSON.stringify({ t: now(), op, data }, (k, v) =>
      v === undefined ? { $u: 1 } : typeof v === 'number' && !Number.isFinite(v) ? { $num: String(v) } : v);
    this.parts.push(json);
    this.bytes += json.length;
    this.count++;
  },

  status() {
    if (!this.parts) return Store.get('capture', null) ? 'Armed: reload the page to start.' : 'Not recording.';
    return (this.full ? 'Finished' : 'Recording') + ': ' + this.count + ' steps, ' + (this.bytes / 1e6).toFixed(1) + ' MB.';
  },

  download() {
    if (!this.parts || !this.count) return 'Nothing recorded.';
    const blob = new Blob(['{"version":' + JSON.stringify(VERSION) + ',"steps":[' + this.parts.join(',') + ']}'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'capture-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return 'Saved ' + this.count + ' steps. Put the file in cleanroom/traces/ and run node cleanroom/record-world.cjs.';
  },
};
Capture.boot();
