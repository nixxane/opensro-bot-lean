// Town service owns the whole recall -> warehouse -> smith -> shop -> reverse trip (the reverse is used at the potion merchant).
// Without a reverse scroll (or with Back to the hunting spot: Walk) the trip ends after the services and WalkBack walks back.
// The reverse scroll is used from the bag: an item-use that carries the choice, 2 last recall point, 3 death.
// Since 2026-11-29 the world statues no longer offer it (opensro #4723). See OpenSRO action/reversereturn.go, 6971B0.
const TOWN_REVERSE = { recall: 2, death: 3 };
// An inventory transaction the game never answered: how long to wait for the game to settle before reloading the page.
const TOWN_SETTLE_MS = 60000;
// Such a reload is done at most once in this time, so a game that never answers cannot reload the page in a loop.
// The time of the last one is kept in localStorage under TOWN_STALL_KEY, across the reload.
const TOWN_STALL_RELOAD_GAP_MS = 30 * 60000, TOWN_STALL_KEY = 'sro-lean-town-stall-reload';
// A service NPC that would not open, mostly a town that is still loading: how long to wait before walking back to it,
// and how many tries each service gets in one trip before the trip stops.
const TOWN_OPEN_WAIT_MS = 60000, TOWN_OPEN_TRIES = 3;
// The service each transaction phase belongs to, to start it over after a stalled transaction.
const TOWN_SERVICE_OF = { store: 'storage', buy: 'vendor', sell: 'smith', ammo: 'smith' };
// The scroll asks where to go; without a choice the client opens its window (or refuses), so it always carries one.
Cmd.itemUseReverse = function (slot, choice) {
  const gp = World.gp, item = gp?.inventory?.find(i => i.slot === slot);
  if (!item || gp.inventoryPending || World.isDead() || (item.typeFlags & 0xfffc) !== 0x19ec || !Object.values(TOWN_REVERSE).includes(choice) || !this.spaced('item-use')) return false;
  return this.raw({ kind: 'item-use', slot, reverseChoice: choice }, choice === TOWN_REVERSE.death ? 'Town: reverse to death location' : 'Town: reverse to last return-scroll point');
};
const Town = {
  trip: null, lastScrollPoint: null, deathPoint: null, message: 'Town cycle off.',
  // Clocks for the "no XP for N minutes" and "every N minutes" triggers. They run only while hunting, alive and in
  // the world, and restart when a trip begins or completes, so a long trip never triggers the next one.
  xpKey: '', lastXpAt: 0, cycleFrom: 0,
  history: [], lastTrace: '',
  blocked() {
    if (!this.cfg().enabled) return 'town cycle is off';
    if (!Hunt.running) return 'bot is stopped';
    if (!World.inWorld() || !World.gp || !World.local()) return 'waiting for game world';
    if (World.isDead()) return 'character is dead';
    if (now() - Manual.lastAt < Hunt.cfg().manualPauseS * 1000) return 'manual control pause';
    if (WalkBack.active) return 'walk-back is active';
    if (Restock.recording) return 'recording a walking route';
    if (Restock.activeShop() || World.gp.storage) return 'close the open shop or storage';
    return '';
  },
  record(event = 'tick') {
    // Diagnostics must never prevent Stop or hide an engine error.
    try {
      const gp = World.gp, pet = Loot.pet();
      const row = { event, running: Hunt.running, mode: Controller.mode, phase: this.trip?.phase || '',
        trigger: this.reason(), blocked: this.trip ? '' : this.blocked(), message: this.message,
        inventoryPending: !!gp?.inventoryPending, casting: World.isCasting(), returnScroll: !!gp?.returnScroll,
        attempts: this.trip?.scrollAttempts || 0, accepted: !!this.trip?.scrollRequest?.accepted,
        freeBag: World.freeBagSlots(), petFree: pet ? pet.rec.status - pet.rec.inventory.length : null,
        hp: Potion.count('hp'), mp: Potion.count('mp'), error: gp?.error || '' };
      const key = JSON.stringify(row);
      if (key === this.lastTrace) return;
      this.lastTrace = key; this.history.push({ at: Date.now(), ...row });
      if (this.history.length > 120) this.history.shift();
    } catch {}
  },

  // Dispatch is not acknowledgement. Inventory-busy/cooldown refusals can
  // leave the worker without ever starting a scroll. Never resend an accepted
  // or unresolved inventory operation: native replies have no transaction ID.
  sentScroll(scroll, phase) {
    const request = { slot: scroll.slot, ref: scroll.refObjId, quantity: scroll.quantity ?? 1,
      state: World.gp, accepted: false, at: now() };
    this.trip.scrollAttempts = (this.trip.scrollAttempts || 0) + 1;
    this.enter(phase); this.trip.scrollRequest = request;
  },
  checkScroll() {
    const t = this.trip, r = t?.scrollRequest, gp = World.gp;
    if (!r || !gp) return false;
    const item = gp.inventory?.find(i => i.slot === r.slot && i.refObjId === r.ref);
    if (t.transition || gp.returnScroll || Array.isArray(gp.inventory) && (!item || (item.quantity ?? 1) < r.quantity)) r.accepted = true;
    if (r.accepted || now() - r.at < 5000) return false;
    if (/timed out|resynchron/i.test(gp.error || '')) {
      this.fail('Game inventory timed out; reconnect to resynchronize before restarting.'); return true;
    }
    // A new native snapshot must positively report the unchanged scroll and
    // idle inventory, otherwise its outcome is still unknown.
    if (gp === r.state || gp.inventoryPending !== false || !item || (item.quantity ?? 1) !== r.quantity || World.isCasting()) {
      this.message = 'Scroll not confirmed; waiting for fresh, settled game state.'; return true;
    }
    if (t.scrollAttempts >= 3) {
      this.fail('Return request was not accepted after three attempts. ' + (gp.error || 'The game itself may be refusing this scroll — try using it by hand.')); return true;
    }
    const next = t.phase === 'recall-wait' ? 'recall' : 'reverse';
    this.enter(next); t.scrollRequest = null;
    if (next === 'recall') { t.haltSent = false; t.haltAttempts = 0; t.potionWindowReserved = true; }
    this.message = 'Scroll was not accepted; retrying automatically (' + (t.scrollAttempts + 1) + '/3).';
    return true;
  },
  cfg() { return Restock.cfg().town; },
  // Native X-Large HP/MP IDs 8/15, both authored with 50 potions per stack.
  // Arrows and bolts (item 62 and 10376 on this server) are sold by the weapon merchant, so they are bought there,
  // after selling and before repairing. They count in the bag and in the equipped ammunition slot together.
  ammoSupplies() {
    const a = Restock.cfg().ammo;
    return [['arrow', 62], ['bolt', 10376]].filter(([kind]) => a?.[kind]?.on).map(([kind, refObjId]) => ({ kind, refObjId, low: a[kind].low, target: a[kind].target }));
  },
  ammoCount(ref) { return (World.gp?.inventory || []).filter(i => i.refObjId === ref).reduce((n, i) => n + (i.quantity ?? 1), 0); },
  // Low-level towns do not sell X-Large potions: the tier found there is remembered per kind, so the low-stock
  // check and the refill count the same potion.
  tier: {},
  supplies() { return Restock.supplies().map(s => ({ ...s, refObjId: this.tier[s.kind] || (s.kind === 'hp' ? 8 : s.kind === 'mp' ? 15 : s.refObjId) })); },
  status() {
    if (this.trip) return this.message + (this.trip.why ? ` (reason: ${this.trip.why})` : '');
    if (this.message.startsWith('Town cycle stopped:')) return this.message;
    if (!this.cfg().enabled) return 'Town cycle off. The pet-full chime is an alert; enable the scroll town cycle to return automatically.';
    if (!World.inWorld()) return 'Town cycle: waiting for game world.';
    const blocked = this.blocked();
    if (blocked) return 'Town return: ' + (this.reason() ? this.reason() + '; ' : '') + blocked + '.';
    const error = this.validate();
    return error ? 'Town cycle not ready: ' + error : 'Town cycle ready: waiting for low potions or character/pet bag capacity.';
  },
  scroll(type) { return World.items().find(i => (i.typeFlags & 0xfffc) === type && (i.quantity ?? 1) > 0); },
  free(items, start, end) {
    const used = new Set(items.map(i => i.slot));
    for (let slot = start; slot < end; slot++) if (!used.has(slot)) return slot;
    return null;
  },
  save(role) {
    if (Hunt.running || this.trip || Restock.recording || !World.inWorld()) return UI.toast('Stop hunting and route recording before saving town services.', 'warn');
    const c = this.cfg(), p = World.pose(), gp = World.gp;
    if (!p) return;
    if (role === 'arrival') c.arrival = { ...p };
    else {
      const npc = World.target(), cap = gp.targetCapabilities ?? 0;
      const required = { storage: 4, vendor: 1, smith: 8 }[role];
      if (!this.serviceEntity(role, npc) || gp.targetPending || !(cap & required)) return UI.toast(role === 'smith' ? 'Select a merchant that offers equipment repair in the game first.' : 'Select the appropriate town NPC in the game first.', 'warn');
      if (dist2D(p, npc) > 200) return UI.toast('Stand within 20 m of the NPC before saving its approach point.', 'warn');
      if (!c.arrival || dist2D(p, c.arrival) > 3000) return UI.toast('Save the town arrival point nearby first.', 'warn');
      if (role === 'vendor') {
        const shop = Restock.activeShop();
        if (!shop || shop.npc !== npc.gid) return UI.toast('Open this potion merchant shop before saving it.', 'warn');
        Restock.cfg().offers = shop.offers.filter(o => Restock.offerKind(o)).map(o => ({ refObjId: o.refObjId, name: o.name, kind: Restock.offerKind(o) }));
        for (const kind of ['hp', 'mp']) if (!Restock.cfg().offers.some(o => o.kind === kind && o.refObjId === Restock.cfg()[kind].refObjId)) Restock.cfg()[kind].refObjId = Restock.cfg().offers.find(o => o.kind === kind)?.refObjId || 0;
      }
      // Save the reachable place the user stands, rather than the NPC/model centre.
      c[role] = { ...p, refObjId: npc.refObjId, name: npc.name,
        npc: { regionId: npc.regionId, x: npc.x, y: npc.y, z: npc.z } };
    }
    this.message = 'Town setup updated.';
    Settings.saveProfile(); UI.toast('Saved town ' + role + '.'); UI.draw();
  },
  // Where each town's services stand, from the server data (see gen-towns.py).
  towns: TOWN_TABLE,
  // The known town whose four services all lie within 500 m of the position; the nearest overall wins.
  detect(point = World.pose()) {
    let best = null, bestTotal = Infinity;
    for (const town of this.towns) {
      const distances = Object.values(town.services).map(s => dist2D(point, s));
      if (distances.some(d => !(d <= 5000))) continue;
      const total = distances.reduce((a, b) => a + b, 0);
      if (total < bestTotal) { best = town; bestTotal = total; }
    }
    return best;
  },
  // A spot a few metres from the NPC on the side facing `from`: the NPC's own position is usually blocked. With
  // collision data for the area the spot must be walkable; without it the first choice is used and marked unverified.
  standPoint(npc, from) {
    const toward = regionDelta(npc, from) || [1, 0], base = Math.atan2(toward[1], toward[0]);
    let first = null;
    for (const distance of [40, 60, 80]) for (const turn of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const angle = base + turn, x = npc.x + Math.cos(angle) * distance, z = npc.z + Math.sin(angle) * distance;
      const sx = Math.floor(x / SECTOR), sz = Math.floor(z / SECTOR);
      const point = { regionId: ((npc.regionId & 255) + sx) | (((npc.regionId >>> 8) + sz) << 8), x: x - sx * SECTOR, y: npc.y, z: z - sz * SECTOR };
      first ||= point;
      const local = Navigation.scene && Navigation.local(point);
      if (local && Navigation.open(local.x, local.z)) return { point, verified: true };
    }
    return { point: first, verified: false };
  },
  // Fills the arrival point and the three services from the town table. Only empty entries are filled unless
  // `overwrite` is set; an arrival point that belongs to another town replaces everything. A town can be chosen by key:
  // the arrival point is where its return scroll always lands, so it needs no standing in town; without a key the town
  // around the character is used.
  autoSetup(overwrite = false, key = '') {
    if (Hunt.running || this.trip || Restock.recording || !World.inWorld()) { UI.toast('Stop hunting and route recording before setting up the town.', 'warn'); return null; }
    const c = this.cfg(), here = World.pose();
    if (!here) return null;
    const town = key ? this.towns.find(t => t.key === key) : this.detect(here);
    if (!town) {
      this.message = 'Automatic setup: no known town around you. Use a return scroll, then press the button where it puts you.';
      UI.toast(this.message, 'warn', 6000); return null;
    }
    if (!(c.arrival && this.detect(c.arrival)?.key === town.key)) overwrite = true;
    const { saved, unverified } = this.fill(town, overwrite, here);
    this.message = saved.length ? `Automatic setup for ${town.name}: saved ${saved.join(', ')}.` + (unverified ? ' Walkable spots could not be checked without collision data; the first trip will tell.' : '')
      : `Automatic setup for ${town.name}: everything was already saved.`;
    Settings.saveProfile(); UI.toast(this.message, 'info', 6000); UI.draw();
    return { town: town.name, saved, unverified };
  },
  // Zero-setup leveling: the saved services follow the town the character really is in (where its return scroll landed,
  // or where it stands when started). Live: services saved in Donwhang with the game's return point still in Jangan; a
  // trip started in Jangan walked across the map to the Donwhang warehouse, and the move to Donwhang never came, since
  // the bot thought it lived there already. True when the town changed; a trip in progress carries on with the new one.
  follow(here = World.pose()) {
    const c = this.cfg(), town = here && this.detect(here), saved = this.detect(c.vendor || c.storage || c.arrival || {});
    if (!Leveling.cfg().on || !town || saved?.key === town.key) return false;
    this.fill(town, true, here);
    this.lastScrollPoint = null; this.deathPoint = null;
    Leveling.reset();
    const t = this.trip;
    if (t) { Leveling.begin(t); t.config = JSON.stringify(c); }
    this.message = 'Leveling: the character is in ' + town.name + ', so its town services are used now' + (saved ? ' instead of ' + saved.name : '') + '.';
    Log.info(this.message); UI.toast(this.message, 'info', 8000);
    Settings.saveProfile(); UI.draw();
    return true;
  },
  // The arrival point and the three services from the town table (only empty entries unless `overwrite`).
  fill(town, overwrite, here) {
    const c = this.cfg(), saved = [];
    if (overwrite || !c.arrival) { c.arrival = { ...(town.arrival || here) }; saved.push('arrival point'); }
    let unverified = 0;
    for (const [role, label] of [['storage', 'warehouse'], ['vendor', 'potion merchant'], ['smith', 'repair merchant']]) {
      if (c[role] && !overwrite) continue;
      const s = town.services[role], stand = this.standPoint(s, c.arrival);
      if (!stand.verified) unverified++;
      c[role] = { ...stand.point, refObjId: s.refObjId, name: town.name + ' ' + label,
        npc: { regionId: s.regionId, x: s.x, y: s.y, z: s.z } };
      saved.push(label);
    }
    return { saved, unverified };
  },
  disposable(item) {
    const c = this.cfg(), name = (item.name || '').toLowerCase(), tf = item.typeFlags;
    // Missing type metadata must never turn an item into a disposal candidate; gear marked for deposit is never sold.
    if (!Number.isInteger(tf) || this.depositItem(item) || ItemType.isPotion(tf) || ItemType.isCure(tf) ||
        (tf & 0x7fc) === 0x1ec || item.refObjId === 24198 ||
        Restock.supplies().some(s => s.refObjId === item.refObjId) ||
        splitList(c.keep).some(s => name.includes(s))) return false;
    // Native rarity 2 covers seal tiers. Plus and blue options do not protect
    // ordinary gear; unknown rarity still means keep it rather than guess.
    if (ItemType.isEquipment(tf) && !(c.sellStar && Items.soxOf(item) === 1) && (![0, 1].includes(item.tooltip?.fields?.rarity) ||
        /_(RARE|MAGIC|LEGEND|MYTH)(?:_HONOR)?$/i.test(item.codename || ''))) return false;
    return true;
  },
  // Deposit-worthy gear: Star/Moon/Sun equipment from the character bag or the pickup pet.
  // "85" or "80-90, 100": the character levels whose gear is deposited. Anything unreadable is ignored.
  levelRanges() {
    return String(this.cfg().storeLevels ?? '').split(/[,;\s]+/).map(part => {
      const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(part);
      return m ? [Math.min(+m[1], +(m[2] ?? m[1])), Math.max(+m[1], +(m[2] ?? m[1]))] : null;
    }).filter(Boolean);
  },
  // Character level an equipment item requires, from its tooltip fields (type 1 = character level), or null.
  requiredLevel(item) {
    const f = item.tooltip?.fields;
    if (!f) return null;
    for (let i = 1; i <= 4; i++) {
      if (f['reqLevelType' + i] !== 1) continue;
      const level = f['requiredLevel' + (i === 1 ? '' : i)];
      return Number.isInteger(level) ? level : null;
    }
    return null;
  },
  // Gear to deposit: Star/Moon/Sun equipment, and equipment requiring a character level you listed. Gear the bot or
  // the player relies on stays put: names in Keep, a saved buff set's weapon or shield, and the weapon picked for
  // alchemy (checked by bag slot, so only for items from the character bag).
  depositItem(item, fromBag = false) {
    const c = this.cfg(), act = ItemRules.get(item.refObjId)?.act;
    if (ItemRules.guarded(item)) return false; // the chosen primary / secondary gear stays put
    // An item rule decides first. Store: any kind of item, except from the bag what the trip itself needs
    // (potions, pills, return/reverse/speed scrolls, the supplies it buys). Sell, keep or drop: never deposited.
    if (act && act !== 'store') return false;
    if (act === 'store') {
      if (fromBag && this.needed(item)) return false;
      const key = BuffGear.key(item);
      if (BuffGear.cfg().buffSets.some(s => s.weapon === key || s.shield === key)) return false;
      return !(fromBag && Alchemy.protects(item));
    }
    if (!Number.isInteger(item.typeFlags) || !ItemType.isEquipment(item.typeFlags)) return false;
    const level = this.requiredLevel(item);
    if (!(c.storeSox && !(c.sellStar && Items.soxOf(item) === 1) && Items.soxOf(item) > 0) && !(level !== null && this.levelRanges().some(([a, b]) => level >= a && level <= b))) return false;
    if (splitList(c.keep).some(s => (item.name || '').toLowerCase().includes(s))) return false;
    const key = BuffGear.key(item);
    if (BuffGear.cfg().buffSets.some(s => s.weapon === key || s.shield === key)) return false;
    return !(fromBag && Alchemy.protects(item));
  },
  // Loot kept in the warehouse instead of being sold. Stones are also deposited from the character bag; elixirs are
  // not, because alchemy takes them from there.
  kept: ['elixirs', 'magicStones', 'attrStones'],
  // Supplies the town trip needs and buys, kept in the bag whatever the rules say.
  needed(item) {
    const tf = item.typeFlags;
    return !Number.isInteger(tf) || ItemType.isPotion(tf) || ItemType.isCure(tf) || (tf & 0x7fc) === 0x1ec || item.refObjId === 24198 ||
      Restock.supplies().some(s => s.refObjId === item.refObjId);
  },
  ruled(item) { const act = ItemRules.get(item.refObjId)?.act; return act && act !== 'store' ? act : ''; },
  stone(item) { return !this.ruled(item) && this.disposable(item) && ['magicStones', 'attrStones'].includes(Loot.category(item.typeFlags)); },
  eligible(item) { return !this.ruled(item) && (this.depositItem(item) || this.disposable(item) && this.kept.includes(Loot.category(item.typeFlags))); },
  // Pet loot, and the character bag when "Sell items from the character bag" is on. A Sell rule sells it; keep, store and drop rules never do.
  sellable(item) {
    // itemdata CanSell 0 (quest and event items): the merchant refuses the sale with inventory code 2.
    if (item.tooltip?.fields?.canSell === 0 || ItemRules.guarded(item)) return false;
    // A piece auto-equip replaced waits in the bag for its warehouse deposit; it is never sold.
    if (Equip.replaced(item)) return false;
    // Pet summon scrolls and flutes (TID1 3, TID2 2): the pet itself. The merchant buys every one of them, and players
    // keep other pets' scrolls in the pickup pet, so they are never sold, not even with a Sell rule.
    if (!Number.isInteger(item.typeFlags) || (item.typeFlags & 124) === 76) return false;
    const act = ItemRules.get(item.refObjId)?.act;
    if (act) return act === 'sell';
    return this.disposable(item) && !this.kept.includes(Loot.category(item.typeFlags));
  },
  // From the bag, never what the trip itself needs, the weapon chosen for alchemy or a saved buff set's gear.
  // The bag holds the player's own things, not just drops: without a Sell rule only ordinary Chinese / European
  // weapons, armour, shields and accessories are sold. Pet summon scrolls, avatars, devil spirits, job suits,
  // fortress weapons, item mall and event items, tablets, powders and anything with an unknown codename stay.
  sellableBag(item) {
    if (this.needed(item) || Alchemy.protects(item)) return false;
    const key = BuffGear.key(item);
    if (BuffGear.cfg().buffSets.some(s => s.weapon === key || s.shield === key)) return false;
    if (!this.sellable(item)) return false;
    return ItemRules.get(item.refObjId)?.act === 'sell' || this.plainGear(item);
  },
  // Ordinary race gear: equipment of TID3 1-6 or 9-12 (garments to accessories; 7 is job suits, 13 avatars and
  // devil spirits) with an ITEM_CH_ / ITEM_EU_ codename.
  // The codename comes from the item catalogue; until it has loaded nothing is sold from the bag.
  plainGear(item) {
    Loot.ensureCatalogue();
    const tf = item.typeFlags, code = item.codename || Items.data?.get(item.refObjId)?.code || '';
    return Number.isInteger(tf) && ItemType.isEquipment(tf) && [1, 2, 3, 4, 5, 6, 9, 10, 11, 12].includes((tf >>> 7) & 15) &&
      /^ITEM_(CH|EU)_/.test(code);
  },
  // Whether a trip could empty any of the pet's slots (sell or store something). A pet full of protected items would
  // otherwise send the bot to town again and again for nothing.
  // Bag selling is always on for zero-setup leveling: its bag fills with spare gear, and a full bag leaves no room for the
  // pet's loot to pass through on its way to the merchant or the warehouse (the trip used to stop: "free a character bag slot").
  sellsBag() { return !!this.cfg().sellBag || !!Leveling.cfg().on; },
  petClearable(pet) { return pet.rec.inventory.some(i => this.sellable(i) || this.eligible(i)); },
  // Whether the trip can free a character bag slot from what the bag holds: something it sells, deposits or sells the
  // surplus of. Pet loot only passes through the bag, so selling it frees nothing. Until the item catalogue has loaded
  // bag gear cannot be judged, and counts as sellable rather than giving a wrong warning.
  bagClearable() {
    const t = this.trip, sellBag = t ? !!t.sellFirst : this.sellsBag();
    if (sellBag && !Items.filesLoaded) return true;
    return World.items().some(i => sellBag && this.sellableBag(i) || this.cfg().storage && (this.depositItem(i, true) || this.stone(i))) ||
      !!(t && this.cfg().sellExcess && this.excess());
  },
  // The way out of the final full-bag stop, in the panel's own words.
  bagHint() {
    const sellBag = this.trip ? !!this.trip.sellFirst : this.sellsBag();
    return (sellBag ? 'without a Sell rule only ordinary Chinese / European gear sells from the bag, so add Sell or Store item rules for the rest'
      : 'turn on "Sell ordinary gear from the character bag too", add Sell or Store item rules') + ', or clear some bag space yourself.';
  },
  bagFullStop() {
    const free = World.freeBagSlots();
    return `Bag still full after town (${free} free slot${free === 1 ? '' : 's'}; it needs 2). Selling pet loot does not free bag space. To keep looping: ${this.bagHint()}`;
  },
  autoRevive() { return this.cfg().enabled && this.cfg().revive; },
  // A dead companion waits in the bag as its summoner item with summon state 4; a Grass of life
  // (revival item) brings it back. Both are needed before the town trip is worth starting for this.
  deadCollar() { return World.items().find(i => i.slot >= 13 && i.summon?.state === 4) || null; },
  grass() { return World.items().find(i => ItemType.useTarget((i.typeFlags ?? 0) >>> 0) === 'revival' && (i.quantity ?? 1) > 0) || null; },
  noXpDue() { const c = this.cfg(); return !!(c.noXp?.on && this.lastXpAt && now() - this.lastXpAt >= c.noXp.minutes * 60000); },
  reason() {
    const c = this.cfg(), pet = Loot.pet();
    if (World.freeBagSlots() <= 1) return 'character bag nearly full';
    if (c.petFull && pet && pet.rec.status - pet.rec.inventory.length <= c.petFree && this.petClearable(pet)) return 'pickup pet nearly full';
    if (c.revivePet && (!this.petReviveFailedAt || now() - this.petReviveFailedAt > 600000) && this.deadCollar() && this.grass()) return 'a pet is down';
    if (this.supplies().some(s => Restock.count(s.refObjId) <= s.low)) return 'potions running low';
    if (this.ammoSupplies().some(s => this.ammoCount(s.refObjId) <= s.low)) return 'ammunition running low';
    if (c.broken && this.weaponBroken()) return 'weapon broken';
    const worn = c.wear?.on ? this.wear() : null;
    if (worn && worn.pct < c.wear.pct) return `gear durability low (${worn.name} at ${Math.floor(worn.pct)}%)`;
    const move = Leveling.moveDue();
    if (move) return move;
    const gear = Leveling.due();
    if (gear) return gear;
    if (this.noXpDue()) return `no XP for ${c.noXp.minutes} minutes`;
    if (c.every?.on && this.cycleFrom && now() - this.cycleFrom >= c.every.minutes * 60000) return `every ${c.every.minutes} minutes`;
    return '';
  },
  // Why a dead character should revive in town rather than be resurrected on the spot: the town cycle could not start
  // from there (validate, e.g. no return scroll or no gold), or gear is broken or worn below the worn-gear level, or a
  // chosen potion is gone. Only with "Revive in town" on (autoRevive): then the death handling revives in town and the
  // town services follow (Controller.returnAfterRevive); otherwise nothing is refilled. Empty when none applies.
  reviveNeeds() {
    const c = this.cfg();
    if (!this.autoRevive()) return [];
    const why = [];
    const invalid = this.validate(false);
    if (invalid) why.push(invalid === 'Carry a return scroll before hunting.' ? 'no return scroll' : invalid.replace(/\.$/, '').replace(/^./, ch => ch.toLowerCase()));
    const equipped = World.gp?.equipmentSlotCount || 13;
    const broken = (World.gp?.inventory || []).filter(i => i.slot < equipped && ItemType.isEquipment(i.typeFlags) && i.durability === 0);
    const worn = !broken.length && c.wear?.on ? this.wear() : null;
    if (broken.length) why.push(broken.some(i => i.slot === 6) ? 'weapon broken' : 'armor broken');
    else if (worn && worn.pct < c.wear.pct) why.push(`gear durability low (${worn.name} at ${Math.floor(worn.pct)}%)`);
    const out = this.supplies().filter(s => Restock.count(s.refObjId) === 0).map(s => s.kind);
    if (out.length) why.push('out of ' + out.join(', ') + ' potions');
    return why;
  },
  // The equipped weapon (slot 6) at zero durability.
  weaponBroken() {
    const w = (World.gp?.inventory || []).find(i => i.slot === 6);
    return !!w && ItemType.isEquipment(w.typeFlags) && w.durability === 0;
  },
  // The most worn repairable equipped item, as a percentage of its own maximum. Items whose maximum is unknown
  // (no tooltip yet) are left out rather than guessed.
  wear() {
    let low = null;
    const equipped = World.gp?.equipmentSlotCount || 13;
    for (const i of World.gp?.inventory || []) {
      if (i.slot >= equipped || !ItemType.isEquipment(i.typeFlags) || !Number.isFinite(i.durability) || !this.repairable(i)) continue;
      const max = this.maximum(i);
      if (!max) continue;
      const pct = i.durability / max * 100;
      if (!low || pct < low.pct) low = { pct, name: i.name || Items.name?.(i.refObjId) || 'gear' };
    }
    return low;
  },
  watch() {
    if (!Hunt.running || !World.inWorld() || World.isDead()) { this.lastXpAt = this.cycleFrom = 0; this.xpKey = ''; return; }
    const p = World.gp?.progression, key = `${p?.level}:${p?.experience}`;
    if (!this.cycleFrom) { this.restartClocks(); this.xpKey = key; return; }
    if (key !== this.xpKey) { this.xpKey = key; this.lastXpAt = now(); }
  },
  restartClocks() { this.lastXpAt = this.cycleFrom = now(); },
  // Already standing in a known town (all four services in range): no return scroll is needed or wanted.
  inTown(revival = false) { return !revival && !!World.pose() && !!this.detect(World.pose()); },
  // The way back after the services: the reverse scroll when that is the choice and one is carried, otherwise a walk.
  // Zero-setup leveling always walks back: it never uses reverse scrolls.
  // Normal use keeps the "Back to the hunting spot" setting.
  walks() { return this.cfg().returnBy === 'walk' || !!Leveling.cfg().on; },
  reverses() { return !this.walks() && !!this.scroll(0x19ec); },
  validate(revival = false) {
    const c = this.cfg(), supplies = this.supplies();
    const missing = [['arrival', 'arrival point'], ['vendor', 'potion merchant'], ['smith', 'repair merchant'], ...(c.petFull ? [['storage', 'warehouse']] : [])].filter(([key]) => !c[key]).map(([, label]) => label);
    if (missing.length) return 'Save missing town services: ' + missing.join(', ') + '.';
    if (!supplies.length || supplies.some(s => !s.refObjId || !Number.isInteger(s.low) || !Number.isInteger(s.target) || s.low < 0 || s.target <= s.low || s.target > 10000)) return 'Choose potions and valid low-stock/refill quantities.';
    if (!revival && !this.inTown() && !this.scroll(0x09ec)) return 'Carry a return scroll before hunting.';
    if (toBigInt(World.gp.progression?.gold ?? 0) <= 0n) return 'Carry gold for potions, storage and repairs.';
    return '';
  },
  fail(reason) {
    this.cancel(); this.message = 'Town cycle stopped: ' + reason;
    Hunt.stop(this.message); UI.toast(this.message, 'warn', 8000);
  },
  cancel() {
    if (this.trip && World.inWorld() && World.gp.returnScroll && ['recall-wait', 'reverse-wait'].includes(this.trip.phase)) Cmd.raw({ kind: 'return-cancel' }, 'Town: cancel return cast');
    this.trip = null;
  },
  phase(phase) {
    const t = this.trip;
    if (!t) return false;
    if (phase === 'entering-world' && ['recall-wait', 'reverse-wait'].includes(t.phase) && now() - t.at < 90000) {
      t.transition = true; return true;
    }
    if (phase !== 'world') this.fail('Unexpected travel or disconnect.');
    return false;
  },
  begin(revival = false) {
    // Standing in a town (started there, or revived there): with leveling, that town's services.
    if (World.inWorld() && !World.isDead()) this.follow();
    const error = this.validate(revival);
    if (error) return this.fail(error);
    // The death spot is used only when it lies inside the hunting area: hunting starts again only from there. A death
    // further away (or an unknown hunting area) reverses to the last return-scroll point instead.
    const H = Hunt.cfg(), deathInArea = !!(this.deathPoint && H.center && dist2D(this.deathPoint, H.center) <= H.radius);
    const reverseChoice = revival && this.cfg().deathReturn === 'death' && deathInArea ? TOWN_REVERSE.death : TOWN_REVERSE.recall;
    if (revival && this.cfg().deathReturn === 'death' && !deathInArea) Log.info('Died outside the hunting area: reversing to the last return-scroll point so hunting can start again.');
    // Started in town: the pose is the town, not the hunt. The reverse scroll goes back to the last scroll point.
    const inTown = this.inTown(revival);
    const origin = revival || inTown ? (reverseChoice === TOWN_REVERSE.death ? this.deathPoint || Hunt.cfg().center : this.lastScrollPoint || Hunt.cfg().center) : World.pose();
    if (!origin) return this.fail(inTown ? 'No saved hunting point to return to; set the hunting area first.' : 'No saved hunting point for revival return.');
    if (!this.walks() && !this.scroll(0x19ec)) Log.info(MallBuyer.reverseBlocked() ? 'No reverse return scroll: the trip walks back to the hunting spot after the services.' : 'No reverse return scroll: one is bought from the Item mall after the services.');
    if (revival) Hunt.running = true;
    Restock.trip = null;
    Resurrect.cancelTrip('', true); Resurrect.holdUntil = 0; Loot.suspend();
    this.restartClocks();
    // Say why, once: the trigger is only visible before departure, and people ask why the bot went to town.
    const why = revival ? 'returning after a death' : this.reason() || 'started by you';
    this.lastTrip = { why, at: now() };
    this.trip = { phase: 'recall', at: now(), started: now(), origin: { ...origin }, revival, inTown, reverseChoice, why,
      huntArea: (revival || inTown) && !(reverseChoice === TOWN_REVERSE.death && this.deathPoint) && Hunt.cfg().center ? { center: { ...Hunt.cfg().center }, radius: Hunt.cfg().radius } : null,
      manualAt: Manual.lastAt, character: World.charName, petRef: Loot.pet()?.rec.refObjId,
      config: JSON.stringify(this.cfg()), leveling: !!Leveling.cfg().on, supplies: this.supplies(), sellFirst: this.sellsBag() };
    Leveling.begin(this.trip);
    Hunt.targetGid = Hunt.lootGid = 0;
    // Bag selling reads codenames from the item catalogue: start loading it now, well before the merchant.
    if (this.trip.sellFirst) Loot.ensureCatalogue();
    // Stop the worker's repeating attack/movement as well as the bot's next tick.
    // Pending inventory work still settles before item-use is admitted below.
    this.trip.haltSent = Cmd.move(World.pose());
    this.trip.haltAt = now();
    this.trip.haltAttempts = this.trip.haltSent ? 1 : 0;
    // Started in town: skip the return scroll and go straight to the services.
    if (inTown) { this.arrived(); return; }
    if (revival) this.enter('revive-arrival');
    else this.message = 'Using return scroll; recall must be bound to your town.';
  },
  arrived() {
    const t = this.trip, full = World.freeBagSlots() < 1;
    t.scrollAttempts = 0; t.scrollRequest = null;
    // With bag selling on, the trip sells first, so a full bag can still make room for refills.
    // A full bag with something of its own the warehouse takes (pet loot needs a free slot first) is not a dead end: the warehouse goes first and makes the room.
    if (full && !t.sellFirst && !(this.cfg().storage && World.items().some(i => this.depositItem(i, true) || this.stone(i)))) return this.fail('Returned to town; free a character bag slot for storage and refills.');
    // Said up front: a bag that nothing here can empty ends the trip after the services, which otherwise looks like a
    // stop for no reason once the pet is empty. The trip still runs; the pet loot is worth selling.
    if (World.freeBagSlots() <= 1 && !this.bagClearable()) {
      this.message = 'Town: the bag is nearly full and nothing in it is sold or stored, so the trip stops after the services. To keep looping: ' + this.bagHint();
      Log.warn(this.message); UI.toast(this.message, 'warn', 10000);
    }
    t.order = this.order(full);
    // A dead pet is brought back first, before the services, so it carries loot again for the rest of the trip.
    if (this.cfg().revivePet && this.deadCollar() && this.grass()) { this.enter('pet-revive'); return; }
    this.enter(this.firstStop());
  },
  // The first stop of a trip. With zero-setup leveling the way back is a walk, so a trip whose services
  // all have nothing to do has an empty order: it goes straight on to the way back, not to a stop that does not exist.
  firstStop() { const t = this.trip; return t.order[0] ? 'walk-' + t.order[0] : this.closeNext('close-'); },
  // The services in visiting order. The potion merchant is always the last stop, so the reverse scroll is used right
  // there, as NIX Deck does (live 2026-12-02: in Jangan the walk from the potion merchant to the smith crossed the plaza
  // and players saw the trip stall at the fountain). A full bag with bag selling on sells before the warehouse: pet
  // loot reaches the warehouse through a free bag slot.
  order(full) {
    const order = this.trip?.sellFirst && full ? ['smith', 'storage', 'vendor'] : ['storage', 'smith', 'vendor'];
    // Zero-setup leveling adds the armour and accessory merchants before the way back, when it buys there.
    order.push(...['armor', 'accessory'].filter(role => this.trip?.shops?.[role]));
    const route = order.filter(role => role !== 'storage' || this.cfg().storage);
    // A service with nothing to do is not walked to (the warehouse on a trip that only buys gear, say).
    const skipped = route.filter(role => !this.needs(role));
    if (skipped.length) Log.info('Town: nothing to do at the ' + skipped.map(r => this.role(r)).join(', ') + '; skipped.');
    return route.filter(role => !skipped.includes(role));
  },
  // Whether a service has work this trip, from what the bag and pet hold now. Anything that cannot be read counts as
  // work: a wasted walk is better than a skipped repair.
  needs(role) {
    const t = this.trip, pet = Loot.pet(), bag = World.items(), petItems = pet?.rec.inventory || [];
    try {
      if (role === 'storage') return bag.some(i => this.depositItem(i, true) || this.stone(i)) || petItems.some(i => this.eligible(i)) ||
        Equip.on() && !!Equip.pick();
      if (role === 'vendor') {
        const scrolls = bag.filter(i => (i.typeFlags & 0xfffc) === 0x09ec).reduce((n, i) => n + (i.quantity ?? 1), 0);
        return (t?.supplies || this.supplies()).some(s => Restock.count(s.refObjId) < s.target) || scrolls < 2;
      }
      if (role === 'smith') return petItems.some(i => this.sellable(i)) || !!t?.sellFirst && bag.some(i => this.sellableBag(i)) ||
        !!this.cfg().sellExcess && !!this.excess() || this.ammoSupplies().some(s => this.ammoCount(s.refObjId) < s.target) ||
        this.damaged().length > 0 || Leveling.wants(t || {}, 'smith').length > 0;
    } catch { return true; }
    return true;
  },
  // The service to walk to after closing a window. After the last one: the reverse scroll, used where the character stands;
  // without one, first an Item mall purchase when that switch is on, otherwise the walk back.
  closeNext(phase) {
    const order = this.trip?.order || this.order(false), role = phase.replace(/^close-/, ''), at = order.indexOf(role), next = at < 0 ? undefined : order[at + 1];
    if (next) return 'walk-' + next;
    if (this.reverses()) return 'reverse';
    return !this.walks() && !this.trip?.recovery && !MallBuyer.reverseBlocked() ? 'mall-reverse' : 'leave';
  },
  // Standing in town with the services done and no reverse scroll: order one from the Item mall, then reverse.
  // Anything that stops the purchase (no offer, budget, wallet, refusal, slow delivery) walks back instead.
  mallReverse() {
    const t = this.trip, result = MallBuyer.townReverse(t.at);
    if (result === 'done' || this.reverses()) { Log.info('Town: Reverse Return Scroll bought from the Item mall.'); this.enter('reverse'); return; }
    if (result === 'wait') { this.message = 'Buying a Reverse Return Scroll from the Item mall.'; return; }
    this.message = result + ' Walking back to the hunting spot.';
    Log.info('Town: ' + this.message);
    UI.toast(this.message, 'warn', 6000);
    this.enter('leave');
  },
  // A supply the merchant does not sell, or the gold did not cover, was skipped on purpose and is not a reason to stop.
  supplyShort(t) { return t.supplies.some(s => !t.buySkipped?.includes(s.refObjId) && Restock.count(s.refObjId) < s.target); },
  // Walk back instead of reversing: the trip ends here and WalkBack, which resumes hunting on arrival, takes over.
  // A trapped-character recovery trip stops in town instead, as it does before a reverse (lean-trap.js).
  leave() {
    const t = this.trip, gp = World.gp;
    if (t.recovery) {
      this.trip = null;
      Hunt.stop('Recovery town services completed. Check the hunting spot before returning.');
      return;
    }
    if (gp.inventoryPending || World.isCasting()) return;
    if (this.supplyShort(t) || this.damaged().length || !t.revival && !this.scroll(0x09ec)) return this.fail('Final supply, repair or travel-scroll check failed.');
    if (World.freeBagSlots() <= 1) return this.fail(this.bagFullStop());
    if (!Hunt.cfg().center) return this.fail('No saved hunting spot to walk back to.');
    this.trip = null; Hunt.targetGid = Hunt.lootGid = 0; this.restartClocks();
    // Zero-setup leveling moving to the next town: from here to its world statue instead of back to the spot.
    if (t.move && Leveling.startMove(t.move)) { this.message = 'Town service complete; moving to the next town.'; return; }
    WalkBack.start(true);
    if (!WalkBack.active && !Travel.active) { this.message = 'Town cycle stopped: the walk back to the hunting spot did not start.'; Hunt.stop(this.message); return; }
    this.message = 'Town service complete; walking back to the hunting spot.';
    Log.info(this.message); UI.toast(this.message);
  },
  enter(phase) {
    const t = this.trip;
    t.phase = phase; t.at = now(); t.sent = false; t.pending = null; t.transition = false;
    t.travel = null; t.lastPose = null; t.progressAt = now(); t.movedAt = -Infinity; t.retryAt = 0; t.stall = null; t.avoid = [];
    this.message = 'Town cycle: ' + phase;
  },
  // Plain wording for the service being approached (never an NPC name), for messages and bug reports.
  role(phase) { return { storage: 'warehouse', vendor: 'potion merchant', smith: 'repair merchant', armor: 'armour merchant', accessory: 'accessory merchant', arrival: 'town start' }[String(phase).replace(/^(walk|open|close)-/, '')] || 'service point'; },
  viaArrival() {
    const t = this.trip, c = this.cfg();
    if (t.phase === 'walk-arrival') {
      this.enter(t.resume);
      this.message = 'Town cycle: the town start is out of reach too; trying the ' + this.role(t.phase) + ' again.';
      Log.info(this.message);
      return true;
    }
    if (!c.arrival || t.viaArrival === t.phase || !(dist2D(World.pose(), c.arrival) > 60)) return false;
    const resume = t.phase;
    this.enter('walk-arrival');
    t.resume = t.viaArrival = resume;
    this.message = 'Town cycle: no way to the ' + this.role(resume) + ' from here; going to the town start first.';
    Log.info(this.message);
    return true;
  },
  walk(dest) {
    const t = this.trip, pose = World.pose();
    // Permit a reachable nearby approach, but always stay in service range.
    const radius = Math.max(0, Math.min(60, 190 - dist2D(dest, dest.npc || dest)));
    if (dist2D(pose, dest) <= Math.max(12, radius) && dist2D(pose, dest.npc || dest) <= 200) {
      // A spot that replaced a blocked saved one and got the character here is kept for the next trips.
      const role = t.phase.slice(5), swapped = t.stand?.[role];
      if (swapped && dest === swapped && this.cfg()[role]) { this.cfg()[role] = { ...swapped }; Settings.saveProfile(); t.config = JSON.stringify(this.cfg()); Log.info('Town: the saved spot of the ' + this.role(t.phase) + ' was replaced by one that works.'); }
      return true;
    }
    if (!Number.isFinite(dist2D(pose, dest))) { this.fail('Town service is in another world.'); return false; }
    if (!t.lastPose || dist2D(t.lastPose, pose) > 3) { t.lastPose = { ...pose }; t.progressAt = now(); }
    if (now() < t.retryAt) return false;
    if (now() - t.progressAt > 20000) {
      t.travel = null; t.retryAt = now() + 5000; t.progressAt = now();
      this.message = 'Town movement to the ' + this.role(t.phase) + ': blocked route (no progress for 20 s); retrying.';
      return false;
    }
    if (!World.isSitting() && Navigation.watch(t, pose, t.movedAt, t.travel?.route[t.travel.index] || dest) === 'giveup') {
      if (this.viaArrival()) return false;
      const role = t.phase.slice(5);
      if (role !== 'arrival' && this.nextStand(role, dest)) {
        t.travel = null; t.stall = null; t.avoid = []; t.progressAt = now();
        this.message = 'Town movement to the ' + this.role(t.phase) + ': blocked, trying another spot beside the merchant.';
        Log.info(this.message); UI.toast(this.message, 'warn', 4000);
        return false;
      }
      // The warehouse is optional: a blocked walk to it skips the deposit so the potions, repairs and the way back still happen.
      if (t.phase === 'walk-storage') {
        this.enter(this.closeNext('close-storage'));
        this.message = 'Warehouse skipped: blocked on the way, I could not walk around the obstacle.';
        UI.toast(this.message, 'warn', 6000);
        return false;
      }
      this.fail('Blocked on the way to the ' + this.role(t.phase) + '; I could not walk around the obstacle.');
      return false;
    }
    const step = Navigation.next(t, dest, false, radius);
    if (step.error && !step.waiting && this.viaArrival()) return false;
    if (step.waiting || step.error) {
      t.travel = null; t.retryAt = now() + 5000; t.progressAt = now();
      this.message = 'Town movement to the ' + this.role(t.phase) + ': waiting; retrying collision route. ' + (step.error || 'Waiting for collision coverage.');
      return false;
    }
    this.message = 'Town cycle: walking to the ' + this.role(t.phase);
    if (!step.point || now() - t.movedAt < 1000 || World.gp.inventoryPending) return false;
    if (World.isSitting()) { if (Cmd.action(1000)) t.movedAt = now(); }
    else if (Cmd.move(step.point)) t.movedAt = now();
    return false;
  },
  // A saved service, or a merchant only this trip visits (zero-setup leveling's armour and accessory merchants).
  point(role) { return this.trip?.stand?.[role] || this.cfg()[role] || this.trip?.shops?.[role] || null; },
  // The standing point of a service was blocked (the saved one can be a spot the first trip never verified, inside a
  // forge or a fence): try another place around the merchant, nearest to the way in first, a few times, before giving up.
  // Returns true when there is a new point to walk to. One that gets the character to the merchant is saved.
  nextStand(role, dest) {
    const t = this.trip, npc = dest.npc || dest, tried = (t.tried ||= {})[role] ||= [{ ...dest }];
    if (tried.length > 6) return false;
    const from = this.cfg().arrival || World.pose(), toward = regionDelta(npc, from) || [1, 0], base = Math.atan2(toward[1], toward[0]);
    let pick = null;
    for (const distance of [30, 50, 70, 90]) for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, Math.PI]) {
      const angle = base + turn, x = npc.x + Math.cos(angle) * distance, z = npc.z + Math.sin(angle) * distance;
      const sx = Math.floor(x / SECTOR), sz = Math.floor(z / SECTOR);
      const point = { regionId: ((npc.regionId & 255) + sx) | (((npc.regionId >>> 8) + sz) << 8), x: x - sx * SECTOR, y: npc.y, z: z - sz * SECTOR };
      if (tried.some(p => dist2D(p, point) < 30)) continue;
      const local = Navigation.scene && Navigation.local(point);
      if (local && !Navigation.open(local.x, local.z)) continue;
      pick = point; break;
    }
    if (!pick) return false;
    tried.push(pick);
    (t.stand ||= {})[role] = { ...dest, ...pick, npc: { ...npc } };
    return true;
  },
  serviceEntity(role, entity) { return !!entity && (entity.kind === 'npc' || role === 'gate' && entity.kind === 'teleport'); },
  npc(role) {
    const saved = this.point(role);
    if (!saved) return null;
    return [...World.ents.values()].find(e => this.serviceEntity(role, e) && e.refObjId === saved.refObjId && dist2D(e, saved.npc || saved) < 100);
  },
  open(role, kind) {
    const t = this.trip, gp = World.gp, npc = this.npc(role);
    if (now() - t.at > 15000) { this.openFailed(role, 'Could not open ' + role + '.'); return false; }
    if (!npc || gp.targetPending || gp.inventoryPending) return false;
    if (gp.target !== npc.gid) {
      if (t.sent) { this.openFailed(role, 'Town NPC selection changed.'); return false; }
      if (Cmd.spaced('select')) Cmd.select(npc.gid);
      return false;
    }
    const caps = { storage: 4, vendor: 1, smith: 8, armor: 1, accessory: 1 };
    if (!(gp.targetCapabilities & caps[role])) { this.fail('Selected NPC does not offer ' + role + '.'); return false; }
    if (!t.sent) {
      t.revision = gp.shopCompletionRevision;
      if (Cmd.raw({ kind, gid: npc.gid }, 'Town: open ' + role)) t.sent = true;
      return false;
    }
    if (role === 'storage') return gp.storage?.phase === 'open' && !gp.storage.guild && gp.storage.npc === npc.gid;
    return gp.shop?.npc === npc.gid && gp.shopCompletionRevision !== t.revision;
  },
  // Opening changes nothing in the bag, so unlike a stalled transaction it is safe to try again.
  openFailed(role, reason) {
    const t = this.trip, tries = t.openTries = t.openTries || {};
    tries[role] = (tries[role] || 0) + 1;
    if (tries[role] >= TOWN_OPEN_TRIES) return this.fail(reason);
    this.enter('service-wait');
    t.resume = 'walk-' + role;
    this.message = 'Town cycle: the ' + this.role(role) + ' did not open; the town may still be loading. Waiting a minute (try ' + (tries[role] + 1) + ' of ' + TOWN_OPEN_TRIES + ' next).';
    Log.warn(this.message);
  },
  serviceWait() {
    const t = this.trip, gp = World.gp, npc = this.npc(t.resume.slice(5));
    // Nothing may stay open for the retry, and that includes an answer that only arrives during the wait.
    if ((gp.storage || Restock.activeShop() || npc && gp.target === npc.gid) && !gp.inventoryPending && now() >= t.retryAt && Cmd.raw({ kind: 'npc-close' }, 'Town: close NPC before trying again')) t.retryAt = now() + 5000;
    if (now() - t.at >= TOWN_OPEN_WAIT_MS) this.enter(t.resume);
  },
  close(next) {
    const t = this.trip, gp = World.gp;
    if (gp.inventoryPending) return;
    if (!t.sent) { if (Cmd.raw({ kind: 'npc-close' }, 'Town: close NPC')) t.sent = true; return; }
    if (!gp.target && !gp.storage) this.enter(next);
  },
  pendingDone(check) {
    const t = this.trip, p = t.pending;
    if (!p) return true;
    if (World.gp.inventoryPending || now() - p.at < 500) {
      if (now() - p.at > 15000) this.stalled('Inventory transaction timed out.');
      return false;
    }
    if (check(p)) {
      Activity.emit({ category: 'town', code: 'inventory-confirmed', text: 'Town ' + t.phase + ': inventory result observed.', outcome: 'confirmed', operationId: Activity.contexts.town?.id, details: { quantity: p.quantity } });
      t.pending = null; return true;
    }
    if (World.gp.error) this.fail(World.gp.error);
    else if (now() - p.at > 15000) this.stalled('Transaction was not confirmed.');
    return false;
  },
  // A transaction the game never answered. Sending it again could sell or buy twice, so nothing is repeated: the trip
  // waits for the game to settle, closes the window and starts this service over from what the bag and pet hold now.
  // A game that never settles is reloaded, and the reconnect picks the trip up after it. A second stall in the same
  // trip stops it, as before.
  stalled(reason) {
    const t = this.trip, service = TOWN_SERVICE_OF[t.phase], lost = t.pending;
    if (!service || t.stalls) return this.fail(reason + ' No repeat command sent.');
    t.stalls = 1;
    this.enter('settle');
    t.resume = 'walk-' + service; t.lost = lost;
    this.message = 'Town cycle: ' + reason + ' Nothing is sent again; waiting for the game, then starting the ' + this.role(service) + ' over.';
    Log.warn(this.message);
  },
  settle() {
    const t = this.trip, gp = World.gp;
    if (gp.inventoryPending) {
      if (now() - t.at < TOWN_SETTLE_MS) { this.message = 'Town cycle: waiting for the game to finish the last inventory action.'; return; }
      let last = 0;
      try { last = Number(window.localStorage.getItem(TOWN_STALL_KEY)) || 0; } catch {}
      if (Date.now() - last < TOWN_STALL_RELOAD_GAP_MS) return this.fail('The game did not finish an inventory action, again after a reload. Reload the game and check the bag.');
      try { window.localStorage.setItem(TOWN_STALL_KEY, String(Date.now())); } catch {}
      Log.warn('Town cycle: the game did not finish an inventory action in a minute; reloading the page.');
      this.trip = null;
      if (!Reconnect.reloadPage()) this.fail('The game did not finish an inventory action, and the page is not reloaded again.');
      return;
    }
    if (Restock.activeShop() || gp.storage) {
      if (!t.sent) { if (Cmd.raw({ kind: 'npc-close' }, 'Town: close NPC after a stalled transaction')) { t.sent = true; t.at = now(); } }
      else if (now() - t.at > 15000) this.fail('NPC window did not close after a stalled transaction.');
      return;
    }
    // A pet item whose move to the bag never happened is still in the pet: the warehouse picks it from there again.
    // An item whose deposit never happened is still in the bag: it is deposited first, as pet loot staged there would be.
    const bag = World.items(), inBag = (slot, ref) => bag.some(i => i.slot === slot && i.refObjId === ref), lost = t.lost;
    if (t.staged && !inBag(t.staged.slot, t.staged.ref)) t.staged = null;
    if (lost?.kind === 'store' && inBag(lost.source, lost.ref)) t.staged = { slot: lost.source, ref: lost.ref };
    Log.info('Town cycle: the game has settled; starting the ' + this.role(t.resume) + ' over.');
    this.enter(t.resume);
  },
  store() {
    const t = this.trip, gp = World.gp, st = gp.storage;
    if (!st || st.guild || st.phase !== 'open' || gp.target !== st.npc) return this.fail('Warehouse closed or selection changed.');
    const pet = Loot.pet();
    if (t.petRef && (!pet || pet.rec.refObjId !== t.petRef)) return this.fail('Pickup pet is missing or changed.');
    // Better carried gear is worn here, while the warehouse is open, so the replaced piece can be stored at once.
    if (Equip.step(t)) return;
    if (!this.pendingDone(p => {
      if (p.kind === 'pet') return !pet.rec.inventory.some(i => i.slot === p.source && i.refObjId === p.ref) && World.items().some(i => i.slot === p.destination && i.refObjId === p.ref && (i.quantity ?? 1) === p.quantity);
      return !World.items().some(i => i.slot === p.source && i.refObjId === p.ref) && st.items.some(i => i.slot === p.destination && i.refObjId === p.ref && (i.quantity ?? 1) === p.quantity);
    }) || !this.trip || gp.inventoryPending) return;
    const bagItem = t.staged ? World.items().find(i => i.slot === t.staged.slot && i.refObjId === t.staged.ref) : null;
    if (t.staged && !bagItem) return this.fail('Staged pet item changed unexpectedly.');
    // Gear the character picked up is deposited straight from the bag, then pet loot is staged through it.
    const bagSox = bagItem ? null : World.items().find(i => this.depositItem(i, true) || this.stone(i) || t.equippedOut?.includes(BuffGear.key(i)));
    const direct = bagItem || bagSox;
    const item = direct || pet?.rec.inventory.find(i => this.eligible(i));
    if (!item) {
      this.enter('close-storage'); return;
    }
    const destination = this.free(st.items, 0, st.capacity);
    if (destination === null) return this.fail('Storage is full.');
    let command, pending;
    if (direct) {
      command = { kind: 'storage-move', move: { type: 2, source: item.slot, destination, quantity: 0, gold: 0 } };
      pending = { kind: 'store', source: item.slot, destination, ref: item.refObjId, quantity: item.quantity ?? 1 };
    } else {
      const slot = this.free(gp.inventory, gp.equipmentSlotCount || 13, gp.inventorySlotCount);
      if (slot === null) return this.fail('No temporary character bag slot for pet transfer.');
      command = { kind: 'cos-transfer', gid: pet.rec.gid, toCos: false, source: item.slot, destination: slot };
      pending = { kind: 'pet', source: item.slot, destination: slot, ref: item.refObjId, quantity: item.quantity ?? 1 };
    }
    if (Cmd.raw(command, direct ? 'Town: deposit item' : 'Town: move selected pet loot')) {
      t.pending = { ...pending, at: now() };
      t.staged = direct ? null : { slot: pending.destination, ref: pending.ref };
    }
  },
  // The surplus of a supply this profile restocks, above its refill target, from the character bag.
  // Stacks the merchant refused are left alone; the sale itself is a partial one, bounded by the surplus.
  excess() {
    const t = this.trip;
    for (const s of t.supplies || []) {
      if (!s.on || !s.refObjId || !Number.isInteger(s.target)) continue;
      const count = Restock.count(s.refObjId);
      if (count <= s.target) continue;
      const stack = World.items().filter(i => i.refObjId === s.refObjId && !t.unsold?.includes('bag:' + i.slot + ':' + i.refObjId))
        .sort((a, b) => (b.quantity ?? 1) - (a.quantity ?? 1))[0];
      if (!stack) continue;
      return { kind: s.kind, stack, quantity: Math.min(stack.quantity ?? 1, count - s.target) };
    }
    return null;
  },
  sell() {
    const t = this.trip, gp = World.gp, pet = Loot.pet();
    if (!Restock.activeShop() || gp.shop.npc !== this.npc('smith')?.gid || gp.shop.error) return this.fail(gp.shop?.error || 'Weapon merchant selection changed.');
    if (t.petRef && (!pet || pet.rec.refObjId !== t.petRef)) return this.fail('Pickup pet is missing or changed.');
    if (t.salePetGid && pet?.rec.gid !== t.salePetGid) return this.fail('Pickup pet changed during selling.');
    // A refused sale leaves the item where it was. Skip it and sell the rest: one item the merchant will not take
    // must not end the trip. A refused pet-to-bag move leaves the item in the pet, handled the same way.
    const p = t.pending;
    if (p && gp.error && !gp.inventoryPending && now() - p.at >= 500 &&
        (p.bag ? World.items() : pet?.rec.inventory || []).some(i => i.slot === p.source && i.refObjId === p.ref)) {
      (t.unsold ||= []).push((p.bag ? 'bag:' : 'pet:') + p.source + ':' + p.ref);
      Activity.emit({ category: 'town', code: 'sale-refused', level: 'warn', text: 'Town sell: merchant refused an item (' + gp.error + '); skipped.', userText: 'The merchant refused one item; it was kept and selling continued.', outcome: 'refused', operationId: Activity.contexts.town?.id });
      t.pending = null;
      if (p.stage) t.staged = null;
    }
    if (!this.pendingDone(p => p.excess ? Restock.count(p.ref) <= p.before - p.quantity
      : p.stage ? World.items().some(i => i.slot === p.destination && i.refObjId === p.ref) && !(pet?.rec.inventory || []).some(i => i.slot === p.source && i.refObjId === p.ref)
      : !World.items().some(i => i.slot === p.source && i.refObjId === p.ref)) || !this.trip || gp.inventoryPending) return;
    const unsold = (where, i) => t.unsold?.includes(where + i.slot + ':' + i.refObjId);
    // The server refuses selling straight from the pet inventory (native notice UIIT_MSG_COSPETERR_CANT_TRADE):
    // pet loot moves to a free bag slot first, then sells from the bag like any other item. With bag selling on, the
    // bag sells before the pet, so a full bag frees the slots that pet loot has to pass through.
    const staged = t.staged ? World.items().find(i => i.slot === t.staged.slot && i.refObjId === t.staged.ref) : null;
    if (t.staged && !staged) return this.fail('Staged pet item changed unexpectedly.');
    const bagItem = staged || (t.sellFirst ? World.items().find(i => this.sellableBag(i) && !unsold('bag:', i)) : null);
    const petItem = bagItem ? null : pet?.rec.inventory.find(i => this.sellable(i) && !unsold('pet:', i));
    const item = bagItem || null;
    if (petItem && !item) {
      const slot = this.free(gp.inventory, gp.equipmentSlotCount || 13, gp.inventorySlotCount);
      if (slot === null) {
        // Like protected items: no bag room to bring pet loot through is not a failure; the trip carries on.
        this.message = 'Town sell: no free bag slot for pet loot; it stays in the pet for now.';
        Log.warn(this.message);
        this.afterSell(); return;
      }
      if (Cmd.raw({ kind: 'cos-transfer', gid: pet.rec.gid, toCos: false, source: petItem.slot, destination: slot }, 'Town: move pet loot to the bag for selling')) {
        t.salePetGid = pet.rec.gid;
        t.pending = { stage: true, source: petItem.slot, destination: slot, ref: petItem.refObjId, quantity: petItem.quantity ?? 1, at: now() };
        t.staged = { slot, ref: petItem.refObjId };
      }
      return;
    }
    if (!item) {
      // Picked-up or overbought supplies crowd the bag: with the switch on, their surplus above the refill
      // target sells here. Only items this profile restocks are ever touched, so nothing else is at risk.
      const excess = this.cfg().sellExcess ? this.excess() : null;
      if (excess) {
        const label = { hp: 'HP potions', mp: 'MP potions', vigor: 'vigor potions', cure: 'pills', reverse: 'reverse scrolls', hgp: 'HGP potions', kit: 'pet kits' }[excess.kind] || excess.kind;
        if (Cmd.raw({ kind: 'shop-sell', slot: excess.stack.slot, quantity: excess.quantity }, 'Town: sell surplus ' + label))
          t.pending = { bag: true, excess: true, source: excess.stack.slot, ref: excess.stack.refObjId, quantity: excess.quantity, before: Restock.count(excess.stack.refObjId), at: now() };
        return;
      }
      // Protected items may still fill the pet; the trip carries on and goes back to hunting rather than stopping in town.
      this.afterSell(); return;
    }
    const quantity = item.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 65535) return this.fail('Invalid item sale quantity.');
    if (Cmd.raw({ kind: 'shop-sell', slot: item.slot, quantity }, staged ? 'Town: sell pet loot from the bag' : 'Town: sell bag item at weapon merchant')) {
      t.pending = { bag: true, source: item.slot, ref: item.refObjId, quantity, at: now() };
      if (staged) t.staged = null;
    }
  },
  // After selling at the weapon merchant: zero-setup leveling's weapon and shield purchases, then ammunition and repair.
  afterSell() {
    const t = this.trip;
    if (Leveling.wants(t, 'smith').length) { this.enter('gear'); t.gearRole = 'smith'; return; }
    this.enter(this.ammoSupplies().length ? 'ammo' : 'repair');
  },
  // Tops up arrows and bolts at the weapon merchant. A shortfall here (not sold, no bag room, no gold) is reported and
  // skipped: the rest of the trip still matters.
  ammo() {
    const t = this.trip, gp = World.gp, shop = Restock.activeShop();
    if (!shop || shop.npc !== this.npc('smith')?.gid || shop.error) return this.fail(shop?.error || 'Weapon merchant selection changed.');
    if (!this.pendingDone(p => this.ammoCount(p.ref) >= p.before + p.quantity) || !this.trip || gp.inventoryPending) return;
    t.ammoSkipped ||= [];
    const skip = (s, why) => { t.ammoSkipped.push(s.kind); this.message = `Ammunition: no ${s.kind}s bought, ${why}.`; UI.toast(this.message, 'warn', 6000); };
    const s = this.ammoSupplies().find(s => !t.ammoSkipped.includes(s.kind) && this.ammoCount(s.refObjId) < s.target);
    if (!s) { this.enter('repair'); return; }
    const offer = shop.offers.find(o => o.refObjId === s.refObjId && (o.currency === undefined || o.currency === 1) &&
      (!o.contents?.length || o.contents.length === 1 && o.contents[0].refObjId === o.refObjId && o.contents[0].quantity === 1));
    if (!offer || !(offer.maxStack > 0)) return skip(s, 'this merchant does not sell them');
    const before = this.ammoCount(s.refObjId), room = World.items().filter(i => i.refObjId === s.refObjId).reduce((n, i) => n + Math.max(0, offer.maxStack - (i.quantity ?? 1)), 0);
    const quantity = Math.min(s.target - before, offer.purchaseLimit ?? offer.maxStack, 65535, room + Math.max(0, World.freeBagSlots() - 1) * offer.maxStack);
    if (quantity < 1) return skip(s, 'there is no bag space');
    if (gp.progression?.gold === undefined || toBigInt(offer.price) * BigInt(quantity) > toBigInt(gp.progression.gold)) return skip(s, 'not enough gold');
    if (Cmd.raw({ kind: 'shop-buy', tab: offer.tab, slot: offer.slot, quantity }, 'Town: refill ' + s.kind + 's')) t.pending = { ref: s.refObjId, before, quantity, at: now() };
  },
  // Grass of life works only in town, so the trip does this first. The revival restores the pet but
  // leaves it unsummoned (collar state 3), so the collar is used again to summon it (state 2). A pet
  // that cannot be brought back is never fatal to the trip: the town services continue without it.
  revivePet() {
    const t = this.trip, gp = World.gp;
    const finish = () => { t.petStep = null; this.enter(this.firstStop()); };
    const giveUp = (text, stepName) => {
      t.petStep = null; this.petReviveFailedAt = now();
      this.enter(this.firstStop());
      this.message = text; Log.warn(text); UI.toast(text, 'warn', 6000);
      Activity.emit({ category: 'town', code: 'pet-revive-failed', text, outcome: 'refused', details: { step: stepName } });
    };
    if (gp.inventoryPending || World.isCasting()) return;
    const step = t.petStep;
    if (step && now() - step.at > 12000) return giveUp(step.step === 'grass' ? 'The Grass of life was not accepted; the pet stays dead.' : 'The pet was revived but could not be summoned again.', step.step);
    if (step?.step === 'grass') {
      // A vanished collar is not a success (a bag re-sort or stale slot would fake one): the collar must be
      // there with its state off dead, or the grass stack must have shrunk under it.
      const collar = (gp.inventory || []).find(i => i.slot === step.slot), grass = (gp.inventory || []).find(i => i.slot === step.grassSlot);
      if (collar && (collar.summon?.state !== 4 || (grass?.quantity ?? 0) < step.grassQty)) {
        Activity.emit({ category: 'town', code: 'pet-revived', text: 'A dead pet was revived with a Grass of life.', outcome: 'confirmed', details: { slot: step.slot } });
        t.petStep = { step: 'summon', slot: step.slot, petRef: step.petRef, at: now() };
      }
      return;
    }
    if (step?.step === 'summon') {
      const collar = (gp.inventory || []).find(i => i.slot === step.slot);
      const alive = collar?.summon?.state === 2 || (gp.cosRecords || []).some(r => r && !r.dead && r.hp > 0 && r.refObjId === step.petRef);
      if (alive) {
        this.message = 'The pet is back.';
        Log.info(this.message);
        Activity.emit({ category: 'town', code: 'pet-summoned', text: 'The revived pet was summoned again.', outcome: 'confirmed', details: { slot: step.slot } });
        return finish();
      }
      if (!step.sent && Cmd.itemUse(step.slot)) { step.sent = true; step.at = now(); }
      return;
    }
    const collar = this.deadCollar(), grass = this.grass();
    if (!collar) return finish();
    if (!grass) return giveUp('No Grass of life in the bag; the pet stays dead.', 'grass');
    if (Cmd.itemUseOnDeadPet(grass.slot, collar.slot)) t.petStep = { step: 'grass', slot: collar.slot, grassSlot: grass.slot, grassQty: grass.quantity ?? 1, petRef: collar.summon?.refObjId, at: now() };
  },
  buy() {
    const t = this.trip, gp = World.gp, shop = Restock.activeShop();
    if (!shop || shop.npc !== this.npc('vendor')?.gid || shop.error) return this.fail(shop?.error || 'Potion merchant selection changed.');
    if (!this.pendingDone(p => Restock.count(p.ref) >= p.before + p.quantity) || !this.trip || gp.inventoryPending) return;
    t.buySkipped ||= [];
    let s = t.supplies.find(s => !t.buySkipped.includes(s.refObjId) && Restock.count(s.refObjId) < s.target);
    if (!s) {
      // Refill held travel scrolls from gold offers only. Never buy from Item Mall. A missing reverse scroll is not an
      // error: the trip walks back instead.
      for (const type of this.walks() ? [0x09ec] : [0x09ec, 0x19ec]) {
        const count = World.items().filter(i => (i.typeFlags & 0xfffc) === type).reduce((n, i) => n + (i.quantity ?? 1), 0);
        if (count >= 2) continue;
        const offer = shop.offers.find(o => (o.currency === undefined || o.currency === 1) &&
          (o.items || o.previews || []).some(i => i.refObjId === o.refObjId && (i.typeFlags & 0xfffc) === type) &&
          (!o.contents?.length || o.contents.length === 1 && o.contents[0].refObjId === o.refObjId && o.contents[0].quantity === 1));
        if (offer) { s = { kind: 'scroll', refObjId: offer.refObjId, target: Restock.count(offer.refObjId) + 2 - count }; break; }
        if (!count && type === 0x09ec) return this.fail('Travel scrolls unavailable at this merchant. Carry spares.');
      }
    }
    if (!s) { this.enter('close-vendor'); return; }
    const offer = shop.offers.find(o => o.refObjId === s.refObjId && (s.kind === 'scroll' || Restock.offerKind(o) === s.kind));
    if (!offer && (s.kind === 'hp' || s.kind === 'mp')) {
      // No X-Large here: buy the largest potion of this kind the merchant sells instead of stopping the town cycle.
      const price = o => toBigInt(o.price);
      const best = shop.offers.filter(o => Restock.offerKind(o) === s.kind && o.maxStack > 0).sort((x, y) => price(y) > price(x) ? 1 : price(y) < price(x) ? -1 : 0)[0];
      if (best) { this.tier[s.kind] = s.refObjId = best.refObjId; return; }
    }
    if (!offer || !(offer.maxStack > 0)) {
      // Pet supplies are a convenience here: a merchant without them must not stop the town trip, and must
      // not re-trigger one either: the supply is remembered as unbuyable until the merchant is re-recorded.
      if (s.kind === 'hgp' || s.kind === 'kit' || s.kind === 'reverse') { t.buySkipped.push(s.refObjId); Restock.unbuyable.add(s.refObjId); this.message = 'This merchant does not sell ' + (s.kind === 'hgp' ? 'HGP recovery potions' : s.kind === 'kit' ? 'pet recovery kits' : 'Reverse Return Scrolls') + '; skipped them for this session.'; UI.toast(this.message, 'warn', 6000); return; }
      return this.fail(s.kind === 'scroll' ? 'Selected scroll is unavailable here.' : s.kind === 'cure' ? 'Special Universal Pill (small) is unavailable here.' : s.kind === 'vigor' ? 'The selected vigor potion size is unavailable here; choose another size in Supplies.' : 'X-Large ' + s.kind.toUpperCase() + ' potion is unavailable here.');
    }
    const before = Restock.count(s.refObjId), room = World.items().filter(i => i.refObjId === s.refObjId).reduce((n, i) => n + Math.max(0, offer.maxStack - (i.quantity ?? 1)), 0);
    let quantity = Math.min(s.target - before, offer.purchaseLimit ?? offer.maxStack, 65535, room + Math.max(0, World.freeBagSlots() - 1) * offer.maxStack);
    if (quantity < 1) return this.fail('Not enough bag space for refill and a spare transfer slot.');
    if (gp.progression?.gold === undefined) return this.fail('Not enough gold for potion refill.');
    // Short on gold: buy what the gold covers and carry on, instead of ending the trip in the shop.
    const price = toBigInt(offer.price), gold = toBigInt(gp.progression.gold);
    if (price > 0n && price * BigInt(quantity) > gold) quantity = Number(gold / price);
    if (quantity < 1) {
      if (before > 0) { t.buySkipped.push(s.refObjId); if (s.kind === 'hgp') Restock.unbuyable.add(s.refObjId); this.message = 'Not enough gold to top up ' + s.kind + '; buying what is left.'; UI.toast(this.message, 'warn', 6000); return; }
      return this.fail('Not enough gold for potion refill.');
    }
    if (Cmd.raw({ kind: 'shop-buy', tab: offer.tab, slot: offer.slot, quantity }, 'Town: refill ' + s.kind)) t.pending = { ref: s.refObjId, before, quantity, at: now() };
  },
  // The item's magic options as { name, amount }; options whose reference is not loaded yet are left out.
  options(item) {
    const out = [];
    for (const encoded of item.magic || []) {
      const bits = toBigInt(encoded), r = item.magicReferences?.find(r => r.paramId === Number(bits & 65535n));
      if (r) out.push({ name: r.optionName, amount: Number(bits >> 32n) & 0xffffffff });
    }
    return out;
  },
  // The server's maximum (combat.EquipmentMaxDurability): the variance base, then base + trunc(sum / 100 * base) in
  // floating point, as the server computes it. Exact integer maths read one point higher for some items, and a
  // repaired item then never reached the bot's target.
  maximum(item) {
    const f = item.tooltip?.fields;
    if (!f || !Number.isFinite(f.varianceIntMin1c0) || !Number.isFinite(f.varianceIntMax1c4) || item.variance === undefined) return null;
    const lo = Math.max(1, f.varianceIntMin1c0), hi = Math.max(lo, f.varianceIntMax1c4);
    const base = Math.trunc((hi - lo) * Number(toBigInt(item.variance) & 31n) / 31 + lo + .5);
    let sum = 0;
    for (const o of this.options(item)) {
      if (o.name === 'MATTR_DUR' || o.name === 'MATTR_NOT_REPARABLE') sum += o.amount;
      if (o.name === 'MATTR_DEC_MAXDUR') sum -= o.amount;
    }
    return Math.max(1, base + Math.trunc(sum / 100 * base));
  },
  // What the smith will repair (the server's itemRepairable): repairable equipment that is not an accessory or a
  // job suit, with no "not repairable" option and, with a repair-count option, more than one repair left. Anything
  // else is skipped by "repair all", so counting it made every town trip end in "Repairs were not confirmed".
  repairable(item) {
    const family = (item.typeFlags >>> 7) & 15;
    if (!ItemType.isEquipment(item.typeFlags) || !item.tooltip?.fields?.canRepair || family === 5 || family === 12 || family === 7) return false;
    return !this.options(item).some(o => o.name === 'MATTR_NOT_REPARABLE' || o.name === 'MATTR_REPAIR' && o.amount <= 1);
  },
  damaged() {
    const result = [];
    for (const i of World.gp.inventory || []) {
      if (!ItemType.isEquipment(i.typeFlags) || i.durability === undefined) continue;
      if (!i.tooltip?.fields) throw Error('Missing equipment repair metadata.');
      if (!this.repairable(i)) continue;
      const max = this.maximum(i);
      if (max === null) throw Error('Missing equipment maximum durability.');
      if (i.durability < max) result.push({ slot: i.slot, ref: i.refObjId, max });
    }
    return result;
  },
  repair() {
    const t = this.trip, gp = World.gp;
    if (!Restock.activeShop() || gp.shop.npc !== this.npc('smith')?.gid) return this.fail('Smith selection changed.');
    if (!t.sent) {
      const damaged = this.damaged();
      if (!damaged.length) return this.enter('close-smith');
      if (Cmd.raw({ kind: 'shop-repair', mode: 2, slot: 0 }, 'Town: repair equipment')) { t.sent = true; t.repairs = damaged; }
      return;
    }
    if (gp.inventoryPending || now() - t.at < 1000) return;
    if (t.repairs.every(r => gp.inventory.some(i => i.slot === r.slot && i.refObjId === r.ref && i.durability >= r.max))) this.enter('close-smith');
    else if (now() - t.at > 15000) this.fail('Repairs were not confirmed. Check gold and repair restrictions.');
  },
  tick() {
    const c = this.cfg();
    this.watch();
    if (!this.trip) {
      const why = this.blocked() ? '' : this.reason();
      if (!why) return false;
      // With the action set to "next spot", a spot that gives no XP moves hunting to the next level spot instead
      // of starting a town trip; town stays the fallback when the level list has no higher spot left.
      if (c.noXp?.action === 'nextSpot' && why === `no XP for ${c.noXp.minutes} minutes` && LevelSpot.advanceOnNoXp()) { this.restartClocks(); return false; }
      this.begin();
      if (!this.trip) return true;
    }
    const t = this.trip, gp = World.gp;
    if (!c.enabled || !Hunt.running || t.character !== World.charName || t.config !== JSON.stringify(c) || t.leveling !== !!Leveling.cfg().on) { this.fail('Settings or character changed during the trip.'); return true; }
    if (Manual.lastAt !== t.manualAt) { this.fail('Manual control interrupted the trip.'); return true; }
    // Movement may wait indefinitely for collision coverage. Individual service
    // and transaction phases still enforce their own confirmation timeouts.
    if (['recall-wait', 'reverse-wait', 'revive-arrival'].includes(t.phase) && now() - t.at > 90000) { this.fail('Scroll arrival timed out.'); return true; }
    if (!World.inWorld() || !gp?.pose || !World.local()) return true;
    if (World.isDead()) { this.fail('Character died during town service.'); return true; }
    if (['recall-wait', 'reverse-wait'].includes(t.phase) && this.checkScroll()) return true;
    if (t.phase === 'recall' && now() - t.at > 30000) { this.fail('Combat or inventory did not settle before departure.'); return true; }
    // Stopping combat is part of departure, not a best-effort side effect.
    // The initial move may hit Cmd.move's 550 ms rate limit or pending queue.
    // Retry it before waiting for a cast that the worker otherwise repeats.
    if (t.phase === 'recall' && (!t.haltSent || World.isCasting() && now() - t.haltAt >= 1500 && t.haltAttempts < 3)) {
      if (Cmd.move(World.pose())) { t.haltSent = true; t.haltAt = now(); t.haltAttempts++; }
      this.message = 'Town departure: stopping combat before using the return scroll.';
      return true;
    }
    // Arrival confirmation sends no command, so emergency potions cannot
    // keep the controller trapped in travel after the character has arrived.
    if (!['recall-wait', 'reverse-wait', 'revive-arrival'].includes(t.phase) && now() - Potion.lastUse < 350) return true;
    Hunt.state = 'restock';
    if (t.phase === 'recall') {
      if (World.isCasting() || gp.inventoryPending) {
        this.message = 'Town departure reserved; waiting for combat or inventory to settle.';
        return true;
      }
      if (World.isSitting()) { if (Cmd.spaced('action')) Cmd.action(1000); return true; }
      if (World.local()?.mountedOn) { this.fail('Dismount before starting town service.'); return true; }
      const scroll = this.scroll(0x09ec);
      if (!scroll) { this.fail('Return scroll missing.'); return true; }
      if (Cmd.itemUse(scroll.slot)) this.sentScroll(scroll, 'recall-wait');
    } else if (t.phase === 'revive-arrival') {
      if (!gp.inventoryPending && !gp.returnScroll && dist2D(World.pose(), c.arrival) <= clamp(Number(c.arrivalRadius) || 500, 100, 1500)) this.arrived();
      else this.message = 'Waiting for revival at the saved town arrival area.';
    } else if (['recall-wait', 'reverse-wait'].includes(t.phase)) {
      const radius = t.phase === 'recall-wait' ? clamp(Number(c.arrivalRadius) || 500, 100, 1500) : 300;
      // The scroll always lands on the same spot. If the saved arrival point is not it (saved where you happened to
      // stand, say), adopt the spot the character settled on after a confirmed trip, but only in the saved services' town.
      if (t.phase === 'recall-wait' && t.transition && dist2D(World.pose(), c.arrival) > radius && !gp.inventoryPending && !gp.returnScroll) {
        const here = World.pose(), town = this.detect(here), saved = this.detect(c.vendor || c.storage || c.arrival);
        // Landed in another town: the game's return point is there. Leveling takes that town's services (follow);
        // otherwise the trip waits as before.
        if (town && saved && town.key !== saved.key && Leveling.cfg().on) {
          if (!t.landed || dist2D(t.landed.pose, here) > 3) t.landed = { pose: { ...here }, at: now() };
          else if (now() - t.landed.at >= 3000) { t.landed = null; this.follow(here); }
        } else if (!town || !saved || town.key !== saved.key) t.landed = null;
        else if (!t.landed || dist2D(t.landed.pose, here) > 3) t.landed = { pose: { ...here }, at: now() };
        else if (now() - t.landed.at >= 3000) {
          c.arrival = { ...here }; t.config = JSON.stringify(c); t.landed = null; Settings.saveProfile();
          Log.info('Town arrival point updated to where the return scroll landed.');
        }
      }
      const dest = t.phase === 'recall-wait' ? c.arrival : t.origin;
      const distance = dist2D(World.pose(), dest);
      // After death the game's last scroll point need not equal the saved
      // hunt center (or an older remembered scroll point). Accept the saved
      // hunting area too, but only after confirmed, settled world travel.
      const inHuntArea = t.phase === 'reverse-wait' && (t.revival || t.inTown) && t.huntArea &&
        dist2D(World.pose(), t.huntArea.center) <= t.huntArea.radius;
      if (t.transition && (distance <= radius || inHuntArea) && !gp.inventoryPending && !gp.returnScroll) {
        if (t.phase === 'recall-wait') { this.lastScrollPoint = { ...t.origin }; this.arrived(); }
        else {
          if (t.reverseChoice !== TOWN_REVERSE.death) this.lastScrollPoint = { ...World.pose() };
          this.trip = null; Hunt.targetGid = Hunt.lootGid = 0; Hunt.state = 'search'; this.restartClocks();
          this.message = 'Town service complete; hunting resumed.'; UI.toast(this.message);
        }
      } else {
        this.message = !t.transition ? (t.scrollRequest?.accepted ? 'Scroll accepted by game; waiting for travel.' : 'Waiting for game to accept the scroll request.') : gp.inventoryPending || gp.returnScroll
          ? 'Waiting for scroll arrival state to settle.'
          : 'Waiting for arrival area: ' + (Number.isFinite(distance) ? Math.round(distance / 10) + ' m from saved point; tolerance ' + Math.round(radius / 10) + ' m.' : 'saved point is in another world.');
      }
    } else if (t.phase.startsWith('walk-')) {
      const role = t.phase.slice(5);
      if (role === 'arrival') { if (this.walk(c.arrival) && this.trip) this.enter(t.resume); }
      else if (this.walk(this.point(role)) && this.trip) this.enter('open-' + role);
    } else if (t.phase.startsWith('open-')) {
      const role = t.phase.slice(5), kind = role === 'storage' ? 'storage-open' : 'shop-open';
      if (this.open(role, kind) && this.trip) {
        this.enter({ storage: 'store', vendor: 'buy', smith: 'sell', armor: 'gear', accessory: 'gear' }[role]);
        this.trip.gearRole = role;
      }
    } else if (t.phase === 'settle') this.settle();
    else if (t.phase === 'service-wait') this.serviceWait();
    else if (t.phase === 'pet-revive') this.revivePet();
    else if (t.phase === 'store') this.store();
    else if (t.phase === 'buy') this.buy();
    else if (t.phase === 'sell') this.sell();
    else if (t.phase === 'ammo') this.ammo();
    else if (t.phase === 'gear') Leveling.shop(t);
    else if (t.phase === 'repair') this.repair();
    else if (t.phase === 'leave') this.leave();
    else if (t.phase === 'mall-reverse') this.mallReverse();
    else if (t.phase.startsWith('close-')) {
      if (now() - t.at > 15000) this.fail('NPC window did not close.');
      else this.close(this.closeNext(t.phase));
    } else if (t.phase === 'reverse') {
      if (t.recovery) {
        this.trip = null;
        Hunt.stop('Recovery town services completed. Check the hunting spot before returning.');
        return true;
      }
      // A pending inventory or cast that the game never resolves (seen live after a server update) would
      // freeze the trip here forever. Wait it out like the other phases, then stop cleanly — nothing is
      // ever sent twice over an unresolved game state.
      if (gp.inventoryPending || World.isCasting()) {
        if (now() - t.at > 60000) { this.fail('The game stayed busy for a full minute before the return scroll; nothing was sent twice. Reload the game and check the character.'); return true; }
        this.message = 'Waiting for the game to settle before the return scroll.';
        return true;
      }
      if (this.supplyShort(t) || this.damaged().length || !t.revival && !this.scroll(0x09ec) || !this.scroll(0x19ec)) { this.fail('Final supply, repair or travel-scroll check failed.'); return true; }
      if (World.freeBagSlots() <= 1) { this.fail(this.bagFullStop()); return true; }
      // A trip started in town skips the recall and its checks, so they are repeated here.
      if (World.isSitting()) { if (Cmd.spaced('action')) Cmd.action(1000); return true; }
      if (World.local()?.mountedOn) { this.fail('Dismount before the reverse return scroll.'); return true; }
      const scroll = this.scroll(0x19ec);
      if (Cmd.itemUseReverse(scroll.slot, t.reverseChoice)) this.sentScroll(scroll, 'reverse-wait');
    }
    return true;
  },
};
