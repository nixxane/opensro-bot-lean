// core-hook: clean-room implementation (see cleanroom/spec/hook.md)
// The game runs its simulation in a Web Worker. This file sits between the page and that worker:
// it finds the simulation worker (at creation, or later from the messages the page sends it),
// feeds what the worker reports into World, and lets other modules watch or veto the game's commands.

const Hook = {
  sim: null,
  late: false,
  post: null,
  nativePost: null,
  NativeWorker: null,
  simUrl: '',
  assetUrl: '',
  observers: [],
  guards: [],
  probe: null,
};

function installWorkerHook() {
  // A class we built carries this symbol, so a second install is a no-op.
  const marker = Symbol.for('nix.cleanroom.workerWatched');
  // Message kinds the page only ever sends to its simulation worker.
  const simOnlyKinds = ['world-ack', 'input', 'session', 'recycle'];
  const Original = W.Worker;
  if (typeof Original !== 'function') return;
  if (Original[marker]) return;

  const proto = Original.prototype;
  const originalPost = proto.postMessage;
  Hook.NativeWorker = Original;
  Hook.nativePost = originalPost;

  class WatchedWorker extends Original {
    constructor(url, options) {
      super(url, options);
      try {
        const name = options && options.name;
        if (name === 'sro-assets') {
          Hook.assetUrl = String(url);
        } else if (name === 'sro-simulation') {
          Hook.simUrl = String(url);
          attachSimulation(this, false);
        }
      } catch (error) {
        console.error('[NIX] hook', error);
      }
    }
  }
  Object.defineProperty(WatchedWorker, marker, { value: true });
  W.Worker = WatchedWorker;

  const lateCheck = function (message) {
    if (!Hook.sim && message && typeof message === 'object' && simOnlyKinds.includes(message.kind)) {
      proto.postMessage = originalPost;
      attachSimulation(this, true);
    }
    return originalPost.apply(this, arguments);
  };
  proto.postMessage = lateCheck;

  bus.on('attached', () => {
    if (proto.postMessage !== originalPost) proto.postMessage = originalPost;
  });
}

function attachSimulation(worker, late) {
  if (Hook.sim) return;
  Hook.sim = worker;
  Hook.late = late;
  Hook.post = (message) => {
    const send = Hook.nativePost || W.Worker.prototype.postMessage;
    return send.call(worker, message);
  };

  worker.addEventListener('message', onSimulationMessage);

  try {
    const inner = worker.postMessage;
    worker.postMessage = function (message) {
      const command = message && typeof message === 'object' && message.kind === 'session' ? message.command : null;
      if (command) {
        if (Hook.probe) {
          Hook.probe.push(command);
          return undefined;
        }
        for (const guard of Hook.guards) {
          let blocked = false;
          try { blocked = guard(command); } catch (_) { blocked = false; }
          if (blocked) return undefined;
        }
        for (const observer of Hook.observers) {
          try { observer(command); } catch (_) { /* observers must not break the game */ }
        }
      }
      return inner.apply(this, arguments);
    };
  } catch (error) {
    Log.warn('Command observer could not be installed: ' + error);
  }

  if (late) Log.info('The game was already running: attached late (some data arrives on the first change).');
  else Log.info('Attached to the game worker.');

  bus.emit('attached', { late });
}

function onSimulationMessage(event) {
  const d = event.data;
  if (!d || typeof d !== 'object') return;
  try {
    const isSnapshot = d.kind === 'snapshot'
      || (d.kind === undefined && d.buffer instanceof ArrayBuffer && d.buffer.byteLength === 32);
    if (isSnapshot) {
      // The game's current worker sends the header as d.snapshot (an object), older ones as d.buffer.
      World.onSnapshot(d.snapshot && typeof d.snapshot === 'object' ? d.snapshot : d.buffer);
    } else if (d.kind === 'world' && d.batch) {
      World.applyBatch(d.batch);
    } else if (d.kind === 'session' && d.state) {
      World.applySession(d.state);
    } else if (d.kind === 'failure') {
      World.failure = String(d.message || 'failure');
      Log.error('The game simulation stopped: ' + World.failure);
      bus.emit('failure', World.failure);
    }
  } catch (error) {
    Log.error('Could not process data: ' + (error && error.message ? error.message : error));
  }
}
