// core-restock: clean-room implementation (see cleanroom/spec/restock.md)
// Walks a recorded route back to a potion merchant, buys what is low, and walks out to the hunt again.

const Restock = {
  recording: false,
  draft: null,
  trip: null,
  message: '',
  unbuyable: new Set(),

  KINDS: ['hp', 'mp', 'vigor', 'cure', 'hgp', 'kit'],
  CURE_ID: 58,
  REVERSE_ID: 3795,

  cfg() {
    return Settings.profile.potion.restock;
  },

  // ---- small parts ----

  pose() {
    const p = World.pose();
    if (!p) return p;
    return { regionId: p.regionId, x: p.x, y: p.y, z: p.z };
  },

  count(ref) {
    let total = 0;
    for (const it of World.items()) {
      if (it.refObjId === ref) total += it.quantity === undefined || it.quantity === null ? 1 : it.quantity;
    }
    return total;
  },

  offerKind(offer) {
    if (!offer) return '';
    if (offer.currency !== undefined && offer.currency !== null && offer.currency !== 1) return '';
    const ref = offer.refObjId;
    if (Array.isArray(offer.contents) && offer.contents.length > 0) {
      if (offer.contents.length !== 1) return '';
      const only = offer.contents[0];
      if (!only || only.refObjId !== ref || only.quantity !== 1) return '';
    }
    const pool = offer.items || offer.previews || [];
    const item = pool.find((it) => it && it.refObjId === ref);
    const category = item ? ItemType.potionCategory(item.typeFlags) : 0;
    const byCategory = { 1: 'hp', 2: 'mp', 3: 'vigor', 9: 'hgp', 4: 'kit' };
    if (byCategory[category]) return byCategory[category];
    if (ref === this.CURE_ID && item && ItemType.isCure(item.typeFlags)) return 'cure';
    if (ref === this.REVERSE_ID) return 'reverse';
    return '';
  },

  activeShop() {
    const gp = World.gp;
    const shop = gp && gp.shop;
    if (!shop || gp.targetPending || gp.target !== shop.npc) return null;
    return shop;
  },

  tell(text) {
    this.message = text;
    UI.toast(text, 'info', 5000);
  },

  // ---- recording a route ----

  beginRecording() {
    if (Alchemy.active()) return UI.toast('Stop alchemy before recording a route.', 'warn');
    if (Hunt.running || this.trip) return this.tell('Stop hunting first.');
    const shop = World.inWorld() ? this.activeShop() : null;
    const npc = shop ? World.ents.get(shop.npc) : null;
    const here = this.pose();
    const offers = [];
    if (shop) {
      for (const o of shop.offers || []) {
        const kind = this.offerKind(o);
        if (kind) offers.push({ refObjId: o.refObjId, name: o.name, kind });
      }
    }
    if (!npc || npc.kind !== 'npc' || !here || !offers.length) return this.tell('Open a potion merchant shop first.');
    this.draft = {
      vendor: { refObjId: npc.refObjId, name: npc.name, ...here },
      route: [here],
      offers,
    };
    this.recording = true;
    return this.tell('Close the shop, walk to your hunting spot, then click Finish route. Do not teleport.');
  },

  sample(force = false) {
    if (!this.recording) return;
    if (!World.inWorld() || World.isDead()) return this.cancelRecording();
    const here = this.pose();
    if (!here) return;
    const route = this.draft.route;
    const d = dist2D(route[route.length - 1], here);
    if (!Number.isFinite(d) || d > 300 || route.length >= 10000) {
      this.cancelRecording();
      return this.tell('Route interrupted; record again by walking without teleporting.');
    }
    if (d >= 40 || (force && d > 0)) route.push(here);
  },

  cancelRecording() {
    this.recording = false;
    this.draft = null;
  },

  finishRecording() {
    this.sample(true);
    if (!this.recording) return;
    const { vendor, route, offers } = this.draft;
    if (route.length < 2 || dist2D(route[0], route[route.length - 1]) < 100) return this.tell('Walk to your hunting spot first.');
    const c = this.cfg();
    c.vendor = vendor;
    c.route = route;
    c.offers = offers;
    for (const kind of ['hp', 'mp']) {
      const chosen = c[kind].refObjId;
      if (!offers.some((o) => o.kind === kind && o.refObjId === chosen)) {
        const first = offers.find((o) => o.kind === kind);
        c[kind].refObjId = first ? first.refObjId : 0;
      }
    }
    Hunt.setCenter();
    this.cancelRecording();
    this.unbuyable.clear();
    Settings.saveProfile();
    return this.tell('Route and hunt centre saved. Choose potions and quantities, then enable auto buying.');
  },

  // ---- what to buy ----

  supplies() {
    const c = this.cfg();
    const list = [];
    for (const kind of this.KINDS) {
      const s = c[kind];
      if (!s || !s.on) continue;
      const entry = { kind, ...s };
      if (kind === 'cure') entry.refObjId = this.CURE_ID;
      if (this.unbuyable.has(entry.refObjId)) continue;
      if ((kind === 'hgp' || kind === 'kit') && !(entry.refObjId > 0)) continue;
      list.push(entry);
    }
    return list;
  },

  validate() {
    const c = this.cfg();
    if (!c.vendor || !Array.isArray(c.route) || c.route.length < 2) return 'Record a merchant-to-hunt route first.';
    const list = this.supplies();
    const bad = (s) => !s.refObjId || !Number.isInteger(s.low) || !Number.isInteger(s.target)
      || s.low < 0 || s.target <= s.low || s.target > 10000;
    if (!list.length || list.some(bad)) {
      return 'Choose potions and set refill quantities above the low-stock thresholds (maximum 10000).';
    }
    return '';
  },

  fail(reason) {
    this.trip = null;
    this.message = reason;
    Log.warn('Auto buy: ' + reason);
    Hunt.stop('Potion restock: ' + reason);
  },

  // ---- a trip ----

  begin() {
    const problem = this.validate();
    if (problem) return this.fail(problem);
    const c = this.cfg();
    const here = this.pose();
    let nearest = -1;
    let nearestD = Infinity;
    c.route.forEach((pt, i) => {
      const d = dist2D(pt, here);
      if (d < nearestD) { nearestD = d; nearest = i; }
    });
    if (nearest < 0 || nearestD > 500) return this.fail('Too far from the recorded route. Record a route for this hunting area.');
    const route = c.route.slice(0, nearest + 1).map((pt) => ({ ...pt }));
    route.push(here);
    const t = now();
    this.trip = {
      phase: 'vendor',
      route,
      index: route.length - 2,
      at: t,
      movedAt: 0,
      best: Infinity,
      progressAt: t,
      manualAt: Manual.lastAt,
      vendor: { ...c.vendor },
      supplies: this.supplies(),
      pending: null,
    };
    Hunt.targetGid = 0;
    Hunt.lootGid = 0;
    this.message = 'Walking to potion merchant';
    Log.info(this.message);
  },

  walk() {
    const trip = this.trip;
    const dest = trip.route[trip.index];
    if (!dest) return true;
    const here = this.pose();
    const d = dist2D(here, dest);
    if (!Number.isFinite(d)) return this.fail('Route is in another region or dungeon.');
    if (d <= 12) {
      trip.index += trip.phase === 'vendor' ? -1 : 1;
      trip.best = Infinity;
      trip.progressAt = now();
      return !trip.route[trip.index];
    }

    if (!trip.lastPose || dist2D(trip.lastPose, here) > 3) {
      trip.lastPose = { ...here };
      trip.progressAt = now();
    }
    if (now() - trip.progressAt > 20000) return this.fail('Movement blocked for 20 seconds. Check the recorded path.');

    const move = Navigation.next(trip, dest, true) || {};
    if (move.waiting) return false;
    if (move.error) return this.fail(move.error);

    if (World.isSitting()) {
      if (now() - trip.movedAt > 2500) {
        Cmd.action(1000);
        trip.movedAt = now();
      }
      return false;
    }

    if (Navigation.watch(trip, here, trip.movedAt, dest) === 'giveup') {
      return this.fail('Blocked on the way to the merchant; I could not walk around the obstacle.');
    }

    const step = Navigation.next(trip, dest, true) || {};
    if (now() - trip.movedAt > 900 && Cmd.move(step.point || dest)) trip.movedAt = now();
    return false;
  },

  lowOnSomething() {
    return this.supplies().some((s) => this.count(s.refObjId) <= s.low);
  },

  tick() {
    if (this.recording) {
      Hunt.state = 'manual';
      return true;
    }
    const c = this.cfg();
    const gp = World.gp;

    if (!this.trip) {
      if (!c.enabled || !World.inWorld() || World.isDead()) return false;
      if (this.activeShop() || gp.storage || gp.inventoryPending) return false;
      if (now() - Manual.lastAt < Hunt.cfg().manualPauseS * 1000) return false;
      if (!this.lowOnSomething()) return false;
      this.begin();
      if (!this.trip) return true;
    }

    const trip = this.trip;
    Hunt.state = 'restock';
    if (!c.enabled) { this.fail('Auto buying disabled during the trip.'); return true; }
    if (World.isDead()) { this.fail('Character died during restocking.'); return true; }
    if (!World.inWorld()) return true;
    if (Manual.lastAt !== trip.manualAt) {
      this.fail('Manual control interrupted restocking. Start hunting again when ready.');
      return true;
    }

    if (trip.phase === 'vendor' || trip.phase === 'return') {
      if (!this.walk() || this.trip !== trip) return true;
      if (trip.phase === 'return') {
        this.trip = null;
        Hunt.targetGid = 0;
        Hunt.lootGid = 0;
        Hunt.state = 'search';
        this.message = 'Restocked; hunting resumed.';
        Log.info(this.message);
        return true;
      }
      trip.phase = 'open';
      trip.at = now();
      trip.openSent = false;
    }

    if (trip.phase === 'open') this.openStep(trip, gp);
    else if (trip.phase === 'buy') this.buyStep(trip, gp);
    return true;
  },

  merchant(trip) {
    const here = this.pose();
    let best = null;
    let bestD = Infinity;
    for (const e of World.ents.values()) {
      if (!e || e.kind !== 'npc' || e.refObjId !== trip.vendor.refObjId) continue;
      if (dist2D(e, trip.vendor) > 200) continue;
      const d = dist2D(here, e);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  },

  openStep(trip, gp) {
    if (now() - trip.at > 15000) return this.fail('Merchant did not open the shop.');
    const npc = this.merchant(trip);
    if (!npc || gp.targetPending) return;
    if (gp.target !== npc.gid) { Cmd.select(npc.gid); return; }
    if (!trip.openSent && !gp.inventoryPending) {
      if (Cmd.raw({ kind: 'shop-open', gid: npc.gid }, 'Auto buy: open merchant')) {
        trip.openSent = true;
        trip.revision = gp.shopCompletionRevision;
      }
    }
    if (trip.openSent && !gp.inventoryPending && gp.shop && gp.shop.npc === npc.gid
      && gp.shopCompletionRevision !== trip.revision) {
      trip.phase = 'buy';
      trip.at = now();
    }
  },

  roomFor(ref, maxStack) {
    let room = 0;
    for (const it of World.items()) {
      if (it.refObjId !== ref) continue;
      const q = it.quantity === undefined || it.quantity === null ? 1 : it.quantity;
      room += Math.max(0, maxStack - q);
    }
    return room + (World.freeBagSlots() || 0) * maxStack;
  },

  buyStep(trip, gp) {
    const shop = this.activeShop();
    const shopError = gp.shop && gp.shop.error;
    if (!shop || shopError || gp.error) return this.fail(shopError || gp.error || 'Merchant selection changed.');

    if (trip.pending) {
      const p = trip.pending;
      if (now() - p.at > 12000) return this.fail('Purchase was not confirmed; no repeat purchase sent.');
      if (gp.inventoryPending || now() - p.at < 500) return;
      if (this.count(p.ref) < p.before + p.quantity) return;
      trip.pending = null;
    }
    if (gp.inventoryPending) return;

    if (!trip.skipped) trip.skipped = [];
    const s = trip.supplies.find((x) => !trip.skipped.includes(x.refObjId) && this.count(x.refObjId) < x.target);
    if (!s) {
      if (Cmd.raw({ kind: 'npc-close' }, 'Auto buy: close merchant')) {
        trip.phase = 'return';
        trip.index = 1;
        trip.best = Infinity;
        trip.progressAt = now();
        trip.movedAt = 0;
        this.message = 'Returning to hunting spot';
      }
      return;
    }

    const offer = (shop.offers || []).find((o) => o.refObjId === s.refObjId && this.offerKind(o) === s.kind);
    if (!offer) {
      const petNames = { hgp: 'HGP recovery potions', kit: 'pet recovery kits', reverse: 'Reverse Return Scrolls' };
      if (petNames[s.kind]) {
        trip.skipped.push(s.refObjId);
        this.unbuyable.add(s.refObjId);
        return this.tell('This merchant does not sell ' + petNames[s.kind] + '; skipped them for this session.');
      }
      if (s.kind === 'cure') return this.fail('Special Universal Pill (small) is unavailable at this merchant.');
      return this.fail('Selected potion is unavailable at this merchant.');
    }

    const have = this.count(s.refObjId);
    const maxStack = offer.maxStack;
    let quantity = Math.min(s.target - have, offer.purchaseLimit || maxStack, 65535, this.roomFor(s.refObjId, maxStack));
    if (!(quantity >= 1)) return this.fail('Inventory full; make room for potions.');

    const goldRaw = gp.progression && gp.progression.gold;
    if (goldRaw === undefined || goldRaw === null) return this.fail('Not enough gold for the potion refill.');
    const gold = toBigInt(goldRaw);
    const price = toBigInt(offer.price);
    if (price > 0n && price * BigInt(quantity) > gold) quantity = Number(gold / price);
    if (quantity < 1) {
      if (have > 0) { trip.skipped.push(s.refObjId); return; }
      return this.fail('Not enough gold for the potion refill.');
    }

    if (Cmd.raw({ kind: 'shop-buy', tab: offer.tab, slot: offer.slot, quantity }, 'Auto buy: ' + offer.name + ' x' + quantity)) {
      trip.pending = { ref: s.refObjId, before: have, quantity, at: now() };
    }
  },
};
