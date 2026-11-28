// core-wardrobe: clean-room implementation (see cleanroom/spec/wardrobe.md)
// A local-only outfit preview: rewrites what the game is shown (equipment, avatars, pets, mounts)
// through the display rewriters. Nothing here touches the real inventory or the server.

const WD_ = (() => {
  const word = (t4, t3) => ((t4 << 11) | (t3 << 7) | 32 | 12) >>> 0;
  const u32 = (v) => Number(v) >>> 0;
  const tid3 = (v) => (u32(v) >>> 7) & 15;
  const isObj = (v) => v !== null && typeof v === 'object';
  const isPlain = (v) => isObj(v) && !Array.isArray(v);
  const toByte = (v) => clamp(Math.trunc(Number(v)) || 0, 0, 255);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const WEAPON_T4 = { SWORD: 2, BLADE: 3, SPEAR: 4, TBLADE: 5, BOW: 6, EUSWORD: 7, TSWORD: 8, AXE: 9, DARKSTAFF: 10, TSTAFF: 11, CROSSBOW: 12, DAGGER: 13, HARP: 14, STAFF: 15, FORT: 16 };
  const JOB_T4 = { TRADER: 1, THIEF: 2, HUNTER: 3, VOUCHER: 5 };
  const ARMOR_T4 = [1, 3, 2, 5, 4, 6];
  const CLASS_T3 = { CLOTHES: 1, LIGHT: 2, HEAVY: 3 };
  const ANIM = { 2: 'sword', 3: 'sword', 4: 'spear', 5: 'spear', 6: 'bow', 12: 'bow', 7: '1hsword', 8: '2hsword', 9: 'axe', 10: '1hstaff', 15: '1hstaff', 11: '2hstaff', 13: 'dagger', 14: 'harp' };
  const ONE_HANDED = new Set(['SWORD', 'BLADE', 'EUSWORD', 'DAGGER', 'DARKSTAFF', 'STAFF']);
  const KIND_NAMES = { SWORD: 'Sword', BLADE: 'Blade', SPEAR: 'Spear', TBLADE: 'Glaive', BOW: 'Bow', EUSWORD: 'One-handed sword', TSWORD: 'Two-handed sword', AXE: 'Dual axe', DARKSTAFF: 'Dark staff', TSTAFF: 'Two-handed staff', CROSSBOW: 'Crossbow', DAGGER: 'Dagger', HARP: 'Harp', STAFF: 'Staff', FORT: 'Fortress weapon', SHIELD: 'Shield' };
  const SEALED = new Set(['RARE', 'MAGIC', 'LEGEND', 'MYTH']);

  const GEAR_RE = new RegExp('^ITEM_(CH|EU)_(?:(M|W)_(CLOTHES|LIGHT|HEAVY)_(\\d\\d)_(HA|CA|SA|BA|LA|AA|FA)|' +
    '(SWORD|BLADE|SPEAR|TBLADE|BOW|DAGGER|TSWORD|AXE|CROSSBOW|DARKSTAFF|TSTAFF|HARP|STAFF|SHIELD)_(\\d\\d))' +
    '_(A|B|C)(?:_(DEF|SUPER|RARE|MAGIC|LEGEND|MYTH)(?:_HONOR)?)?$');

  function parseCode(code) {
    let g = GEAR_RE.exec(code);
    if (g) {
      const [, race, sex, cls, adeg, part, kind, wdeg, grade, suffix] = g;
      const m = { race, grade, sox: suffix && SEALED.has(suffix) ? 'ABC'.indexOf(grade) + 1 : 0, plain: !suffix };
      if (kind) {
        m.kind = kind === 'SWORD' && race === 'EU' ? 'EUSWORD' : kind;
        m.deg = Number(wdeg);
      } else {
        m.sex = sex; m.cls = cls; m.deg = Number(adeg); m.part = part;
      }
      return m;
    }
    if ((g = /^ITEM_FORT_FORTRESS_(?:HAMMER|AXE)(?:_(\d+))?/.exec(code))) return { race: '', kind: 'FORT', deg: Number(g[1]) || 0, sox: 0, plain: true };
    if ((g = /_TRADE_(TRADER|THIEF|HUNTER)(?:_(\d+))?$/.exec(code))) return { job: g[1], deg: Number(g[2]) || 0, sox: 0, plain: true };
    if (/_FRPVP_VOUCHER_[A-E]$/.test(code)) return { job: 'VOUCHER', deg: 0, sox: 0, plain: true };
    g = /_(\d\d)_/.exec(code);
    return { deg: g ? Number(g[1]) : 0, sox: 0, plain: true };
  }

  return { word, u32, tid3, isObj, isPlain, toByte, own, WEAPON_T4, JOB_T4, ARMOR_T4, CLASS_T3, ANIM, ONE_HANDED, KIND_NAMES, parseCode };
})();

