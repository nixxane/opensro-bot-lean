// core-potion: clean-room implementation (see cleanroom/spec/fight.md)
// Drinking HP / MP / vigor potions and status cures from the bag.

const Potion = {
  lastUse: 0,
  lock: {},
  warned: {},

  // kind name -> potion category number
  categoryOf(kind) {
    switch (kind) {
      case 'hp': return 1;
      case 'mp': return 2;
      case 'vigor': return 3;
      case 'cure': return 4;
      default: return 0;
    }
  },

  score(item, kind, me) {
    const fields = (item && item.tooltip && item.tooltip.fields) || {};
    const num = (key) => {
      const v = Number(fields[key]);
      return Number.isFinite(v) ? v : 0;
    };
    const heal = num('itemParam1_29c') + (me.maxHp * num('itemParam2_2a0')) / 100;
    const mana = num('itemParam3_2a4') + (me.maxMp * num('itemParam4_2a8')) / 100;
    if (kind === 'hp') return heal;
    if (kind === 'mp') return mana;
    return heal + mana;
  },

  candidates(kind) {
    const cat = this.categoryOf(kind);
    if (!cat) return [];
    const result = [];
    for (const it of World.items()) {
      const qty = it.quantity === undefined || it.quantity === null ? 1 : it.quantity;
      if (!(qty > 0)) continue;
      const matches = cat === 4 ? ItemType.isCure(it.typeFlags) : ItemType.potionCategory(it.typeFlags) === cat;
      if (matches) result.push(it);
    }
    return result;
  },

  pick(kind) {
    const list = this.candidates(kind);
    if (!list.length) return null;
    const prefer = Settings.profile.potion && Settings.profile.potion.prefer;
    const wanted = prefer ? prefer[kind] : 0;
    if (wanted) {
      const chosen = list.find((it) => it.refObjId === wanted);
      if (chosen) return chosen;
    }
    const me = World.me();
    let best = null;
    let bestScore = -Infinity;
    for (const it of list) {
      const s = this.score(it, kind, me);
      if (best === null || s > bestScore) {
        best = it;
        bestScore = s;
      }
    }
    return best;
  },

  count(kind) {
    let total = 0;
    for (const it of this.candidates(kind)) {
      total += it.quantity === undefined || it.quantity === null ? 1 : it.quantity;
    }
    return total;
  },

  use(kind) {
    const cat = this.categoryOf(kind);
    const t = now();
    const lockedUntil = this.lock[cat];
    if (lockedUntil !== undefined && t < lockedUntil) return false;
    if (cat >= 1 && cat <= 3 && World.itemCooldownLeft(cat) > 0) return false;
    const item = this.pick(kind);
    if (!item) {
      const lastWarn = this.warned[kind];
      if (lastWarn === undefined || t - lastWarn > 60000) {
        this.warned[kind] = t;
        bus.emit('potion-empty', kind);
      }
      return false;
    }
    if (!Cmd.itemUse(item.slot)) return false;
    this.lastUse = t;
    this.lock[cat] = t + 900;
    Stats.potion(item);
    return true;
  },

  tick() {
    const P = Settings.profile.potion;
    if (!P || !P.enabled) return;
    if (!World.inWorld() || World.isDead()) return;
    if (now() - this.lastUse < P.delayMs) return;
    if (World.gp.inventoryPending) return;
    const me = World.me();
    if (!me.maxHp) return;
    const zombie = (me.abnormal & (1 << 5)) !== 0;

    if (P.hp && P.hp.on && !zombie && me.hpPct <= P.hp.pct) {
      if (this.use('hp')) return;
    }
    if (P.mp && P.mp.on && me.mpPct <= P.mp.pct) {
      if (this.use('mp')) return;
    }
    if (P.vigor && P.vigor.on && ((!zombie && me.hpPct <= P.vigor.hpPct) || me.mpPct <= P.vigor.mpPct)) {
      if (this.use('vigor')) return;
    }
    if (P.cure && P.cure.on && (me.abnormal & CURABLE_MASK) && !(me.abnormal & (1 << 14))) {
      this.use('cure');
    }
  },
};
