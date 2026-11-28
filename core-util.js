// core-helpers: clean-room implementation (see cleanroom/spec/helpers.md)

// ---- small values ----
const now = () => performance.now();

const clamp = (v, lo, hi) => {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const sleep = (ms) => new Promise((resolve) => { setTimeout(() => resolve(), ms); });

// ---- formatting ----
function fmtInt(n) {
  if (!isNum(n)) return '-';
  return Math.round(n).toLocaleString('tr-TR');
}

function fmtBig(v) {
  let big;
  try {
    big = BigInt(v);
  } catch (err) {
    return v === null || v === undefined ? '-' : String(v);
  }
  return big.toLocaleString('tr-TR');
}

function fmtDuration(ms) {
  const safe = isNum(ms) && ms >= 0 ? ms : 0;
  const total = Math.floor(safe / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  return String(hours) + ':' + pad2(minutes) + ':' + pad2(seconds);
}

function fmtClock(ts) {
  const d = new Date(ts);
  const pad2 = (n) => String(n).padStart(2, '0');
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

// ---- conversion and lists ----
function toBigInt(v) {
  try {
    return BigInt(v === null || v === undefined ? 0 : v);
  } catch (err) {
    return 0n;
  }
}

function splitList(text) {
  const raw = text ? String(text) : '';
  const parts = raw.split(/[,;\n]/);
  const result = [];
  for (const part of parts) {
    const word = part.trim().toLowerCase();
    if (word) result.push(word);
  }
  return result;
}

// Saved settings (over) layered onto defaults (base); the defaults decide the shape.
function deepMerge(base, over) {
  if (Array.isArray(base)) {
    return Array.isArray(over) ? over.slice() : base.slice();
  }
  if (base === null || typeof base !== 'object') {
    return over === undefined ? base : over;
  }
  const merged = {};
  for (const key of Object.keys(base)) {
    const incoming = over ? over[key] : undefined;
    merged[key] = deepMerge(base[key], incoming);
  }
  if (over !== null && typeof over === 'object') {
    for (const key of Object.keys(over)) {
      if (!Object.prototype.hasOwnProperty.call(base, key)) merged[key] = over[key];
    }
  }
  return merged;
}

function debounce(fn, ms) {
  let timer = null;
  return function (...args) {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, ms);
  };
}

// ---- event bus ----
class Emitter {
  constructor() {
    this.handlers = new Map();
  }

  on(event, fn) {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(fn);
    return () => {
      const current = this.handlers.get(event);
      if (!current) return false;
      const removed = current.delete(fn);
      if (current.size === 0) this.handlers.delete(event);
      return removed;
    };
  }

  emit(event, ...args) {
    const set = this.handlers.get(event);
    if (!set) return undefined;
    const snapshot = Array.from(set);
    for (const fn of snapshot) {
      try {
        fn(...args);
      } catch (err) {
        console.error('[NIX]', event, err);
      }
    }
    return undefined;
  }
}

const bus = new Emitter();

// ---- log ----
const Log = {
  lines: [],
  add(level, text) {
    const entry = { at: Date.now(), level, text: String(text) };
    this.lines.push(entry);
    while (this.lines.length > 400 /* keep the newest 400 */) this.lines.shift();
    if (level === 'error') console.warn('[NIX]', text);
    bus.emit('log', entry);
  },
  info(t) { this.add('info', t); },
  warn(t) { this.add('warn', t); },
  error(t) { this.add('error', t); },
  cmd(t) { this.add('cmd', t); },
};

// ---- per-browser saved data ----
const Store = {
  prefix: 'sroBotLean:v1:',
  get(key, def) {
    try {
      const raw = W.localStorage.getItem(this.prefix + key);
      if (raw === null || raw === undefined) return def;
      return JSON.parse(raw);
    } catch (err) {
      return def;
    }
  },
  set(key, value) {
    try {
      W.localStorage.setItem(this.prefix + key, JSON.stringify(value));
      return true;
    } catch (err) {
      Log.warn('Could not save settings: ' + err);
      return false;
    }
  },
  remove(key) {
    try {
      W.localStorage.removeItem(this.prefix + key);
    } catch (err) {
      // ignored
    }
    return undefined;
  },
  keys() {
    const found = [];
    try {
      const storage = W.localStorage;
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i);
        if (typeof name === 'string' && name.startsWith(this.prefix)) found.push(name.slice(this.prefix.length));
      }
    } catch (err) {
      // return what was collected so far
    }
    return found;
  },
};