// ---- small helpers other modules use ----
function wdTid4(tf) { return (Number(tf) >>> 11) & 31; }

function wdJobMode(tf) {
  const t = Number(tf) >>> 0;
  const t4 = wdTid4(t);
  return (t & 2046) === 940 && t4 >= 1 && t4 <= 3;
}

function wdFold(s) { return s ? String(s).toLowerCase() : ''; }

function wdAvatarName(slot) { return ['Hat', 'Dress', 'Attachment', 'Flag'][slot] || ''; }

function wdSlotName(slot) {
  const fromGame = Items.slotName(slot);
  if (fromGame) return fromGame;
  return ['Head', 'Chest', 'Shoulder', 'Hands', 'Legs', 'Feet', 'Weapon', 'Shield', 'Job suit'][slot] || '';
}

function wdKindName(kind) {
  if (!kind) return '';
  return WD_.own(WD_.KIND_NAMES, kind) ? WD_.KIND_NAMES[kind] : kind;
}

// ---- the catalogue ----
const WdData = {
  rows: null,
  byId: new Map(),
  bodyByModel: new Map(),
  modelName: new Map(),
  pets: [],
  mounts: [],
  petIds: new Set(),
  mountIds: new Set(),
  forBody: new Map(),
  promise: null,
  failedAt: -Infinity,
  error: '',
  texts: null,
  petsReady: false,
  petPromise: null,
  petFailedAt: -Infinity,

  ready() { return !!this.rows; },

  load(force) {
    if (this.rows) return Promise.resolve(true);
    if (this.promise) return this.promise;
    if (!force && now() - this.failedAt < 30000) return Promise.resolve(false);
    this.error = '';
    this.promise = Promise.all([Assets.wardrobe(), Assets.npcModels(), Assets.texts(), Items.ready()])
      .then(([wd, models, texts]) => {
        if (!wd || !Array.isArray(wd.items)) throw new Error('wardrobe catalogue unavailable');
        this.build(wd, Array.isArray(models) ? models : [], WD_.isObj(texts) ? texts : {});
        return true;
      })
      .catch((err) => {
        this.failedAt = now();
        this.error = err && err.message ? err.message : String(err);
        Log.warn('Wardrobe catalogue could not be loaded: ' + this.error);
        return false;
      })
      .then((ok) => { this.promise = null; return ok; });
    return this.promise;
  },

  build(wd, models, texts) {
    this.texts = texts;
    const rows = [];
    this.byId.clear();
    for (const e of wd.items) {
      if (!Array.isArray(e) || !Number.isInteger(e[0])) continue;
      const slot = Number.isInteger(e[2]) && e[2] >= 0 && e[2] <= 8 ? e[2] : -1;
      const av = Number.isInteger(e[3]) && e[3] >= 0 && e[3] <= 3 ? e[3] : -1;
      if (slot < 0 && av < 0) continue;
      const code = String(e[1] || '');
      const bodies = new Set(String(e[4] || '').split(',').filter(Boolean));
      const row = { id: e[0], code, slot, av, bodies, glow: e[5] ? 1 : 0, ac: e[6] || 0 };
      row.m = WD_.parseCode(code);
      rows.push(row);
      this.byId.set(row.id, row);
    }

    this.bodyByModel.clear();
    this.modelName.clear();
    const mounts = [];
    for (const e of Array.isArray(wd.models) ? wd.models : []) {
      if (!Array.isArray(e)) continue;
      const hit = /^CHAR_(CH|EU)_(MAN|WOMAN)_/.exec(String(e[1]));
      if (hit) this.bodyByModel.set(e[0], hit[1] + '_' + (hit[2] === 'MAN' ? 'M' : 'W'));
      if (e[2]) {
        const name = this.nameOf(e[1]);
        mounts.push({ id: e[0], code: e[1], name });
        this.modelName.set(e[0], name);
      }
    }
    mounts.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    this.mounts = mounts;
    this.mountIds = new Set(mounts.map(r => r.id));

    this.buildPets(models);
    if (!this.pets.length) this.petFailedAt = now();

    this.forBody.clear();
    this.rows = rows;
  },

  nameOf(code) {
    const text = String(code);
    const family = text.replace(/_\d+$/, '');
    const t = this.texts || {};
    for (const k of [text, family, family + '_01']) {
      const v = t['SN_' + k];
      if (v) return v;
    }
    return family.replace(/^COS_[A-Za-z]_/, '').toLowerCase().split('_')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  },

  buildPets(list) {
    const families = new Map();
    for (const e of list) {
      if (!Array.isArray(e) || !Number.isInteger(e[0]) || e[2] !== 'cos') continue;
      const code = String(e[1]);
      this.modelName.set(e[0], this.nameOf(code));
      const fam = code.replace(/_\d+$/, '');
      if (fam === 'COS_P_PINKPIG' || fam === 'COS_P_SPOT_RABBIT') continue;
      if (!families.has(fam)) families.set(fam, []);
      families.get(fam).push({ id: e[0], code });
    }
    const pets = [];
    for (const [fam, members] of families) {
      members.sort((a, b) => a.id - b.id);
      const name = this.nameOf(members[0].code);
      if (members.length === 1) {
        pets.push({ id: members[0].id, code: members[0].code, name, size: '' });
      } else {
        const first = members[0], last = members[members.length - 1];
        pets.push({ id: first.id, code: first.code, name, size: 'small', fam });
        pets.push({ id: last.id, code: last.code, name, size: 'large', fam });
      }
    }
    pets.sort((a, b) => String(a.name).localeCompare(String(b.name)) || (a.size === 'large') - (b.size === 'large'));
    this.pets = pets;
    this.petIds = new Set(pets.map(p => p.id));
    this.petsReady = pets.length > 0;
  },

  loadPets(force) {
    if (!this.rows || this.petsReady) return Promise.resolve(false);
    if (this.petPromise) return this.petPromise;
    if (!force && now() - this.petFailedAt < 30000) return Promise.resolve(false);
    this.petPromise = Promise.resolve()
      .then(() => Assets.npcModels())
      .then((list) => {
        if (Array.isArray(list) && list.length) this.buildPets(list);
        if (!this.petsReady) this.petFailedAt = now();
        return this.petsReady;
      }, () => { this.petFailedAt = now(); return false; })
      .then((ok) => { this.petPromise = null; return ok; });
    return this.petPromise;
  },

  rowsFor(body) {
    if (!this.rows || !body) return [];
    let list = this.forBody.get(body);
    if (!list) {
      list = this.rows.filter(r => r.bodies.has(body));
      this.forBody.set(body, list);
    }
    return list;
  },

  bodyOf(modelRef) { return this.bodyByModel.get(modelRef) || ''; },

  classKey(row) {
    if (!row) return '';
    const m = row.m || {};
    if (row.av >= 0) return 'v' + row.av;
    if (row.slot === 6) return 'w:' + (m.kind || '');
    if (row.slot === 7) return 's:' + (m.race || '');
    if (row.slot >= 0 && row.slot <= 5) return 'a:' + (m.race || '') + ':' + (m.cls || row.ac || '') + ':' + row.slot;
    if (row.slot === 8) return 'j:' + (m.job || '');
    return '';
  },

  formulaTf(row) {
    if (!row) return 0;
    const m = row.m || {};
    if (row.av >= 0) return (((row.av + 1) << 11) | 1708) >>> 0;
    if (row.slot === 6) {
      const t4 = WD_.WEAPON_T4[m.kind];
      return t4 ? WD_.word(t4, 6) : 0;
    }
    if (row.slot === 7) return WD_.word(m.race === 'EU' ? 2 : 1, 4);
    if (row.slot >= 0 && row.slot <= 5) {
      const cls = WD_.CLASS_T3[m.cls] || clamp(Number(row.ac) || 1, 1, 3);
      return WD_.word(WD_.ARMOR_T4[row.slot], cls + (m.race === 'EU' ? 8 : 0));
    }
    if (row.slot === 8) return WD_.word(WD_.JOB_T4[m.job] || 1, 7);
    return 0;
  },
};

