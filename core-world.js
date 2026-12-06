// core-world: clean-room implementation (see cleanroom/spec/world.md)
// The bot's mirror of what the game simulation reports, plus the questions other modules ask about it.

const World = {
  session: null,
  phase: 'signed-out',
  failure: null,
  epoch: 0,
  ents: new Map(),
  gp: null,
  catalog: new Map(),
  groups: new Map(),
  charName: '',
  simOffset: null,
  berserkGauge: 0,
  hpSeen: new Map(),
  attackers: new Map(),
  hitByOthers: new Map(),
  hitByUs: new Map(),

  // internal bookkeeping
  _worldSession: false,
  _dirtyEnts: false,
  _dirtyGp: false,
  _lastSeq: { notice: 0, chat: 0, gmReply: 0 },

  // ---- clock ----

  // The game sent the snapshot header as a 32-byte buffer (clock at bytes 8-15) until its December 2026
  // update; it now sends the same fields as an object ({ sequence, timeMs, publishedAtMs, ... }).
  onSnapshot(snapshot) {
    let clock;
    if (snapshot instanceof ArrayBuffer) {
      if (snapshot.byteLength < 16) return;
      clock = new DataView(snapshot).getFloat64(8, true);
    } else if (snapshot && typeof snapshot === 'object' && typeof snapshot.timeMs === 'number') {
      clock = snapshot.timeMs;
    } else return;
    if (Number.isFinite(clock)) this.simOffset = clock - now();
  },

  simNow() {
    return this.simOffset === null ? null : now() + this.simOffset;
  },

  _simTime() {
    const s = this.simNow();
    return s === null ? now() : s;
  },

  // ---- session ----

  applySession(state) {
    const before = this.phase;
    this.session = state;
    if (state.phase) this.phase = state.phase;

    const name = state.character;
    if (typeof name === 'string' && name !== '' && name !== this.charName) {
      this.charName = name;
      bus.emit('character', name);
    }

    const after = this.phase;
    if (after === before) return;

    const passing = after === 'entering-world' || after === 'reconnecting' || after === 'connecting';
    let left = false;
    if (after === 'world') {
      this._worldSession = true;
    } else if (this._worldSession && !passing) {
      left = true;
      this._worldSession = false;
      this.gp = null;
    }
    if (after !== 'world') this._clearWorld();
    bus.emit('phase', after, before, left);
  },

  _clearWorld() {
    this.ents.clear();
    this.hpSeen.clear();
    this.attackers.clear();
    this.hitByOthers.clear();
    this.hitByUs.clear();
    this._dirtyEnts = true;
  },

  // ---- events ----

  applyBatch(batch) {
    const events = batch.events || [];
    for (const ev of events) this.applyEvent(ev);
    if (this._dirtyEnts || this._dirtyGp) {
      const changed = { ents: this._dirtyEnts, gp: this._dirtyGp };
      this._dirtyEnts = false;
      this._dirtyGp = false;
      bus.emit('world', changed);
    }
  },

  applyEvent(event) {
    switch (event.kind) {
      case 'spawn':
      case 'state': {
        const entity = event.entity;
        if (!entity || !entity.gid) return;
        const previous = this.ents.get(entity.gid);
        this.ents.set(entity.gid, entity);
        this._dirtyEnts = true;
        if (Display.rewriters.length) event.entity = Display.apply(entity);
        if (event.kind === 'spawn') {
          bus.emit('spawn', entity);
        } else {
          const wasDead = previous ? (previous.appearanceState && previous.appearanceState[0]) === 2 : true;
          const isDeadNow = (entity.appearanceState && entity.appearanceState[0]) === 2;
          if (!wasDead && isDeadNow) bus.emit('death', entity);
        }
        return;
      }
      case 'despawn': {
        const gid = event.gid;
        const gone = this.ents.get(gid);
        const had = this.ents.has(gid);
        this.ents.delete(gid);
        this.hpSeen.delete(gid);
        this.attackers.delete(gid);
        this.hitByOthers.delete(gid);
        this.hitByUs.delete(gid);
        this._dirtyEnts = true;
        if (had && gone) bus.emit('despawn', gone);
        return;
      }
      case 'reset':
        this.epoch = event.epoch == null ? this.epoch + 1 : event.epoch;
        this._clearWorld();
        bus.emit('reset');
        return;
      case 'bootstrap': {
        const name = event.value?.character?.name;
        if (name) {
          this.charName = name;
          bus.emit('character', name);
        }
        return;
      }
      case 'gameplay':
        if (event.state) {
          this.applyGameplay(event.state, !!event.delta);
          if (Display.gameplayRewriters.length) event.state = Display.applyGameplay(event.state);
        }
        return;
      case 'hp-seed':
      case 'hp-refresh':
        if (isNum(event.hp)) this.hpSeen.set(event.gid, event.hp);
        return;
      case 'hp-revive':
        this.hpSeen.delete(event.gid);
        return;
      case 'orb-gauge':
        if (isNum(event.value)) {
          this.berserkGauge = event.value;
          bus.emit('berserk', event.value);
        }
        return;
      case 'cast-finalize':
        if (event.cast) this.onCast(event.cast);
        return;
      case 'level-up':
        if (event.gid && event.gid === this.gp?.localGid) bus.emit('levelup');
        return;
      case 'travel':
        bus.emit('travel', event.travel);
        return;
      default:
        return;
    }
  },

  onCast(cast) {
    const local = this.gp?.localGid;
    const t = this._simTime();
    const targets = [];
    const addTarget = (g) => { if (!targets.includes(g)) targets.push(g); };
    if (cast.target) addTarget(cast.target);
    for (const r of cast.results || []) if (r && r.target) addTarget(r.target);

    const caster = this.ents.get(cast.caster);
    if (cast.caster === local) {
      for (const g of targets) this.hitByUs.set(g, t);
    } else if (caster && caster.kind === 'monster' && local && targets.includes(local)) {
      this.attackers.set(cast.caster, t);
    } else if (caster && (caster.kind === 'player' || caster.kind === 'cos')) {
      const ownPet = caster.kind === 'cos' && caster.ownerGid === local;
      if (!ownPet) {
        for (const g of targets) {
          const e = this.ents.get(g);
          if (e && e.kind === 'monster') this.hitByOthers.set(g, t);
        }
      }
    }
    bus.emit('cast', cast);
  },

  // ---- gameplay state ----

  applyGameplay(state, delta = false) {
    const prev = this.gp;
    if (delta && prev) state = { ...prev, ...state };

    const next = { ...state };
    next.skillCatalog = state.skillCatalog ?? prev?.skillCatalog ?? null;
    next.social = state.social ?? prev?.social;
    next.shop = 'shop' in state ? state.shop : prev?.shop;
    this.gp = next;
    this._dirtyGp = true;

    if (state.skillCatalog && state.skillCatalog !== prev?.skillCatalog) this.rebuildCatalog(state.skillCatalog);

    const announce = (list, key, eventName) => {
      for (const item of list || []) {
        const seq = item && item.sequence;
        if (Number.isFinite(seq) && seq > this._lastSeq[key]) {
          this._lastSeq[key] = seq;
          if (prev) bus.emit(eventName, item);
        }
      }
    };
    announce(next.notices, 'notice', 'notice');
    announce(next.chat && next.chat.lines, 'chat', 'chat');
    announce(next.gmReplies, 'gmReply', 'gm-reply');

    if (prev && next.error && next.error !== prev.error) bus.emit('game-error', next.error);
    bus.emit('gameplay', next, prev);
  },

  rebuildCatalog(list) {
    this.catalog.clear();
    this.groups.clear();
    for (const entry of list || []) {
      if (!entry || !Number.isFinite(entry.id)) continue;
      this.catalog.set(entry.id, entry);
      const key = entry.group ?? entry.groupId ?? entry.id;
      let bucket = this.groups.get(key);
      if (!bucket) { bucket = []; this.groups.set(key, bucket); }
      bucket.push(entry);
    }
    const lvl = (e) => e.level || 0;
    for (const bucket of this.groups.values()) bucket.sort((a, b) => lvl(a) - lvl(b));
    bus.emit('catalog');
  },

  // ---- queries ----

  inWorld() {
    return !!(this.gp && this.gp.localGid && this.phase === 'world' && !this.failure);
  },

  localGid() {
    return this.gp?.localGid || 0;
  },

  local() {
    return this.ents.get(this.localGid());
  },

  pose() {
    const p = this.gp?.pose;
    if (p && isNum(p.x)) return p;
    const e = this.local();
    if (e) return { regionId: e.regionId, x: e.x, y: e.y, z: e.z, angle: e.heading ?? 0 };
    return null;
  },

  vitalsOf(gid) {
    const list = this.gp?.vitals;
    if (!list) return undefined;
    for (const v of list) if (v && v.gid === gid) return v;
    return undefined;
  },

  me() {
    const v = this.vitalsOf(this.localGid()) || {};
    const stats = this.gp?.progression?.stats || {};
    const maxHp = v.maxHp || stats.maxHp || 0;
    const maxMp = v.maxMp || stats.maxMp || 0;
    const hp = isNum(v.hp) ? v.hp : maxHp;
    const mp = isNum(v.mp) ? v.mp : maxMp;
    return {
      hp, mp, maxHp, maxMp,
      hpPct: maxHp ? (hp / maxHp) * 100 : 100,
      mpPct: maxMp ? (mp / maxMp) * 100 : 100,
      abnormal: (v.abnormal ?? 0) >>> 0,
    };
  },

  isDead() {
    const e = this.local();
    if (e && e.appearanceState && e.appearanceState[0] === 2) return true;
    const v = this.vitalsOf(this.localGid());
    return !!(v && v.hp === 0 && v.maxHp > 0);
  },

  isSitting() {
    return this.local()?.movementMode === 4;
  },

  isAlive(e) {
    if (!e) return false;
    if (e.appearanceState && e.appearanceState[0] === 2) return false;
    return this.hpOf(e.gid) !== 0;
  },

  hpOf(gid) {
    const v = this.vitalsOf(gid);
    return v && isNum(v.hp) ? v.hp : this.hpSeen.get(gid);
  },

  hpPctOf(e) {
    const hp = this.hpOf(e.gid);
    const max = this.vitalsOf(e.gid)?.maxHp || effectiveMaxHp(e);
    if (!isNum(hp) || !max) return null;
    return clamp((hp / max) * 100, 0, 100);
  },

  target() {
    const id = this.gp?.target;
    return id ? this.ents.get(id) : null;
  },

  distTo(e) {
    return dist2D(this.pose(), e);
  },

  freeBagSlots() {
    const gp = this.gp;
    if (!gp) return null;
    const total = gp.inventorySlotCount || 0;
    const equip = gp.equipmentSlotCount || 13;
    const used = new Set();
    for (const it of gp.inventory || []) if (it && it.slot >= equip) used.add(it.slot);
    return Math.max(0, total - equip - used.size);
  },

  items() {
    const gp = this.gp;
    if (!gp || !gp.inventory) return [];
    const equip = gp.equipmentSlotCount || 13;
    return gp.inventory.filter((it) => it && it.slot >= equip);
  },

  // ---- skills ----

  skill(id) {
    return this.catalog.get(id);
  },

  learned(id) {
    return !!this.gp?.skills?.includes(id);
  },

  skillName(id) {
    const entry = this.skill(id);
    return entry && entry.name ? entry.name : '#' + id;
  },

  bestOfGroup(group, fallbackId) {
    const bucket = this.groups.get(group);
    if (bucket) {
      for (let i = bucket.length - 1; i >= 0; i--) {
        if (this.learned(bucket[i].id)) return bucket[i].id;
      }
    }
    if (fallbackId && this.learned(fallbackId)) return fallbackId;
    return 0;
  },

  _cooldownOver(list, matches) {
    if (!list || !list.length) return 0;
    const sn = this.simNow();
    if (sn === null) return 0;
    let left = 0;
    for (const c of list) {
      if (matches(c)) left = Math.max(left, c.startedAtMs + c.durationMs - sn);
    }
    return left;
  },

  cooldownLeft(id) {
    const list = this.gp?.skillCooldowns;
    if (!list || !list.length || this.simNow() === null) return 0;
    const group = this.skill(id)?.cooldownGroup ?? 0;
    return this._cooldownOver(list, (c) => c.skill === id || (group && c.group === group));
  },

  itemCooldownLeft(category) {
    return this._cooldownOver(this.gp?.itemCooldowns, (c) => c.category === category);
  },

  isCasting() {
    const casts = this.gp?.casts;
    if (!casts) return false;
    const me = this.localGid();
    const sn = this.simNow();
    for (const c of casts) {
      if (!c || c.caster !== me) continue;
      if (c.cancelledAtMs !== undefined || c.resultOnly) continue;
      if (sn !== null && isNum(c.receivedAtMs) && sn - c.receivedAtMs > 6000) continue;
      if (c.results && c.results.length) continue;
      return true;
    }
    return false;
  },

  buffRemaining(skillId) {
    const group = this.skill(skillId)?.group;
    const matches = (id) => id === skillId || (group !== undefined && this.skill(id)?.group === group);
    const me = this.localGid();
    const sn = this.simNow();
    let best = -1;
    for (const slot of this.gp?.buffSlots || []) {
      const eff = slot && slot.effect;
      if (!eff || slot.state === 'departing' || eff.gid !== me || !matches(eff.skill)) continue;
      let left = Infinity;
      if (isNum(eff.remainingMs) && isNum(eff.receivedAtMs) && sn !== null) {
        left = eff.remainingMs - (sn - eff.receivedAtMs);
      }
      best = Math.max(best, left);
    }
    if (best < 0) {
      for (const a of this.gp?.attachedEffects || []) {
        if (a && a.gid === me && matches(a.skill)) return Infinity;
      }
    }
    return best;
  },
};
