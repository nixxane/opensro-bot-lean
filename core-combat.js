// core-combat: clean-room implementation (see cleanroom/spec/fight.md)
// Skill rotation, self buffs, imbue, berserk and normal attacks.

const Combat = {
  lastCastAt: 0,
  lastAttackAt: 0,
  buffCastAt: new Map(),
  buffSeen: new Set(),
  stuck: new Map(),
  lastCastId: 0,
  lastCastGid: undefined,
  lastCastState: undefined,
  fallback: null,
  fallbackLogAt: undefined,

  // ---- skills the server refuses ----

  failureKey(id, gid) {
    return gid ? id + ':' + gid : id;
  },

  fail(id, gid) {
    const targetGid = gid !== undefined ? gid : (id === this.lastCastId ? this.lastCastGid : 0);
    const key = this.failureKey(id, targetGid);
    let entry = this.stuck.get(key);
    if (!entry) {
      entry = { n: 0, until: 0 };
      this.stuck.set(key, entry);
    }
    entry.n = Math.min(entry.n + 1, 4);
    const seconds = 5 * Math.pow(2, entry.n - 1);
    entry.until = now() + seconds * 1000;
    Log.warn('Skill refused, skipping for ' + seconds + ' s: ' + World.skillName(id));
  },

  blocked(id) {
    const t = now();
    const paused = (key) => {
      const entry = this.stuck.get(key);
      return !!entry && entry.until > t;
    };
    if (paused(id)) return true;
    const target = World.gp && World.gp.target;
    return paused(this.failureKey(id, target));
  },

  init() {
    bus.on('notice', (notice) => {
      const key = String(notice && notice.key);
      if (!/SKILL_?USE_FAIL/.test(key)) return;
      if (!this.lastCastId) return;
      if (now() - this.lastCastAt < 2000) this.fail(this.lastCastId);
    });
    bus.on('cast', (cast) => {
      if (!cast || cast.caster !== World.localGid()) return;
      this.stuck.delete(cast.skill);
      const gids = [cast.target];
      for (const r of cast.results || []) gids.push(r && r.target);
      for (const g of gids) {
        if (g) this.stuck.delete(this.failureKey(cast.skill, g));
      }
    });
  },

  // ---- helpers ----

  resolve(entry) {
    if (!entry) return 0;
    return World.bestOfGroup(entry.group, entry.id);
  },

  meta(id) {
    return World.skill(id) || null;
  },

  mpOk(id, me) {
    const m = this.meta(id);
    if (!m) return true;
    const cost = (m.mp || 0) + Math.trunc(((m.mpPercent || 0) * me.maxMp) / 100);
    return cost <= me.mp;
  },

  busy() {
    const macro = Settings.profile.macro || {};
    const gap = macro.castGapMs ?? 250;
    return World.isCasting() || now() - this.lastCastAt < gap || (World.gp && World.gp.targetPending);
  },

  rejectionReady(id, gid) {
    if (!gid) return true;
    const e = World.ents.get(gid);
    if (!e) return false;
    const m = this.meta(id);
    const range = m ? m.range : 0;
    if (!(range > 0)) return false;
    if (!(dist2D(World.pose(), e) <= range)) return false;
    const gp = World.gp;
    if (!gp || gp.target !== gid) return false;
    return !gp.targetPending && !gp.inventoryPending && !gp.pendingMoves;
  },

  // ---- sending a skill ----

  cast(id, gid, label) {
    const t = now();
    const since = t - this.lastCastAt;
    // Without the game's simulation clock a skill's cooldown cannot be read, so a missing cooldown is no
    // evidence of a silent rejection; real refusals still arrive as notices.
    if (id === this.lastCastId && gid === this.lastCastGid && since > 700 && since < 1500
      && World.simNow() !== null
      && World.gp !== this.lastCastState && World.cooldownLeft(id) <= 0 && !World.isCasting()
      && this.rejectionReady(id, gid)) {
      const key = this.failureKey(id, gid);
      let entry = this.stuck.get(key);
      if (!entry) {
        entry = { n: 0, until: 0, miss: 0 };
        this.stuck.set(key, entry);
      }
      entry.miss = (entry.miss || 0) + 1;
      if (entry.miss >= 2) {
        entry.miss = 0;
        this.fail(id);
        return false;
      }
    }
    if (!Cmd.skill(id, gid)) return false;
    while (this.stuck.size > 256) {
      const oldest = this.stuck.keys().next().value;
      this.stuck.delete(oldest);
    }
    this.lastCastId = id;
    this.lastCastAt = now();
    this.lastCastState = World.gp;
    this.lastCastGid = gid;
    Stats.count('casts');
    return true;
  },

  // ---- buffs ----

  buffs(hunting) {
    const M = Settings.profile.macro;
    if (!M.buffs || !M.buffs.length) return false;
    if (this.busy()) return false;
    if (World.isDead()) return false;
    const me = World.me();
    for (const b of M.buffs) {
      if (!b.enabled) continue;
      if (b.mode === 'hunt' && !hunting) continue;
      const id = this.resolve(b);
      if (!id || this.blocked(id) || !Cmd.canCast(id) || !this.mpOk(id, me)) continue;
      const m = this.meta(id);
      const needsTarget = !!(m && m.targetRequired);
      if (needsTarget && !(m.targets & 1)) continue;
      const rem = World.buffRemaining(id);
      if (rem >= 0) this.buffSeen.add(b.group);
      if (rem >= 0 && rem > (b.refreshS ?? 3) * 1000) continue;
      let gap = 1500;
      if (rem < 0 && !this.buffSeen.has(b.group)) {
        gap = clamp(((m && m.durationMs) || 20000) * 0.85, 4000, 600000);
      }
      const last = this.buffCastAt.get(b.group) || 0;
      if (now() - last < gap) continue;
      if (this.cast(id, needsTarget ? World.localGid() : 0)) {
        this.buffCastAt.set(b.group, now());
        return true;
      }
    }
    return false;
  },

  imbue() {
    const M = Settings.profile.macro;
    if (!M.imbue) return false;
    const id = this.resolve(M.imbue);
    if (!id || this.blocked(id) || !Cmd.canCast(id) || !this.mpOk(id, World.me())) return false;
    const rem = World.buffRemaining(id);
    if (rem > 400) return false;
    if (rem < 0 && now() - (this.buffCastAt.get('imbue') || 0) < 1200) return false;
    if (this.cast(id, 0)) {
      this.buffCastAt.set('imbue', now());
      return true;
    }
    return false;
  },

  berserk(cls) {
    const mode = Settings.profile.macro.berserk;
    if (mode === 'off' || World.berserkGauge < 5) return false;
    const self = World.local();
    if (self && self.appearanceState && self.appearanceState[2] === 1) return false;
    if (mode === 'strong' && !['giant', 'party', 'unique', 'titan', 'elite', 'champion'].includes(cls)) return false;
    return Cmd.berserk();
  },

  rotation(cls) {
    const M = Settings.profile.macro;
    const all = M.rotations || {};
    const list = all[rotationKey(cls)] || [];
    if (!list.length && M.fallbackToNormal) return all.normal || [];
    return list;
  },

  // ---- why a normal attack was used ----

  noteFallback(skipped, size) {
    const t = now();
    this.fallback = { at: t, skipped: { ...skipped }, size };
    if (t - (this.fallbackLogAt || 0) > 30000) {
      this.fallbackLogAt = t;
      Log.warn('Normal attack used instead of skills: ' + this.fallbackNote(true));
    }
  },

  fallbackNote(any = false) {
    const f = this.fallback;
    if (!f) return '';
    if (!any && now() - f.at > 8000) return '';
    if (f.size === 0) return 'no skills in the rotation for this monster class';
    const words = {
      unlearned: 'not learned',
      blocked: 'paused after a server rejection',
      cooldown: 'cooling down',
      mp: 'not enough MP',
      refused: 'not sent',
    };
    const parts = [];
    for (const [reason, n] of Object.entries(f.skipped || {})) {
      if (reason === 'lowMp') parts.push('MP below the minimum');
      else parts.push(n + ' ' + (words[reason] || reason));
    }
    return parts.length ? parts.join(', ') : 'no usable rotation skill';
  },

  // ---- one fighting step ----

  fight(target) {
    if (!target || this.busy()) return;
    if (!World.gp || World.gp.target !== target.gid) return;
    const M = Settings.profile.macro;
    const me = World.me();
    const cls = monsterClass(target);
    if (this.berserk(cls)) return;

    const add = (skipped, reason) => { skipped[reason] = (skipped[reason] || 0) + 1; };
    let skipped = {};
    let list;
    if (M.minMpPct && me.mpPct < M.minMpPct) {
      skipped = { lowMp: 1 };
      list = [];
    } else {
      list = this.rotation(cls);
    }
    for (const entry of list) {
      const id = this.resolve(entry);
      if (!id) { add(skipped, 'unlearned'); continue; }
      if (this.blocked(id)) { add(skipped, 'blocked'); continue; }
      if (!Cmd.canCast(id)) { add(skipped, 'cooldown'); continue; }
      if (!this.mpOk(id, me)) { add(skipped, 'mp'); continue; }
      if (M.imbueBeforeAttack && this.imbue()) return;
      if (this.cast(id, target.gid)) return;
      add(skipped, 'refused');
    }

    if (!M.normalAttack) return;
    // World.onCast records hits on the game clock, or on the wall clock while the game clock is unknown.
    // Compare on the same clock, or an old hit looks like it is in the future and attacks never repeat.
    const sim = World.simNow() ?? now();
    const hitAt = World.hitByUs.get(target.gid);
    const sinceHit = hitAt === undefined ? Infinity : sim - hitAt;
    if (sinceHit > 2200 && now() - this.lastAttackAt > 1600) {
      if (M.imbueBeforeAttack && this.imbue()) return;
      if (Cmd.attack(target.gid)) {
        this.lastAttackAt = now();
        this.noteFallback(skipped, this.rotation(cls).length);
      }
    }
  },
};
