// core-hunt: clean-room implementation (see cleanroom/spec/fight.md)
// Starting and stopping the hunt, choosing a monster and engaging it.

const Hunt = {
  running: false,
  paused: false,
  state: 'idle',
  targetGid: 0,
  targetSince: 0,
  targetHpMark: null,
  selTries: 0,
  lootGid: 0,
  lootSince: 0,
  lootBan: new Map(),
  ban: new Map(),
  sitToggleAt: 0,
  lastMoveAt: 0,
  deathAt: 0,
  revived: false,
  pauseUntil: 0,
  pauseReason: '',
  playerSeen: new Map(),

  cfg() {
    return Settings.profile.hunt;
  },

  // ---- starting and stopping ----

  start() {
    WalkBack.cancel();
    if (!World.inWorld()) return UI.toast('Enter the game world first.', 'warn');
    if (!this.cfg().center) this.setCenter();
    this.running = true;
    this.paused = false;
    Loot.reset();
    this.state = 'start';
    this.targetGid = 0;
    this.selTries = 0;
    this.lootGid = 0;
    this.revived = false;
    this.ban.clear();
    this.lootBan.clear();
    Stats.huntStart();
    UI.toast('Hunting started', 'info', 2500);
    Sound.play('good');
    Log.info('Hunting started.');
    bus.emit('hunt', true);
  },

  stop(reason) {
    if (!this.running) return;
    if (World.inWorld() && !World.isDead()) Cmd.move(World.pose());
    Restock.trip = null;
    Loot.suspend();
    this.running = false;
    this.state = 'idle';
    Stats.huntStop();
    if (reason) {
      UI.toast('Hunting stopped: ' + reason, 'warn', 3500);
      Log.info('Hunting stopped: ' + reason);
    } else {
      UI.toast('Hunting stopped', 'info', 3500);
      Log.info('Hunting stopped.');
    }
    bus.emit('hunt', false);
  },

  toggle() {
    if (WalkBack.active) return WalkBack.cancel();
    if (this.running) this.stop();
    else this.start();
  },

  setCenter() {
    const p = World.pose();
    if (!p) return false;
    Settings.profile.hunt.center = { regionId: p.regionId, x: p.x, y: p.y, z: p.z };
    Settings.saveProfile();
    bus.emit('center');
    return true;
  },

  knownSkillIds() {
    const list = World.gp && World.gp.skills;
    return list ? list.slice() : [];
  },

  // ---- small checks ----

  banned(map, gid) {
    const until = map.get(gid);
    if (!until) return false;
    if (until < now()) {
      map.delete(gid);
      return false;
    }
    return true;
  },

  inArea(e) {
    const H = this.cfg();
    if (!H.center) return true;
    return dist2D(H.center, e) <= H.radius;
  },

  underAttack(ms = 5000) {
    const sim = World.simNow();
    if (sim === null) return false;
    for (const [gid, at] of World.attackers) {
      if (sim - at > ms) continue;
      const e = World.ents.get(gid);
      if (e && World.isAlive(e)) return true;
    }
    return false;
  },

  classAllowed(e) {
    const classes = this.cfg().classes || {};
    return !!classes[monsterClass(e)];
  },

  ksAvoids(e, sim = World.simNow() ?? 0) {
    const H = this.cfg();
    if (!H.avoidKs) return false;
    if (H.avoidKsScope === 'minor') {
      const cls = monsterClass(e);
      if (cls !== 'normal' && cls !== 'champion') {
        const below = H.avoidKsBelow;
        const big = cls === 'giant' || cls === 'party';
        if (!big || !(typeof below === 'number' && below > 0)) return false;
        const pct = World.hpPctOf(e);
        if (pct === null || pct === undefined || pct > below) return false;
      }
    }
    const otherAt = World.hitByOthers.get(e.gid);
    if (otherAt === undefined || !(sim - otherAt < 8000)) return false;
    const ourAt = World.hitByUs.get(e.gid);
    return ourAt === undefined || sim - ourAt > 8000;
  },

  // ---- picking a monster ----

  chooseTarget() {
    const pose = World.pose();
    if (!pose) return null;
    const H = this.cfg();
    const sim = World.simNow() ?? 0;
    const include = splitList(H.include);
    const exclude = splitList(H.exclude);
    let best = null;
    let bestScore = Infinity;
    for (const e of World.ents.values()) {
      if (!isAttackableMob(e)) continue;
      if (this.banned(this.ban, e.gid)) continue;
      const hitAt = World.attackers.get(e.gid);
      const attacking = hitAt !== undefined && sim - hitAt < 6000;
      const d = dist2D(pose, e);
      if (attacking) {
        if (d > H.chase * 1.5) continue;
      } else {
        if (!this.classAllowed(e)) continue;
        const level = e.level || 0;
        if (H.levelMin && level < H.levelMin) continue;
        if (H.levelMax && level > H.levelMax) continue;
        const name = (e.name || '').toLowerCase();
        if (include.length && !include.some((w) => name.includes(w))) continue;
        if (exclude.some((w) => name.includes(w))) continue;
        if (!this.inArea(e)) continue;
        if (d > H.chase) continue;
        if (this.ksAvoids(e, sim)) continue;
      }
      let score;
      if (H.priority === 'lowhp') {
        const pct = World.hpPctOf(e);
        score = (pct === null || pct === undefined ? 100 : pct) * 20 + d / 10 - (attacking ? 50000 : 0);
      } else {
        score = d - (H.priority === 'attackers' && attacking ? 100000 : 0);
      }
      if (score < bestScore) {
        best = e;
        bestScore = score;
      }
    }
    return best;
  },

  playerCheck() {
    const alert = this.cfg().playerAlert;
    if (!alert || !alert.enabled) return false;
    const social = World.gp && World.gp.social;
    const party = ((social && social.members) || []).map((m) => m.name);
    const pose = World.pose();
    const t = now();
    let found = false;
    for (const e of World.ents.values()) {
      if (e.kind !== 'player') continue;
      if (party.includes(e.name)) continue;
      if (dist2D(pose, e) > alert.radius) continue;
      found = true;
      const last = this.playerSeen.get(e.gid) || 0;
      if (t - last > 60000) {
        this.playerSeen.set(e.gid, t);
        bus.emit('alert', 'player', e);
      }
    }
    return found && !!alert.pause;
  },

  currentTarget() {
    const gid = this.targetGid;
    if (!gid) return null;
    const e = World.ents.get(gid);
    if (!e || !isAttackableMob(e)) {
      this.targetGid = 0;
      return null;
    }
    const hp = World.hpOf(gid);
    if (hp !== this.targetHpMark) {
      this.targetHpMark = hp;
      this.targetSince = now();
    } else if (now() - this.targetSince > this.cfg().targetTimeoutS * 1000) {
      this.ban.set(gid, now() + 60000);
      Log.warn('Target dropped (no damage dealt): ' + (e.name || gid));
      this.targetGid = 0;
      return null;
    }
    return e;
  },

  engage(target) {
    const gid = target.gid;
    if (gid !== this.targetGid) {
      this.targetGid = gid;
      this.targetSince = now();
      this.targetHpMark = World.hpOf(gid);
      this.selTries = 0;
    }
    const gp = World.gp;
    if (!gp || gp.target !== gid) {
      this.state = 'select';
      if (gp && gp.targetPending) return;
      if (this.selTries >= 3) {
        this.ban.set(gid, now() + 60000);
        Log.warn('Target could not be selected, dropped: ' + (target.name || gid));
        this.targetGid = 0;
        this.selTries = 0;
        return;
      }
      if (Cmd.select(gid)) this.selTries++;
      return;
    }
    this.selTries = 0;
    this.state = 'fight';
    Combat.fight(target);
  },

  stateText() {
    const words = {
      restock: 'Restocking / returning to hunt',
      idle: 'Idle',
      start: 'Starting',
      waiting: 'Waiting for game',
      dead: 'Dead',
      manual: 'Manual control',
      player: 'Player nearby (paused)',
      resting: 'Resting',
      standing: 'Standing up',
      buff: 'Buffing',
      loot: 'Looting',
      search: 'Searching',
      return: 'Returning',
      select: 'Selecting',
      fight: 'Fighting',
    };
    return Object.prototype.hasOwnProperty.call(words, this.state) ? words[this.state] : this.state;
  },
};
