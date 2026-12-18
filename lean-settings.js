const DISCORD_URL = 'https://discord.gg/C8TgkychSc';
const NOTES_URL = 'https://nixxane.github.io/opensro-bot-lean-site/#patch-notes';
const CLASS_KEYS = ['normal', 'champion', 'giant', 'party', 'elite', 'unique'];
const DEFAULT_PROFILE = {
  items: { rules: {}, balance: false, petToBag: false, autoEquip: false, gear: { primaryWeapon: null, secondaryWeapon: null, shield: null } },
  sounds: { player: false, died: false, levelUp: false, unique: false },
  stall: { title: '', greeting: '', network: true, closeWhenEmpty: true, prices: {} },
  alchemy: { target: 3, limit: 20, elixir: 0, powder: false, sound: false, use: { luck: false, steady: false, immortal: false, astral: false }, stones: { luck: 1, steady: 1, immortal: 1, astral: 1 }, stoneLimit: 0,
    // The plus from which each helper is used: a failure from +5 up can destroy the item (Steady and Immortal matter from there),
    // Luck and lucky powder help at every plus, and Astral keeps +4 on a failure.
    from: { powder: 0, luck: 0, steady: 5, immortal: 5, astral: 4 },
    // Attribute percentages: the lowest variance value (0 to 31) wanted per NATTR_ name, 0 or missing = leave it alone.
    attr: { targets: {}, limit: 100 },
    // Blue (magic) options: the lowest value wanted per MATTR_ name, 0 or missing = leave it alone.
    blue: { targets: {}, limit: 100 },
    // The alchemy queue (lean-alchemy.js): items done one after another, each with its own goals (the fields above, copied
    // when the item is added). onMissing: 'next' moves on when an item runs out of materials, 'stop' stops the queue.
    queue: [], delay: 1000, onMissing: 'next', queueSound: false,
    // Buying what the queue needs at the Jangan alchemy merchant (lean-alchemy-buy.js). Off by default: it spends gold.
    // stock: how many of each to have in the bag after a visit. spend: the most gold one queue run may spend; keep: gold never spent.
    buy: { on: false, stock: { elixir: 50, powder: 30, protect: 6, white: 20, blue: 20 }, spend: 100000000, keep: 1000000,
      // Where the merchant was last seen (filled in by the bot): { refObjId, regionId, x, y, z }.
      merchant: null } },
  statPoints: { enabled: false, str: 1, int: 0, reserve: 0 },
  // Zero-setup leveling (lean-leveling.js): spots from the game data and NPC gear upgrades.
  leveling: { on: false, spots: true, gear: true, accessories: true, sellOld: true, move: true, reserve: 5000, skills: true, prepared: '', added: [], elements: '', imbued: [], pet: '', build: 'auto', weapon: null },
  // Auto Quest: learned tokens bind a quest codename (QNO_...) to its refId, and learned targets
  // name the monster types whose kills advance each refId. Both fill themselves while playing.
  quest: { on: false, accept: true, picked: [], include: '', exclude: '', skip: [], learned: {}, targets: {} },
  trade: { from: 'CH', to: 'WC', trips: 1, potions: true, goods: 0 },
  trace: { enabled: false, name: '', distance: 12, fight: true },
  mastery: { enabled: false, ids: [], gap: 0, skills: false, scope: 'rotation', reserve: 0, order: 'masteries', max: false },
  lure: { enabled: false, points: [], taunt: { id: 0, group: 0 }, area: { id: 0, group: 0 }, holdS: 10, pauseEveryM: 10, pauseS: 4, radius: 15, returnHpPct: 50, stopAt: 0, stopOnPlayers: 0, stopAfter: 0 },
  pet: { attack: { on: false, recall: true, radius: 15, timeout: 3, resend: 5 } },
  scroll: { damageInc: false, damageAbs: false, hpUp: false, mpUp: false, hit: false, dodge: false },
  mall: { on: false, budgetSilk: 0, hp: { on: false, low: 10, target: 1000 }, mp: { on: false, low: 10, target: 1000 }, damageInc: { on: false, low: 5, target: 20 }, damageAbs: { on: false, low: 5, target: 20 }, reverse: { on: false, low: 1, target: 5 } },
  party: { autoAcceptMatching: false, autoRecruit: false, joinMain: false, mainName: '', leaveIfNotLeader: false, onlyWhileRunning: false, acceptNames: '', autoInvite: false, inviteNames: '', inviteAnyone: false, inviteRadius: 300, autoRes: false, acceptRes: false, acceptBeast: true, resTownCheck: true, reviveWaitS: 20, resRadius: 300, title: 'Hunting party', min: 1, max: 100, purpose: 0, expShare: true, itemShare: true,
    support: { enabled: false, whileStopped: false, range: 30, heal: { id: 0, group: 0, pct: 60, self: false }, group: { id: 0, group: 0, pct: 60, count: 2 },
      mpHeal: { id: 0, group: 0, pct: 60, self: false }, mpGroup: { id: 0, group: 0, pct: 60, count: 2 }, buffs: [] } },
  wardrobe: { on: true, phantom: true, realAnim: true, hideAvatars: false,
    eq: {}, av: {}, pet: { atk: 0, pick: 0, mount: 0 }, presets: {}, undo: null },
  macro: {
    rotations: { normal: [], champion: [], giant: [], party: [], elite: [], unique: [] },
    fallbackToNormal: true, normalAttack: true, buffs: [], imbue: null, buffSwap: false, buffAuto: true, buffSets: [], spirit: false,
    imbueBeforeAttack: true, berserkClasses: { normal: false, champion: false, giant: true, giantParty: false, party: false, elite: false, unique: false, titan: false }, berserkCornered: 0,
    minMpPct: 0, castGapMs: 350,
  },
  potion: {
    enabled: true, speedScroll: false, repairHammer: { on: false, pct: 50 }, hp: { on: true, pct: 60 }, mp: { on: true, pct: 40 },
    vigor: { on: true, hpPct: 30, mpPct: 15 }, cure: { on: true }, petHp: { on: false, pct: 50 }, petHgp: { on: false, pct: 30 },
    prefer: { hp: 0, mp: 0, vigor: 0, cure: 0 }, delayMs: 350,
    restock: {
      enabled: false, vendor: null, route: [], offers: [],
      town: { enabled: false, revive: true, revivePet: false, deathReturn: 'recall', returnBy: 'reverse', storeSox: true, sellStar: false, sellBag: false, sellExcess: false, storeLevels: '', petFull: true, petFree: 1, arrivalRadius: 500,
        broken: true, wear: { on: false, pct: 15 }, noXp: { on: false, minutes: 10, action: 'town' }, every: { on: false, minutes: 60 }, arrival: null, storage: null, vendor: null, smith: null, gate: null,
        keep: '', store: { equipment: true, elixirs: true, powders: true, alchemy: true, others: false } },
      hp: { on: true, refObjId: 0, low: 20, target: 100 },
      mp: { on: true, refObjId: 0, low: 20, target: 300 },
      cure: { on: false, refObjId: 58, low: 10, target: 50 },
      vigor: { on: false, refObjId: 22, low: 10, target: 50 },
      reverse: { on: false, refObjId: 3795, low: 10, target: 50 },
      hgp: { on: false, refObjId: 0, low: 5, target: 50 },
      kit: { on: false, refObjId: 0, low: 5, target: 50 },
      ammo: { arrow: { on: false, low: 200, target: 2000 }, bolt: { on: false, low: 200, target: 2000 } },
    },
  },
  hunt: {
    levelSpots: { on: false, list: [] },
    center: null, radius: 400, chase: 700, returnToCenter: true, search: { enabled: false, range: 90 }, travel: true, attack: true,
    classes: { normal: true, champion: true, giant: true, giantParty: true, party: false, elite: false, unique: false, titan: false },
    levelMin: 0, levelMax: 0, include: '', exclude: '', priority: 'attackers', avoidKs: true, avoidKsScope: 'all', avoidKsBelow: 50,
    targetTimeoutS: 25,
    pickup: { enabled: true, soxOnly: false, skipStar: false, gold: true, potions: true, equipment: true, elixirs: true, powders: true, magicStones: true, attrStones: true, alchemy: true, others: true,
      collector: 'character', by: {}, petFullSound: true, soxSound: true, soxSoundFrom: 'star', include: '', exclude: '', radius: 300, afterKillOnly: true, retries: 2 },
    sit: { enabled: true, hpBelow: 35, mpBelow: 20, resumeAt: 90 },
    antiStuck: { enabled: true, minutes: 3, maxRecoveries: 3, recall: false },
    detour: { enabled: true, stallMs: 2500 },
    trap: { enabled: true, seconds: 20, recall: false, diagnostics: false },
    onDeath: 'stop', stopNoHpPotion: false, stopInvFull: false, autoStart: false, retry: false,
    playerAlert: { enabled: false, radius: 250, pause: false }, manualPauseS: 6,
  },
  // Discord session reports (lean-reporter.js). The webhook URL is a secret and lives in Store, never here.
  sessionReport: { on: false, minutes: 3 },
  // Live dashboard (lean-live.js). The hub address and code are a secret and live in Store, never here.
  // control: the dashboard may start and stop this character; reload: it may reload this character's page while it is not in
  // the game. Both are off unless the player turns them on.
  live: { on: false, seconds: 10, control: false, reload: false },
};
// The goals of one alchemy queue row: the single-item fields of DEFAULT_PROFILE.alchemy (target +, stones, white and blue
// targets), without the queue's own fields.
const ALCHEMY_GOAL_FIELDS = ['target', 'limit', 'elixir', 'powder', 'use', 'stones', 'stoneLimit', 'from', 'attr', 'blue'];
function alchemyGoals(input) {
  const goals = {};
  for (const field of ALCHEMY_GOAL_FIELDS) goals[field] = deepMerge(DEFAULT_PROFILE.alchemy[field], input && typeof input === 'object' ? input[field] : undefined);
  return goals;
}
// Preserve only bot settings. The original assistant's settings are never changed.
function botProfile(input) {
  const result = deepMerge(DEFAULT_PROFILE, {});
  if (!input || typeof input !== 'object') return result;
  for (const key of ['macro', 'potion', 'hunt', 'lure', 'pet', 'scroll', 'mall', 'wardrobe', 'party', 'alchemy', 'mastery', 'statPoints', 'leveling', 'trace', 'items', 'trade', 'stall', 'quest', 'sounds', 'sessionReport', 'live']) {
    if (!input[key] || typeof input[key] !== 'object') continue;
    for (const field of Object.keys(DEFAULT_PROFILE[key])) {
      if (field in input[key]) result[key][field] = deepMerge(DEFAULT_PROFILE[key][field], input[key][field]);
    }
  }
  // Migrate the old separate town stack targets once. Preserve the active
  // return mode's target; walking-only profiles retain their refill quantities.
  const restock = input.potion?.restock;
  if (restock?.town?.enabled && restock.town.stacks) {
    for (const kind of ['hp', 'mp']) {
      const stacks = restock.town.stacks[kind];
      if (Number.isInteger(stacks) && stacks >= 1 && stacks <= 200) result.potion.restock[kind].target = stacks * 50;
    }
  }
  delete result.potion.restock.town.stacks;
  if (!Number.isInteger(result.potion.delayMs) || result.potion.delayMs < 0 || result.potion.delayMs > 60000) result.potion.delayMs = DEFAULT_PROFILE.potion.delayMs;
  if (!Number.isInteger(result.sessionReport.minutes) || result.sessionReport.minutes < 1 || result.sessionReport.minutes > 60) result.sessionReport.minutes = DEFAULT_PROFILE.sessionReport.minutes;
  // Whole seconds only; a number outside 3 to 60 is pulled in, anything else is the default.
  const liveSeconds = result.live.seconds;
  result.live.seconds = Number.isInteger(liveSeconds) ? Math.min(60, Math.max(3, liveSeconds)) : DEFAULT_PROFILE.live.seconds;
  result.live.on = result.live.on === true;
  result.live.control = result.live.control === true;
  result.live.reload = result.live.reload === true;
  if (!['death', 'recall'].includes(result.potion.restock.town.deathReturn)) result.potion.restock.town.deathReturn = 'recall';
  if (!['reverse', 'walk'].includes(result.potion.restock.town.returnBy)) result.potion.restock.town.returnBy = 'reverse';
  // Reverse Return Scrolls used to have two switches: a gold-merchant one (no merchant sells them) and the Item mall
  // one. Only the Item mall switch remains; an old merchant switch carries over to it.
  if (result.potion.restock.reverse.on) { result.mall.reverse.on = true; result.potion.restock.reverse.on = false; }
  if (!['star', 'moon', 'sun'].includes(result.hunt.pickup.soxSoundFrom)) result.hunt.pickup.soxSoundFrom = 'star';
  // The anti-KS scope only has the two meanings; anything else is the old full behavior.
  if (result.hunt.avoidKsScope !== 'minor') result.hunt.avoidKsScope = 'all';
  // The finish-steal cutoff stops at 50: above it the kill can still be won, so avoiding is pointless.
  if (!Number.isFinite(result.hunt.avoidKsBelow) || result.hunt.avoidKsBelow < 0) result.hunt.avoidKsBelow = 0;
  if (result.hunt.avoidKsBelow > 50) result.hunt.avoidKsBelow = 50;
  // New categories inherit the old Other items switch, preserving existing selection.
  const pickup = input.hunt?.pickup;
  for (const key of ['elixirs', 'powders', 'alchemy']) {
    if (pickup && !(key in pickup)) result.hunt.pickup[key] = pickup.others ?? true;
  }
  // The old Berserk dropdown: Off and Whenever full carry over; Champion and above becomes Giants only.
  const mode = input.macro?.berserk;
  if (!input.macro?.berserkClasses && (mode === 'off' || mode === 'always')) {
    for (const key of Object.keys(result.macro.berserkClasses)) result.macro.berserkClasses[key] = mode === 'always';
  }
  // Hunting a party Giant used to follow the Party monsters switch, which hid them; they now follow Giants.
  const savedClasses = input.hunt?.classes;
  if (savedClasses && typeof savedClasses === 'object' && !('giantParty' in savedClasses)) result.hunt.classes.giantParty = result.hunt.classes.giant !== false;
  // Party Giants used to follow the Party monsters switch.
  const savedBerserk = input.macro?.berserkClasses;
  if (savedBerserk && typeof savedBerserk === 'object' && !('giantParty' in savedBerserk)) result.macro.berserkClasses.giantParty = savedBerserk.party === true;
  // Magic and attribute stones used to sit in the alchemy switch, so they keep its setting.
  for (const key of ['magicStones', 'attrStones']) {
    if (pickup && !(key in pickup)) result.hunt.pickup[key] = pickup.alchemy ?? pickup.others ?? true;
  }
  // Helper stones used to be on when their count was above zero; now each has a switch and a count of at least 1.
  const oldStones = input.alchemy?.stones;
  if (oldStones && !input.alchemy?.use) for (const key of Object.keys(result.alchemy.use)) {
    const n = Number(oldStones[key]) || 0; result.alchemy.use[key] = n > 0; result.alchemy.stones[key] = Math.min(6, Math.max(1, n));
  }
  // The alchemy queue: keep well-formed rows only, each with a full set of goals.
  result.alchemy.queue = (Array.isArray(result.alchemy.queue) ? result.alchemy.queue : []).filter(row => row && Number.isInteger(row.refObjId) && Number.isInteger(row.slot))
    .slice(0, 40).map(row => ({ refObjId: row.refObjId, slot: row.slot, goals: alchemyGoals(row.goals) }));
  if (!Number.isInteger(result.alchemy.delay)) result.alchemy.delay = DEFAULT_PROFILE.alchemy.delay;
  result.alchemy.delay = Math.min(10000, Math.max(500, result.alchemy.delay));
  if (!['next', 'stop'].includes(result.alchemy.onMissing)) result.alchemy.onMissing = 'next';
  const buy = result.alchemy.buy, whole = (n, max, fallback) => Number.isInteger(n) && n >= 0 ? Math.min(max, n) : fallback;
  buy.on = buy.on === true;
  const m = buy.merchant; buy.merchant = m && Number.isInteger(m.refObjId) && Number.isInteger(m.regionId) && [m.x, m.y, m.z].every(Number.isFinite) ? { refObjId: m.refObjId, regionId: m.regionId, x: m.x, y: m.y, z: m.z } : null;
  for (const key of Object.keys(DEFAULT_PROFILE.alchemy.buy.stock)) buy.stock[key] = whole(buy.stock[key], 1000, DEFAULT_PROFILE.alchemy.buy.stock[key]);
  buy.spend = whole(buy.spend, 1e12, DEFAULT_PROFILE.alchemy.buy.spend); buy.keep = whole(buy.keep, 1e12, DEFAULT_PROFILE.alchemy.buy.keep);
  // A character wears one shield: the old primary and secondary shield become that one, the primary first.
  const gear = result.items.gear, oldGear = input.items?.gear;
  if (oldGear && typeof oldGear === 'object' && !('shield' in oldGear)) gear.shield = [oldGear.primaryShield, oldGear.secondaryShield].find(k => typeof k === 'string' && k) || null;
  delete gear.primaryShield; delete gear.secondaryShield;
  return result;
}
const Settings = {
  profileKey: 'profile:default',
  profile: botProfile(Store.get('profile:default', null)),
  saveProfile: debounce(() => Store.set(Settings.profileKey, Settings.profile), 250),
  useCharacter(name) {
    const key = name ? 'profile:' + name : 'profile:default';
    if (key === this.profileKey) return;
    Store.set(this.profileKey, this.profile);
    this.profileKey = key;
    this.profile = botProfile(Store.get(key, null));
    bus.emit('profile');
  },
  importOriginal() {
    try {
      const raw = W.localStorage.getItem('sroAsistan:v7:' + this.profileKey)
        || W.localStorage.getItem('sroAsistan:v7:profile:default');
      if (!raw) return UI.toast('No original bot profile was found.', 'warn');
      stopAll();
      this.profile = botProfile(JSON.parse(raw));
      // The improved loot controller defaults to finishing its fight first.
      this.profile.hunt.pickup.afterKillOnly = true;
      this.saveProfile();
      bus.emit('profile');
      UI.toast('Imported combat, potion and hunting settings. Review them before starting.');
    } catch (e) { UI.toast('Could not import profile: ' + e.message, 'warn'); }
  },
};
// A change made right before the page closes still reaches storage; the debounce alone would lose it.
W.addEventListener('pagehide', () => Store.set(Settings.profileKey, Settings.profile));
const Sound = {
  ctx: null,
  unlock() {
    try {
      this.ctx ||= new (W.AudioContext || W.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {}
  },
  // Only these alerts are audible; existing combat/UI calls stay silent.
  tones: { 'pet-full': { notes: [659.25, 830.61, 987.77], gap: 0.18 }, sox: { notes: [783.99, 987.77, 1174.66, 1567.98], gap: 0.11 },
    alchemy: { notes: [523.25, 659.25, 830.61, 1046.5, 1318.51], gap: 0.09 },
    player: { notes: [392, 329.63], gap: 0.25 }, died: { notes: [523.25, 415.3, 329.63], gap: 0.2 },
    levelUp: { notes: [523.25, 659.25, 783.99, 1046.5], gap: 0.12 }, unique: { notes: [880, 1108.73, 880, 1108.73], gap: 0.15 } },
  // Alert chimes for events the bus already carries (SBot-style alarms); every switch is off by default.
  level: null,
  anyOn() { const s = Settings.profile.sounds; return !!(s && (s.player || s.died || s.levelUp || s.unique)); },
  init() {
    bus.on('alert', (kind, e) => { if (kind === 'player' && e && Settings.profile.sounds?.player) this.play('player'); });
    bus.on('death', e => { if (e?.gid === World.localGid() && Settings.profile.sounds?.died) this.play('died'); });
    bus.on('spawn', e => { if (Settings.profile.sounds?.unique && e?.kind === 'monster' && RARITY[e.rarity] === 'unique') this.play('unique'); });
    // The first snapshot only learns the level; a chime needs a rise, and a character switch resets it.
    bus.on('gameplay', () => {
      if (!Settings.profile.sounds?.levelUp) { this.level = null; return; }
      const level = World.gp?.progression?.level;
      if (!Number.isInteger(level)) return;
      if (this.level !== null && level > this.level) this.play('levelUp');
      this.level = level;
    });
    bus.on('profile', () => { this.level = null; });
  },
  // A user-chosen audio file replaces the chime for these alerts. It lives in local storage (not the profile, so shares stay small).
  customKinds: ['sox', 'alchemy'],
  customMaxBytes: 1024 * 1024,
  buffers: {},
  // Custom sounds currently playing, so a new hit restarts the file instead of stacking it.
  sources: {},
  customKey(kind) { return 'sound:' + kind; },
  custom(kind) { return this.customKinds.includes(kind) ? Store.get(this.customKey(kind), null) : null; },
  setCustom(kind, file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('no file'));
      if (file.size > this.customMaxBytes) return reject(new Error('the file is larger than 1 MB'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('the file could not be read'));
      reader.onload = async () => {
        const data = String(reader.result || '');
        this.unlock();
        try { await this.decode(data); } catch { return reject(new Error('the browser cannot play that file')); }
        if (!Store.set(this.customKey(kind), { name: file.name, data })) return reject(new Error('browser storage is full'));
        delete this.buffers[kind];
        resolve();
      };
      reader.readAsDataURL(file);
    });
  },
  clearCustom(kind) {
    Store.remove(this.customKey(kind)); delete this.buffers[kind];
    const source = this.sources[kind]; if (source) { try { source.stop(); } catch {} delete this.sources[kind]; }
  },
  async decode(dataUrl) {
    const ctx = this.ctx; if (!ctx) throw new Error('no audio');
    const bytes = Uint8Array.from(W.atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), c => c.charCodeAt(0));
    return await ctx.decodeAudioData(bytes.buffer);
  },
  playBuffer(buffer, kind = '') {
    const ctx = this.ctx;
    const previous = this.sources[kind];
    if (previous) { try { previous.stop(); } catch {} delete this.sources[kind]; }
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; gain.gain.value = 0.8;
    source.connect(gain); gain.connect(ctx.destination);
    source.onended = () => { source.disconnect(); gain.disconnect(); if (this.sources[kind] === source) delete this.sources[kind]; };
    this.sources[kind] = source;
    source.start();
  },
  play(kind) {
    const tone = this.tones[kind];
    if (!tone) return false;
    try {
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') return false;
      const custom = this.custom(kind);
      if (custom?.data) {
        const cached = this.buffers[kind];
        if (cached?.data === custom.data) { this.playBuffer(cached.buffer, kind); return true; }
        // First play after a reload decodes the saved file; a file that no longer decodes falls back to the chime.
        this.decode(custom.data).then(buffer => { this.buffers[kind] = { data: custom.data, buffer }; this.playBuffer(buffer, kind); })
          .catch(() => { Store.remove(this.customKey(kind)); this.play(kind); });
        return true;
      }
      tone.notes.forEach((frequency, i) => {
        const oscillator = ctx.createOscillator(), gain = ctx.createGain();
        const at = ctx.currentTime + i * tone.gap;
        oscillator.type = 'sine'; oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.12, at + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
        oscillator.connect(gain); gain.connect(ctx.destination);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(at); oscillator.stop(at + 0.6);
      });
      return true;
    } catch { return false; }
  },
  async test(kind = 'pet-full') {
    this.unlock();
    try { if (this.ctx?.state === 'suspended') await this.ctx.resume(); } catch {}
    if (!this.play(kind)) UI.toast('Sound is blocked by the browser. Allow audio for this site and try again.', 'warn');
  },
};