// ---- the wardrobe ----
const Wardrobe = {
  win: null,
  cssDone: false,
  inv: null,
  baseInv: null,
  av: null,
  baseAv: null,
  body: '',
  learned: new Map(),
  warned: new Set(),
  applyTimer: 0,
  leftTimer: 0,
  learnAt: 0,
  sig: '',
  hsig: '',
  loadReq: false,
  view: { tab: 'items', slot: 'e6', q: '', kind: '', cls: '', deg: 0, rar: '', page: 0 },
  setOpt: { deg: 0, cls: '', sox: 0, weapon: '', shield: false, plus: 0 },
  el: {},

  // ---- settings ----
  cfg() {
    const c = Settings.profile.wardrobe;
    if (!WD_.isPlain(c.eq)) c.eq = {};
    if (!WD_.isPlain(c.av)) c.av = {};
    if (!WD_.isObj(c.pet)) c.pet = { atk: 0, pick: 0, mount: 0 };
    if (!WD_.isPlain(c.presets)) c.presets = {};
    return c;
  },

  active() { return !!(this.cfg().on && WdData.ready() && this.body); },

  hasOverrides(c = this.cfg()) {
    const pet = c.pet || {};
    return Object.keys(c.eq || {}).length > 0 || Object.keys(c.av || {}).length > 0 ||
      !!(pet.atk || pet.pick || pet.mount) || !!c.hideAvatars;
  },

  outfit() {
    const c = this.cfg();
    return JSON.parse(JSON.stringify({ eq: c.eq, av: c.av, pet: c.pet, hideAvatars: !!c.hideAvatars }));
  },

  useOutfit(o) {
    let copy;
    try { copy = JSON.parse(JSON.stringify(o)); } catch (_) { copy = null; }
    if (!WD_.isObj(copy)) copy = {};
    const c = this.cfg();
    c.eq = WD_.isObj(copy.eq) ? copy.eq : {};
    c.av = WD_.isObj(copy.av) ? copy.av : {};
    const src = WD_.isObj(copy.pet) ? copy.pet : {};
    const petId = (v) => clamp(Math.trunc(Number(v)) || 0, 0, 4294967295);
    c.pet = { atk: petId(src.atk), pick: petId(src.pick), mount: petId(src.mount) };
    c.hideAvatars = !!copy.hideAvatars;
  },

  snapshot() { this.cfg().undo = this.outfit(); },

  petKey() {
    const p = this.cfg().pet;
    return [p.atk || 0, p.pick || 0, p.mount || 0].join(',');
  },

  // ---- allowed overrides ----
  validEq(slot, ref) {
    if (!ref) return null;
    const row = WdData.byId.get(Number(ref));
    return row && row.slot === slot && row.bodies.has(this.body) ? row : null;
  },

  validAv(slot, ref) {
    if (!ref) return null;
    const row = WdData.byId.get(Number(ref));
    return row && row.av === slot && row.bodies.has(this.body) ? row : null;
  },

  // ---- learning real type words ----
  learn() {
    if (!WdData.ready()) return;
    const lists = [];
    const gp = World.gp || {};
    if (Array.isArray(gp.inventory)) lists.push(gp.inventory);
    if (Array.isArray(gp.avatarInventory)) lists.push(gp.avatarInventory);
    for (const e of World.ents.values()) {
      if (!e) continue;
      if (Array.isArray(e.equipment)) lists.push(e.equipment);
      if (Array.isArray(e.avatars)) lists.push(e.avatars);
    }
    for (const list of lists) {
      for (const it of list) {
        if (!it || !Number.isInteger(it.refObjId) || !isNum(it.typeFlags)) continue;
        const row = WdData.byId.get(it.refObjId);
        const key = WdData.classKey(row);
        if (!key || this.learned.has(key)) continue;
        const seen = ((it.typeFlags >>> 0) & ~1) >>> 0;
        this.learned.set(key, seen);
        const formula = WdData.formulaTf(row);
        if (formula && formula !== seen && !this.warned.has(key)) {
          this.warned.add(key);
          Log.warn('Wardrobe: ' + row.code + ' typeFlags ' + seen + ', formula ' + formula + ' (using the real value)');
        }
      }
    }
  },

  tfFor(row) {
    const key = WdData.classKey(row);
    return key && this.learned.has(key) ? this.learned.get(key) : WdData.formulaTf(row);
  },

  avTf(slot) {
    const key = 'v' + slot;
    return this.learned.has(key) ? this.learned.get(key) : (((slot + 1) << 11) | 1708) >>> 0;
  },

  // ---- equipment shown to the game ----
  groupOf(tf) {
    const t = WD_.u32(tf);
    if ((t & 126) !== 44) return 'n';
    const t3 = WD_.tid3(t);
    if (t3 === 6) return 'w';
    if (t3 === 4) return 's';
    if (t3 === 7) return 'j';
    if ([1, 2, 3, 9, 10, 11].includes(t3)) return 'a';
    return 'x';
  },

  slotGroup(slot) { return slot === 6 ? 'w' : slot === 7 ? 's' : slot === 8 ? 'j' : 'a'; },

  eqPlan(base) {
    const plan = new Map();
    if (!this.active()) return plan;
    const c = this.cfg();
    const items = Array.isArray(base) ? base : [];
    const inSlot = (s) => items.find(it => it && it.slot === s) || null;
    const realArmor = items.find(it => it && it.slot >= 0 && it.slot <= 5 && this.groupOf(it.typeFlags) === 'a') || null;
    for (let slot = 0; slot <= 8; slot++) {
      const o = c.eq[slot];
      if (!WD_.isObj(o)) continue;
      const real = inSlot(slot);
      if (o.hide) {
        if (real && !(slot === 8 && wdJobMode(real.typeFlags))) plan.set(slot, { hide: true });
        continue;
      }
      const row = this.validEq(slot, o.ref);
      const plus = (slot === 6 || slot === 7) && o.plus != null && Number.isFinite(Number(o.plus)) ? WD_.toByte(o.plus) : null;
      if (!row && plus === null) continue;
      if (real) {
        const same = this.groupOf(real.typeFlags) === this.slotGroup(slot);
        const realPlus = Number.isInteger(real.plus) && real.plus >= 0 && real.plus <= 255 ? real.plus : 0;
        if (!row) {
          if (same && plus !== realPlus) plan.set(slot, { item: { ...real, plus } });
          continue;
        }
        if (row.id === real.refObjId && plus === null) continue;
        if (same) {
          plan.set(slot, { item: { ...real, refObjId: row.id, typeFlags: slot === 6 ? this.weaponTf(row, real.typeFlags) : real.typeFlags, plus: plus === null ? realPlus : plus } });
        } else {
          plan.set(slot, { item: this.standIn(slot, row, plus === null ? 0 : plus, realArmor, real) });
        }
      } else if (row && c.phantom) {
        plan.set(slot, { item: this.standIn(slot, row, plus === null ? 0 : plus, realArmor, null), add: true });
      }
    }
    return plan;
  },

  weaponTf(row, realTf) {
    const base = realTf != null ? WD_.u32(realTf) : WD_.word(0, 6);
    let fake = this.tfFor(row);
    if (!fake) fake = base;
    if (!this.cfg().realAnim) return fake;
    const anim = (t) => WD_.ANIM[wdTid4(t)] || 'none';
    return anim(fake) === anim(base) ? fake : base;
  },

  standIn(slot, row, plus, realArmor, real) {
    let t = this.tfFor(row);
    if (slot >= 0 && slot <= 5 && realArmor && t) t = WD_.word(wdTid4(t), WD_.tid3(realArmor.typeFlags));
    if (slot === 6) t = this.weaponTf(row, real && this.groupOf(real.typeFlags) === 'w' ? real.typeFlags : undefined);
    if (slot === 8) t = WD_.word(0, 7);
    if (!t) t = slot === 7 ? WD_.word(1, 4) : WD_.word(WD_.ARMOR_T4[slot] || 1, 1);
    const id = row.id;
    const icon = typeof Items !== 'undefined' ? Items.iconDdj(id) : '';
    return {
      slot,
      refObjId: id,
      typeFlags: t,
      plus: WD_.toByte(plus),
      quantity: 1,
      durability: 0,
      variance: real && real.variance ? real.variance : '0',
      magic: real && Array.isArray(real.magic) ? real.magic.slice() : [],
      magicReferences: real && Array.isArray(real.magicReferences) ? real.magicReferences.slice() : [],
      name: typeof Items !== 'undefined' ? Items.name(id) : '#' + id,
      icon: icon ? String(icon).replace(/^icon[\/\\]/, '').replace(/\//g, '\\') : '',
    };
  },

  buildInv(base) {
    const list = Array.isArray(base) ? base : [];
    const plan = this.eqPlan(list);
    if (!plan.size) return list.slice();
    const out = [];
    for (const it of list) {
      const s = it && it.slot;
      if (Number.isInteger(s) && s >= 0 && s <= 8 && plan.has(s)) {
        const p = plan.get(s);
        if (!p.hide) out.push(p.item);
      } else {
        out.push(it);
      }
    }
    for (const p of plan.values()) {
      if (!p.add) continue;
      const at = out.findIndex(it => it && it.slot > p.item.slot);
      if (at < 0) out.push(p.item); else out.splice(at, 0, p.item);
    }
    return out;
  },

  // ---- avatars shown to the game ----
  avSlotOf(a) {
    if (!a) return -1;
    const row = WdData.byId.get(a.refObjId);
    return row && row.av >= 0 ? row.av : wdTid4(a.typeFlags) - 1;
  },

  buildAv(base) {
    const list = Array.isArray(base) ? base : [];
    if (!this.active()) return list.slice();
    const c = this.cfg();
    if (c.hideAvatars) return [];
    const hidden = new Set();
    const chosen = new Map();
    for (let s = 0; s <= 3; s++) {
      const o = c.av[s];
      if (!WD_.isObj(o)) continue;
      if (o.hide) { hidden.add(s); continue; }
      const row = this.validAv(s, o.ref);
      if (row) chosen.set(s, row);
    }
    if (!hidden.size && !chosen.size) return list.slice();
    const out = list.filter(a => a && !hidden.has(this.avSlotOf(a)) && !chosen.has(this.avSlotOf(a)));
    for (const [s, row] of chosen) out.push({ slot: s, refObjId: row.id, typeFlags: this.avTf(s), plus: 0 });
    return out;
  },

  // ---- rewriters ----
  onGameplay(state) {
    if (!WD_.isObj(state) || !Array.isArray(state.inventory)) return undefined;
    const built = this.buildInv(state.inventory);
    this.baseInv = state.inventory;
    this.inv = built;
    return { ...state, inventory: built };
  },

  onEntity(e) {
    if (!WD_.isObj(e)) return undefined;
    if (e.kind === 'local-player') {
      if (WdData.ready()) {
        const body = WdData.bodyOf(e.refObjId);
        if (body !== this.body) { this.body = body; this.rebuildInv(); }
      }
      const base = Array.isArray(e.avatars) ? e.avatars : [];
      const built = this.buildAv(base);
      this.baseAv = base;
      this.av = built;
      return { ...e, avatars: built };
    }
    if (e.kind === 'cos') return this.petLook(e);
    return undefined;
  },

  petLook(e) {
    const c = this.cfg();
    if (!c.on || !WdData.ready()) return undefined;
    const t4 = wdTid4(e.tidWord);
    const local = World.local();
    const me = World.localGid();
    let want = 0;
    if (local && local.mountedOn != null && local.mountedOn === e.gid && (t4 === 1 || t4 === 2)) {
      if (WdData.mountIds.has(c.pet.mount)) want = c.pet.mount;
    } else if (me && e.ownerGid === me) {
      if (t4 === 3 && WdData.petIds.has(c.pet.atk)) want = c.pet.atk;
      else if (t4 === 4 && WdData.petIds.has(c.pet.pick)) want = c.pet.pick;
    }
    if (!want || e.refObjId === want) return undefined;
    return { ...e, refObjId: want };
  },

  rebuildInv() {
    if (!this.inv || !this.baseInv) return;
    const fresh = this.buildInv(this.baseInv);
    this.inv.length = 0;
    this.inv.push(...fresh);
  },

  applyNow() {
    try {
      this.rebuildInv();
      if (this.av && this.baseAv) {
        const fresh = this.buildAv(this.baseAv);
        this.av.length = 0;
        this.av.push(...fresh);
      }
    } catch (err) {
      Log.warn('Wardrobe (apply): ' + (err && err.message ? err.message : err));
    }
  },

  applySoon() {
    if (this.applyTimer) return;
    this.applyTimer = setTimeout(() => { this.applyTimer = 0; this.applyNow(); }, 40);
  },

  // ---- window actions ----
  changed(pet) {
    Settings.saveProfile();
    this.applySoon();
    if (pet) {
      const mine = this.myCos();
      if (mine.p3 || mine.p4 || mine.pm) UI.toast('The pet and mount look changes with the animal’s next update (movement).', 'info', 3500);
    }
  },

  ensureEq(slot) {
    const c = this.cfg();
    if (!WD_.isObj(c.eq[slot])) c.eq[slot] = {};
    return c.eq[slot];
  },

  tidyEq(slot) {
    const c = this.cfg();
    const o = c.eq[slot];
    if (WD_.isObj(o) && !o.ref && o.plus == null && !o.hide) delete c.eq[slot];
  },

  pick(row) {
    const id = this.view.slot;
    const n = Number(id.slice(1));
    const c = this.cfg();
    if (id[0] === 'e') {
      const o = this.ensureEq(n);
      if (o.ref === row.id && !o.hide) delete o.ref;
      else { o.ref = row.id; delete o.hide; }
      this.tidyEq(n);
    } else if (id[0] === 'a') {
      const cur = c.av[n];
      if (WD_.isObj(cur) && cur.ref === row.id) delete c.av[n];
      else c.av[n] = { ref: row.id };
    }
    this.changed(false);
  },

  setPet(kind, ref) {
    const pet = this.cfg().pet;
    const before = pet[kind];
    pet[kind] = before === ref ? 0 : (ref || 0);
    this.changed(pet[kind] !== before);
  },

  resetSlot(id) {
    const c = this.cfg();
    const before = this.petKey();
    const n = Number(String(id).slice(1));
    if (id[0] === 'e') delete c.eq[n];
    else if (id[0] === 'a') delete c.av[n];
    else if (id === 'p3') c.pet.atk = 0;
    else if (id === 'p4') c.pet.pick = 0;
    else if (id === 'pm') c.pet.mount = 0;
    this.changed(this.petKey() !== before);
  },

  toggleHide(id) {
    const c = this.cfg();
    const n = Number(String(id).slice(1));
    if (id[0] === 'e') {
      const o = this.ensureEq(n);
      const real = this.realEq(n);
      if (o.hide) {
        delete o.hide;
      } else if (n === 8 && real && wdJobMode(real.typeFlags)) {
        UI.toast('A worn job suit cannot be hidden: the game reads the job mode from this slot.', 'warn', 4000);
      } else {
        o.hide = true;
        if (n === 6 && real && this.groupOf(real.typeFlags) === 'w') UI.toast('With the weapon hidden, skill animations and hit effects may not play.', 'warn', 4000);
      }
      this.tidyEq(n);
    } else if (id[0] === 'a') {
      if (WD_.isObj(c.av[n]) && c.av[n].hide) delete c.av[n];
      else c.av[n] = { hide: true };
    }
    this.changed(false);
  },

  resetAll() {
    const c = this.cfg();
    if (!this.hasOverrides(c)) return;
    this.snapshot();
    const before = this.petKey();
    c.eq = {};
    c.av = {};
    c.pet = { atk: 0, pick: 0, mount: 0 };
    c.hideAvatars = false;
    this.changed(this.petKey() !== before);
    UI.toast('Back to the real look ("Undo" restores the previous outfit).', 'info', 3000);
  },

  undo() {
    const c = this.cfg();
    if (!c.undo) return;
    const stored = c.undo;
    const current = this.outfit();
    const before = this.petKey();
    this.useOutfit(stored);
    c.undo = current;
    this.changed(this.petKey() !== before);
  },

  randomize() {
    const rows = WdData.rowsFor(this.body);
    if (!rows.length) return;
    this.snapshot();
    const any = (list) => list[Math.floor(Math.random() * list.length)];
    const eq = {}, av = {};
    for (let s = 0; s <= 5; s++) {
      const list = rows.filter(r => r.slot === s);
      if (list.length) eq[s] = { ref: any(list).id };
    }
    const realShield = this.realEq(7);
    const shieldWorn = !!(realShield && this.groupOf(realShield.typeFlags) === 's');
    const weapons = rows.filter(r => r.slot === 6 && r.m.kind !== 'FORT');
    let shieldSet = false;
    if (weapons.length) {
      const w = any(weapons);
      eq[6] = { ref: w.id, plus: Math.floor(Math.random() * 13) };
      const shields = rows.filter(r => r.slot === 7);
      if (WD_.ONE_HANDED.has(w.m.kind) && shields.length && Math.random() < 0.7) {
        const sh = any(shields);
        eq[7] = { ref: sh.id, plus: Math.floor(Math.random() * 13) };
        shieldSet = true;
      }
    }
    if (!shieldSet && shieldWorn) eq[7] = { hide: true };
    for (let s = 0; s <= 3; s++) {
      const list = rows.filter(r => r.av === s);
      if (list.length && Math.random() < (s === 1 ? 0.3 : 0.5)) av[s] = { ref: any(list).id };
    }
    const c = this.cfg();
    c.eq = eq;
    c.av = av;
    c.hideAvatars = false;
    this.changed(false);
  },

  bestRow(rows, slot, test) {
    let best = null, bestScore = -1;
    for (const r of rows) {
      if (r.slot !== slot || (test && !test(r))) continue;
      const score = 4 + (r.m.plain || r.m.sox ? 2 : 0) + (r.m.grade === 'A' ? 1 : 0);
      if (score > bestScore || (score === bestScore && r.id < best.id)) { best = r; bestScore = score; }
    }
    return best;
  },

  applySet() {
    const o = this.setOpt;
    const rows = WdData.rowsFor(this.body);
    if (!rows.length || !o.deg || !o.cls) return { n: 0, miss: 0 };
    this.snapshot();
    const c = this.cfg();
    const sealOk = (r) => (o.sox ? r.m.sox === o.sox : !r.m.sox);
    let n = 0, miss = 0;
    const found = [];
    for (let s = 0; s <= 5; s++) found[s] = this.bestRow(rows, s, r => r.m.cls === o.cls && r.m.deg === o.deg && sealOk(r));
    if (found.some(Boolean)) {
      for (let s = 0; s <= 5; s++) {
        if (found[s]) { c.eq[s] = { ref: found[s].id }; n++; } else { delete c.eq[s]; miss++; }
      }
    }
    const plus = WD_.toByte(o.plus);
    const fromTop = (slot, test) => {
      for (let d = o.deg; d >= 1; d--) {
        const r = this.bestRow(rows, slot, x => x.m.deg === d && sealOk(x) && test(x));
        if (r) return r;
      }
      return null;
    };
    if (o.weapon) {
      const w = fromTop(6, r => r.m.kind === o.weapon);
      if (w) { c.eq[6] = { ref: w.id, plus }; n++; }
    }
    if (o.shield) {
      const sh = fromTop(7, () => true);
      if (sh) { c.eq[7] = { ref: sh.id, plus }; n++; }
    }
    this.changed(false);
    return { n, miss };
  },

  savePreset(name) {
    const key = String(name == null ? '' : name).trim().slice(0, 32);
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
    const presets = this.cfg().presets;
    if (!WD_.own(presets, key) && Object.keys(presets).length >= 40) {
      UI.toast('Up to 40 outfits can be stored.', 'warn', 2500);
      return false;
    }
    presets[key] = this.outfit();
    Settings.saveProfile();
    return true;
  },

  loadPreset(name) {
    const presets = this.cfg().presets;
    if (!WD_.own(presets, name) || !WD_.isObj(presets[name])) return;
    this.snapshot();
    const before = this.petKey();
    this.useOutfit(presets[name]);
    this.changed(this.petKey() !== before);
  },

  deletePreset(name) {
    delete this.cfg().presets[name];
    Settings.saveProfile();
  },

  myCos() {
    const found = { p3: null, p4: null, pm: null };
    const me = World.localGid();
    if (!me) return found;
    const local = World.local();
    for (const e of World.ents.values()) {
      if (!e || e.kind !== 'cos') continue;
      const t4 = wdTid4(e.tidWord);
      if (local && local.mountedOn != null && local.mountedOn === e.gid) found.pm = e;
      else if (e.ownerGid === me) {
        if (t4 === 3) found.p3 = e;
        else if (t4 === 4) found.p4 = e;
      }
    }
    return found;
  },

  realEq(slot) {
    const list = World.gp && World.gp.inventory;
    if (!Array.isArray(list)) return null;
    return list.find(it => it && it.slot === slot) || null;
  },

  realAv(slot) {
    const local = World.local();
    if (!local || !Array.isArray(local.avatars)) return null;
    return local.avatars.find(a => a && this.avSlotOf(a) === slot) || null;
  },

  isOpen() { return false; },

  ensureData(force = false) { return LeanWardrobe.load(force); },

  tick() {
    if (!WdData.ready()) {
      const c = this.cfg();
      if (World.inWorld() && c.on && this.hasOverrides(c)) this.ensureData();
      return;
    }
    const local = World.local();
    const body = WdData.bodyOf(local && local.refObjId);
    if (body && body !== this.body) { this.body = body; this.applyNow(); }
    if (now() - this.learnAt > 2000) { this.learnAt = now(); this.learn(); }
  },
};

Display.addGameplay('wardrobe', state => Wardrobe.onGameplay(state));
Display.add('wardrobe', entity => Wardrobe.onEntity(entity));
