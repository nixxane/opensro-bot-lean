// core-commands: clean-room implementation (see cleanroom/spec/commands.md)

// Minimum milliseconds between two successful sends of the same command kind.
// Other modules may add their own kinds later; the table is consulted on every check.
const MIN_GAP = {
  select: 220,
  attack: 700,
  'cos-attack': 700,
  skill: 120,
  pickup: 350,
  move: 550,
  'item-use': 220,
  'action-command': 700,
  berserk: 1500,
  'release-target': 600,
  rebirth: 3000,
};

const Cmd = {
  last: {},
  sent: 0,
  history: [],

  // ---- general checks ----

  ready() {
    return !!Hook.post && World.inWorld();
  },

  spaced(kind) {
    const prev = this.last[kind];
    if (prev === undefined) return true;
    const gap = kind in MIN_GAP ? MIN_GAP[kind] : 200; // kinds missing from the table
    return now() - prev >= gap;
  },

  entity(gid) {
    if (!gid) return undefined;
    return World.ents.get(gid);
  },

  // ---- the single exit point ----

  raw(command, label) {
    if (!this.ready()) return false;
    const wrapped = { kind: 'gameplay', command };
    for (const guard of Hook.guards) {
      let veto = false;
      try { veto = guard(wrapped); } catch (_) { veto = false; }
      if (veto) return false;
    }
    try {
      Hook.post({ kind: 'session', command: { kind: 'gameplay', command } });
    } catch (err) {
      Log.error('Command could not be sent: ' + err);
      return false;
    }
    this.last[command.kind] = now();
    this.sent++;
    const text = label ? label : command.kind;
    this.history.push({ at: Date.now(), text });
    while (this.history.length > 200) this.history.shift();
    Log.command(command, text);
    bus.emit('command', command);
    return true;
  },

  // ---- targeting and fighting ----

  select(gid) {
    const gp = World.gp;
    if (!gp) return false;
    const e = this.entity(gid);
    if (!e || e.kind === 'ground-item' || e.gid === World.localGid()) return false;
    if (gp.target === gid) return true;
    if (gp.targetPending || !this.spaced('select')) return false;
    return this.raw({ kind: 'select', gid }, 'Select: ' + (e.name || gid));
  },

  attack(gid) {
    const e = this.entity(gid);
    if (!e || e.kind !== 'monster' || !World.isAlive(e)) return false;
    if (World.isDead()) return false;
    const me = World.local();
    const kind = me && me.mountedOn ? 'cos-attack' : 'attack';
    if (!this.spaced(kind)) return false;
    return this.raw({ kind, gid }, 'Attack: ' + (e.name || gid));
  },

  release() {
    const gp = World.gp;
    if (!gp || !gp.target || gp.targetPending) return false;
    if (!this.spaced('release-target')) return false;
    return this.raw({ kind: 'release-target' }, 'Release target');
  },

  // ---- skills ----

  canCast(id) {
    if (!id || !World.learned(id) || World.isDead()) return false;
    const entry = World.skill(id);
    if (entry && entry.groundTarget) return false;
    return World.cooldownLeft(id) <= 0;
  },

  skill(id, gid) {
    if (!this.canCast(id) || !this.spaced('skill')) return false;
    const entry = World.skill(id);
    const command = { kind: 'skill', skillId: id };
    if (!entry || entry.targetRequired) {
      const targetGid = gid || (World.gp && World.gp.target);
      if (!targetGid) return false;
      const e = this.entity(targetGid);
      if (!e) return false;
      const forDead = entry && (entry.targets & 128); // skills aimed at dead targets
      if (!forDead && !World.isAlive(e)) return false;
      command.gid = targetGid;
    }
    return this.raw(command, 'Skill: ' + World.skillName(id));
  },

  // ---- moving, picking up, items ----

  move(dest) {
    if (!dest || World.isDead() || !this.spaced('move')) return false;
    const gp = World.gp;
    const queued = gp && gp.pendingMoves;
    const queuedCount = Array.isArray(queued) ? queued.length : queued;
    if (queuedCount > 24) return false;

    const regionId = dest.regionId | 0;
    if (regionId < 1 || regionId > 65535) return false;
    const x = Math.trunc(dest.x);
    const z = Math.trunc(dest.z);
    if (!(regionId & DUNGEON)) {
      if (x < 0 || x >= SECTOR || z < 0 || z >= SECTOR) return false;
    }
    const pose = World.pose();
    const y = Math.trunc(dest.y ?? (pose && pose.y) ?? 0);
    const tooFar = (v) => v > 32767 || v < -32767;
    if (tooFar(x) || tooFar(y) || tooFar(z)) return false;
    const angle = clamp((dest.angle ?? (pose && pose.angle) ?? 0) | 0, 0, 65535);
    return this.raw({ kind: 'move', destination: { regionId, x, y, z, angle } }, 'Move');
  },

  pickup(gid) {
    const e = this.entity(gid);
    if (!e || e.kind !== 'ground-item' || World.isDead()) return false;
    if (!this.spaced('pickup')) return false;
    return this.raw({ kind: 'pickup', gid }, 'Pick up: ' + (e.name || gid));
  },

  itemUse(slot) {
    const gp = World.gp;
    const list = (gp && gp.inventory) || [];
    const item = list.find((it) => it && it.slot === slot);
    if (!item || gp.inventoryPending || World.isDead()) return false;
    if (!this.spaced('item-use')) return false;
    if (ItemType.useTarget(item.typeFlags)) return false;
    return this.raw({ kind: 'item-use', slot }, 'Use: ' + (item.name || item.refObjId));
  },

  // ---- other actions ----

  action(id) {
    if (!this.spaced('action-command') || World.isDead()) return false;
    return this.raw({ kind: 'action-command', id }, 'Action ' + id);
  },

  berserk() {
    if (!(World.berserkGauge >= 5) || World.isDead() || !this.spaced('berserk')) return false;
    return this.raw({ kind: 'berserk' }, 'Berserk');
  },

  rebirth(choice) {
    const me = World.local();
    if (!me || !me.appearanceState || me.appearanceState[0] !== 2) return false;
    if (!this.spaced('rebirth')) return false;
    return this.raw({ kind: 'rebirth', choice }, choice === 1 ? 'Revive (return point)' : 'Revive');
  },
};

// ---- noticing manual play ----

const Manual = {
  lastAt: 0,
  kind: '',
};

Hook.observers.push((msg) => {
  const manualKinds = ['ground-move', 'move', 'select', 'attack', 'skill', 'pickup', 'cos-attack'];
  if (!msg || msg.kind !== 'gameplay' || !msg.command) return;
  const inner = msg.command.kind;
  if (!manualKinds.includes(inner)) return;
  Manual.lastAt = now();
  Manual.kind = inner;
});
