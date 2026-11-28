// core-ticker: clean-room implementation (see cleanroom/spec/commands.md)

// A steady timer: page timers get throttled in hidden tabs, a dedicated worker's do not.
const Ticker = {
  worker: null,
  timer: 0,

  start(fn, ms) {
    let ticked = false;

    const fallBack = (reason) => {
      if (this.timer) return;
      if (this.worker) {
        try { this.worker.terminate(); } catch (_) { /* already gone */ }
      }
      this.worker = null;
      this.timer = setInterval(fn, ms);
      Log.warn('Timer worker unavailable (' + reason + '); switched to the page timer.');
    };

    try {
      const program = 'let id = 0;\n' +
        'onmessage = (e) => {\n' +
        '  clearInterval(id);\n' +
        '  id = setInterval(() => postMessage(0), e.data);\n' +
        '};\n';
      const url = URL.createObjectURL(new Blob([program], { type: 'text/javascript' }));
      const WorkerClass = Hook.NativeWorker || W.Worker;
      const worker = new WorkerClass(url, { name: 'nix-ticker' });
      this.worker = worker;
      worker.onmessage = (event) => {
        ticked = true;
        fn(event);
      };
      worker.onerror = (event) => {
        fallBack((event && event.message) || 'error');
      };
      worker.postMessage(ms);
    } catch (err) {
      fallBack(err && err.message ? err.message : String(err));
      return;
    }

    setTimeout(() => {
      if (!ticked) fallBack('no response');
    }, Math.max(4000, ms * 8));
  },
};
