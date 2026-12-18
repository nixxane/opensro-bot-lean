const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(__dirname + '/bot.lean.user.js', 'utf8');
const isolated = source.slice(0, source.lastIndexOf('installWorkerHook();')) +
  'globalThis.bot = {AutoStart, RenderControl, Activity, World, Settings, Updates, Diagnostics, Reports, Reporter, Live, Alchemy, AlchemyBuy, ALCHEMY_MERCHANT, goldText, parseGold, BuffGear, Icons, Assets, Hook, Cmd, Hunt, Loot, Restock, Trade, WalkBack, Navigation, ClipRoute, Route, RouteCheck, Learned, Display, Wardrobe, WdData, LeanWardrobe, wdSlotName, Controller, UI, Stats, Combat, Potion, Party, Town, Travel, Quest, QuestData, bus, Manual, Resurrect, Support, ItemRules, SpeedScroll, RepairHammer, Stall, SellStar, Log, AntiStuck, Chase, Trap, botProfile, ItemRules, Items, AutoMastery, StatPoints, ProfileShare, Setup, Trace, DEFAULT_PROFILE, PetPotion, Reconnect, AutoLogin, Lure, Search, Nearby, Equip, stopAll, toggleBot, userStop, RunIntent, Retry, PetAttack, MallProbe, MallBuyer, LevelSpot, Leveling, ScrollBuff, Spirit, boot, Ticker, Sound, LeanMap, onSimulationMessage};\n})();';
function fixture(document, sharedStorage) {
  let time = 100000;
  const storage = sharedStorage || new Map(), commands = [], notices = [], intervals = [], timers = [];
  const win = { addEventListener() {}, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => { storage.delete(k); } } };
  const context = { window: win, document, innerWidth: 1280, innerHeight: 800, performance: { now: () => time }, console,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, clearInterval() {}, setInterval(fn, ms) { intervals.push({ fn, ms }); }, AbortController, Blob, FormData, URL, Map, Set, Date, ArrayBuffer, DataView, atob,
    ImageData: class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } } };
  vm.createContext(context); vm.runInContext(isolated, context);
  const b = context.bot;
  b.UI.panelToast = b.UI.toast; // the real one, for the tests that need the tagged log line
  b.UI.toast = message => notices.push(message);
  b.Hook.post = msg => commands.push(msg.command.command);
  b.World.phase = 'world'; b.World.simOffset = 0;
  b.World.gp = { localGid: 1, target: 0, targetPending: false, inventoryPending: false,
    pose: { regionId: 1, x: 100, y: 0, z: 100 }, progression: { gold: '100000', stats: { maxHp: 100, maxMp: 100 } },
    inventory: [], inventorySlotCount: 30, equipmentSlotCount: 13, skills: [], vitals: [],
    social: { members: [] }, pendingMoves: 0, shopCompletionRevision: 0 };
  b.World.ents.set(1, { gid: 1, kind: 'player', movementMode: 0, appearanceState: [0, 0, 0] });
  b.Settings.profile.hunt.center = { regionId: 1, x: 100, y: 0, z: 100 };
  b.Settings.profile.hunt.sit.enabled = false;
  b.Loot.init();
  b.Navigation.install(navProduct());
  function drop(gid = 20, tf = 2284) {
    const e = { gid, kind: 'ground-item', refObjId: 101, name: 'HP potion', regionId: 1, x: 200, y: 0, z: 100, groundItem: { typeFlags: tf, goldAmount: 0 } };
    b.World.ents.set(gid, e); return e;
  }
  return { ...b, commands, notices, storage, drop, win, intervals, timers, advance: ms => { time += ms; } };
}
let passed = 0;
function renderDocument(prototype = {}) {
  const document = Object.create(prototype), nodes = [];
  document.documentElement = { append(node) { nodes.push(node); } };
  document.createElement = () => {
    const attributes = {}, events = {};
    return { attributes, style: {}, setAttribute(k, v) { attributes[k] = v; },
      addEventListener(k, fn) { events[k] = fn; }, click() { events.click(); },
      remove() { const i = nodes.indexOf(this); if (i >= 0) nodes.splice(i, 1); } };
  };
  return { document, nodes };
}
test('the appearance studio names equipment slots (Items.slotName exists)', () => {
  const f = fixture();
  assert.equal(typeof f.Items.slotName, 'function');
  assert.equal(f.wdSlotName(0), 'Head');
  assert.equal(f.wdSlotName(6), 'Weapon');
  assert.equal(f.wdSlotName(8), 'Job suit');
});

test('render button suspends the native drawing path and restores real tab visibility', () => {
  let visibility = 'visible';
  const { document, nodes } = renderDocument({ get visibilityState() { return visibility; } });
  const f = fixture(document), button = f.RenderControl.button();
  assert.equal(button.textContent, 'No Render');
  f.Hunt.running = true;
  button.click();
  assert.equal(document.visibilityState, 'hidden');
  assert.equal(button.textContent, 'Render');
  assert.equal(button.attributes['aria-label'], 'Resume game rendering');
  assert.equal(nodes.length, 1, 'black mask is outside the NIX panel');
  assert.match(nodes[0].style.cssText, /background:#000!important/);
  assert.match(nodes[0].style.cssText, /position:fixed!important;inset:0!important/);
  assert.match(nodes[0].style.cssText, /z-index:2147483645!important/);
  assert.equal(button.attributes['aria-pressed'], 'true');
  assert.equal(f.Hunt.running, true); assert.equal(f.commands.length, 0);
  petFight(f); f.drop(20, 3436); f.Settings.profile.hunt.pickup.afterKillOnly = false;
  let fights = 0; f.Combat.fight = () => { fights++; };
  f.Controller.tick();
  assert.equal(fights, 1, 'combat still runs with rendering suspended');
  assert.equal(f.commands.some(c => c.kind === 'cos-pickup'), true, 'pet pickup keeps running');
  f.RenderControl.set(false); // Repeated suspension must retain the original descriptor.
  assert.equal(nodes.length, 1, 'duplicate clicks do not add another mask');
  f.stopAll();
  assert.equal(document.visibilityState, 'hidden');
  visibility = 'hidden'; button.click();
  assert.equal(button.textContent, 'No Render');
  assert.equal(button.attributes['aria-label'], 'Suspend game rendering');
  assert.equal(nodes.length, 0, 'resuming removes the black mask');
  assert.equal(Object.hasOwn(document, 'visibilityState'), false);
  assert.equal(document.visibilityState, 'hidden', 'an actual hidden tab stays hidden');
  visibility = 'visible'; assert.equal(document.visibilityState, 'visible');
  assert.equal(button.attributes['aria-pressed'], 'false');
});
test('render toggle restores an existing own descriptor and tolerates unavailable documents', () => {
  const { document, nodes } = renderDocument();
  const descriptor = { configurable: true, enumerable: true, get: () => 'visible', set: undefined };
  Object.defineProperty(document, 'visibilityState', descriptor);
  const f = fixture(document);
  assert.equal(f.RenderControl.set(false), true);
  assert.equal(f.RenderControl.set(true), true);
  assert.deepEqual(Object.getOwnPropertyDescriptor(document, 'visibilityState'), descriptor);
  Object.defineProperty(document, 'visibilityState', { configurable: false });
  assert.equal(f.RenderControl.set(false), false);
  assert.equal(f.RenderControl.suspended, false);
  assert.equal(document.visibilityState, 'visible');
  assert.equal(nodes.length, 0, 'a failed toggle leaves no black mask');
  assert.match(f.notices.at(-1), /unavailable/);
  assert.equal(fixture().RenderControl.set(false), false);
});
test('render toggle leaves a later visibility hook intact', () => {
  const { document, nodes } = renderDocument(), f = fixture(document);
  f.RenderControl.set(false);
  const getter = () => 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: getter });
  f.RenderControl.set(true);
  assert.equal(Object.getOwnPropertyDescriptor(document, 'visibilityState').get, getter);
  assert.equal(nodes.length, 0);
});
function pickupPet(f, commandMode = 7) {
  const rec = { gid: 50, refObjId: 500, band: 4, hp: 100, status: 5, inventory: [], commandMode };
  f.World.gp.cosRecords = [rec];
  f.World.ents.set(50, { gid: 50, kind: 'cos', refObjId: 500, ownerGid: 1, regionId: 1, x: 100, y: 0, z: 100 });
  f.Settings.profile.hunt.pickup.collector = 'pet'; f.Loot.preset('elixirs');
  return rec;
}
test('pet disables only native auto-grab bit and waits for server confirmation', () => {
  const f = fixture(), pet = pickupPet(f, 0x1c7), d = f.drop(20, 3436);
  assert.equal(f.Loot.preparePet(), false);
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'cos-behavior', gid: 50, mode: 0x147 });
  assert.equal(pet.commandMode, 0x1c7); assert.equal(f.Loot.begin(d), false);
  f.advance(1000); f.Loot.preparePet(); assert.equal(f.commands.length, 1);
  pet.commandMode = 0x147; assert.equal(f.Loot.preparePet(), true);
  assert.equal(f.Loot.begin(d), true); assert.equal(f.commands.at(-1).kind, 'cos-pickup');
});
test('pet keeps collecting while the bot is stopped, and the character does not', () => {
  const f = fixture(), pet = pickupPet(f, 0x147); f.drop(20, 3436);
  assert.equal(f.Hunt.running, false);
  f.advance(60000); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'cos-pickup', gid: 50, target: 20 });
  assert.equal(f.Loot.active.petGid, 50);
  const f2 = fixture(); pickupPet(f2, 0x1c7); f2.drop(20, 3436);
  f2.Controller.tick();
  assert.equal(f2.commands.length, 0, 'auto-grab is left alone while stopped');
  const f3 = fixture(); f3.Settings.profile.hunt.pickup.by = { elixirs: 'character' }; f3.Settings.profile.hunt.pickup.collector = 'character'; f3.Loot.preset('elixirs'); f3.drop(20, 3436);
  f3.Controller.tick();
  assert.equal(f3.commands.some(c => c.kind === 'pickup' || c.kind === 'cos-pickup'), false);
});
test('an Items rule to always pick an item works with its kind switched off, and leaves the other items of that kind alone', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  f.Loot.preset('elixirs'); P.potions = false;
  const vigor = f.drop(20, 6380); vigor.refObjId = 22; vigor.name = 'Vigor potion'; const trash = f.drop(21, 2284); trash.refObjId = 23; trash.name = 'Small potion';
  assert.equal(f.Loot.allowed(vigor), false, 'no rule yet'); assert.equal(f.Loot.allowed(trash), false);
  f.ItemRules.set([22], { pick: 'yes' });
  assert.equal(f.Loot.allowed(vigor), true, 'the rule picks it up'); assert.equal(f.Loot.allowed(trash), false, 'the rest stay on the ground');
  assert.equal(f.Loot.whyNot(vigor), ''); assert.equal(f.Loot.whyNot(trash), 'filter');
  assert.equal(f.Loot.choose().gid, 20);
});
test('the Items list can show only what is on the ground, so a rule lands on the exact item that drops', () => {
  const f = fixture(); f.Items.data.set(22, { name: 'Vigor Potion', code: 'ITEM_ETC_ALL_POTION_02' }); f.Items.data.set(23, { name: 'Other Potion', code: 'ITEM_ETC_ALL_POTION_03' });
  const drop = f.drop(20, 6380); drop.refObjId = 22;
  assert.deepEqual([...f.ItemRules.list({ nearby: true }).map(i => i.id)], [22]); assert.deepEqual([...f.ItemRules.list({}).map(i => i.id)], [22, 23]);
  f.Loot.preset('elixirs'); f.ItemRules.set([22], { pick: 'yes' });
  assert.equal(f.Loot.allowed(drop), true, 'one rule is enough with the kind switched off');
});
test('the pet and the character each collect their own kinds, one pickup at a time', () => {
  const f = fixture(), pet = pickupPet(f), P = f.Settings.profile.hunt.pickup;
  P.potions = true; P.by = { potions: 'character' };
  const elixir = f.drop(20, 3436), potion = f.drop(22, 2284), other = f.drop(23, 748); other.x = 300;
  assert.equal(f.Loot.collector(elixir), 'pet'); assert.equal(f.Loot.collector(potion), 'character');
  assert.equal(f.Loot.choose('pet').gid, 20); assert.equal(f.Loot.choose('character').gid, 22);
  assert.equal(f.Loot.allowed(potion), true, 'the character needs no pet for its own kinds');
  f.Hunt.start(); f.Hunt.tick();
  assert.equal(f.Loot.active.petGid, 50, 'the pet takes its drop first'); assert.equal(f.commands.at(-1).kind, 'cos-pickup');
  f.Hunt.tick(); assert.equal(f.Loot.active.gid, 20, 'still the pet: one pickup at a time');
  f.World.gp.cosRecords[0].inventory.push({ slot: 0, refObjId: 101, quantity: 1 }); f.World.ents.delete(20);
  f.advance(500); f.Hunt.tick(); f.advance(2000); f.Hunt.tick();
  assert.equal(f.Loot.active?.petGid, 0, 'then the character walks to its own drop'); assert.equal(f.Loot.active.gid, 22);
  assert.equal(f.commands.some(c => c.kind === 'pickup' && c.gid === 22), true);
});
test('character-only kinds keep working when the pet is missing, and pet kinds wait for it', () => {
  const f = fixture(), pet = pickupPet(f), P = f.Settings.profile.hunt.pickup;
  P.potions = true; P.by = { potions: 'character' };
  const elixir = f.drop(20, 3436), potion = f.drop(22, 2284);
  pet.dead = true;
  assert.equal(f.Loot.allowed(elixir), false); assert.equal(f.Loot.allowed(potion), true);
  assert.equal(f.Loot.choose().gid, 22); assert.equal(f.Loot.whyNot(elixir), 'pet');
  P.by = { elixirs: 'character' }; P.collector = 'character';
  assert.equal(f.Loot.petMode(), false, 'no pet duties when nothing is given to it');
  P.by = { elixirs: 'pet' }; assert.equal(f.Loot.petMode(), true, 'one kind given to the pet is enough');
  P.by = { elixirs: 'bogus' }; P.collector = 'character'; assert.equal(f.Loot.collectorFor('elixirs'), 'character', 'unknown values fall back');
});
test('the not-collected line says which kinds are not wanted', () => {
  const f = fixture(), pet = pickupPet(f, 7), P = f.Settings.profile.hunt.pickup; f.Hunt.running = true; f.Loot.preset('elixirs'); P.potions = false;
  f.drop(20, 2284); f.drop(21, 2284); const sword = f.drop(22, 748); P.exclude = 'sword'; sword.name = 'Iron Sword';
  const text = f.Diagnostics.pet();
  assert.match(text, /not wanted by your Loot settings \(2 potions #101, 1 excluded by name #101\)/);
});
test('pet collects only elixirs into its own inventory and confirms its gain', () => {
  const f = fixture(), pet = pickupPet(f), d = f.drop(20, 3436);
  f.drop(21, 5484); f.drop(22, 2284); f.drop(23, 748);
  assert.equal(f.Loot.choose().gid, d.gid); assert.equal(f.Loot.begin(d), true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'cos-pickup', gid: 50, target: 20 });
  f.World.gp.inventory.push({ slot: 13, refObjId: 101, quantity: 5 });
  f.Loot.tick(); assert.equal(f.Stats.values.loot, 0);
  pet.inventory.push({ slot: 0, refObjId: 101, quantity: 1 });
  f.Loot.tick(); assert.equal(f.Stats.values.loot, 1); assert.equal(f.Loot.active, null);
  assert.equal(f.commands.some(c => c.kind === 'pickup'), false);
});
test('pet capacity is independent of the player bag and existing stacks merge', () => {
  const f = fixture(), pet = pickupPet(f), d = f.drop(20, 3436);
  f.World.gp.inventorySlotCount = 13; assert.equal(f.Loot.allowed(d), true);
  pet.status = 1; pet.inventory = [{ slot: 0, refObjId: 200, quantity: 1 }]; assert.equal(f.Loot.allowed(d), false);
  pet.inventory[0] = { slot: 0, refObjId: 101, quantity: 1, tooltip: { fields: { maxStack: 100 } } };
  assert.equal(f.Loot.allowed(d), true); pet.inventory[0].quantity = 100; assert.equal(f.Loot.allowed(d), false);
});
test('missing, foreign, dead or distant pet never falls back to character collection', () => {
  const f = fixture(), pet = pickupPet(f), d = f.drop(20, 3436);
  const ent = f.World.ents.get(50);
  ent.ownerGid = 2; assert.equal(f.Loot.begin(d), false);
  ent.ownerGid = 1; pet.dead = true; assert.equal(f.Loot.choose(), null);
  pet.dead = false; ent.x = 900; assert.equal(f.Loot.choose(), null);
  ent.x = 100; f.World.gp.cosRecords = []; assert.equal(f.Loot.begin(d), false);
  assert.equal(f.commands.length, 0);
});
test('pet pickup yields to busy inventory and a freshly sent potion', () => {
  const f = fixture(); pickupPet(f); const d = f.drop(20, 3436);
  f.World.gp.inventoryPending = true; assert.equal(f.Loot.begin(d), false);
  f.World.gp.inventoryPending = false; f.Potion.lastUse = 100000;
  assert.equal(f.Loot.begin(d), false); assert.equal(f.commands.length, 0);
});
test('pet collects promptly above potion thresholds instead of waiting in the ten-percent margin', () => {
  for (const [hp, mp] of [[65, 100], [100, 45]]) {
    const f = fixture(); petFight(f); f.drop(20, 3436);
    f.Settings.profile.hunt.pickup.afterKillOnly = false;
    f.World.gp.vitals = [{ gid: 1, hp, mp, maxHp: 100, maxMp: 100 }];
    let fights = 0; f.Combat.fight = () => { fights++; };
    f.Controller.tick();
    assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 1);
    assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
    assert.equal(fights, 1);
  }
});
test('pet retries are not starved by HP just above the potion threshold', () => {
  const f = fixture(); pickupPet(f); const d = f.drop(20, 3436); f.Hunt.start(); f.Loot.begin(d);
  f.advance(9000); f.Loot.tick();
  f.World.gp.vitals = [{ gid: 1, hp: 65, mp: 100, maxHp: 100, maxMp: 100 }];
  f.advance(800); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 2);
});
test('combat errors do not interrupt or suppress a pending pet pickup', () => {
  for (const error of ['Target is out of range', 'Insufficient MP', 'Not enough inventory space for item use']) {
    const f = fixture(); pickupPet(f); const d = f.drop(20, 3436); f.Hunt.start(); f.Loot.begin(d);
    f.bus.emit('game-error', error); f.Loot.tick();
    assert.ok(f.Loot.active); assert.equal(f.Loot.active.retryAt, 0);
    assert.equal(f.Loot.skips.has(d.gid), false);
  }
});
test('native busy and rejected pickup errors never permanently exclude an unchanged pet bag', () => {
  for (const error of ['Inventory command unavailable', 'Inventory rejected: 3']) {
    const f = fixture(); pickupPet(f); const d = f.drop(20, 3436); f.Hunt.start(); f.Loot.begin(d);
    f.Settings.profile.hunt.pickup.retries = 0;
    f.bus.emit('game-error', error); f.Loot.tick();
    assert.equal(f.Loot.active, null); assert.equal(f.Loot.choose(), null);
    f.advance(6000); assert.equal(f.Loot.choose()?.gid, d.gid);
  }
});
test('pet chooses the nearest eligible drop to itself inside the configured hunting range', () => {
  const f = fixture(); pickupPet(f); f.World.ents.get(50).x = 350;
  const nearPlayer = f.drop(20, 3436); nearPlayer.x = 110;
  const nearPet = f.drop(21, 3436); nearPet.x = 340;
  const outside = f.drop(22, 3436); outside.x = 410;
  assert.equal(f.Loot.choose()?.gid, nearPet.gid);
  nearPet.groundItem.ownerJid = 999; assert.equal(f.Loot.choose()?.gid, nearPlayer.gid);
});
test('seal of Sun, Moon and Star gear is collected before nearer ordinary drops', () => {
  const f = fixture();
  f.Items.data.set(900, { name: 'Plain sword', icon: '', code: 'ITEM_CH_SWORD_01' });
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  f.Items.filesLoaded = true;
  const gear = (gid, ref, x) => { const e = f.drop(gid, 44); e.refObjId = ref; e.x = x; return e; };
  const potion = f.drop(20, 2284), plain = gear(21, 900, 210), starNear = gear(22, 901, 220), starFar = gear(23, 901, 260), sun = gear(24, 903, 280);
  assert.equal(f.Loot.allowed(plain), true, 'plain gear stays eligible, only ranked lower');
  assert.equal(f.Loot.choose().gid, 24, 'Sun first although it is the farthest');
  f.World.ents.delete(24);
  assert.equal(f.Loot.choose().gid, 22, 'of two Stars, the nearest one goes first');
  f.World.ents.delete(22);
  assert.equal(f.Loot.choose().gid, 23);
  f.World.ents.delete(23);
  assert.equal(f.Loot.choose().gid, 20, 'then the nearest ordinary drop, not the plain sword');
});
test('the pickup pet also takes seal gear first; without the catalogue the nearest drop wins', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  pickupPet(f); P.equipment = true;
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  f.Items.filesLoaded = true;
  const elixir = f.drop(20, 3436);
  const sun = f.drop(21, 44); sun.refObjId = 903; sun.x = 280;
  assert.equal(f.Loot.choose('pet').gid, 21, 'seal gear before the nearer elixir');
  f.Items.data.clear(); f.Items.filesLoaded = false;
  assert.equal(f.Loot.choose('pet').gid, 20, 'nearest-first again while the catalogue is empty');
});
test('pet yields to actual potion dispatch and pending inventory then collects without interrupting combat', () => {
  const f = fixture(); petFight(f); f.drop(20, 3436);
  f.World.gp.inventory.push({ slot: 16, refObjId: 8, typeFlags: 2284, quantity: 50 });
  f.World.gp.vitals = [{ gid: 1, hp: 55, mp: 100, maxHp: 100, maxMp: 100 }];
  let fights = 0; f.Combat.fight = () => { fights++; };
  f.Controller.tick(); assert.equal(f.commands.some(c => c.kind === 'item-use'), true);
  assert.equal(f.commands.some(c => c.kind === 'cos-pickup'), false);
  assert.match(f.Loot.petStatus(), /potion/);
  f.World.gp.inventoryPending = true; f.advance(400); f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'cos-pickup'), false);
  assert.match(f.Loot.petStatus(), /transaction/);
  f.World.gp.inventoryPending = false; f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 1);
  assert.match(f.Loot.petStatus(), /collecting/);
  assert.equal(fights, 3);
});
test('pet configuration retries are bounded and resummoning resets setup', () => {
  const f = fixture(), pet = pickupPet(f, 135);
  for (let i = 0; i < 8; i++) { f.Loot.preparePet(); f.advance(6000); }
  assert.equal(f.commands.length, 3); assert.match(f.Loot.petStatus(), /not disabled/);
  pet.commandMode = 7; assert.equal(f.Loot.preparePet(), true); assert.equal(f.Loot.petSetup, null);
});
test('pet retries retain pet recipient and stopping hands the drop to the idle pet, never the character', () => {
  const f = fixture(); pickupPet(f); const d = f.drop(20, 3436); f.Loot.begin(d);
  f.advance(9000); f.Loot.tick(); f.advance(800); f.Loot.tick();
  assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 2);
  assert.equal(f.commands.some(c => c.kind === 'pickup'), false);
  f.stopAll(); f.advance(1000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 3);
  assert.equal(f.commands.some(c => c.kind === 'pickup'), false);
});
test('hunt controller waits for pet settings, then collects with the pet only', () => {
  const f = fixture(), pet = pickupPet(f, 135); f.drop(20, 3436); f.Hunt.start();
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'cos-behavior');
  assert.equal(f.commands.some(c => c.kind === 'cos-pickup'), false);
  pet.commandMode = 7; f.advance(500); f.Controller.tick();
  assert.equal(f.Controller.mode, 'loot'); assert.equal(f.commands.at(-1).kind, 'cos-pickup');
  assert.equal(f.commands.some(c => c.kind === 'pickup'), false);
});
function navProduct(objects = [], blocked = new Uint8Array(9216)) {
  return { regionId: 1, complete: true, objects,
    navmesh: { regionSize: 1920, tileSize: 20, tilesPerAxis: 96,
      regions: [{ dx: 0, dz: 0, cells: { count: 1 }, blockedTiles: Buffer.from(blocked).toString('base64'), tileCellIds: Buffer.alloc(36864).toString('base64') }] } };
}
// The game publishes collision coverage for the 3x3 regions around the player.
function navWindow(regionId = 1, blocked = new Uint8Array(9216), objects = []) {
  const regions = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
    regions.push({ dx, dz, cells: { count: 1 }, blockedTiles: Buffer.from(blocked).toString('base64'), tileCellIds: Buffer.alloc(36864).toString('base64') });
  return { regionId, complete: true, objects,
    navmesh: { regionSize: 1920, tileSize: 20, tilesPerAxis: 96, regions } };
}
// Synthetic NVL1 route data, matching tools/convert-navdata.py.
function navBinary(nodes, edges, { originX = 0, originZ = 0, flags = 0 } = {}) {
  const count = nodes.length, adjacency = Array.from({ length: count }, () => new Set());
  for (const [a, b] of edges) if (a !== b) { adjacency[a].add(b); adjacency[b].add(a); }
  let arcs = 0; for (const row of adjacency) arcs += row.size;
  const buffer = Buffer.alloc(24 + count * 6 + (count + 1) * 4 + arcs * 2);
  buffer.write('NVL1', 0, 'ascii'); buffer[4] = 1; buffer[5] = flags; buffer.writeUInt16LE(0, 6);
  buffer.writeInt32LE(originX, 8); buffer.writeInt32LE(originZ, 12);
  buffer.writeUInt32LE(count, 16); buffer.writeUInt32LE(arcs, 20);
  nodes.forEach((node, i) => {
    const at = 24 + i * 6;
    buffer.writeInt16LE(Math.round((node.x - originX) / 10), at);
    buffer.writeInt16LE(Math.round((node.z - originZ) / 10), at + 2);
    buffer.writeInt16LE(node.y || 0, at + 4);
  });
  let arc = 0;
  const offsets = [];
  for (const row of adjacency) { offsets.push(arc); arc += row.size; }
  offsets.push(arc);
  const offsetsAt = 24 + count * 6;
  offsets.forEach((value, i) => buffer.writeUInt32LE(value, offsetsAt + i * 4));
  const arcsAt = offsetsAt + (count + 1) * 4;
  adjacency.forEach((row, i) => { let k = 0; for (const value of row) buffer.writeUInt16LE(value, arcsAt + (offsets[i] + k++) * 2); });
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}
function navArea(name, nodes, buffer, extra = {}) {
  const xs = nodes.map(n => n.x), zs = nodes.map(n => n.z);
  return { name, file: name + '.bin', minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs), nodes: nodes.length, cell: 19.2,
    dungeon: false, rev: name, ...extra };
}
function navPose(x, z, y = 0) {
  const rx = Math.floor(x / 1920), rz = Math.floor(z / 1920);
  return { regionId: (rz << 8) | rx, x: x - rx * 1920, y, z: z - rz * 1920 };
}
function navAbs(p) { return { x: (p.regionId & 255) * 1920 + p.x, z: (p.regionId >>> 8) * 1920 + p.z }; }
function navGrid(x0, z0, columns, rows, step = 200, omit = () => false) {
  const nodes = [], index = new Map();
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x = x0 + column * step, z = z0 + row * step;
    if (omit(x, z)) continue;
    index.set(column + ',' + row, nodes.length);
    nodes.push({ x, z, y: 0 });
  }
  const edges = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const here = index.get(column + ',' + row);
    if (here === undefined) continue;
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const next = index.get((column + dx) + ',' + (row + dz));
      if (next !== undefined) edges.push([here, next]);
    }
  }
  return { nodes, edges, index };
}
const asyncTests = [];
// An async test is awaited before the total is printed, so a failure inside it can never be lost.
function test(name, fn) {
  const result = fn();
  if (result && typeof result.then === 'function') { asyncTests.push(result.then(() => { passed++; console.log('PASS ' + name); }, error => { console.error('FAIL ' + name); throw error; })); return; }
  passed++; console.log('PASS ' + name);
}
// ---- Auto trade ----
// A simulated game: the merchants answer shop-open, purchases and sales change the transport's bag and the purse.
const TRADE_GOODS_OFFER = { refObjId: 5000, name: 'Silk', tab: 0, slot: 4, price: '100', maxStack: 50, purchaseLimit: 50, previews: [{ refObjId: 5000, typeFlags: 0x46c }] };
const TRADE_POTION_OFFER = { refObjId: 15, name: 'HP potion', tab: 0, slot: 1, price: '10', maxStack: 100, purchaseLimit: 100, previews: [{ refObjId: 15, typeFlags: 2284 }] };
function tradeFixture({ suit = true, vehicle = true, link = true, answer = true } = {}) {
  const f = fixture(), gp = f.World.gp, c = f.Trade.cfg();
  const from = f.Trade.town('CH'), to = f.Trade.town('WC');
  c.from = 'CH'; c.to = 'WC'; c.trips = 1;
  const merchants = [from, to].map((t, i) => {
    const s = t.services.trade, e = { gid: 300 + i, kind: 'npc', name: 'Trade merchant', refObjId: s.refObjId, regionId: s.regionId, x: s.x, y: s.y, z: s.z };
    f.World.ents.set(e.gid, e); return e;
  });
  const s0 = from.services.trade;
  gp.pose = { regionId: s0.regionId, x: s0.x + 30, y: s0.y, z: s0.z };
  f.World.pose = () => gp.pose;
  gp.inventory = suit ? [{ slot: 8, refObjId: 4000, typeFlags: 940 | (1 << 11), name: 'Trader suit' }] : [];
  const rec = { gid: 70, refObjId: 700, band: 2, hp: 100, status: 3, dead: false, inventory: [] };
  if (vehicle) gp.cosRecords = [rec];
  gp.progression.gold = '100000';
  const stats = { buys: [], sells: [], potions: [], follows: 0, bought: 0 };
  const sim = {
    f, gp, rec, stats, merchants,
    // One game step: let the bot act, then answer what it sent.
    step(ms = 600) {
      f.advance(ms);
      f.Trade.tick();
      const sent = f.commands.splice(0);
      for (const cmd of sent) {
        if (cmd.kind === 'select') gp.target = cmd.gid;
        else if (cmd.kind === 'shop-open') {
          gp.shopCompletionRevision++;
          const potion = f.World.ents.get(cmd.gid)?.refObjId !== merchants[0].refObjId && f.World.ents.get(cmd.gid)?.refObjId !== merchants[1].refObjId;
          gp.shop = potion ? { npc: cmd.gid, offers: [TRADE_POTION_OFFER] } : { npc: cmd.gid, cosGid: link ? 70 : 0, offers: [TRADE_GOODS_OFFER] };
        } else if (cmd.kind === 'npc-close') gp.shop = null;
        else if (cmd.kind === 'cos-follow') stats.follows++;
        else if (cmd.kind === 'shop-buy') {
          stats.potions.push(cmd.quantity);
          gp.progression.gold = String(BigInt(gp.progression.gold) - BigInt(cmd.quantity) * 10n);
          const row = gp.inventory.find(i => i.refObjId === 15); if (row) row.quantity += cmd.quantity;
        } else if (cmd.kind === 'cos-shop-buy') {
          stats.bought++;
          if (!answer) continue;
          stats.buys.push(cmd.quantity); gp.progression.gold = String(BigInt(gp.progression.gold) - BigInt(cmd.quantity) * 100n);
          rec.inventory.push({ slot: rec.inventory.length, refObjId: 5000, typeFlags: 0x46c, quantity: cmd.quantity, name: 'Silk' });
        } else if (cmd.kind === 'cos-shop-sell') {
          stats.sells.push(cmd.quantity); gp.progression.gold = String(BigInt(gp.progression.gold) + BigInt(cmd.quantity) * 150n);
          rec.inventory = rec.inventory.filter(i => i.slot !== cmd.slot);
        }
      }
      return sent;
    },
    run(max = 300) { for (let i = 0; i < max && f.Trade.run; i++) sim.step(); },
  };
  // Walking is the route graph's job and has its own tests: arrive at once.
  f.WalkBack.startTo = (dest, opts) => { gp.pose = { regionId: dest.regionId, x: dest.x + 30, y: dest.y, z: dest.z }; opts.onDone?.(); return true; };
  return sim;
}
test('every supported town has a trade merchant in the town table, and the trade settings load with defaults', () => {
  const f = fixture();
  assert.deepEqual([...f.Trade.towns().map(t => t.key)].sort(), ['CA', 'CH', 'EU', 'KT', 'WC']);
  for (const t of f.Trade.towns()) assert.ok(t.services.trade.refObjId > 0 && Number.isFinite(t.services.trade.x), t.key);
  assert.equal(f.Settings.profile.trade.from, 'CH'); assert.equal(f.Settings.profile.trade.trips, 1);
  const g = f.botProfile({ trade: { from: 'KT', to: 'EU', trips: 3, potions: false, extra: 1 } });
  assert.equal(g.trade.from, 'KT'); assert.equal(g.trade.trips, 3); assert.equal(g.trade.potions, false); assert.equal('extra' in g.trade, false);
});
test('the alert-sound switches persist like every other profile section, and unknown fields are dropped', () => {
  const f = fixture();
  const saved = f.botProfile({ sounds: { player: true, died: true, levelUp: false, unique: false, mystery: 1 } });
  assert.deepEqual([saved.sounds.player, saved.sounds.died, saved.sounds.levelUp, saved.sounds.unique], [true, true, false, false]);
  assert.equal('mystery' in saved.sounds, false, 'unknown fields are dropped');
  const fresh = f.botProfile({}).sounds;
  assert.deepEqual([fresh.player, fresh.died, fresh.levelUp, fresh.unique], [false, false, false, false]);
});
test('auto pot keeps drinking while an auto trade runs, from the Controller loop', () => {
  const t = tradeFixture(), f = t.f;
  t.gp.inventory.push({ slot: 13, refObjId: 101, typeFlags: 2284, quantity: 10, name: 'HP potion' });
  f.World.me = () => ({ maxHp: 100, maxMp: 100, hpPct: 20, mpPct: 100, abnormal: 0 });
  f.Settings.profile.potion.enabled = true; f.Settings.profile.potion.hp.on = true; f.Settings.profile.potion.hp.pct = 50;
  f.Trade.start(); assert.ok(f.Trade.run, f.Trade.message);
  f.advance(2000); f.Controller.tick();
  assert.equal(f.Controller.mode, 'trading');
  assert.ok(f.commands.some(c => c.kind === 'item-use' || c.kind === 'use-item' || /item/.test(c.kind)), 'an HP potion was used: ' + JSON.stringify(f.commands.map(c => c.kind)));
});
test('auto trade buys goods into the transport, delivers them to the other town and sells them all', () => {
  const t = tradeFixture(), f = t.f;
  f.Trade.start(); assert.ok(f.Trade.run, f.Trade.message);
  t.run();
  assert.equal(f.Trade.run, null, f.Trade.message);
  assert.deepEqual([...t.stats.buys], [50, 50, 50], 'one full stack per transport slot');
  assert.deepEqual([...t.stats.sells], [50, 50, 50]);
  assert.equal(t.rec.inventory.length, 0);
  assert.equal(t.stats.follows, 1, 'the transport is told to follow once');
  assert.equal(t.gp.progression.gold, String(100000 + 3 * 50 * 50), 'bought at 100, sold at 150');
  assert.match(f.Trade.message, /finished: 1 delivery/);
  assert.equal(f.Trade.tick(), false, 'idle once finished');
});
test('auto trade with more deliveries buys the second town\'s goods and carries them back', () => {
  const t = tradeFixture(), f = t.f; f.Trade.cfg().trips = 2;
  f.Trade.start(); t.run();
  assert.equal(f.Trade.run, null, f.Trade.message);
  assert.equal(t.stats.buys.length, 6, 'a load in each direction'); assert.equal(t.stats.sells.length, 6);
  assert.match(f.Trade.message, /finished: 2 deliveries/);
});
test('auto trade never starts without the job suit, the towns or a free hand, and summons a missing transport', () => {
  let t = tradeFixture({ suit: false }); t.f.Trade.start(); t.run(5);
  assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /trader job suit/); assert.equal(t.stats.bought, 0);
  t = tradeFixture({ vehicle: false }); t.f.Trade.start(); t.run(5);
  assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /no transport/);
  t = tradeFixture({ vehicle: false }); t.gp.inventory.push({ slot: 14, refObjId: 4100, typeFlags: 4588, codename: 'ITEM_COS_C_HORSE1', name: 'Horse summon' });
  t.f.Trade.start(); const sent = t.step(); assert.ok(t.f.Trade.run, t.f.Trade.message);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ kind: 'item-use', slot: 14 }], 'the scroll is used');
  t.gp.cosRecords = [t.rec]; t.run(); assert.equal(t.f.Trade.run, null, t.f.Trade.message); assert.equal(t.stats.sells.length, 3);
  t = tradeFixture(); t.f.Trade.cfg().to = 'CH'; t.f.Trade.start(); assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /two different towns/);
  t = tradeFixture(); t.f.Hunt.running = true; t.f.Trade.start(); assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /Stop hunting/);
  t = tradeFixture(); t.f.Trade.start(); t.f.Hunt.start(); assert.equal(t.f.Hunt.running, false, 'hunting is refused while trading');
});
test('auto trade stops when the merchant is not linked to the transport, and never repeats an unconfirmed purchase', () => {
  let t = tradeFixture({ link: false }); t.f.Trade.start(); t.run(40);
  assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /not linked to your transport/); assert.equal(t.stats.bought, 0);
  t = tradeFixture({ answer: false }); t.f.Trade.start(); t.run(60);
  assert.equal(t.stats.bought, 1, 'one purchase, never resent'); assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /Goods purchase was not confirmed/);
});
test('auto trade stops on death, manual control and the Stop button, and closes an open merchant', () => {
  let t = tradeFixture(); t.f.Trade.start(); t.step(); t.f.World.isDead = () => true; t.step();
  assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /died/);
  t = tradeFixture(); t.f.Trade.start(); t.step(); t.f.Manual.lastAt = 999999; t.step();
  assert.equal(t.f.Trade.run, null); assert.match(t.f.Trade.message, /manual control/);
  t = tradeFixture(); t.f.Trade.start(); for (let i = 0; i < 6; i++) t.step(); assert.ok(t.gp.shop, 'the merchant is open');
  t.f.Trade.cancel(); assert.equal(t.f.Trade.run, null); assert.ok(t.f.commands.some(c => c.kind === 'npc-close'));
});
test('auto trade takes the Controller turn and reports Trading', () => {
  const t = tradeFixture(), f = t.f; f.Trade.start();
  f.advance(600); f.Controller.tick(); assert.equal(f.Controller.mode, 'trading');
  f.Trade.cancel(); f.advance(600); f.Controller.tick(); assert.notEqual(f.Controller.mode, 'trading');
});
test('auto trade refills potions at the town potion merchant before buying goods', () => {
  const t = tradeFixture(), f = t.f, v = f.Trade.town('CH').services.vendor;
  f.World.ents.set(400, { gid: 400, kind: 'npc', name: 'Potion merchant', refObjId: v.refObjId, regionId: v.regionId, x: v.x, y: v.y, z: v.z });
  const r = f.Restock.cfg(); r.hp.on = true; r.hp.refObjId = 15; r.hp.low = 5; r.hp.target = 100; r.mp.on = false;
  t.gp.inventory.push({ slot: 13, refObjId: 15, typeFlags: 2284, quantity: 10 });
  f.Trade.start(); t.run();
  assert.equal(f.Trade.run, null, f.Trade.message);
  assert.deepEqual([...t.stats.potions], [90], 'topped up from 10 to the 100 target, once, before the goods');
  assert.equal(t.stats.buys.length, 3);
});
test('WalkBack.startTo walks to any point, reports arrival inside the wider radius and failures to the caller', () => {
  const f = fixture(); let done = 0, failed = '';
  const dest = { regionId: 1, x: 1000, y: 0, z: 100 };
  assert.equal(f.WalkBack.startTo(dest, { label: 'the trade merchant', stop: 120, onDone: () => done++, onFail: r => { failed = r; } }), true);
  assert.match(f.WalkBack.status(), /Walking to the trade merchant/);
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'move');
  f.World.gp.pose.x = 850; f.advance(1000); f.WalkBack.tick();
  assert.equal(done, 0, 'still outside the 120 radius');
  f.World.gp.pose.x = 890; f.advance(1000); f.WalkBack.tick();
  assert.equal(done, 1); assert.equal(f.WalkBack.active, null); assert.equal(f.Hunt.running, false, 'arrival never starts hunting');
  f.WalkBack.startTo(dest, { label: 'x', onFail: r => { failed = r; } }); f.Manual.lastAt = 123456; f.WalkBack.tick();
  assert.match(failed, /Manual control/); assert.equal(f.WalkBack.active, null);
  assert.equal(f.WalkBack.startTo({ regionId: 1, x: 1, y: 0, z: 1 }, { onFail: r => { failed = r; } }) !== undefined, true);
});
test('self buffs can be kept up while walking back; hunting-only ones wait for hunting', () => {
  const f = fixture();
  f.World.rebuildCatalog([
    { id: 2004, group: 904, level: 1, name: 'Swift song', targetRequired: false, targets: 1, durationMs: 600000 },
    { id: 2005, group: 905, level: 1, name: 'Hunt chant', targetRequired: false, targets: 1, durationMs: 600000 },
  ]);
  f.World.applyGameplay({ ...f.World.gp, skills: [2004, 2005] });
  f.Settings.profile.macro.buffs = [
    { id: 2004, group: 904, enabled: true, mode: 'walk', refreshS: 3 },
    { id: 2005, group: 905, enabled: true, mode: 'hunt', refreshS: 3 },
    { id: 2006, group: 906, enabled: true, refreshS: 3 },
  ];
  f.advance(600000);
  f.WalkBack.startTo({ regionId: 1, x: 1000, y: 0, z: 100 }, { label: 'the far stone' });
  f.WalkBack.tick();
  assert.deepEqual(f.commands.filter(c => c.kind === 'skill').map(c => c.skillId), [2004],
    'only the walk-back buff is cast while walking, whatever the old entry lacks');
  assert.equal(f.WalkBack.active !== null, true, 'the walk itself is untouched');
  assert.ok(f.commands.some(c => c.kind === 'move'), 'the walk keeps sending movement');
  // While hunting every enabled buff is kept up: the worn walk-back buff waits for its refresh, the hunting one casts.
  f.commands.length = 0;
  f.World.gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 2004, remainingMs: 600000, receivedAtMs: f.World.simNow() } }];
  f.advance(2000);
  assert.equal(f.Combat.buffs(true), true);
  assert.deepEqual(f.commands.filter(c => c.kind === 'skill').map(c => c.skillId), [2005],
    'the hunting buff casts while hunting; the worn walk-back buff is not re-cast');
});
function mapFixture() {
  const f = fixture(), map = f.LeanMap;
  const input = () => ({ _value: '', get value() { return this._value; }, set value(v) { this._value = String(v); },
    focus() { this.focused = true; }, select() { this.selected = true; } });
  map.spotX = input(); map.spotY = input(); map.coordinateText = input();
  f.World.gp.pose = { regionId: (92 << 8) | 135, x: 125, y: 37, z: 459 };
  return f;
}
test('Map groups coordinate fields and actions in compact rows', () => {
  const nodes = [];
  const document = { createElement(tag) {
    const events = {}, node = { tag, children: [], className: '', value: '', dataset: {},
      classList: { add() {} }, setAttribute() {}, append(...children) { this.children.push(...children); },
      addEventListener(name, fn) { events[name] = fn; }, click() { events.click?.(); }, querySelectorAll() { return []; } };
    nodes.push(node); return node;
  } };
  const f = fixture(document), map = f.LeanMap;
  map.bind = () => {}; map.render = () => {};
  const parent = document.createElement('div');
  map.draw(parent);
  const find = name => nodes.find(n => n.className === name);
  assert.equal(find('map-spot-header').children[0].textContent, 'Set actual position');
  assert.equal(find('map-spot-fields').children.length, 3);
  assert.equal(find('map-spot-fields').children[0].children[1], map.spotX);
  assert.equal(find('map-spot-fields').children[1].children[1], map.spotY);
  assert.equal(find('map-spot-fields').children[2].textContent, 'Set spot');
  assert.deepEqual(find('map-current-position').children.slice(1).map(n => n.textContent), ['Get position', 'Copy']);
  assert.equal(map.coordinateText.readOnly, true);
  map.spotX.value = '0'; map.spotY.value = '0';
  find('map-spot-fields').children[2].click();
  assert.equal(f.Settings.profile.hunt.center.regionId, (92 << 8) | 135);
  let reads = 0, copies = 0;
  map.getCoordinates = () => { reads++; }; map.copyCoordinates = () => { copies++; };
  find('map-current-position').children[1].click(); find('map-current-position').children[2].click();
  assert.equal(reads, 1); assert.equal(copies, 1);
});
test('map coordinates save the displayed X/Y in the correct region and character profile', () => {
  const f = mapFixture(), map = f.LeanMap; let centers = 0;
  f.Settings.useCharacter('MapTester'); f.bus.on('center', () => centers++);
  map.spotX.value = '-193'; map.spotY.value = '192';
  assert.equal(map.setCoordinates(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.hunt.center)), { regionId: (93 << 8) | 133, x: 1910, y: 37, z: 0 });
  assert.equal(centers, 1); assert.equal(map.picked, null); assert.equal(map.dirty, true);
  f.timers.filter(t => t.ms === 250).forEach(t => t.fn());
  const saved = JSON.parse(f.storage.get('sroBotLean:v1:profile:MapTester'));
  assert.equal(saved.hunt.center.x, 1910); assert.equal(saved.hunt.center.regionId, (93 << 8) | 133);
  assert.equal(f.commands.length, 0, 'saving a spot sends no movement or combat command');
});
test('map coordinates reject empty, fractional, non-finite and out-of-world input without changing a mark or spot', () => {
  const f = mapFixture(), map = f.LeanMap, center = f.Settings.profile.hunt.center;
  const mark = map.picked = { regionId: 1, x: 20, z: 30 };
  let saves = 0; f.Settings.saveProfile = () => saves++;
  for (const [x, y] of [['', '1'], ['1', '  '], ['abc', '2'], ['Infinity', '0'], ['1.5', '0'], ['0', 'NaN'],
    ['-25921', '0'], ['23232', '0'], ['0', '-17665'], ['0', '6912']]) {
    map.spotX.value = x; map.spotY.value = y;
    assert.equal(map.setCoordinates(), false, `${x}, ${y}`);
    assert.equal(f.Settings.profile.hunt.center, center); assert.equal(map.picked, mark);
  }
  assert.equal(saves, 0); assert.equal(f.commands.length, 0);
});
test('map coordinates accept zero and outdoor bounds across sector boundaries', () => {
  for (const [x, y, regionId, localX, localZ] of [[0, 0, (92 << 8) | 135, 0, 0],
    [-25920, -17664, 0, 0, 0], [23231, 6911, (127 << 8) | 255, 1910, 1910]]) {
    const f = mapFixture(), map = f.LeanMap;
    map.spotX.value = x; map.spotY.value = y;
    assert.equal(map.setCoordinates(), true);
    assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.hunt.center)), { regionId, x: localX, y: 37, z: localZ });
    f.World.gp.pose = f.Settings.profile.hunt.center;
    assert.equal(map.getCoordinates(), `X ${x}, Y ${y}`);
  }
});
test('current map coordinates fill the fields without changing the hunting spot', async () => {
  const f = mapFixture(), map = f.LeanMap, center = f.Settings.profile.hunt.center;
  let copied = '';
  f.win.navigator = { clipboard: { writeText: async text => { copied = text; } } };
  assert.equal(map.getCoordinates(), 'X 12, Y 45');
  assert.equal(map.spotX.value, '12'); assert.equal(map.spotY.value, '45'); assert.equal(copied, '');
  f.World.gp.pose.x = 200;
  await map.copyCoordinates();
  assert.equal(copied, 'X 20, Y 45', 'copy fetches a fresh position');
  assert.equal(map.coordinateText.value, copied); assert.match(f.notices.at(-1), /copied/);
  assert.equal(f.Settings.profile.hunt.center, center); assert.equal(f.commands.length, 0);
});
function mapCanvas(map) {
  const drawn = [], requested = [];
  const ctx = new Proxy({ drawImage: (img) => drawn.push(img) }, { get: (t, k) => t[k] || (() => {}), set: () => true });
  map.canvas = { isConnected: true, clientWidth: 400, clientHeight: 300, width: 0, height: 0, getContext: () => ctx };
  map.followButton = {}; map.pickRow = {}; map.info = { textContent: '' };
  map.image = (cache, path, ext) => { requested.push([path, ext]); return { path }; };
  map.sign = () => null;
  return { drawn, requested, render() { map.dirty = true; map.render(); } };
}
test('icons fall back to the .texture the game publishes when the .png is gone', async () => {
  const f = fixture(), I = f.Icons, asked = [];
  // A 2 x 1 BGRA native texture: one red pixel, one half-transparent blue one.
  const ntx = new Uint8Array(28), v = new DataView(ntx.buffer);
  v.setUint32(0, 0x3158544e, true); v.setUint32(4, 2, true); v.setUint32(8, 1, true); v.setUint32(12, 21, true); v.setUint32(16, 1, true);
  ntx.set([0, 0, 255, 255, 255, 0, 0, 128], 20);
  I.request = async path => {
    asked.push(path);
    if (path.endsWith('.png')) throw Error('not found in the game packs: ' + path);
    return { arrayBuffer: async () => ntx.buffer };
  };
  let encoded = null; I.pngBlob = data => { encoded = data; return 'png-blob'; };
  assert.equal(await I.blob('/assets/images/Media_extracted/icon/action/icon_cha_auto_attack.png'), 'png-blob');
  assert.deepEqual(asked, ['/assets/images/Media_extracted/icon/action/icon_cha_auto_attack.png', '/assets/images/Media_extracted/icon/action/icon_cha_auto_attack.texture']);
  assert.deepEqual([encoded.width, encoded.height, ...encoded.data], [2, 1, 255, 0, 0, 255, 0, 0, 255, 128]);
  I.request = async () => { throw Error('Icon request timed out'); };
  await assert.rejects(I.blob('/x/a.png'), /timed out/, 'only a missing file falls back');
});
test('map draws the Jangan tomb floor the character is on, from its own tile grid', () => {
  const f = mapFixture(), map = f.LeanMap, view = mapCanvas(map);
  f.World.gp.pose = { regionId: 0x8005, x: -1000, y: 0, z: 2500, angle: 0 };
  f.World.ents.set(901, { gid: 901, kind: 'monster', regionId: 0x8005, x: -900, z: 2400 });
  f.World.ents.set(902, { gid: 902, kind: 'monster', regionId: (92 << 8) | 135, x: -900, z: 2400 });
  f.World.ents.set(903, { gid: 903, kind: 'monster', regionId: 0x8004, x: -900, z: 2400 });
  view.render();
  const tiles = view.requested.map(([p]) => p.replace(/^.*minimap_d\//, ''));
  assert.ok(tiles.includes('jinsi/qt_a01_floor03_127x129'), 'the tile under the character: ' + tiles.join(' '));
  assert.ok(view.requested.every(([p]) => /minimap_d\/jinsi\/qt_a01_floor03_\d+x\d+$/.test(p)));
  assert.match(map.info.textContent, /^Qin-Shi Tomb, floor 3\. You: X -100 · Y 250\./);
  assert.match(map.info.textContent, /In view: 1 monsters/, 'only monsters on this floor are drawn');
  // Each tomb floor is its own region; the floor number follows the region.
  for (const [regionId, floor] of [[0x8007, 1], [0x8006, 2], [0x8004, 4], [0x8003, 5], [0x8002, 6]]) {
    view.requested.length = 0; f.World.gp.pose = { regionId, x: 0, y: 0, z: 0, angle: 0 }; view.render();
    assert.ok(view.requested.some(([p]) => p.endsWith(`jinsi/qt_a01_floor0${floor}_128x128`)), 'floor ' + floor);
    assert.match(map.info.textContent, new RegExp(`^Qin-Shi Tomb, floor ${floor}\\.`));
  }
});
test('map picks Donwhang cave art by the navigation floor and keeps outdoor tiles outdoors', () => {
  const f = mapFixture(), map = f.LeanMap, view = mapCanvas(map);
  f.World.gp.pose = { regionId: 0x8001, x: 100, y: 0, z: 100, angle: 0 }; f.World.gp.navigationFloor = 2;
  view.render();
  assert.ok(view.requested.length && view.requested.every(([p]) => /minimap_d\/donwhang\/dh_a01_floor03_12[7-9]x12[6-8]$/.test(p)));
  assert.match(map.info.textContent, /^Donwhang Cave, floor 3\./);
  view.requested.length = 0; delete f.World.gp.navigationFloor; view.render();
  assert.equal(view.requested.length, 0, 'no floor, no guessed art');
  view.requested.length = 0; f.World.gp.pose = { regionId: 0x8013, x: 0, y: 0, z: 0, angle: 0 }; view.render();
  assert.equal(view.requested.length, 0); assert.match(map.info.textContent, /^You: X 0 · Y 0\./, 'other dungeons still show positions');
  view.requested.length = 0; f.World.gp.pose = { regionId: (92 << 8) | 135, x: 125, y: 0, z: 459, angle: 0 }; view.render();
  assert.ok(view.requested.some(([p]) => p.endsWith('minimap/135x92')) && view.requested.every(([p]) => /\/minimap\/\d+x\d+$/.test(p)));
});
test('a point marked on a dungeon map becomes a hunting spot in that dungeon', () => {
  const f = mapFixture(), map = f.LeanMap, view = mapCanvas(map);
  f.World.gp.pose = { regionId: 0x8005, x: -1000, y: 55, z: 2500, angle: 0 };
  view.render();
  map.picked = map.planeLocal(map.view.X + 300, map.view.Z - 200, map.viewDungeon);
  map.setCentre();
  assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.hunt.center)), { regionId: 0x8005, x: -700, y: 55, z: 2300 });
  f.World.gp.pose = { regionId: (92 << 8) | 135, x: 125, y: 0, z: 459, angle: 0 }; map.picked = { regionId: 0x8005, x: 1, z: 1 };
  view.render();
  assert.equal(map.picked, null, 'leaving the dungeon drops a mark made inside it');
});
test('map copy offers selected coordinates when the clipboard API is missing or refused', async () => {
  for (const navigator of [undefined, { clipboard: { writeText: async () => { throw Error('denied'); } } }]) {
    const f = mapFixture(); f.win.navigator = navigator;
    await f.LeanMap.copyCoordinates();
    assert.equal(f.LeanMap.coordinateText.value, 'X 12, Y 45');
    assert.equal(f.LeanMap.coordinateText.focused, true); assert.equal(f.LeanMap.coordinateText.selected, true);
    assert.match(f.notices.at(-1), /Clipboard unavailable/);
  }
});
test('map coordinate actions refuse disconnected, missing and partial positions', async () => {
  for (const state of ['disconnected', 'missing', 'partial']) {
    const f = mapFixture(), map = f.LeanMap, center = f.Settings.profile.hunt.center;
    map.spotX.value = '1'; map.spotY.value = '2';
    if (state === 'disconnected') f.World.phase = 'disconnected';
    if (state === 'missing') f.World.gp = null;
    if (state === 'partial') delete f.World.gp.pose.z;
    let copies = 0; f.win.navigator = { clipboard: { writeText: async () => { copies++; } } };
    assert.equal(map.getCoordinates(), null); await map.copyCoordinates();
    assert.equal(map.setCoordinates(), false);
    assert.equal(copies, 0); assert.equal(f.Settings.profile.hunt.center, center);
    assert.equal(map.spotX.value, '1'); assert.equal(map.spotY.value, '2'); assert.equal(f.commands.length, 0);
  }
});
test('map coordinates work in a cave: get, copy and set use the dungeon own X / Y', async () => {
  const f = mapFixture(), map = f.LeanMap; let copied = '';
  f.World.gp.pose = { regionId: 0x8005, x: -12345, y: 66, z: 8760, angle: 0 };
  f.win.navigator = { clipboard: { writeText: async text => { copied = text; } } };
  assert.equal(map.getCoordinates(), 'X -1234, Y 876');
  assert.equal(map.spotX.value, '-1234'); assert.equal(map.spotY.value, '876');
  await map.copyCoordinates(); assert.equal(copied, 'X -1234, Y 876');
  map.spotX.value = '-1500'; map.spotY.value = '900';
  assert.equal(map.setCoordinates(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.hunt.center)), { regionId: 0x8005, x: -15000, y: 66, z: 9000 });
  f.World.gp.pose = { ...f.Settings.profile.hunt.center, angle: 0 };
  assert.equal(map.getCoordinates(), 'X -1500, Y 900', 'the saved spot reads back as typed');
  for (const [x, y] of [['3277', '0'], ['0', '-3277'], ['1.5', '2']]) {
    map.spotX.value = x; map.spotY.value = y; assert.equal(map.setCoordinates(), false, x + ', ' + y);
  }
  assert.equal(f.commands.length, 0);
});
test('walkers move straight in a cave instead of waiting for outdoor collision (lure, walk-back)', () => {
  const f = fixture(); f.Navigation.scene = null;
  f.World.gp.pose = { regionId: 0x8005, x: 0, y: 10, z: 0, angle: 0 };
  const owner = {}, point = { regionId: 0x8005, x: 900, y: 10, z: -400 };
  assert.deepEqual(f.Navigation.next(owner, point).point, point);
  assert.equal(f.Lure.walk(point), false);
  const m = f.commands.filter(c => c.kind === 'move');
  assert.equal(m.length, 1); assert.deepEqual([m[0].destination.regionId, m[0].destination.x, m[0].destination.z], [0x8005, 900, -400]);
  const other = f.Navigation.next(owner, { regionId: 0x8004, x: 0, y: 0, z: 0 });
  assert.equal(other.waiting, true); assert.match(other.error, /not in this dungeon/);
  const out = f.Navigation.next(owner, { regionId: (92 << 8) | 135, x: 0, y: 0, z: 0 });
  assert.equal(out.waiting, true, 'from a cave to the outdoors there is no straight walk');
});
test('filters foreign ownership and permits own/party claims', () => {
  const f = fixture(), d = f.drop(); d.groundItem.ownerJid = 2;
  assert.equal(f.Loot.choose(), null);
  f.World.gp.social.members = [{ id: 2 }]; assert.equal(f.Loot.choose().gid, d.gid);
  d.groundItem.claimantGid = 3; assert.equal(f.Loot.choose(), null);
  d.groundItem.claimantGid = 1; assert.equal(f.Loot.choose().gid, d.gid);
});
test('include cannot bypass exclusion or capacity; existing stack can merge', () => {
  const f = fixture(), d = f.drop(), p = f.Settings.profile.hunt.pickup;
  p.include = 'potion'; p.exclude = 'potion'; assert.equal(f.Loot.allowed(d), false);
  p.exclude = ''; f.World.gp.inventorySlotCount = 13; assert.equal(f.Loot.allowed(d), false);
  f.World.gp.inventory = [{ slot: 13, refObjId: 101, quantity: 10, tooltip: { fields: { maxStack: 100 } } }];
  assert.equal(f.Loot.allowed(d), true);
  f.World.gp.inventory[0].quantity = 100; assert.equal(f.Loot.allowed(d), false);
});
test('approach survives more than 4.5 seconds while making progress', () => {
  const f = fixture(), d = f.drop(); assert.equal(f.Loot.begin(d), true);
  for (let n = 0; n < 3; n++) { f.advance(5000); f.World.gp.pose.x += 20; assert.equal(f.Loot.tick(), true); assert.ok(f.Loot.active); }
  assert.equal(f.commands.filter(c => c.kind === 'pickup').length, 1);
});
test('inventory gain confirms exactly one pickup before despawn', () => {
  const f = fixture(), d = f.drop(); f.Loot.begin(d);
  f.World.gp.inventory = [{ slot: 13, refObjId: 101, quantity: 1 }]; f.Loot.tick();
  assert.equal(f.Stats.values.loot, 1); assert.equal(f.Loot.active, null); assert.equal(f.Loot.choose(), null);
  f.Loot.tick(); assert.equal(f.Stats.values.loot, 1);
});
test('despawn alone never counts as success; delayed gain still confirms', () => {
  const f = fixture(), d = f.drop(); f.Loot.begin(d); f.World.ents.delete(d.gid); f.Loot.tick();
  f.advance(1600); f.Loot.tick(); assert.equal(f.Stats.values.loot, 0); assert.equal(f.Loot.active, null);
  const g = fixture(), other = g.drop(); g.Loot.begin(other); g.World.ents.delete(other.gid); g.Loot.tick();
  g.advance(700); g.World.gp.inventory = [{ slot: 13, refObjId: 101, quantity: 2 }]; g.Loot.tick(); assert.equal(g.Stats.values.loot, 1);
});
test('gold gain confirms pickup', () => {
  const f = fixture(), d = f.drop(20, 748); f.Loot.begin(d); f.World.gp.progression.gold = '100050'; f.Loot.tick(); assert.equal(f.Stats.values.loot, 1);
});
test('bounded retries cancel worker intent then back off', () => {
  const f = fixture(), d = f.drop(); f.Settings.profile.hunt.pickup.retries = 1; f.Loot.begin(d);
  f.advance(9000); f.Loot.tick(); assert.equal(f.commands.at(-1).kind, 'move');
  f.advance(800); f.Loot.tick(); assert.equal(f.commands.filter(c => c.kind === 'pickup').length, 2);
  f.advance(9000); f.Loot.tick(); assert.equal(f.Loot.active, null); assert.equal(f.Loot.choose(), null);
  f.advance(6000); assert.equal(f.Loot.choose().gid, d.gid);
});
test('capacity failures suppress a drop until inventory changes', () => {
  const f = fixture(), d = f.drop(); f.Loot.begin(d); f.bus.emit('game-error', 'Inventory full'); f.Loot.tick();
  f.advance(120000); assert.equal(f.Loot.choose(), null);
  f.World.gp.inventory.push({ slot: 13, refObjId: 201, quantity: 1 }); assert.equal(f.Loot.choose().gid, d.gid);
});
test('drains nearby loot before acquiring a fresh monster', () => {
  const f = fixture(); f.Hunt.start(); f.drop();
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] });
  f.Hunt.tick(); assert.equal(f.commands.at(-1).kind, 'pickup'); assert.equal(f.Hunt.state, 'loot');
});
test('finish-fight setting has effect and attackers interrupt pickups', () => {
  const f = fixture(); f.Hunt.start(); f.drop();
  const mob = { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] };
  f.World.ents.set(30, mob); f.Hunt.targetGid = 30; f.Hunt.targetSince = 100000;
  f.Hunt.tick(); assert.equal(f.commands.at(-1).kind, 'select');
  f.Settings.profile.hunt.pickup.afterKillOnly = false; f.advance(500); f.Hunt.tick(); assert.equal(f.commands.at(-1).kind, 'pickup');
  f.World.attackers.set(30, 100500); f.advance(500); f.Hunt.tick(); assert.equal(f.Loot.active, null); assert.equal(f.commands.at(-1).kind, 'select');
});
// Small ones first: fighting a giant (rarity 4) while weaker monsters hit you.
function giantFight({ giantHp = 100 } = {}) {
  const f = fixture(); f.Hunt.start();
  const mob = (gid, rarity, x, name) => { const e = { gid, kind: 'monster', name, rarity, regionId: 1, x, y: 0, z: 100, attackFlags: 16, appearanceState: [0] }; f.World.ents.set(gid, e); return e; };
  mob(40, 4, 140, 'Giant'); f.World.gp.vitals = [{ gid: 40, hp: giantHp, maxHp: 100 }];
  f.Hunt.targetGid = 40; f.Hunt.targetSince = 100000; f.World.gp.target = 40;
  f.World.attackers.set(40, 100000);
  const hit = gid => f.World.attackers.set(gid, f.World.simNow());
  const selected = () => f.commands.filter(c => c.kind === 'select').map(c => c.gid);
  return { f, mob, hit, selected };
}
test('a weaker monster hitting you is killed before the giant, then the bot goes back to the giant', () => {
  const { f, mob, hit, selected } = giantFight();
  mob(41, 0, 125, 'Small'); hit(41);
  f.Hunt.tick(); assert.deepEqual(selected(), [41], 'switched to the small one');
  assert.equal(f.Hunt.targetGid, 41);
  assert.match(f.Diagnostics.main(), /switched to Small \(hitting you\); back to Giant after/);
  assert.ok(f.Log.lines.some(l => /Switched from Giant to Small/.test(l.text)));
  f.World.gp.target = 41; f.advance(500); hit(40); f.Hunt.tick();
  assert.deepEqual(selected(), [41], 'no flip-flop while the giant keeps hitting');
  f.World.ents.delete(41); f.advance(500); f.Hunt.tick();
  assert.deepEqual(selected(), [41, 40], 'small one dead: back to the giant');
});
test('the small-ones-first switch keeps the giant when it is nearly dead, equal or busy casting', () => {
  let s = giantFight({ giantHp: 20 }); s.mob(41, 0, 125, 'Small'); s.hit(41);
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'giant at 20%: finish it');
  s = giantFight(); s.mob(42, 4, 125, 'Second giant'); s.hit(42);
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'another giant is no reason to switch');
  s = giantFight(); s.mob(41, 0, 125, 'Small'); s.hit(41); s.f.World.isCasting = () => true;
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'never in the middle of a cast');
  s = giantFight(); s.mob(41, 0, 125, 'Small'); s.f.World.ents.set(99, { gid: 99, kind: 'player', name: 'Mate', regionId: 1, x: 130, z: 100 });
  s.f.World.onCast({ caster: 41, target: 99, results: [{ target: 99 }] });
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'a monster hitting a party member does not count');
  s = giantFight(); s.mob(41, 0, 125, 'Small'); s.hit(41); s.f.advance(7000); s.f.World.attackers.set(40, s.f.World.simNow());
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'it stopped hitting you a while ago');
  s = giantFight(); s.mob(41, 0, 900, 'Small'); s.hit(41);
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [], 'outside chase distance');
});
test('the weakest attacker goes first, also when no target is held', () => {
  let s = giantFight(); s.mob(41, 1, 125, 'Champion'); s.mob(43, 0, 135, 'Normal'); s.hit(41); s.hit(43);
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [43], 'the normal before the champion');
  s = giantFight(); s.mob(41, 0, 125, 'Healthy'); s.mob(43, 0, 135, 'Hurt'); s.hit(41); s.hit(43);
  s.f.World.gp.vitals.push({ gid: 41, hp: 80, maxHp: 100 }, { gid: 43, hp: 30, maxHp: 100 });
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [43], 'of two normals, the one closest to dead');
  s = giantFight(); s.f.Hunt.targetGid = 0; s.f.World.gp.target = 0; s.mob(41, 0, 160, 'Small'); s.hit(41);
  s.f.Hunt.tick(); assert.deepEqual(s.selected(), [41], 'with no target, the small attacker before the nearer giant');
});
test('item rules decide pickup before the loot categories', () => {
  const f = fixture(); f.Hunt.start(); const d = f.drop(), P = f.Settings.profile.hunt.pickup;
  assert.equal(f.Loot.allowed(d), true, 'potions are collected by default');
  f.ItemRules.set([101], { pick: 'no' }); assert.equal(f.Loot.allowed(d), false); assert.equal(f.Loot.whyNot(d), 'rule');
  P.potions = false; f.ItemRules.set([101], { pick: 'yes' }); assert.equal(f.Loot.allowed(d), true, 'always: even with Potions off');
  P.exclude = 'hp potion'; assert.equal(f.Loot.allowed(d), true, 'and past the exclude names');
  f.ItemRules.set([101], { act: 'drop' }); assert.equal(f.Loot.allowed(d), false, 'a dropped item is never picked up again');
  assert.deepEqual(JSON.parse(JSON.stringify(f.ItemRules.get(101))), { act: 'drop' }, 'drop clears the pick part');
  f.ItemRules.set([101], { act: null }); assert.equal(f.ItemRules.get(101), null, 'an empty rule is removed');
});
test('item rules decide what the town trip stores and sells', () => {
  const f = townFixture(), elixir = f.pet.inventory[0], other = f.pet.inventory[4], potion = f.World.gp.inventory.find(i => i.refObjId === 15);
  assert.deepEqual([f.Town.eligible(other), f.Town.sellable(other)], [false, true], 'without a rule other loot is sold');
  f.ItemRules.set([other.refObjId], { act: 'store' }); assert.deepEqual([f.Town.eligible(other), f.Town.sellable(other)], [true, false], 'store rule');
  assert.deepEqual([f.Town.eligible(elixir), f.Town.sellable(elixir)], [true, false], 'elixirs are stored by default');
  f.ItemRules.set([elixir.refObjId], { act: 'sell' }); assert.deepEqual([f.Town.eligible(elixir), f.Town.sellable(elixir)], [false, true], 'sell rule');
  f.ItemRules.set([elixir.refObjId], { act: 'keep' }); assert.deepEqual([f.Town.eligible(elixir), f.Town.sellable(elixir)], [false, false], 'keep rule');
  f.ItemRules.set([15], { act: 'store' }); assert.equal(f.Town.depositItem(potion, true), false, 'potions the trip needs stay in the bag');
  f.World.gp.inventory.push({ slot: 20, refObjId: 1003, typeFlags: 108, quantity: 1, name: 'Other item' });
  assert.equal(f.Town.depositItem(f.World.gp.inventory.at(-1), true), true, 'other bag items with a store rule are deposited');
});
test('chosen primary and secondary gear is protected and balance moves rule items between bag and pet', () => {
  const f = townFixture(), gp = f.World.gp, pet = f.pet;
  const spare = { slot: 20, refObjId: 1003, typeFlags: 108, quantity: 1 };
  gp.inventory.push(spare);
  const key = f.BuffGear.key(spare);
  f.ItemRules.set([1003], { act: 'sell' });
  assert.equal(f.Town.sellableBag(spare), true, 'a Sell rule sells it');
  f.ItemRules.setGear('secondaryWeapon', key);
  assert.deepEqual([f.Town.sellableBag(spare), f.Town.sellable(spare), f.Town.depositItem(spare, true)], [false, false, false], 'chosen gear is never sold or stored');
  f.ItemRules.set([1003], { act: 'drop' }); f.ItemRules.dropTick();
  assert.equal(f.commands.some(c => c.kind === 'item-drop' && c.slot === 20), false, 'nor dropped');
  f.ItemRules.set([1003], { act: 'store' }); f.ItemRules.setGear('secondaryWeapon', null);
  // balance: off by default, then moves a rule item toward the side with more room
  pet.status = pet.inventory.length + 10; const n = f.commands.length;
  f.ItemRules.balanceTick(); assert.equal(f.commands.length, n, 'off by default');
  f.ItemRules.cfg().balance = true; f.ItemRules.setGear('secondaryWeapon', key); f.ItemRules.balanceTick();
  assert.equal(f.commands.slice(n).some(c => c.kind === 'cos-transfer'), false, 'chosen gear does not move');
  f.ItemRules.setGear('secondaryWeapon', null);
  const free = f.World.freeBagSlots();
  for (let s = 21; s < gp.inventorySlotCount && f.World.freeBagSlots() > 0; s++) gp.inventory.push({ slot: s, refObjId: 2000 + s, typeFlags: 108, quantity: 1 });
  f.ItemRules.balanceTick();
  const cmd = f.commands.at(-1);
  assert.equal(cmd.kind, 'cos-transfer'); assert.equal(cmd.toCos, true); assert.equal(cmd.source, 20, 'the rule item goes to the roomier pet');
  assert.ok(free >= 0);
});
test('pet to bag moves any pet loot to the bag when the pet is nearly full and the bag has room', () => {
  const f = townFixture(), pet = f.pet;
  pet.inventory.length = 0; pet.inventory.push({ slot: 0, refObjId: 3001, typeFlags: 108, quantity: 1 });
  pet.status = 1; const n = f.commands.length;
  f.ItemRules.balanceTick(); assert.equal(f.commands.length, n, 'off by default');
  f.ItemRules.cfg().petToBag = true; f.ItemRules.balanceTick();
  const cmd = f.commands.at(-1);
  assert.equal(cmd.kind, 'cos-transfer'); assert.equal(cmd.toCos, false, 'a pet item with no rule goes to the bag'); assert.equal(cmd.source, 0);
  pet.status = 40; f.ItemRules.balancing = null; const m = f.commands.length; f.ItemRules.balanceTick();
  assert.equal(f.commands.length, m, 'a pet with room is left alone');
});
test('the chosen weapons and shield stay listed when worn, carried elsewhere or changed by alchemy', () => {
  const f = townFixture(), gp = f.World.gp, worn = gp.inventory[0];
  f.Items.name = id => 'Item ' + id;
  const spare = { slot: 20, refObjId: 901, typeFlags: 44 | (6 << 7), plus: 2, quantity: 1 }, copy = { ...spare, slot: 21 };
  gp.inventory.push(spare, copy, { slot: 22, refObjId: 950, typeFlags: 12 | (4 << 7), quantity: 1 });
  const rows = slot => Array.from(f.ItemRules.gearOptions(slot), ([, text]) => text);
  assert.deepEqual(rows('primaryWeapon'), ['None', 'Item 900 (worn)', 'Item 901 +2 (bag 8)'], 'worn gear is listed, identical copies once');
  assert.deepEqual(rows('shield'), ['None', 'Item 950 (bag 10)'], 'shields only');
  const key = f.BuffGear.key(spare);
  f.ItemRules.setGear('secondaryWeapon', key); f.ItemRules.trackGear();
  spare.slot = 6; worn.slot = 20; f.ItemRules.trackGear();
  assert.equal(f.ItemRules.cfg().gear.secondaryWeapon, key, 'wearing it keeps the choice');
  assert.deepEqual(rows('secondaryWeapon'), ['None', 'Item 901 +2 (worn)', 'Item 900 (bag 8)']);
  gp.inventory = gp.inventory.filter(i => i !== copy); spare.plus = 3; f.ItemRules.trackGear();
  assert.equal(f.ItemRules.cfg().gear.secondaryWeapon, f.BuffGear.key(spare), 'a new plus in the same slot keeps the choice');
  assert.equal(f.ItemRules.guarded(spare), true, 'and its protection');
  assert.ok(f.Log.lines.some(l => /Item 901 \+2 is now Item 901 \+3/.test(l.text)));
  gp.inventory = gp.inventory.filter(i => i !== spare); f.ItemRules.trackGear();
  assert.equal(rows('secondaryWeapon').at(-1), 'Item 901 +3 (not in your bag)', 'an item that is not carried stays chosen');
  gp.inventory.push({ slot: 6, refObjId: 902, typeFlags: 44 | (6 << 7), quantity: 1 }); f.ItemRules.trackGear();
  assert.equal(f.ItemRules.cfg().gear.secondaryWeapon, f.BuffGear.key(spare), 'another item in that slot does not take the choice');
  gp.inventory = gp.inventory.filter(i => i.slot !== 6); f.ItemRules.trackGear();
  gp.inventory.push({ ...spare, slot: 6, plus: 0 }); f.ItemRules.trackGear();
  assert.equal(f.ItemRules.cfg().gear.secondaryWeapon, f.BuffGear.key(spare), 'a drop landing in the emptied slot is not adopted');
  f.BuffGear.bad.add(f.BuffGear.key(spare)); f.ItemRules.setGear('secondaryWeapon', f.BuffGear.key(spare));
  assert.equal(f.BuffGear.bad.has(f.BuffGear.key(spare)), false, 'picking it again clears a refusal');
});
test('the stall never offers the weapons and shield chosen under Combat', () => {
  const f = stallFixture(); stallBag(f);
  const sword = { slot: 15, refObjId: 64, typeFlags: 44 | (6 << 7), quantity: 1, tooltip: { fields: { canSell: 1 } } };
  f.World.gp.inventory.push(sword);
  f.Settings.profile.stall.prices = { 62: 150, 64: 9000 };
  assert.deepEqual(Array.from(f.Stall.candidates(), i => i.slot), [13, 15]);
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(sword));
  assert.deepEqual(Array.from(f.Stall.candidates(), i => i.slot), [13], 'a price does not sell the chosen weapon');
});
test('item rules drop from the bag and the pet, one at a time, never worn gear', () => {
  const f = townFixture(), gp = f.World.gp;
  gp.inventory.push({ slot: 20, refObjId: 1003, typeFlags: 108, quantity: 1 });
  f.ItemRules.set([1003, 900], { act: 'drop' });
  f.ItemRules.dropTick(); assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'item-drop', slot: 20 }, 'the bag item; the worn weapon (slot 6) stays');
  const sent = f.commands.length; f.advance(1000); f.ItemRules.dropTick(); assert.equal(f.commands.length, sent, 'waits to see it leave the bag');
  gp.inventory = gp.inventory.filter(i => i.slot !== 20); f.advance(300); f.ItemRules.dropTick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'cos-drop', gid: f.pet.gid, slot: 4 }, 'then the pet item');
  assert.ok(f.Log.lines.some(l => /Dropped .* \(item rule\)/.test(l.text)));
  const n = f.commands.length; f.advance(6000); f.ItemRules.dropTick(); assert.equal(f.commands.length, n, 'not confirmed: backs off');
  assert.match(f.ItemRules.message, /not dropped; trying again in 30 s/);
  f.advance(31000); f.ItemRules.dropTick(); assert.equal(f.commands.at(-1).kind, 'cos-drop', 'and tries again later');
  f.pet.inventory = f.pet.inventory.filter(i => i.slot !== 4); f.Town.begin(); const m = f.commands.length;
  gp.inventory.push({ slot: 21, refObjId: 1003, typeFlags: 108, quantity: 1 }); f.advance(6000); f.ItemRules.dropTick();
  assert.equal(f.commands.slice(m).some(c => c.kind === 'item-drop'), false, 'never during town service');
  f.Town.cancel(); f.Hunt.stop(); f.ItemRules.dropTick(); assert.equal(f.commands.slice(m).some(c => c.kind === 'item-drop'), false, 'nor while stopped');
});
test('item codenames give race, gender, degree, type and the filters', () => {
  const f = fixture();
  for (const [id, code, name] of [[97, 'ITEM_CH_SWORD_09_C', 'Sword 9'], [4040, 'ITEM_CH_SWORD_09_C_RARE', 'Sword 9 (Sun)'], [500, 'ITEM_EU_W_LIGHT_05_SA_A', 'Light shoulder'],
    [501, 'ITEM_EU_TSTAFF_03_A', 'Staff'], [502, 'ITEM_CH_RING_01_A', 'Ring'], [8, 'ITEM_ETC_HP_POTION_04', 'HP potion'], [503, 'ITEM_ETC_ARCHEMY_REINFORCE_RECIPE_WEAPON_A_09', 'Elixir'],
    [504, 'ITEM_EU_M_CLOTHES_05_BA_A', 'Robe chest'], [505, 'ITEM_EU_M_HEAVY_05_LA_A', 'Heavy legs'], [506, 'ITEM_CH_M_LIGHT_05_LA_A', 'Protector legs']])
    f.Items.data.set(id, { name, code, icon: '' });
  const pick = (k, v) => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(f.ItemRules.info(k)).filter(([key]) => v.includes(key)))));
  assert.deepEqual(pick(97, ['race', 'degree', 'group', 'kind', 'sox']), { race: 'CH', degree: 9, group: 'weapon', kind: 'Sword', sox: 0 });
  assert.equal(f.ItemRules.info(4040).sox, 3, '_C_RARE is Sun');
  assert.deepEqual(pick(500, ['race', 'gender', 'degree', 'group', 'kind', 'material']), { race: 'EU', gender: 'Female', degree: 5, group: 'armour', kind: 'Shoulder', material: 'Light Armor' });
  assert.deepEqual(pick(501, ['group', 'kind']), { group: 'weapon', kind: 'Staff' });
  assert.deepEqual([f.ItemRules.info(502).group, f.ItemRules.info(8).group, f.ItemRules.info(503).group], ['accessory', 'potion', 'alchemy']);
  const ids = filter => JSON.parse(JSON.stringify(f.ItemRules.list(filter).map(i => i.id)));
  assert.deepEqual(ids({ group: 'equipment', degrees: new Set([9]) }), [97, 4040]);
  assert.deepEqual(ids({ sox: 'any' }), [4040]); assert.deepEqual(ids({ sox: '3' }), [4040]); assert.deepEqual(ids({ sox: '1' }), []);
  assert.deepEqual(ids({ kind: 'Light Armor' }), [500], 'EU light armour is Light Armor');
  assert.deepEqual(ids({ kind: 'Robe' }), [504]); assert.deepEqual(ids({ kind: 'Heavy Armor' }), [505]);
  assert.deepEqual(ids({ kind: 'Protector' }), [506], 'Protector is Chinese only');
  assert.deepEqual(ids({ kind: 'Trouser' }), [505, 506]);
  assert.deepEqual(ids({ query: 'potion' }), [8]);
  f.ItemRules.set([502], { act: 'sell' }); assert.deepEqual(ids({ custom: true }), [502], 'custom: only items with a rule');
});
test('items seen on the wire fill the catalogue when the files are not served', () => {
  const f = fixture(), gp = f.World.gp;
  const potion = { slot: 3, refObjId: 8, quantity: 5, name: 'HP recovery potion (X-large)', icon: 'item\\etc\\hp_potion_05.ddj',
    tooltip: { fields: {}, descriptionSymbol: 'SN_ITEM_ETC_HP_POTION_05_TT_DESC' } };
  const star = { slot: 4, refObjId: 12041, quantity: 1, name: 'Scorpio Blaze Diadem',
    tooltip: { fields: {}, descriptionSymbol: 'SN_ITEM_EU_CLOTHES_13_CA_A_RARE_TT_DESC' } };
  f.World.applyGameplay({ ...gp, inventory: [potion, star] });
  assert.equal(f.Items.name(8), 'HP recovery potion (X-large)', 'the server name is used');
  assert.equal(f.Items.iconDdj(8), 'item\\etc\\hp_potion_05.ddj', 'and its icon path');
  assert.equal(f.ItemRules.info(8).group, 'potion', 'the tooltip key gives the codename the filters read');
  assert.equal(f.ItemRules.info(12041).sox, 1, 'an _A_RARE tooltip key is Star');
  // A merchant offer carries only a name; it is still worth caching.
  f.advance(3000);
  f.World.applyGameplay({ ...f.World.gp, shop: { npc: 7, offers: [{ refObjId: 57, name: 'Universal Pill (large)', price: '150' }] } });
  assert.equal(f.Items.name(57), 'Universal Pill (large)', 'shop offers are cached by name');
  // A name-only sighting never erases what a full row already taught (no row flipping while a shop is open).
  assert.equal(f.Items.wireLearn([{ refObjId: 8, name: 'HP recovery potion (X-large)' }]), false, 'a sparse row changes nothing once a rich one is cached');
  assert.equal(f.Items.wireRows.get(8).code, 'ITEM_ETC_HP_POTION_05', 'the codename is kept');
  assert.equal(f.Items.iconDdj(8), 'item\\etc\\hp_potion_05.ddj', 'the icon is kept');
  assert.equal(f.ItemRules.info(8).group, 'potion', 'so the codename filters keep working');
  // Unchanged rows are not rewritten, and what one session saw the next one keeps.
  assert.equal(f.Items.wireLearn([potion]), false, 'the same row again changes nothing');
  f.Items.wireRows.clear(); f.Items.data.clear(); f.Items.wireLoaded = false;
  f.Items.wireLoad();
  assert.equal(f.Items.name(8), 'HP recovery potion (X-large)', 'rows reload from the store with the files still unserved');
});
test('wire rows never stop the file catalogue from loading, and the server rows still win', async () => {
  const f = fixture();
  const potion = { slot: 3, refObjId: 8, quantity: 5, name: 'HP recovery potion (X-large)', icon: 'item\\etc\\hp_potion_05.ddj',
    tooltip: { fields: {}, descriptionSymbol: 'SN_ITEM_ETC_HP_POTION_05_TT_DESC' } };
  f.World.applyGameplay({ ...f.World.gp, inventory: [potion] });
  assert.ok(f.Items.data.size > 0, 'wire rows fill the catalogue within seconds');
  assert.equal(f.Items.filesLoaded, false, 'that alone does not count as the file catalogue');
  f.Icons.request = async (path, op) => op === 'json'
    ? (path.endsWith('missionPresentation.json')
      ? { itemsByRefObjId: { 8: { codename: 'ITEM_ETC_HP_POTION_05' }, 4040: { codename: 'ITEM_CH_W_13A_A_RARE' } } }
      : { entries: {} })
    : new Blob();
  await f.Items.ready();
  assert.equal(f.Items.filesLoaded, true, 'the file catalogue still loads when the files are served');
  assert.equal(f.Items.data.get(4040).code, 'ITEM_CH_W_13A_A_RARE', 'and the list carries the full catalogue');
  assert.equal(f.Items.name(8), 'HP recovery potion (X-large)', 'the server row wins over the file row');
  assert.equal(f.Items.iconDdj(8), 'item\\etc\\hp_potion_05.ddj', 'including its icon');
});
test('stop and manual control prevent further automation', () => {
  const f = fixture(); f.Hunt.start(); f.drop(); f.Hunt.tick(); f.Hunt.stop();
  assert.equal(f.Loot.active, null); assert.equal(f.commands.at(-1).kind, 'move');
  f.advance(1000); f.Hunt.start(); f.Manual.lastAt = 101000; f.Controller.tick(); assert.equal(f.Controller.mode, 'manual');
});
test('native metadata checks flat and percent MP costs', () => {
  const f = fixture(); f.World.rebuildCatalog([{ id: 5, mp: 10, mpPercent: 20 }]);
  assert.equal(f.Combat.mpOk(5, { mp: 29, maxMp: 100 }), false);
  assert.equal(f.Combat.mpOk(5, { mp: 30, maxMp: 100 }), true);
});
test('skill names use the official English text, also after the catalog is rebuilt', () => {
  const f = fixture(); f.Learned.english.set(7, 'Thunderdragon force');
  f.World.rebuildCatalog([{ id: 7, name: 'SKILL_CH_LIGHTNING_A' }]);
  assert.equal(f.World.skillName(7), 'Thunderdragon force');
});
test('return mode owns movement; arrival can start hunting', () => {
  const f = fixture(); f.Settings.profile.hunt.center.x = 300; f.WalkBack.start(true); f.Controller.tick();
  assert.equal(f.Controller.mode, 'returning'); assert.equal(f.commands.at(-1).kind, 'move');
  f.World.gp.pose.x = 300; f.advance(1000); f.Controller.tick(); assert.equal(f.Hunt.running, true); assert.equal(f.WalkBack.active, null);
});
test('original profile import preserves wardrobe while stripping unrelated modules', () => {
  const f = fixture(); f.Settings.profileKey = 'profile:Tester';
  f.storage.set('sroAsistan:v7:profile:Tester', JSON.stringify({ macro: { castGapMs: 900 }, hunt: { radius: 500 }, wardrobe: { eq: { 6: { ref: 99 } }, large: true }, radar: { on: true } }));
  const before = f.storage.get('sroAsistan:v7:profile:Tester'); f.Settings.importOriginal();
  assert.equal(f.Settings.profile.macro.castGapMs, 900); assert.equal(f.Settings.profile.hunt.radius, 500); assert.equal(f.Settings.profile.wardrobe.eq[6].ref, 99); assert.equal(f.Settings.profile.wardrobe.large, undefined); assert.equal(f.Settings.profile.radar, undefined);
  assert.equal(f.storage.get('sroAsistan:v7:profile:Tester'), before);
});
test('restock round trip uses real lean command layer and awaits purchase settlement', () => {
  const f = fixture(), c = f.Settings.profile.potion.restock;
  const vendor = { gid: 7, refObjId: 99, name: 'Merchant', kind: 'npc', regionId: 1, x: 100, y: 0, z: 100 };
  f.World.ents.set(7, vendor); c.enabled = true; c.vendor = vendor;
  c.route = [{ regionId: 1, x: 100, y: 0, z: 100 }, { regionId: 1, x: 140, y: 0, z: 100 }]; c.hp.refObjId = 101; c.hp.target = 30; c.mp.on = false;
  f.Hunt.start(); f.Hunt.tick(); f.advance(500); f.Hunt.tick();
  f.World.gp.target = 7; f.advance(500); f.Hunt.tick(); assert.equal(f.commands.at(-1).kind, 'shop-open');
  f.World.gp.shop = { npc: 7, offers: [{ tab: 0, slot: 0, refObjId: 101, name: 'HP potion', price: '10', maxStack: 100, previews: [{ refObjId: 101, typeFlags: 2284 }] }] };
  f.World.gp.shopCompletionRevision++; f.advance(500); f.Hunt.tick(); f.advance(500); f.Hunt.tick();
  assert.equal(f.commands.at(-1).kind, 'shop-buy'); assert.equal(f.commands.at(-1).quantity, 30);
  f.World.gp.inventory = [{ slot: 13, refObjId: 101, typeFlags: 2284, quantity: 30 }]; f.advance(600); f.Hunt.tick(); assert.equal(f.commands.at(-1).kind, 'npc-close');
  f.World.gp.target = 0; f.advance(600); f.Hunt.tick(); f.Hunt.tick(); assert.equal(f.Restock.trip, null); assert.equal(f.Hunt.running, true);
});
test('revival travel preserves return intent through same-character bootstrap', () => {
  const f = fixture(); f.UI.mount = () => {}; f.UI.draw = () => {}; f.UI.update = () => {}; f.Ticker.start = () => {};
  f.boot();
  f.Settings.profileKey = 'profile:TestHero'; f.Settings.profile.hunt.onDeath = 'revive';
  f.Hunt.start(); f.Hunt.state = 'dead'; f.Hunt.revived = true;
  f.bus.emit('phase', 'entering-world'); assert.equal(f.Controller.resumeAfterRevive, true);
  f.bus.emit('character', 'TestHero'); assert.equal(f.Controller.resumeAfterRevive, true);
  f.World.gp.pose.x = 300; f.Controller.tick(); assert.equal(f.Controller.resumeAfterRevive, false); assert.ok(f.WalkBack.active);
});
test('collision routing goes around object walls through the actual gap', () => {
  const f = fixture(), wall = { x: 0, y: 0, z: 0, yaw: 0, mesh: {
    vertices: [200,0,0,200,0,300,200,0,380,200,0,1920], edges: [0,1,0,65535,3,0,2,3,0,65535,3,0] } };
  f.Navigation.capture({ kind: 'gameplay', command: { kind: 'navigation', bundle: navProduct([wall]) } });
  const target = { regionId: 1, x: 400, z: 100, y: 0 }, route = f.Navigation.plan(f.World.pose(), target);
  assert.ok(route.length > 1); assert.ok(route.some(p => p.z >= 300 && p.z <= 380));
  let previous = f.Navigation.local(f.World.pose());
  for (const p of route) { const next = f.Navigation.local(p); assert.equal(f.Navigation.clear(previous, next), true); previous = next; }
  assert.equal(route.at(-1).x, 400);
});
test('native open outlines and terrain surface edges do not create false town walls', () => {
  const f = fixture(), from = f.World.pose(), to = { ...from, x: 400 };
  const vertices = [200,0,0,200,0,1920,100,0,100];
  for (const placement of [
    { mesh: { vertices, edges: [0,1,0,65535,0,0] } },
    { terrainCells: [[0,0,1920,1920]], mesh: { vertices, edges: [0,1,0,65535,19,0] } },
    { terrainCells: [[0,0,1920,1920]], mesh: { vertices, edges: [0,1,0,1,3,1] } },
    { terrainCells: [], mesh: { vertices, edges: [0,1,0,65535,3,0] } },
  ]) {
    f.Navigation.install(navProduct([{ x: 0, z: 0, yaw: 0, ...placement }]));
    assert.ok(f.Navigation.plan(from, to).length);
    assert.equal(f.Navigation.clear(f.Navigation.local(from), f.Navigation.local(to)), true);
  }
  f.Navigation.install(navProduct([{ x: 0, z: 0, yaw: 0, terrainCells: [[0,0,1920,1920]], mesh: { vertices, edges: [0,1,0,65535,3,0] } }]));
  assert.equal(f.Navigation.plan(from, to).length, 0, 'Real blocking outlines must remain walls');
});

test('native directional borders allow the permitted side and block the opposite side', () => {
  const f = fixture(), left = f.World.pose(), right = { ...left, x: 400 };
  for (const flag of [1, 2]) {
    const mesh = { vertices: [200,0,0,200,0,1920,100,0,100], cells: [0,1,2], edges: [0,1,0,65535,flag,0] };
    f.Navigation.install(navProduct([{ x: 0, z: 0, yaw: 0, mesh }]));
    assert.equal(f.Navigation.clear(f.Navigation.local(left), f.Navigation.local(right)), flag === 1);
    assert.equal(f.Navigation.clear(f.Navigation.local(right), f.Navigation.local(left)), flag === 2);
  }
});

test('terrain barriers and fully sealed walls cannot be crossed', () => {
  const f = fixture(), blocked = new Uint8Array(9216);
  for (let z = 0; z < 96; z++) blocked[z * 96 + 10] = 1;
  f.Navigation.install(navProduct([], blocked));
  const route = f.Navigation.plan(f.World.pose(), { regionId: 1, x: 400, z: 100, y: 0 });
  assert.ok(route.every(p => p.x < 200));
  const t = { route: [], index: 0 }; f.Navigation.scene = null;
  assert.equal(f.Navigation.next(t, f.Settings.profile.hunt.center).waiting, true);
  assert.deepEqual(f.Navigation.next(t, f.Settings.profile.hunt.center, true).point, f.Settings.profile.hunt.center);
});
test('walk-back follows collision waypoints and permits detours away from the destination', () => {
  const f = fixture(); f.Settings.profile.hunt.center.x = 400;
  f.Navigation.install(navProduct([{ x:0,y:0,z:0,yaw:0,mesh:{ vertices:[200,0,0,200,0,500],edges:[0,1,0,65535,3,0] } }]));
  f.WalkBack.start(); f.Controller.tick();
  assert.ok(f.commands.at(-1).destination.z > 100);
  for (let n = 0; n < 4; n++) { f.World.gp.pose.z += 50; f.advance(7000); f.Controller.tick(); assert.ok(f.WalkBack.active); }
});
test('walk-back chains short legs across regions and starts hunting 10 km away', () => {
  const f = fixture();
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  f.Navigation.install(navWindow(1));
  f.WalkBack.start(true);
  assert.ok(f.WalkBack.active); assert.ok(f.WalkBack.active.totalLegs >= 5);
  assert.match(f.WalkBack.status(), /leg 1\/\d+/);
  let scene = 1, pending = 0, wait = 0;
  for (let n = 0; n < 400 && f.WalkBack.active; n++) {
    f.Controller.tick();
    const move = [...f.commands].reverse().find(c => c.kind === 'move');
    if (move) f.World.gp.pose = { ...move.destination };
    f.advance(800);
    const region = f.World.pose().regionId;
    // The game publishes a new 3x3 window when the player's region changes; the
    // asset/worker round trip takes a few ticks, so the old window is used first.
    if (region !== scene) { pending = region; if (++wait >= 4) { f.Navigation.install(navWindow(pending)); scene = pending; wait = 0; } }
  }
  assert.equal(f.WalkBack.active, null, 'the character arrived');
  assert.equal(f.Hunt.running, true, 'hunting started on arrival');
  assert.equal(f.notices.some(n => /Use Return & hunt when ready/.test(n)), false, 'no manual steps requested');
  assert.ok(f.commands.filter(c => c.kind === 'move').length > 8, 'it walked in several legs');
  const legLog = f.Log.lines.find(e => e.code === 'walk-leg');
  assert.ok(legLog, 'leg progress is logged'); assert.match(f.Activity.userMessage(legLog), /^Walking to the hunting spot: leg \d+ of about \d+\.$/);
});
test('a blocked leg end is walked to its neighbourhood and the walk continues', () => {
  const f = fixture();
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  const blocked = new Uint8Array(9216);
  blocked[5 * 96 + 29] = 1; // the straight leg end, about (2500, 100) from the start
  f.Navigation.install(navWindow(1, blocked));
  f.WalkBack.start(true); f.WalkBack.tick();
  const a = f.WalkBack.active;
  assert.ok(a, 'the walk is not cancelled');
  // A leg end only gives the direction: no replacement end is searched for.
  assert.equal(a.legTries, 0, 'the leg end is kept');
  const end = f.Navigation.local(a.travel.route.at(-1)), target = f.Navigation.local(a.leg.target);
  assert.equal(f.Navigation.open(end.x, end.z), true, 'the route ends on a walkable tile');
  assert.ok(Math.hypot(end.x - target.x, end.z - target.z) <= 240, 'near the leg end');
  assert.equal(f.commands.at(-1).kind, 'move');
});
// The game's clipper stands in as a fake: it walks every move except those its barrier
// stops, so it can disagree with the flat grid both ways (lean-clip-route.js).
function fakeClipper(f, barrier = () => false) {
  const clipper = { clips: 0, install() {}, clip(from, to) { clipper.clips++; return barrier(from, to) ? { ...from } : { ...to, y: from.y }; } };
  f.ClipRoute.clipper = clipper; f.ClipRoute.ready = true; f.ClipRoute.moves = new Map();
  return clipper;
}
const touches = (a, b, x) => Math.min(a.x, b.x) <= x && Math.max(a.x, b.x) >= x && a.x !== b.x;
test('the clipper keeps a flat route it walks', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  const clipper = fakeClipper(f), to = { regionId: 1, x: 900, y: 0, z: 400 };
  assert.equal(JSON.stringify(f.Navigation.plan({ regionId: 1, x: 100, y: 0, z: 100 }, to)), JSON.stringify([to]));
  assert.ok(clipper.clips > 0, 'the route was checked');
});
test('the clipper plans around a wall the flat grid does not know, and never returns the flat route through it', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  const wall = (a, b) => touches(a, b, 1000) && Math.min(a.z, b.z) < 1100;
  fakeClipper(f, wall);
  const from = { regionId: 1, x: 900, y: 0, z: 900 }, route = f.Navigation.plan(from, { regionId: 1, x: 1100, y: 0, z: 900 });
  assert.ok(route.length > 1);
  let p = from;
  for (const q of route) {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 40));
    for (let i = 1; i <= n; i++) assert.ok(!wall(p, { x: p.x + (q.x - p.x) * i / n, z: p.z + (q.z - p.z) * i / n }), 'no step crosses the wall');
    p = q;
  }
  fakeClipper(f, (a, b) => touches(a, b, 500));
  assert.equal(f.Navigation.plan({ regionId: 1, x: 100, y: 0, z: 100 }, { regionId: 1, x: 900, y: 0, z: 400 }).length, 0, 'a stopped flat route is not walked');
});
test('the clipper walks a floor the flat grid sees as closed', () => {
  const f = fixture(), blocked = new Uint8Array(9216);
  for (let tz = 0; tz < 96; tz++) blocked[tz * 96 + 50] = 1;
  f.Navigation.install(navProduct([], blocked));
  const from = { regionId: 1, x: 800, y: 0, z: 400 }, to = { regionId: 1, x: 1200, y: 0, z: 400 };
  assert.equal(f.Navigation.plan(from, to)?.length ?? 0, 0, 'the flat grid is closed');
  fakeClipper(f, (a, b) => touches(a, b, 1010) && !(a.z >= 520 && a.z <= 600 && b.z >= 520 && b.z <= 600));
  const route = f.Navigation.plan(from, to);
  assert.ok(route.length > 1 && route.every(p => Number.isFinite(p.y)));
});
test('pursuit and detour candidates plan on the flat grid alone, without clipper searches', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  const clipper = fakeClipper(f, (a, b) => touches(a, b, 500));
  const route = f.Navigation.plan({ regionId: 1, x: 100, y: 0, z: 100 }, { regionId: 1, x: 900, y: 0, z: 400 }, 0, { clip: false });
  assert.equal(route.length, 1, 'the flat route, unchecked');
  assert.equal(clipper.clips, 0);
});
test('a long clipper search is answered later, slice by slice, while the walker waits', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  // Each clip takes a millisecond, so a search spans several 5 ms slices.
  const wall = (a, b) => touches(a, b, 1000) && Math.min(a.z, b.z) < 1100;
  const clipper = fakeClipper(f, wall), clip = clipper.clip;
  clipper.clip = (...args) => { f.advance(1); return clip(...args); };
  f.World.gp.pose = { regionId: 1, x: 900, y: 0, z: 900 };
  const owner = {}, goal = { regionId: 1, x: 1100, y: 0, z: 900 };
  const first = f.Navigation.next(owner, goal);
  assert.equal(first.planning, true, 'still searching');
  for (let n = 0; n < 200 && f.timers.length; n++) f.timers.shift().fn();
  const move = f.Navigation.next(owner, goal);
  assert.ok(move.point, 'the route is ready');
  assert.ok(owner.travel.route.length > 1);
});
test('a destination the clipper cannot reach is not searched again at once', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  const clipper = fakeClipper(f, (a, b) => touches(a, b, 500));
  const from = { regionId: 1, x: 100, y: 0, z: 100 }, to = { regionId: 1, x: 900, y: 0, z: 400 };
  assert.equal(f.Navigation.plan(from, to).length, 0);
  const clips = clipper.clips;
  assert.equal(f.Navigation.plan(from, to).length, 0);
  assert.ok(clipper.clips - clips < 20, 'only the flat route was checked again');
  f.advance(31000);
  f.Navigation.plan(from, to);
  assert.ok(clipper.clips - clips > 20, 'searched again after 30 s');
});
test('a search that failed only around avoided spots does not hold back the plain one', () => {
  const f = fixture(); f.Navigation.install(navWindow(1));
  // The clipper's only way across x = 1000 is the gap at z 1000-1080, off the straight line
  // and covered by the avoided spot; it keeps the walker in the home region, so no other
  // region's gap offers a way.
  const wall = (a, b) => a.regionId !== 1 || b.regionId !== 1 || touches(a, b, 1000) && !(Math.min(a.z, b.z) >= 1000 && Math.max(a.z, b.z) <= 1080);
  fakeClipper(f, wall);
  const from = { regionId: 1, x: 900, y: 0, z: 900 }, to = { regionId: 1, x: 1100, y: 0, z: 900 };
  assert.equal(f.Navigation.plan(from, to, 0, { avoid: [{ regionId: 1, x: 1000, y: 0, z: 1040, r: 80 }] }).length, 0, 'no way around the avoided spot');
  const plain = f.Navigation.plan(from, to);
  assert.ok(plain.length > 0, 'the plain search still runs');
});
// An object the collision map does not know about: the character stops against it while moves are sent.
function pillarWorld(f, pillar = { x: 270, z: 100, r: 15 }) {
  return () => {
    const move = [...f.commands].reverse().find(c => c.kind === 'move');
    if (!move) return;
    const pose = f.World.gp.pose, dx = move.destination.x - pose.x, dz = move.destination.z - pose.z, d = Math.hypot(dx, dz);
    if (!d) return;
    const k = Math.min(18, d) / d, next = { ...pose, x: pose.x + dx * k, z: pose.z + dz * k };
    if (Math.hypot(next.x - pillar.x, next.z - pillar.z) >= pillar.r) f.World.gp.pose = next;
  };
}
test('a walk that stops against an unmapped object sidesteps it instead of sitting', () => {
  const f = fixture(), step = pillarWorld(f);
  f.WalkBack.startTo({ regionId: 1, x: 600, y: 0, z: 100 }, { label: 'the test spot', stop: 12 });
  let ticks = 0;
  while (f.WalkBack.active && ticks++ < 120) { f.WalkBack.tick(); step(); f.advance(900); }
  assert.equal(f.WalkBack.active, null, 'the walk ended');
  assert.ok(f.World.gp.pose.x >= 590, 'the character got past the pillar');
});
test('a walk that cannot get past reports a clear message and stops after a bounded number of tries', () => {
  const f = fixture(); let failed = '';
  const step = pillarWorld(f, { x: 270, z: 100, r: 1e5 });
  f.WalkBack.startTo({ regionId: 1, x: 600, y: 0, z: 100 }, { label: 'the test spot', onFail: r => { failed = r; } });
  let ticks = 0;
  while (f.WalkBack.active && ticks++ < 200) { f.WalkBack.tick(); step(); f.advance(900); }
  assert.equal(f.WalkBack.active, null);
  assert.match(failed, /blocked|obstacle/i);
  assert.ok(ticks < 30, 'gave up within about half a minute, not after minutes of standing');
});
test('town and restock walking recover from an unmapped object the same way', () => {
  let f = fixture(), step = pillarWorld(f);
  const dest = { regionId: 1, x: 600, y: 0, z: 100 };
  f.Town.trip = { phase: 'walk-vendor', at: f.Ticker ? 0 : 0, travel: null, lastPose: null, progressAt: 100000, movedAt: -Infinity, retryAt: 0 };
  let ticks = 0, arrived = false;
  while (!arrived && f.Town.trip && ticks++ < 150) { arrived = f.Town.walk(dest); step(); f.advance(900); }
  assert.equal(arrived, true, 'town walk got past the pillar');
  f = fixture(); step = pillarWorld(f);
  f.Restock.trip = { phase: 'vendor', route: [{ regionId: 1, x: 100, y: 0, z: 100 }, dest], index: 1, at: 0, movedAt: 0, best: Infinity, progressAt: 100000, manualAt: f.Manual.lastAt };
  ticks = 0; arrived = false;
  while (!arrived && f.Restock.trip && ticks++ < 150) { arrived = f.Restock.walk(); step(); f.advance(900); }
  assert.ok(f.Restock.trip, 'restock walk was not failed'); assert.equal(arrived, true, 'restock walk got past the pillar');
});
test('resume hunting walks to a far spot instead of asking for manual steps', () => {
  const f = fixture();
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  assert.equal(f.Controller.resumeHunting('After a revive'), 'walking');
  assert.ok(f.WalkBack.active);
  assert.equal(f.notices.some(n => /Use Return & hunt when ready/.test(n)), false);
});
test('walk-back refuses a spot beyond its safety cap and Stop all cancels a chained walk', () => {
  let f = fixture();
  f.Settings.profile.hunt.center = { regionId: 100, x: 500, y: 0, z: 100 };
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active, null); assert.ok(f.notices.some(n => /too far to walk/.test(n)));
  f = fixture();
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  f.Navigation.install(navWindow(1)); f.WalkBack.start(true); f.Controller.tick();
  assert.ok(f.WalkBack.active); f.stopAll(); assert.equal(f.WalkBack.active, null);
});
test('navdata route format decodes nodes, edges and rejects malformed data', () => {
  const f = fixture();
  const nodes = [{ x: 5000, z: 5000, y: 10 }, { x: 5200, z: 5000, y: 12 }, { x: 5000, z: 5200, y: 14 }];
  const buffer = navBinary(nodes, [[0, 1], [1, 2]], { originX: 5000, originZ: 5000, flags: 0 });
  const area = f.Route.decode(buffer, { name: 'synthetic', file: 'synthetic.bin' });
  assert.equal(area.count, 3); assert.equal(area.dungeon, false);
  assert.deepEqual([area.x[0], area.z[0], area.y[0]], [5000, 5000, 10]);
  assert.deepEqual([area.x[2], area.z[2], area.y[2]], [5000, 5200, 14]);
  assert.equal(area.offsets[3], 4); assert.equal(area.neighbours.length, 4);
  assert.throws(() => f.Route.decode(buffer.slice(0, 20)), /short|size/i);
  const bad = Buffer.from(new Uint8Array(buffer)); bad.write('XXXX', 0, 'ascii');
  assert.throws(() => f.Route.decode(bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength)), /Unsupported/);
});
test('navdata A* goes around a wall instead of straight through it', async () => {
  const f = fixture();
  const grid = navGrid(5000, 5000, 6, 6, 200, (x, z) => x === 5400 && z <= 5600);
  const buffer = navBinary(grid.nodes, grid.edges, { originX: 5000, originZ: 5000 });
  const meta = navArea('wall', grid.nodes, buffer);
  f.Route.setAreas([meta]); f.Route.setLoader(() => buffer);
  const from = navPose(5000, 5000), to = navPose(5800, 5000);
  assert.equal(await f.Route.ensure(from, to), true);
  const route = f.Route.plan(from, to);
  assert.ok(route, f.Route.message);
  assert.ok(route.length > 1200, 'the wall adds distance');
  assert.ok(route.points.some(point => navAbs(point).z >= 5780), 'the route passes the open gap');
  assert.ok(f.Route.plan(navPose(5100, 5100), navPose(5800, 5000)), 'a start near the graph snaps to it');
  assert.equal(f.Route.plan(navPose(9000, 9000), navPose(9500, 9000)), null, 'no area means no route');
  assert.equal(f.Route.plan(navPose(5000, 7000), navPose(5800, 5000)), null, 'an out-of-area start means no route');
});
test('walk-back follows a navdata route and starts hunting on arrival', async () => {
  const f = fixture();
  const grid = navGrid(5000, 5000, 15, 1, 200);
  const buffer = navBinary(grid.nodes, grid.edges, { originX: 5000, originZ: 5000 });
  const meta = navArea('line', grid.nodes, buffer);
  f.Route.setAreas([meta]); f.Route.setLoader(() => buffer);
  const from = navPose(5000, 5000), to = navPose(7700, 5000);
  assert.equal(await f.Route.ensure(from, to), true);
  f.World.gp.pose = { ...from }; f.Settings.profile.hunt.center = { ...to };
  f.Navigation.install(navWindow(from.regionId));
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active.source, 'navdata');
  assert.match(f.WalkBack.status(), /waypoint 1\//);
  let scene = from.regionId;
  for (let n = 0; n < 200 && f.WalkBack.active; n++) {
    f.Controller.tick();
    const move = [...f.commands].reverse().find(c => c.kind === 'move');
    if (move) f.World.gp.pose = { ...move.destination };
    f.advance(800);
    const region = f.World.gp.pose.regionId;
    if (region !== scene) { f.Navigation.install(navWindow(region)); scene = region; }
  }
  assert.equal(f.WalkBack.active, null, 'the character arrived');
  assert.equal(f.Hunt.running, true, 'hunting started on arrival');
  assert.ok(f.Log.lines.some(entry => /using navdata \(line\)/.test(entry.text)), 'the log names the route source');
});
// A clipper stand-in: the game map has a wall at x 5500 below z 5700 that the route data does not know.
function wallClipper() {
  const abs = p => ({ x: (p.regionId & 255) * 1920 + p.x, z: (p.regionId >>> 8 & 127) * 1920 + p.z });
  const blocked = (a, b) => (a.x < 5500) !== (b.x < 5500) && a.z + (b.z - a.z) * (5500 - a.x) / (b.x - a.x) < 5700;
  return { surface: p => ({ ...p }), available: () => true, clip: (from, to) => blocked(abs(from), abs(to)) ? { ...from } : { ...to } };
}
function checkedArea(f, name, columns = 6) {
  const grid = navGrid(5000, 5000, columns, 6, 200);
  const buffer = navBinary(grid.nodes, grid.edges, { originX: 5000, originZ: 5000 });
  f.Route.setAreas([navArea(name, grid.nodes, buffer)]); f.Route.setLoader(() => buffer);
  f.Hook.assetUrl = 'https://opensro.online/assets/entry-test.js';
  return { from: navPose(5000, 5000), to: navPose(5000 + (columns - 1) * 200, 5000) };
}
test('a corridor is checked against the game map: an edge the collision does not walk is banned and walked around', async () => {
  const f = fixture(), { from, to } = checkedArea(f, 'cliff'), clipper = wallClipper();
  f.RouteCheck.region = async regionId => ({ regionId, clipper });
  assert.equal(f.RouteCheck.available(), true);
  const route = await f.Route.checked(from, to);
  assert.ok(route, f.Route.message);
  assert.ok(route.points.some(p => navAbs(p).z >= 5400), 'the corridor crosses where a short way round the wall exists');
  assert.ok(f.Route.bans('cliff').has('2>3') && f.Route.bans('cliff').has('3>2'), 'the edge straight through the wall is banned, both ways, for the session');
  assert.ok(f.Route.plan(from, to).points.some(p => navAbs(p).z >= 5400), 'later plans in the area keep the bans');
  const g = fixture(), ends = checkedArea(g, 'unknown');
  g.RouteCheck.region = async () => null;
  const straight = await g.Route.checked(ends.from, ends.to);
  assert.ok(straight); assert.equal(straight.points.some(p => navAbs(p).z > 5000), false, 'without collision data the corridor is walked as before');
  assert.equal(g.Route.bans('unknown').size, 0);
  const h = fixture(), shut = checkedArea(h, 'shut');
  h.RouteCheck.region = async regionId => ({ regionId, clipper: { surface: p => ({ ...p }), available: () => true, clip: from => ({ ...from }) } });
  assert.equal(await h.Route.checked(shut.from, shut.to), null, 'no corridor walks on the game map');
  assert.match(h.Route.message, /walks on the game map/);
});
test('the asset worker is read from the page bootstrap when the worker hook ran too late; without it the walk is unchecked and says so', async () => {
  const f = fixture(), bootstrap = { querySelector: () => ({ src: 'https://opensro.online/assets/bootstrap-X.js' }) };
  assert.equal(f.RouteCheck.available(), false, 'no hook and no page: unchecked');
  f.win.document = bootstrap;
  f.win.fetch = async () => ({ text: async () => 'a=1;const w=new Worker(new URL("/assets/entry-C_test.js",""+import.meta.url),{type:"module",name:"sro-assets"});' });
  assert.equal(f.RouteCheck.available(), true);
  assert.equal(await f.RouteCheck.locate(), 'https://opensro.online/assets/entry-C_test.js');
  assert.equal(f.Hook.assetUrl, 'https://opensro.online/assets/entry-C_test.js', 'found once for the session');
  const g = fixture();
  g.win.document = bootstrap; g.win.fetch = async () => ({ text: async () => 'no worker here' });
  assert.equal(await g.RouteCheck.locate(), '');
  const graph = { count: 2, x: Int32Array.from([5000, 5200]), z: Int32Array.from([5000, 5000]), y: Int16Array.from([0, 0]) };
  assert.equal(await g.RouteCheck.verify('none', graph, 0, 1), null, 'the check did not run');
  assert.ok(g.Log.lines.some(entry => /asset loader was not found/.test(entry.text)), 'the log says the route is unchecked');
});
test('walk-back waits for the checked corridor, then walks round the wall the route data does not know', async () => {
  const f = fixture(), { from, to } = checkedArea(f, 'checked', 15), clipper = wallClipper();
  f.RouteCheck.region = async regionId => ({ regionId, clipper });
  assert.equal(await f.Route.ensure(from, to), true);
  f.World.gp.pose = { ...from }; f.Settings.profile.hunt.center = { ...to };
  f.Navigation.install(navWindow(from.regionId));
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active.source, 'planning');
  f.advance(7000); f.WalkBack.tick();
  assert.equal(f.WalkBack.active.source, 'planning', 'a running check is not cut short by the plain loading wait');
  for (let n = 0; n < 200 && f.WalkBack.active.source === 'planning'; n++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.WalkBack.active.source, 'navdata');
  assert.ok(f.WalkBack.active.route.some(p => navAbs(p).z >= 5400), 'the walked corridor goes round the wall');
  assert.ok(f.Log.lines.some(entry => /checking it against the game map/.test(entry.text)));
});
test('walk-back falls back to legs without route data or between different areas', async () => {
  let f = fixture();
  f.Route.setAreas([]);
  f.World.gp.pose = navPose(5000, 5000); f.Settings.profile.hunt.center = navPose(7700, 5000);
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active.source, 'legs'); assert.ok(f.WalkBack.active);
  f = fixture();
  const a = navGrid(5000, 5000, 6, 1, 200), b = navGrid(9000, 5000, 6, 1, 200);
  const ab = navBinary(a.nodes, a.edges, { originX: 5000, originZ: 5000 });
  const bb = navBinary(b.nodes, b.edges, { originX: 9000, originZ: 5000 });
  const ma = navArea('left', a.nodes, ab), mb = navArea('right', b.nodes, bb);
  f.Route.setAreas([ma, mb]); f.Route.setLoader(name => name === 'left' ? ab : bb);
  f.World.gp.pose = navPose(5000, 5000); f.Settings.profile.hunt.center = navPose(9600, 5000);
  assert.equal(await f.Route.ensure(navPose(5000, 5000), navPose(9600, 5000)), false);
  assert.match(f.Route.message, /covers both/);
  const overlap = navGrid(5500, 5000, 6, 1, 200);
  const mc = navArea('overlap', overlap.nodes, navBinary(overlap.nodes, overlap.edges, { originX: 5500, originZ: 5000 }));
  f.Route.setAreas([ma, mc, mb]);
  assert.equal(f.Route.commonArea(navPose(5600, 5000), navPose(5000, 5000)).name, 'left', 'one area covering both ends wins');
  f.WalkBack.start(true);
  for (let n = 0; n < 5; n++) await Promise.resolve();
  assert.ok(f.WalkBack.active); assert.equal(f.WalkBack.active.source, 'legs');
  assert.ok(f.notices.some(n => /Walking back to the hunting spot/.test(n)));
  assert.ok(f.Log.lines.some(entry => /walking in legs/.test(entry.text)), 'the log names the fallback source');
});
test('a stuck navdata route skips two unreachable points, re-plans once, then hands over to the leg fallback', async () => {
  const f = fixture();
  const grid = navGrid(5000, 5000, 15, 1, 200);
  const buffer = navBinary(grid.nodes, grid.edges, { originX: 5000, originZ: 5000 });
  const meta = navArea('stuck', grid.nodes, buffer);
  f.Route.setAreas([meta]); f.Route.setLoader(() => buffer);
  const from = navPose(5000, 5000), to = navPose(7700, 5000);
  await f.Route.ensure(from, to);
  f.World.gp.pose = { ...from }; f.Settings.profile.hunt.center = { ...to };
  f.Navigation.install(navWindow(from.regionId));
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active.source, 'navdata');
  f.Navigation.next = () => ({ error: 'No walkable route found through the loaded collision map.' });
  f.WalkBack.tick();                                // consume the start waypoint
  const index = f.WalkBack.active.index;
  f.advance(1000); f.WalkBack.tick();               // an unreachable waypoint is skipped
  f.advance(1000); f.WalkBack.tick();               // and the next one
  assert.equal(f.WalkBack.active.index, index + 2); assert.equal(f.WalkBack.active.navReplans, 0);
  f.advance(1000); f.WalkBack.tick();               // a third in a row re-plans
  assert.equal(f.WalkBack.active.source, 'navdata'); assert.equal(f.WalkBack.active.navReplans, 1);
  assert.equal(f.WalkBack.active.skips, 0, 'a new corridor may skip again');
  f.Route.plan = () => null;
  f.advance(21000); f.WalkBack.tick();               // the re-planned start is at the current pose
  f.advance(21000); f.WalkBack.tick();               // no progress now, so the leg fallback takes over
  assert.ok(f.WalkBack.active); assert.equal(f.WalkBack.active.source, 'legs', 'the leg fallback takes over');
});
test('Stop all cancels a walk while route data is still loading', () => {
  const f = fixture();
  const grid = navGrid(5000, 5000, 15, 1, 200);
  const buffer = navBinary(grid.nodes, grid.edges, { originX: 5000, originZ: 5000 });
  f.Route.setAreas([navArea('slow', grid.nodes, buffer)]);
  f.Route.setLoader(() => new Promise(() => {}));
  f.World.gp.pose = navPose(5000, 5000); f.Settings.profile.hunt.center = navPose(7700, 5000);
  f.WalkBack.start(true);
  assert.equal(f.WalkBack.active.source, 'planning');
  f.stopAll();
  assert.equal(f.WalkBack.active, null);
});
test('Thunderdragon Force level 13 appears as the highest learned imbue and is cast', () => {
  const f = fixture();
  f.World.rebuildCatalog([{ id:3392,group:334,level:1,name:'Thunderdragon force',targetRequired:false }, { id:3404,group:334,level:13,name:'Thunderdragon force',targetRequired:false,mp:0 }]);
  f.World.gp.skills = [3392,3404];
  assert.equal(f.UI.learnedSkills(true).find(s => s.group === 334).id, 3404);
  f.Settings.profile.macro.imbue = { id:3392,group:334 };
  assert.equal(f.Combat.imbue(), true); assert.equal(f.commands.at(-1).skillId, 3404);
  f.World.gp.skills = [3392]; assert.equal(f.UI.learnedSkills(true)[0].id, 3392);
});
test('wardrobe retains honor skins and validates body and equipment slot', () => {
  const f = fixture();
  f.WdData.build({items:[[10,'ITEM_CH_SWORD_09_A',6,-1,'CH_M',0,0],[11,'ITEM_CH_SWORD_09_C_RARE_HONOR',6,-1,'CH_M',1,0],[12,'ITEM_CH_SWORD_09_A',6,-1,'CH_W',0,0]],models:[[123,'CHAR_CH_MAN_TEST',0]]},[],{});
  f.Wardrobe.body = 'CH_M';
  assert.ok(f.Wardrobe.validEq(6,11)); assert.equal(f.Wardrobe.validEq(6,12), null); assert.equal(f.Wardrobe.validEq(7,11), null);
  f.LeanWardrobe.slot = 'e6'; assert.equal(f.LeanWardrobe.rows().length,2);
});
test('wardrobe appearance changes never alter real inventory or command metadata', () => {
  const f = fixture(), tf = (2 << 11) | (6 << 7) | 44;
  f.WdData.build({items:[[10,'ITEM_CH_SWORD_09_A',6,-1,'CH_M',0,0],[11,'ITEM_CH_SWORD_09_C_RARE_HONOR',6,-1,'CH_M',1,0]],models:[[123,'CHAR_CH_MAN_TEST',0]]},[],{});
  f.Wardrobe.body = 'CH_M'; f.Settings.profile.wardrobe.eq[6] = { ref:11, plus:9 };
  const real = {slot:6,refObjId:10,typeFlags:tf,plus:0};
  const ev = {kind:'gameplay',state:{...f.World.gp,inventory:[real]}}; f.World.applyEvent(ev);
  assert.equal(f.World.gp.inventory[0].refObjId,10); assert.equal(real.refObjId,10);
  assert.equal(ev.state.inventory[0].refObjId,11); assert.equal(ev.state.inventory[0].plus,9);
  f.Settings.profile.wardrobe.on = false; f.Wardrobe.applyNow(); assert.equal(ev.state.inventory[0].refObjId,10);
});
test('delta gameplay events merge onto the last state and keep the bot in the world', () => {
  const f = fixture(), gid = f.World.gp.localGid;
  assert.ok(gid && f.World.inWorld());
  f.World.applyEvent({kind:'gameplay',state:{target:777},delta:true});
  assert.equal(f.World.gp.localGid, gid); assert.equal(f.World.gp.target, 777); assert.ok(f.World.inWorld());
  f.World.applyEvent({kind:'gameplay',state:{target:undefined,shop:undefined},delta:true});
  assert.equal(f.World.gp.target, undefined); assert.equal(f.World.gp.shop, undefined); assert.ok(f.World.inWorld());
  f.World.applyEvent({kind:'gameplay',state:{localGid:gid}});
  assert.equal(f.World.gp.target, undefined, 'a full state still replaces the old one');
});
test('delta gameplay events rebuild the skill catalog only when a new catalog arrives', () => {
  const f = fixture(); let builds = 0;
  f.bus.on('catalog', () => builds++);
  f.World.applyEvent({kind:'gameplay',state:{target:777},delta:true});
  assert.equal(builds, 0, 'a delta without skillCatalog keeps the old catalog');
  const catalog = [...f.World.catalog.values(), { id: 99001, group: 99001, level: 1, name: 'New skill', active: true }];
  f.World.applyEvent({kind:'gameplay',state:{skillCatalog:catalog},delta:true});
  assert.equal(builds, 1); assert.ok(f.World.skill(99001));
  f.World.applyEvent({kind:'gameplay',state:{target:778},delta:true});
  assert.equal(builds, 1);
  f.World.applyEvent({kind:'gameplay',state:{...f.World.gp, skillCatalog:[...catalog]}});
  assert.equal(builds, 2, 'a full state with a fresh catalog still rebuilds');
});
test('skill catalog survives null deltas and rebuilds after a world reset or character switch', () => {
  const f = fixture(); let builds = 0;
  f.bus.on('catalog', () => builds++);
  const catalog = [{ id: 99001, group: 99001, level: 1, name: 'A', active: true }, { id: 99002, group: 99001, level: 2, name: 'A2', active: true }];
  f.World.applyEvent({kind:'gameplay',state:{skillCatalog:catalog},delta:true});
  assert.equal(builds, 1);
  f.World.applyEvent({kind:'gameplay',state:{skillCatalog:null},delta:true});
  assert.equal(builds, 1); assert.ok(f.World.skill(99002), 'a null catalog in a delta keeps the old one');
  f.World.applyEvent({kind:'reset'});
  f.World.applyEvent({kind:'gameplay',state:{...f.World.gp, skillCatalog:structuredClone(catalog)}});
  assert.equal(builds, 2, 'a reconnect delivers a cloned catalog and rebuilds');
  f.World.applyEvent({kind:'bootstrap',value:{character:{name:'Other'}}});
  f.World.applyEvent({kind:'gameplay',state:{...f.World.gp, skillCatalog:[{ id: 99100, group: 99100, level: 3, name: 'B', active: true }]}});
  assert.equal(builds, 3); assert.ok(f.World.skill(99100)); assert.ok(!f.World.skill(99001), 'the old character skills are gone');
  f.World.applyEvent({kind:'gameplay',state:{skillCatalog:[{ id: 99100, group: 99100, level: 4, name: 'B', active: true }]},delta:true});
  assert.equal(builds, 4); assert.equal(f.World.skill(99100).level, 4, 'a levelled skill arrives as a new catalog and is applied');
});
test('all compatible paid avatar skins remain browsable without ownership or equipment filters', () => {
  const f = fixture(), items = [];
  for (let n=0;n<70;n++) items.push([100+n,'ITEM_MALL_AVATAR_M_PREMIUM_'+n,-1,n%4,'CH_M',0,0]);
  items.push([999,'ITEM_MALL_AVATAR_W_PREMIUM',-1,1,'CH_W',0,0]);
  f.WdData.build({items,models:[[123,'CHAR_CH_MAN_TEST',0]]},[],{}); f.Wardrobe.body='CH_M';
  f.LeanWardrobe.slot='a*'; f.LeanWardrobe.degree=13; f.LeanWardrobe.rarity='3';
  assert.equal(f.LeanWardrobe.rows().length,70); assert.equal(f.World.gp.avatarInventory,undefined);
  f.LeanWardrobe.slot='a2'; assert.equal(f.LeanWardrobe.rows().length,17);
  f.Wardrobe.view.slot='a2'; f.Wardrobe.pick(f.LeanWardrobe.rows()[0]);
  assert.equal(f.Wardrobe.buildAv([])[0].refObjId,102); assert.equal(f.commands.length,0);
  assert.equal(f.Wardrobe.validAv(1,999),null);
});
test('elixirs-only preset uses native types, clears include overrides and excludes other drops', () => {
  const f=fixture(),p=f.Settings.profile.hunt.pickup;
  p.include='potion'; f.Loot.preset('elixirs');
  assert.equal(p.include,'');
  const elixir=f.drop(30,3436); elixir.name='Localized reinforcement item';
  assert.equal(f.Loot.allowed(elixir),true);
  for (const tf of [2284,748,3436+2048, (11<<7)|108|(2<<11),44,108]) assert.equal(f.Loot.allowed(f.drop(tf,tf)),false);
  p.others=true; p.elixirs=false; assert.equal(f.Loot.allowed(elixir),false);
  f.Loot.preset('elixirs-gold'); assert.equal(f.Loot.allowed(f.drop(40,748)),true);
  assert.equal(f.Loot.allowed(f.drop(41,2284)),false);
  f.Loot.preset('all'); assert.equal(f.Loot.allowed(f.drop(42,2284)),true);
});
test('elixir filters preserve ownership, exclusions and full-bag stack merging', () => {
  const f=fixture(),d=f.drop(30,3436); f.Loot.preset('elixirs');
  d.groundItem.ownerJid=999; assert.equal(f.Loot.allowed(d),false); delete d.groundItem.ownerJid;
  f.Settings.profile.hunt.pickup.exclude='potion'; assert.equal(f.Loot.allowed(d),false);
  f.Settings.profile.hunt.pickup.exclude=''; f.World.gp.inventorySlotCount=13; assert.equal(f.Loot.allowed(d),false);
  f.World.gp.inventory=[{slot:13,refObjId:101,quantity:2,tooltip:{fields:{maxStack:50}}}]; assert.equal(f.Loot.allowed(d),true);
});
test('new alchemy category switches inherit old Other items preferences', () => {
  const f=fixture(); f.storage.set('sroAsistan:v7:profile:default',JSON.stringify({hunt:{pickup:{others:false}}}));
  f.Settings.importOriginal();
  for(const key of ['elixirs','powders','alchemy']) assert.equal(f.Settings.profile.hunt.pickup[key],false);
});
test('changing loot filters cancels an outstanding pickup before handing back control', () => {
  const f=fixture(); f.Loot.begin(f.drop()); f.Loot.preset('elixirs'); f.advance(1000);
  assert.equal(f.Loot.tick(),false); assert.equal(f.Loot.active,null); assert.equal(f.commands.at(-1).kind,'move');
});
test('idle, manual pause and walk-back do not change pet auto-grab settings', () => {
  const f = fixture(); pickupPet(f, 135);
  f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'cos-behavior'), false);
  f.Hunt.start(); f.Manual.lastAt = 100000; f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'cos-behavior'), false);
  f.Settings.profile.hunt.center.x = 400; f.WalkBack.start(true); f.advance(1000); f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'cos-behavior'), false);
});

test('revival return waits for inventory settlement without losing resume intent', () => {
  const f = fixture(); f.Controller.resumeAfterRevive = true;
  f.World.gp.pose.x = 300; f.World.gp.inventoryPending = true;
  f.Controller.tick(); f.advance(500); f.Controller.tick();
  assert.equal(f.Controller.resumeAfterRevive, true);
  assert.equal(f.WalkBack.active, null); assert.equal(f.notices.length, 0);
  f.World.gp.inventoryPending = false; f.Controller.tick();
  assert.equal(f.Controller.resumeAfterRevive, false);
  assert.equal(f.WalkBack.active.resume, true);
});

test('stop cancels a revival return waiting for inventory settlement', () => {
  const f = fixture(); f.Controller.resumeAfterRevive = true; f.World.gp.inventoryPending = true;
  f.Controller.tick(); f.toggleBot(); f.World.gp.inventoryPending = false; f.Controller.tick();
  assert.equal(f.Controller.resumeAfterRevive, false); assert.equal(f.WalkBack.active, null);
});

test('restarting walk-back preserves hunting on arrival', () => {
  const f = fixture(); f.Settings.profile.hunt.center.x = 400;
  f.Hunt.start(); f.WalkBack.start(); assert.equal(f.WalkBack.active.resume, true);
  f.advance(1000); f.WalkBack.start(); assert.equal(f.WalkBack.active.resume, true);
  f.World.gp.pose.x = 400; f.WalkBack.tick(); assert.equal(f.Hunt.running, true);
});
test('pet full chime alerts once and rearms after space is freed with a cooldown', () => {
  const f = fixture(), pet = pickupPet(f); let sounds = 0;
  f.Sound.play = kind => { if (kind !== 'pet-full') return false; sounds++; return true; };
  f.Hunt.start(); pet.status = 1; pet.inventory = [{ slot: 0, refObjId: 101, quantity: 1 }];
  f.Controller.tick(); f.advance(60000); f.Controller.tick();
  assert.equal(sounds, 1); assert.equal(f.notices.filter(n => /bag is full/.test(n)).length, 1);
  pet.inventory = []; f.Controller.tick(); pet.inventory = [{ slot: 0 }]; f.Controller.tick();
  assert.equal(sounds, 2);
  pet.inventory = []; f.Controller.tick(); pet.inventory = [{ slot: 0 }]; f.Controller.tick();
  assert.equal(sounds, 2); f.advance(30000); f.Controller.tick(); assert.equal(sounds, 3);
});

test('pet full alert respects toggle, collector, stopped and missing pet states', () => {
  const f = fixture(), pet = pickupPet(f); let sounds = 0;
  f.Sound.play = kind => { if (kind !== 'pet-full') return false; sounds++; return true; }; pet.status = 1; pet.inventory = [{ slot: 0 }];
  f.Controller.tick(); assert.equal(sounds, 0); f.Hunt.start();
  f.Settings.profile.hunt.pickup.petFullSound = false; f.Controller.tick(); assert.equal(sounds, 0);
  assert.ok(f.notices.some(n => /bag is full/.test(n)), 'the visible warning does not depend on the chime');
  f.Settings.profile.hunt.pickup.petFullSound = true;
  f.Settings.profile.hunt.pickup.collector = 'character'; f.Controller.tick(); assert.equal(sounds, 0);
  f.Settings.profile.hunt.pickup.collector = 'pet'; pet.dead = true; f.Controller.tick(); assert.equal(sounds, 0);
  pet.dead = false; f.Controller.tick(); assert.equal(sounds, 1);
});

test('blocked audio retries with cooldown and does not repeat full-bag notices', () => {
  const f = fixture(), pet = pickupPet(f); let attempts = 0;
  f.Sound.play = kind => kind === 'pet-full' && ++attempts >= 2; f.Hunt.start(); pet.status = 1; pet.inventory = [{ slot: 0 }];
  f.Controller.tick(); f.advance(1000); f.Controller.tick(); assert.equal(attempts, 1);
  f.advance(30000); f.Controller.tick(); assert.equal(attempts, 2);
  f.advance(60000); f.Controller.tick(); assert.equal(attempts, 2);
  assert.equal(f.notices.filter(n => /bag is full/.test(n)).length, 1);
});

test('pet chime schedules three gentle notes and leaves other bot sounds silent', () => {
  const f = fixture(); let notes = 0;
  assert.equal(f.Sound.play('pet-full'), false);
  f.Sound.ctx = { state: 'running', currentTime: 10, destination: {},
    createOscillator() { notes++; return { frequency: {}, connect() {}, start() {}, stop() {}, disconnect() {} }; },
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; } };
  assert.equal(f.Sound.play('good'), false); assert.equal(notes, 0);
  assert.equal(f.Sound.play('pet-full'), true); assert.equal(notes, 3);
});
function partyApplication(f) {
  f.Settings.profile.party.autoAcceptMatching = true;
  f.World.gp.social = { self: 10, leader: 10, options: 1, members: [{ id: 10 }] };
  f.World.gp.partyMatching = { own: { id: 5, type: 1 }, request: { a: 40, b: 50, expires: 110000, member: { name: 'Applicant' } } };
  return f.World.gp.partyMatching;
}

const jm = v => JSON.parse(JSON.stringify(v));
function joinMainFixture(extra = {}) {
  const f = fixture();
  Object.assign(f.Settings.profile.party, { joinMain: true, mainName: 'MainChar' });
  f.World.gp.social = { localName: 'AltChar', self: 0, leader: 0, options: 0, members: [], invitation: null };
  f.World.gp.partyMatching = { own: null, request: null, pending: null, joining: null, page: 1, pages: 1, rows: [], ...extra };
  return f;
}

test('alt account applies to the main account listing and waits for the answer', () => {
  const f = joinMainFixture({ rows: [{ id: 7, name: 'mainchar', members: 1, type: 1, min: 1, max: 90 }] });
  f.Controller.tick(); assert.deepEqual(jm(f.commands[0]), { kind: 'party-match-join', id: 7 });
  f.advance(5000); f.Controller.tick(); assert.equal(f.commands.length, 1);
});

test('auto-accept answers only applicants on the name list, and everyone when the list is empty', () => {
  let f = fixture(); partyApplication(f);
  f.Settings.profile.party.acceptNames = 'Friend, other'; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 0, 'Applicant is not listed');
  f.Settings.profile.party.acceptNames = 'friend,  APPLICANT'; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 1, 'listed, case-insensitively');
  f = fixture(); partyApplication(f); f.Settings.profile.party.acceptNames = ''; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 1, 'empty list accepts everyone');
});

function inviteFixture(extra = {}) {
  const f = fixture();
  Object.assign(f.Settings.profile.party, { autoInvite: true, inviteNames: 'Friend, other', ...extra });
  f.World.gp.social = { localName: 'Me', self: 0, leader: 0, options: 0, members: [], invitation: null };
  f.World.gp.partyMatching = { own: null, request: null, pending: null, joining: null, page: 1, pages: 1, rows: [] };
  const player = (gid, name, x = 100, z = 100) => f.World.ents.set(gid, { gid, kind: 'player', name, regionId: 1, x, y: 0, z });
  const invites = () => f.commands.filter(c => c.kind === 'party-invite');
  return { f, player, invites };
}

test('auto-invite is off by default and needs a name or the nearby option', () => {
  const { f, player, invites } = inviteFixture({ autoInvite: false }); player(5, 'Friend');
  f.Party.tick(); assert.equal(invites().length, 0, 'off by default');
  f.Settings.profile.party.autoInvite = true; f.Settings.profile.party.inviteNames = ''; f.Party.tick();
  assert.equal(invites().length, 0, 'no names and not anyone');
  assert.equal(f.Party.inviteMessage, '');
});

test('auto-invite asks listed players in view, any letter case, never unlisted players, yourself or members', () => {
  const { f, player, invites } = inviteFixture(); player(5, 'FRIEND', 9000, 9000); player(6, 'Stranger'); player(7, 'Me');
  f.Party.tick();
  assert.deepEqual(invites().map(c => c.gid), [5], 'listed, far away, other letter case');
  assert.equal(invites()[0].options, 3, 'solo: options follow the share settings');
  const g = inviteFixture(); g.player(5, 'Friend');
  g.f.World.gp.social = { localName: 'Me', self: 1, leader: 1, options: 1, members: [{ id: 1, name: 'Me' }, { id: 2, name: 'friend' }] };
  g.f.Party.tick(); assert.equal(g.invites().length, 0, 'already a member');
});

test('auto-invite options bits follow expShare and itemShare while solo', () => {
  const { f, player, invites } = inviteFixture(); f.Settings.profile.party.expShare = false; player(5, 'Friend'); f.Party.tick();
  assert.equal(invites()[0].options, 2);
  const g = inviteFixture(); g.f.Settings.profile.party.itemShare = false; g.player(5, 'Friend'); g.f.Party.tick();
  assert.equal(g.invites()[0].options, 1);
});

test('auto-invite anyone nearby stays within the radius', () => {
  const { f, player, invites } = inviteFixture({ inviteNames: '', inviteAnyone: true, inviteRadius: 300 });
  player(5, 'Near', 250, 100); player(6, 'Far', 500, 100); f.Party.tick();
  assert.deepEqual(invites().map(c => c.gid), [5]);
});

test('auto-invite needs the party leader or member invites, and a free slot', () => {
  const { f, player, invites } = inviteFixture(); player(5, 'Friend');
  const party = (self, options, count) => { f.World.gp.social = { localName: 'Me', self, leader: 1, options, members: Array.from({ length: count }, (_, i) => ({ id: i + 1, name: i ? 'M' + i : 'Leader' })) }; };
  party(2, 1, 2); f.Party.tick(); assert.equal(invites().length, 0, 'member without the invite option');
  assert.equal(f.Party.inviteMessage, 'Only the party leader can invite.');
  party(2, 5, 2); f.Party.tick(); assert.equal(invites().length, 1, 'member when options & 4');
  const g = inviteFixture(); g.player(5, 'Friend');
  g.f.World.gp.social = { localName: 'Me', self: 1, leader: 1, options: 0, members: [1, 2, 3, 4].map(id => ({ id, name: 'M' + id })) };
  g.f.Party.tick(); assert.equal(g.invites().length, 0, 'party of four without EXP share is full');
  assert.equal(g.f.Party.inviteMessage, 'Party full.');
  g.f.World.gp.social.options = 1; g.f.Party.tick(); assert.equal(g.invites().length, 1, 'eight with EXP share');
});

test('auto-invite backs off 30 s, 60 s, 120 s and resets once the player is in the party', () => {
  const { f, player, invites } = inviteFixture(); player(5, 'Friend');
  f.Party.tick(); f.Party.tick(); assert.equal(invites().length, 1, 'not repeated at once');
  f.advance(29000); f.Party.tick(); assert.equal(invites().length, 1);
  f.advance(1500); f.Party.tick(); assert.equal(invites().length, 2, 'asked again after 30 s');
  f.advance(59000); f.Party.tick(); assert.equal(invites().length, 2, 'the wait doubled');
  f.advance(1500); f.Party.tick(); assert.equal(invites().length, 3, 'asked again after 60 s');
  f.advance(119000); f.Party.tick(); assert.equal(invites().length, 3);
  f.advance(1500); f.Party.tick(); assert.equal(invites().length, 4);
  f.World.gp.social = { localName: 'Me', self: 1, leader: 1, options: 1, members: [{ id: 1, name: 'Me' }, { id: 5, name: 'Friend' }] };
  f.Party.tick(); assert.equal(f.Party.invitedAt.size, 0, 'a member resets the back-off');
});

test('auto-invite sends one invite at a time', () => {
  const { f, player, invites } = inviteFixture(); player(5, 'Friend'); player(6, 'Other');
  f.Party.tick(); assert.equal(invites().length, 1);
  f.advance(1000); f.Party.tick(); assert.equal(invites().length, 1, 'less than 3 s apart');
  f.advance(2500); f.Party.tick(); assert.deepEqual(invites().map(c => c.gid), [5, 6]);
});

test('auto-invite stays off for an alt that joins the party leader, and while stopped when asked', () => {
  const { f, player, invites } = inviteFixture({ joinMain: true, mainName: 'MainChar' }); player(5, 'Friend');
  f.Party.tick(); assert.equal(invites().length, 0); assert.equal(f.Party.inviteMessage, 'Off while joining the party leader.');
  f.World.gp.social.localName = 'mainchar'; f.Party.tick(); assert.equal(invites().length, 1, 'the named main may invite');
  const g = inviteFixture({ onlyWhileRunning: true }); g.player(5, 'Friend');
  g.f.Party.tick(); assert.equal(g.invites().length, 0, 'stopped');
  g.f.Hunt.running = true; g.f.Party.tick(); assert.equal(g.invites().length, 1, 'running');
});

test('auto-invite does nothing outside the world and reset clears its memory', () => {
  const { f, player, invites } = inviteFixture(); player(5, 'Friend');
  f.World.phase = 'login'; f.Party.tick(); assert.equal(invites().length, 0);
  f.World.phase = 'world'; f.Party.tick(); assert.equal(invites().length, 1);
  f.Party.reset(); assert.equal(f.Party.invitedAt.size, 0); f.advance(3500); f.Party.tick(); assert.equal(invites().length, 2, 'reset forgets the back-off');
});

test('the alt leaves a party led by someone else only when asked to, and keeps the named leader party', () => {
  const f = joinMainFixture(); const party = f.Settings.profile.party;
  const inParty = leaderName => { f.World.gp.social = { localName: 'AltChar', self: 2, leader: 1, options: 1, members: [{ id: 1, name: leaderName }, { id: 2, name: 'AltChar' }], invitation: null }; };
  f.World.ents.set(56, { gid: 56, kind: 'player', name: 'MainChar', ...f.Hunt.cfg().center });
  inParty('Stranger'); f.Party.tick(); assert.equal(f.commands.filter(c => c.kind === 'party-leave').length, 0, 'off by default');
  party.leaveIfNotLeader = true; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-leave').length, 1, 'leader is someone else');
  f.advance(1000); f.Party.tick(); assert.equal(f.commands.filter(c => c.kind === 'party-leave').length, 1, 'not repeated at once');
  const g = joinMainFixture(); g.Settings.profile.party.leaveIfNotLeader = true;
  g.World.gp.social = { localName: 'AltChar', self: 2, leader: 1, options: 1, members: [{ id: 1, name: 'mainchar' }, { id: 2, name: 'AltChar' }], invitation: null };
  g.Party.tick(); assert.equal(g.commands.filter(c => c.kind === 'party-leave').length, 0, 'the named leader, any letter case');
});

test('the party the game hands to another member stays together until the party leader is back at the hunting spot', () => {
  const f = joinMainFixture(); f.Settings.profile.party.leaveIfNotLeader = true;
  f.World.gp.social = { localName: 'AltChar', self: 2, leader: 1, options: 1, members: [{ id: 1, name: 'OtherAlt' }, { id: 2, name: 'AltChar' }], invitation: null };
  const leaves = () => f.commands.filter(c => c.kind === 'party-leave').length, H = f.Hunt.cfg();
  f.Party.tick(); assert.equal(leaves(), 0, 'the main is not in view');
  assert.match(f.Party.joinMessage, /leaving it once MainChar is back/);
  const main = { gid: 56, kind: 'player', name: 'mainchar', regionId: H.center.regionId, x: H.center.x + H.radius + 400, y: 0, z: H.center.z };
  f.World.ents.set(56, main); f.Party.tick(); assert.equal(leaves(), 0, 'in view, but away from the hunting area');
  main.x = H.center.x + H.radius + 200; f.Party.tick(); assert.equal(leaves(), 1, 'back near the hunting area, any letter case');
  const g = joinMainFixture(); g.Settings.profile.party.leaveIfNotLeader = true; g.Hunt.cfg().center = null;
  g.World.gp.social = { localName: 'AltChar', self: 2, leader: 1, options: 1, members: [{ id: 1, name: 'OtherAlt' }, { id: 2, name: 'AltChar' }], invitation: null };
  g.World.ents.set(56, { gid: 56, kind: 'player', name: 'MainChar', regionId: 9, x: 5000, y: 0, z: 5000 });
  g.Party.tick(); assert.equal(g.commands.filter(c => c.kind === 'party-leave').length, 1, 'without a hunting spot, in view is enough');
});

test('the main answers a party application while dead or waiting after a revive', () => {
  for (const state of ['dead', 'revived', 'not-local']) {
    const f = fixture(); partyApplication(f); f.Hunt.start();
    if (state === 'dead') f.World.isDead = () => true;
    else if (state === 'revived') { f.Controller.resumeAfterRevive = true; f.World.gp.inventoryPending = true; }
    else { f.Controller.resumeAfterRevive = true; f.World.local = () => false; }
    f.Controller.tick();
    assert.deepEqual(jm(f.commands.filter(c => c.kind === 'party-match-answer')), [{ kind: 'party-match-answer', a: 40, b: 50, answer: 1 }], state);
  }
});

test('alt account applies again when the main never answered its application', () => {
  const f = joinMainFixture({ rows: [{ id: 7, name: 'MainChar', members: 2, type: 1, min: 1, max: 90 }] });
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.gp.partyMatching = { ...f.World.gp.partyMatching, joining: { id: 7 } };
  f.advance(10000); f.Controller.tick(); assert.equal(f.commands.length, 1, 'still waiting for the answer');
  f.advance(25000); f.Controller.tick(); assert.deepEqual(jm(f.commands[1]), { kind: 'party-match-page', page: 1 }, 'the board is read again first');
  f.advance(500); f.Controller.tick(); assert.deepEqual(jm(f.commands[2]), { kind: 'party-match-join', id: 7 });
});

test('alt account reads the board again before applying again, so it follows a listing the main registered anew', () => {
  const f = joinMainFixture({ rows: [{ id: 7, name: 'MainChar', members: 2, type: 1, min: 1, max: 90 }] });
  f.Controller.tick(); assert.deepEqual(jm(f.commands.at(-1)), { kind: 'party-match-join', id: 7 });
  f.World.gp.partyMatching = { ...f.World.gp.partyMatching, pending: null, joining: { name: 'MainChar' }, result: 2 };
  f.advance(31000); f.Controller.tick();
  assert.deepEqual(jm(f.commands.at(-1)), { kind: 'party-match-page', page: 1 }, 'the old listing number is not used again');
  assert.match(f.Party.joinMessage, /again/);
  f.World.gp.partyMatching = { ...f.World.gp.partyMatching, pending: null, joining: null, result: null, rows: [{ id: 9, name: 'MainChar', members: 2, type: 1, min: 1, max: 90 }] };
  f.advance(500); f.Controller.tick();
  assert.deepEqual(jm(f.commands.at(-1)), { kind: 'party-match-join', id: 9 });
  assert.equal(f.commands.filter(c => c.kind === 'party-match-join' && c.id === 7).length, 1);
});

test('alt account pages the board until it finds the main, then rests', () => {
  const f = joinMainFixture({ pages: 2, rows: [{ id: 3, name: 'Other', members: 1, type: 0, min: 1, max: 90 }] });
  f.Controller.tick(); assert.deepEqual(jm(f.commands[0]), { kind: 'party-match-page', page: 1 });
  f.advance(3000); f.World.gp.partyMatching = { ...f.World.gp.partyMatching, page: 2 };
  f.Controller.tick(); assert.deepEqual(jm(f.commands[1]), { kind: 'party-match-page', page: 2 });
  f.advance(3000); f.World.gp.partyMatching = { ...f.World.gp.partyMatching, page: 2 };
  f.Controller.tick(); assert.equal(f.commands.length, 2); assert.match(f.Party.joinMessage, /No listing/);
});

test('alt account accepts the main invitation only, and never leaves another party', () => {
  const f = joinMainFixture();
  f.World.ents.set(55, { gid: 55, kind: 'player', name: 'Stranger' });
  f.World.gp.social.invitation = { type: 2, gid: 55, options: 1 };
  f.Controller.tick(); assert.ok(!f.commands.some(c => c.kind === 'social-consent'));
  f.World.ents.set(56, { gid: 56, kind: 'player', name: 'MainChar' });
  f.World.gp.social.invitation = { type: 2, gid: 56, options: 1 };
  f.Controller.tick(); assert.deepEqual(jm(f.commands.find(c => c.kind === 'social-consent')), { kind: 'social-consent', accept: true });
  const g = joinMainFixture({ rows: [{ id: 7, name: 'MainChar', members: 1, type: 1, min: 1, max: 90 }] });
  g.World.gp.social.members = [{ id: 1, name: 'AltChar' }, { id: 2, name: 'Friend' }];
  g.Controller.tick(); assert.equal(g.commands.length, 0);
});

test('alt account stays out of the main party when it is full or the level is out of range', () => {
  const f = joinMainFixture({ rows: [{ id: 7, name: 'MainChar', members: 4, type: 0, min: 1, max: 90 }] });
  f.Controller.tick(); assert.equal(f.commands.length, 0); assert.match(f.Party.joinMessage, /full/);
  const g = joinMainFixture({ rows: [{ id: 7, name: 'MainChar', members: 1, type: 0, min: 80, max: 90 }] });
  g.World.gp.progression = { level: 20 }; g.Controller.tick(); assert.equal(g.commands.length, 0); assert.match(g.Party.joinMessage, /outside/);
});

test('party matching is opt-in and accepts once while hunting is stopped', () => {
  const f = fixture(); assert.equal(f.Settings.profile.party.autoAcceptMatching, false);
  partyApplication(f); f.Settings.profile.party.autoAcceptMatching = false;
  f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.Settings.profile.party.autoAcceptMatching = true; f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands[0])), { kind: 'party-match-answer', a: 40, b: 50, answer: 1 });
  f.advance(1000); f.Controller.tick(); assert.equal(f.commands.length, 1); assert.equal(f.Hunt.running, false);
});

test('party matching permits first applicant but never approves for another leader', () => {
  const f = fixture(), m = partyApplication(f);
  f.World.gp.social.leader = 99; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.gp.social = { leader: 0, self: 0, options: 0, members: [] };
  f.Controller.tick(); assert.equal(f.commands[0].answer, 1);
});

test('party matching respects four and eight member capacity', () => {
  for (const [options, capacity] of [[0, 4], [1, 8]]) {
    const f = fixture(); partyApplication(f); f.World.gp.social.options = options;
    f.World.gp.social.members = Array.from({ length: capacity }, (_, id) => ({ id }));
    f.Controller.tick(); assert.equal(f.commands.length, 0);
    f.World.gp.social.members.pop(); f.Controller.tick(); assert.equal(f.commands.length, 1);
  }
});

test('shared EXP accepts successive applicants past four through eight without toggling', () => {
  for (const options of [1, 3, 5, 7]) for (const autoRecruit of [false, true]) {
    const f = fixture(); partyApplication(f);
    Object.assign(f.Settings.profile.party, { autoRecruit, autoAcceptMatching: !autoRecruit });
    let members = [{ id: 10 }];
    const own = { id: 5, type: options };
    for (let size = 1; size <= 8; size++) {
      const request = { a: 40, b: 50 + size, expires: f.World.simNow() + 10000, member: { name: 'Applicant' + size } };
      // Fresh native-style snapshots, including consecutive requests where the
      // bot never observes the intervening request:null acknowledgement.
      f.World.applyGameplay({ ...f.World.gp,
        social: { self: 10, leader: 10, options, members },
        partyMatching: { own, pending: null, request } });
      f.Controller.tick(); f.Controller.tick();
      assert.equal(f.commands.length, Math.min(size, 7), `options=${options}, recruit=${autoRecruit}, members=${size}`);
      if (size < 8) {
        assert.equal(f.commands.at(-1).b, request.b);
        members = [...members, { id: 100 + size }];
      }
      f.advance(500);
    }
    assert.equal(f.commands.every(c => c.kind === 'party-match-answer' && c.answer === 1), true);
  }
});

test('shared EXP resumes accepting after a full party loses a member', () => {
  const f = fixture(); partyApplication(f);
  f.Settings.profile.party.autoAcceptMatching = false; f.Settings.profile.party.autoRecruit = true;
  const social = { self: 10, leader: 10, options: 3, members: Array.from({ length: 8 }, (_, n) => ({ id: 10 + n })) };
  const matching = { ...f.World.gp.partyMatching, own: { id: 5, type: 3 }, pending: null };
  f.World.applyGameplay({ ...f.World.gp, social, partyMatching: matching });
  f.Controller.tick(); assert.equal(f.commands.length, 0);
  assert.match(f.Party.message, /Party full/);
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, social: { ...social, members: social.members.slice(0, 7) },
    partyMatching: { ...matching, request: { ...matching.request, b: 99, expires: f.World.simNow() + 10000 } } });
  f.Controller.tick(); assert.equal(f.commands.length, 1); assert.equal(f.commands[0].b, 99);
  assert.match(f.Party.message, /accepting applicants/);
});

test('native party sharing controls capacity even when saved recruitment settings differ', () => {
  for (const options of [0, 1]) {
    const f = fixture(); partyApplication(f);
    Object.assign(f.Settings.profile.party, { autoRecruit: true, expShare: !options });
    f.World.gp.social.options = options;
    f.World.gp.social.members = Array.from({ length: 5 }, (_, n) => ({ id: 10 + n }));
    f.Controller.tick(); assert.equal(f.commands.length, options ? 1 : 0);
  }
});

test('party matching leaves invitations and expired or unclocked requests alone', () => {
  const f = fixture(), m = partyApplication(f), request = m.request;
  m.request = null; f.World.gp.social.invitation = { type: 2, gid: 99 };
  f.Controller.tick(); assert.equal(f.commands.length, 0);
  m.request = request; f.World.simOffset = null; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.simOffset = 0; request.expires = 100000; f.Controller.tick(); assert.equal(f.commands.length, 0);
  request.expires = 110000; f.World.phase = 'login'; f.Controller.tick(); assert.equal(f.commands.length, 0);
});

test('party matching retries failed dispatch and correlates replacement requests', () => {
  const f = fixture(), m = partyApplication(f), raw = f.Cmd.raw;
  f.Cmd.raw = () => false; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.Cmd.raw = raw; f.Controller.tick(); assert.equal(f.commands.length, 1);
  m.request = { ...m.request, b: 51 }; f.advance(300); f.Controller.tick();
  assert.equal(f.commands.length, 2); assert.equal(f.commands[1].b, 51);
  m.request = { ...m.request, b: 52 }; f.Settings.profile.party.autoAcceptMatching = false;
  f.advance(300); f.Controller.tick(); assert.equal(f.commands.length, 2);
});

test('a live application is accepted even when the local listing record is missing', () => {
  // Seen in the field: after the first member joined and left, the server still routed applications to the
  // bot while its own-listing record was empty, so every later application was ignored.
  for (const autoRecruit of [false, true]) {
    const f = fixture(); f.Settings.profile.party.autoAcceptMatching = true; f.Settings.profile.party.autoRecruit = autoRecruit;
    f.Settings.profile.party.expShare = false; f.Settings.profile.party.itemShare = false;
    const solo = { self: 0, leader: 0, options: 0, members: [] };
    const request = { a: 40, b: 50, expires: f.World.simNow() + 10000, member: { name: 'Applicant' } };
    f.World.applyGameplay({ ...f.World.gp, social: solo, partyMatching: { own: null, pending: null, request, result: 2 } });
    f.Controller.tick();
    assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 1, 'autoRecruit=' + autoRecruit);
    assert.equal(f.Diagnostics.party().includes('listing missing'), false);
    // Still refused when someone else leads, the party is full, or the deadline has passed.
    const g = fixture(); g.Settings.profile.party.autoAcceptMatching = true;
    g.World.applyGameplay({ ...g.World.gp, social: { self: 10, leader: 99, options: 1, members: [{ id: 10 }] }, partyMatching: { own: null, pending: null, request } });
    g.Controller.tick(); assert.equal(g.commands.length, 0);
    g.World.applyGameplay({ ...g.World.gp, social: { self: 10, leader: 10, options: 0, members: Array.from({ length: 4 }, (_, n) => ({ id: 10 + n })) }, partyMatching: { own: null, pending: null, request } });
    g.Controller.tick(); assert.equal(g.commands.length, 0);
    g.World.applyGameplay({ ...g.World.gp, social: { self: 10, leader: 10, options: 1, members: [{ id: 10 }] }, partyMatching: { own: null, pending: null, request: { ...request, expires: g.World.simNow() - 1 } } });
    g.Controller.tick(); assert.equal(g.commands.length, 0);
  }
});
test('resurrection offers are accepted only from party members while dead, beast form only with its switch on', () => {
  const setup = (change = {}) => {
    const f = fixture(); f.Settings.profile.party.acceptRes = true; f.World.isDead = () => true;
    f.World.ents.set(77, { gid: 77, kind: 'player', name: 'Healer' }); f.World.ents.set(78, { gid: 78, kind: 'player', name: 'Stranger' });
    f.World.gp.social = { localName: 'Me', self: 10, leader: 10, options: 1, members: [{ id: 10, name: 'Me' }, { id: 11, name: 'Healer' }], resurrection: { gid: 77 }, ...change };
    return f;
  };
  const answers = f => f.commands.filter(c => c.kind === 'resurrection-consent');
  let f = setup(); assert.equal(f.Hunt.running, false); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(answers(f))), [{ kind: 'resurrection-consent', accept: true }], 'answered with hunting stopped');
  f = setup({ resurrection: { gid: 78 } }); f.Controller.tick(); assert.equal(answers(f).length, 0);
  f = setup({ resurrection: { gid: 77, mutation: true } }); assert.equal(f.Settings.profile.party.acceptBeast, true, 'on by default');
  f.Controller.tick(); assert.deepEqual(answers(f).map(a => a.accept), [true], 'a beast-form revival from a party member is accepted');
  assert.ok(f.notices.some(n => /beast form/.test(n)));
  f = setup({ resurrection: { gid: 77, mutation: true } }); f.Settings.profile.party.acceptBeast = false; f.Controller.tick(); assert.equal(answers(f).length, 0, 'switch off: left to the player');
  f = setup({ resurrection: { gid: 78, mutation: true } }); f.Controller.tick(); assert.equal(answers(f).length, 0, 'a stranger\'s beast form is not answered');
  f = setup({ resurrection: { gid: 999 } }); f.Controller.tick(); assert.equal(answers(f).length, 0);
  f = setup(); f.World.isDead = () => false; f.Controller.tick(); assert.equal(answers(f).length, 0);
  f = setup(); f.Settings.profile.party.acceptRes = false; f.Controller.tick(); assert.equal(answers(f).length, 0);
  f = setup(); f.Hunt.start(); f.Controller.tick(); assert.equal(answers(f).length, 1, 'also answered while hunting is stopped by death handling');
});
test('gameplay mirror exposes party matching requests and clears answered requests', () => {
  const f = fixture(), m = partyApplication(f);
  f.World.applyGameplay({ ...f.World.gp, partyMatching: m }); f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { ...m, request: null } });
  f.advance(300); f.Controller.tick(); assert.equal(f.commands.length, 1);
});
function recruiting(f) {
  f.Settings.profile.party.autoRecruit = true;
  f.World.gp.progression.level = 30;
  f.World.gp.social = { self: 0, leader: 0, options: 0, members: [] };
  f.World.gp.partyMatching = { own: null, request: null, pending: null };
  return f.World.gp.partyMatching;
}
test('auto-recruit registers saved settings while hunting is stopped', () => {
  const f = fixture(); assert.equal(f.Settings.profile.party.autoRecruit, false); recruiting(f);
  Object.assign(f.Settings.profile.party, { title: 'My party', min: 20, max: 40, itemShare: false });
  f.Controller.tick(); assert.equal(f.Hunt.running, false);
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands[0])), { kind: 'party-match-register', registration: { party: 0, type: 1, purpose: 0, min: 20, max: 40, title: 'My party' } });
});
test('auto-recruit registers listings above level 90 up to level 100', () => {
  const f = fixture(); assert.equal(f.Settings.profile.party.max, 100); recruiting(f);
  Object.assign(f.Settings.profile.party, { min: 95, max: 100 }); f.Controller.tick();
  assert.deepEqual([f.commands[0]?.registration.min, f.commands[0]?.registration.max], [95, 100]);
  const g = fixture(); recruiting(g); g.Settings.profile.party.max = 101; g.Controller.tick();
  assert.equal(g.commands.length, 0); assert.match(g.Party.message, /within 1-100/);
});
test('auto-recruit preserves existing listings and existing party sharing options', () => {
  const f = fixture(), m = recruiting(f); m.own = { id: 5, type: 0 };
  f.Controller.tick(); assert.equal(f.commands.length, 0);
  m.own = null; f.World.gp.social = { self: 10, leader: 10, options: 6, members: [{ id: 10 }] };
  f.Controller.tick(); assert.equal(f.commands[0].registration.type, 6);
});
test('auto-recruit waits for confirmation without duplicate or blind repeat registrations', () => {
  const f = fixture(), m = recruiting(f); f.Controller.tick();
  f.advance(1000); m.pending = 'register'; f.Controller.tick();
  f.advance(60000); m.pending = null; m.result = 9; f.Controller.tick();
  assert.equal(f.commands.length, 1);
});
test('auto-recruit recovers a refused registration from fresh idle state without toggling', () => {
  const f = fixture(); recruiting(f); f.Controller.tick();
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { ...f.World.gp.partyMatching, pending: 'register' } });
  f.advance(1000); f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { ...f.World.gp.partyMatching, pending: null, result: 9 } });
  f.advance(28900); f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.advance(100); f.Controller.tick(); assert.equal(f.commands.length, 2);
  assert.equal(f.Settings.profile.party.autoRecruit, true); assert.equal(f.Hunt.running, false);
  f.Controller.tick(); assert.equal(f.commands.length, 2);
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { ...f.World.gp.partyMatching, own: { id: 5, type: 1 }, pending: null } });
  f.advance(60000); f.Controller.tick(); assert.equal(f.commands.length, 2);
  assert.equal(f.Party.registration, null);
});
test('auto-recruit retry waits for fresh explicitly idle matching state and preserves pending requests', () => {
  const f = fixture(); recruiting(f); f.Controller.tick(); f.advance(60000);
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  for (const change of [{ pending: 'register' }, { pending: 'page' }, { pending: undefined }, { own: undefined, pending: null },
      { pending: null, request: { a: 1, b: 2 } }, { pending: null, joining: { name: 'Other' } }]) {
    f.World.applyGameplay({ ...f.World.gp, partyMatching: { own: null, pending: null, request: null, ...change } });
    f.Controller.tick(); assert.equal(f.commands.length, 1);
  }
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { own: null, pending: null, request: null } });
  f.Controller.tick(); assert.equal(f.commands.length, 2);
});
test('auto-recruit keeps retrying at thirty-second intervals while enabled and stops when disabled', () => {
  const f = fixture(); recruiting(f); f.Controller.tick();
  for (let attempt = 2; attempt <= 4; attempt++) {
    f.World.applyGameplay({ ...f.World.gp, partyMatching: { own: null, pending: null, request: null, result: 9 } });
    f.advance(30000); f.Controller.tick(); assert.equal(f.commands.length, attempt);
    for (let tick = 0; tick < 10; tick++) f.Controller.tick();
    assert.equal(f.commands.length, attempt);
  }
  f.Settings.profile.party.autoRecruit = false;
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { own: null, pending: null, request: null } });
  f.advance(60000); f.Controller.tick(); assert.equal(f.commands.length, 4);
});
test('auto-recruit revalidates leadership, capacity and settings before retrying registration', () => {
  const f = fixture(); recruiting(f); f.Controller.tick(); f.advance(30000);
  f.World.applyGameplay({ ...f.World.gp, partyMatching: { own: null, pending: null, request: null } });
  f.World.gp.social = { self: 10, leader: 20, options: 1, members: [{ id: 10 }] };
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.gp.social.leader = 10; f.World.gp.social.members = Array(8).fill({ id: 10 });
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.gp.social.members.pop(); f.Settings.profile.party.title = '';
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.Settings.profile.party.title = 'Recovered party'; f.Controller.tick();
  assert.equal(f.commands.length, 2); assert.equal(f.commands[1].registration.title, 'Recovered party');
});
test('auto-recruit restores a confirmed listing after it disappears and space opens', () => {
  const f = fixture(), m = recruiting(f); f.Controller.tick();
  m.own = { id: 5, type: 1 }; f.Controller.tick();
  f.World.gp.social = { self: 10, leader: 10, options: 1, members: Array(8).fill({ id: 10 }) };
  m.own = null; f.advance(31000); f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.gp.social.members.pop(); f.Controller.tick(); assert.equal(f.commands.length, 2);
});
test('auto-recruit accepts matching applicants without requiring the separate accept switch', () => {
  const f = fixture(), m = recruiting(f); m.own = { id: 5, type: 1 };
  m.request = { a: 40, b: 50, expires: 110000, member: { name: 'Applicant' } };
  f.Controller.tick(); assert.equal(f.commands[0].kind, 'party-match-answer');
  f.Settings.profile.party.autoRecruit = false; m.request.b++; f.advance(500); f.Controller.tick(); assert.equal(f.commands.length, 1);
});
test('auto-recruit skips non-leaders, low level, pending matching and invalid listing settings', () => {
  const f = fixture(), m = recruiting(f);
  f.World.gp.social = { self: 10, leader: 20, options: 1, members: [{ id: 10 }] }; f.Controller.tick();
  f.World.gp.social = { self: 0, leader: 0, options: 0, members: [] };
  f.World.gp.progression.level = 4; f.Controller.tick(); f.World.gp.progression.level = 30;
  m.pending = 'join'; f.Controller.tick(); m.pending = null;
  f.Settings.profile.party.title = ''; f.Controller.tick(); f.Settings.profile.party.title = 'Test';
  f.Settings.profile.party.min = 60; f.Settings.profile.party.max = 30; f.Controller.tick();
  assert.equal(f.commands.length, 0);
});
test('auto-recruit validates listing purpose against job suit', () => {
  const f = fixture(); recruiting(f); f.Settings.profile.party.purpose = 2;
  f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.gp.inventory = [{ slot: 8, typeFlags: (1 << 11) | 0x3ac }];
  f.Controller.tick(); assert.equal(f.commands[0].registration.purpose, 2);
});
function resurrection(f) {
  f.Settings.profile.party.autoRes = true;
  f.World.gp.social = { localName: 'Me', self: 10, leader: 10, options: 1, members: [{ id: 10, name: 'Me' }, { id: 11, name: 'Mate', status: 0 }] };
  f.World.gp.skills = [10067];
  f.World.rebuildCatalog([{ id: 10067, group: 638, level: 1, name: 'Rebirth', targetRequired: true, targets: 178, masteries: [{ ID: 518, Level: 10 }] }]);
  f.World.ents.set(50, { gid: 50, kind: 'player', name: 'Mate', regionId: 1, x: 110, y: 0, z: 100, appearanceState: [2, 0, 0] });
  return f.World.gp.social.members[1];
}
function resurrectionTravel() {
  const f = fixture(); resurrection(f); f.Hunt.start();
  Object.assign(f.World.skill(10067), { range: 100, actionMs: 1000 });
  f.World.ents.get(50).x = 350; return f;
}
// Party support: Tank at 40% HP and Mage at 90% (party status low nibble = HP tenths), both in view within 30 m.
function support(f) {
  f.World.gp.social = { localName: 'Me', self: 10, leader: 10, options: 1, members: [{ id: 10, name: 'Me' }, { id: 11, name: 'Tank', status: 0x54 }, { id: 12, name: 'Mage', status: 0x99 }] };
  f.World.gp.skills = [2001, 2002, 2003];
  f.World.rebuildCatalog([
    { id: 2001, group: 900, level: 1, name: 'Heal', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2002, group: 901, level: 1, name: 'Guard', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2003, group: 902, level: 1, name: 'Healing circle', targetRequired: false, targets: 1 },
  ]);
  f.World.ents.set(60, { gid: 60, kind: 'player', name: 'Tank', regionId: 1, x: 150, y: 0, z: 100, appearanceState: [0, 0, 0] });
  f.World.ents.set(61, { gid: 61, kind: 'player', name: 'Mage', regionId: 1, x: 160, y: 0, z: 100, appearanceState: [0, 0, 0] });
  const c = f.Settings.profile.party.support;
  f.Hunt.start(); f.commands.length = 0;
  return c;
}
const casts = f => f.commands.filter(c => c.kind === 'select' || c.kind === 'skill').map(c => c.kind === 'select' ? 'select ' + c.gid : 'skill ' + c.skillId + ' ' + (c.gid ?? 'none'));
test('party support is off by default, then heals the lowest member in range before anything else', () => {
  const f = fixture(), c = support(f);
  assert.equal(c.enabled, false); c.heal = { id: 2001, group: 900, pct: 60, self: false }; c.buffs = [{ id: 2002, group: 901 }];
  f.Controller.tick(); assert.deepEqual(casts(f), [], 'off by default');
  c.enabled = true; f.advance(1000); f.Controller.tick();
  assert.deepEqual(casts(f), ['select 60', 'skill 2001 60'], 'Tank at 40% is healed before any buff');
  assert.equal(f.Controller.mode, 'party support');
  f.World.gp.social.members[1].status = 0x5a; f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 60', 'skill 2002 60'], 'healed: now the buff, Tank first');
  f.World.gp.attachedEffects = [{ gid: 60, skill: 2002, token: 1 }]; f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 61', 'skill 2002 61'], 'Tank has it, Mage is next');
  f.World.gp.attachedEffects.push({ gid: 61, skill: 2002, token: 2 }); f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2002 1'], 'party is buffed: the caster gets it last');
  f.World.gp.attachedEffects.push({ gid: 1, skill: 2002, token: 3 }); f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'everyone is buffed');
  assert.match(f.Support.message, /healed and buffed/);
});
test('party buffs honour the member list, back off after two misses and never walk to members', () => {
  const f = fixture(), c = support(f);
  c.enabled = true; f.World.gp.social.members[1].status = 0x5a; c.buffs = [{ id: 2002, group: 901, only: 'mage' }];
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 61', 'skill 2002 61'], 'only Mage is on the list');
  f.commands.length = 0; f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'waits to see the buff on Mage');
  f.advance(5000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 61', 'skill 2002 61'], 'first miss: tried again');
  f.commands.length = 0; f.advance(7000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'second miss: backs off');
  f.advance(30000); f.Controller.tick(); assert.deepEqual(casts(f), []);
  f.advance(31000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 61', 'skill 2002 61'], 'a minute later it tries again');
  f.commands.length = 0; f.World.ents.get(61).x = 600;
  f.advance(10000); f.Controller.tick(); assert.equal(casts(f).length, 0, 'out of range: nothing cast');
  assert.equal(f.commands.some(c => c.kind === 'move' && c.destination?.x === 600), false, 'and no walking to the member');
});
// Tank wears Earth Fire Protection (3001), which the server says Guard (2002) cannot overlap.
function overlapping() {
  const f = fixture(), c = support(f);
  f.World.rebuildCatalog([
    { id: 2001, group: 900, level: 1, name: 'Heal', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2002, group: 901, level: 1, name: 'Guard', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2003, group: 902, level: 1, name: 'Healing circle', targetRequired: false, targets: 1 },
    { id: 3001, group: 950, level: 1, name: 'Earth Fire Protection', targetRequired: true, targets: 1 | 16 | 32 },
  ]);
  c.enabled = true; f.World.gp.social.members[1].status = 0x5a; c.buffs = [{ id: 2002, group: 901 }];
  f.World.gp.attachedEffects = [{ gid: 60, skill: 3001, token: 9 }];
  f.Combat.init(); // as in the game: the refusal notice also blocks the skill for the selected member
  return { f, c };
}
test('a party buff the game refuses as "cannot overlap" skips that member and still reaches the others', () => {
  const { f } = overlapping();
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 60', 'skill 2002 60'], 'Tank first');
  f.World.gp.target = 60; f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' });
  assert.ok(f.Log.lines.some(l => /Tank has a buff that Guard does not stack with; skipping Tank until it ends/.test(l.text)));
  assert.equal(f.Combat.stuck.has('2002:60'), true, 'Combat counts the refusal against Tank, as in the game');
  f.commands.length = 0; f.advance(2000); f.Controller.tick();
  assert.deepEqual(casts(f), ['select 61', 'skill 2002 61'], 'Tank is still selected, but Mage gets the buff');
  assert.equal(f.Combat.stuck.has('2002:60'), false, 'the refusal no longer blocks Guard for self buffs and the rotation');
  f.World.gp.attachedEffects.push({ gid: 61, skill: 2002, token: 2 }); f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2002 1'], 'then the caster');
  f.World.gp.attachedEffects.push({ gid: 1, skill: 2002, token: 3 }); f.commands.length = 0;
  f.advance(60000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'Tank is skipped while it wears Earth Fire Protection');
  assert.match(f.Support.message, /Skipped \(a buff that does not stack\): Tank/);
  assert.equal(f.Log.lines.some(l => /did not show on Tank/.test(l.text)), false, 'no "did not show" warnings for a refused member');
  f.World.gp.attachedEffects = f.World.gp.attachedEffects.filter(e => e.skill !== 3001);
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2002 60'], 'its protection ended: Tank (still selected) is tried again');
});
test('only an overlap refusal right after a party buff marks the member', () => {
  const { f } = overlapping();
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 60', 'skill 2002 60']);
  f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_WRONGDISTANCE' });
  assert.equal(f.Support.overlaps.size, 0, 'another refusal is not an overlap');
  Object.assign(f.Combat, { lastCastId: 2003, lastCastGid: 0 }); f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' });
  assert.equal(f.Support.overlaps.size, 0, 'another skill was cast after the party buff: the refusal is not ours');
  f.Support.reset(); f.commands.length = 0; f.advance(60000); f.Controller.tick();
  f.advance(3000); f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' });
  assert.equal(f.Support.overlaps.size, 0, 'too late to belong to the party buff');
  f.Support.reset(); f.commands.length = 0; f.advance(60000); f.Controller.tick();
  f.bus.emit('notice', { key: 'UIIT_STT_SKILL_USE_FAIL_OVERLAP_COUNT' });
  assert.equal(f.Support.overlaps.size, 1, 'too many buffs on the member counts as well');
  f.Support.reset(); assert.equal(f.Support.overlaps.size, 0, 'a reset forgets it');
});
test('a member refused without a visible buff to wait for is tried again after a minute', () => {
  const { f } = overlapping();
  f.World.gp.attachedEffects = [];
  f.advance(1000); f.Controller.tick(); f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' });
  f.World.gp.attachedEffects = [{ gid: 61, skill: 2002, token: 2 }, { gid: 1, skill: 2002, token: 3 }]; f.commands.length = 0;
  f.advance(30000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'skipped for now');
  f.advance(31000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 60', 'skill 2002 60'], 'tried again a minute later');
});
test('a heal refused for one member still goes to another low member', () => {
  const f = fixture(), c = support(f);
  c.enabled = true; c.heal = { id: 2001, group: 900, pct: 95, self: false }; f.Combat.init();
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 60', 'skill 2001 60'], 'Tank at 40% first');
  f.World.gp.target = 60; f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_WRONGDISTANCE' });
  f.commands.length = 0; f.advance(2000); f.Controller.tick();
  assert.deepEqual(casts(f), ['select 61', 'skill 2001 61'], 'Tank is blocked for now, Mage at 90% is healed');
});
// Party buff Guard (2002) on Tank only, a worn blade (one-handed) and a harp in the bag.
function partyGear() {
  const f = fixture(), c = support(f), gp = f.World.gp;
  const weapon = (slot, ref, sub) => ({ slot, refObjId: ref, typeFlags: (sub << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 });
  gp.inventory = [weapon(6, 100, 3), weapon(13, 300, 14)];
  Object.assign(f.World.skill(2002), { admit: { weaponKinds: [14, 255] }, actionMs: 1000 });
  f.Settings.profile.macro.buffSwap = true; f.BuffGear.init();
  c.enabled = true; gp.social.members[1].status = 0x5a; c.buffs = [{ id: 2002, group: 901, only: 'tank' }];
  const at = s => gp.inventory.find(i => i.slot === s)?.refObjId, worn = [];
  const cast = f.Combat.cast.bind(f.Combat); f.Combat.cast = (id, ...a) => { worn.push([id, at(6)]); return cast(id, ...a); };
  const drive = () => {
    for (let n = 0; n < 80; n++) {
      f.advance(300); f.Controller.tick();
      const p = f.BuffGear.run?.pending;
      if (p) { const from = gp.inventory.find(i => i.slot === p.source), to = gp.inventory.find(i => i.slot === p.destination); from.slot = p.destination; if (to) to.slot = p.source; }
      if (f.BuffGear.run?.cast && !f.BuffGear.run.cast.accepted) f.bus.emit('cast', { caster: 1, skill: f.BuffGear.run.cast.id });
      if (!f.BuffGear.run) return;
    }
    throw Error('the party buff swap did not finish');
  };
  return { f, c, gp, at, worn, drive };
}
test('a party buff that needs another weapon is cast after a swap, then the weapon comes back', () => {
  const { f, at, worn, drive } = partyGear();
  f.advance(1000); f.Controller.tick();
  assert.ok(f.BuffGear.run?.party, 'the harp swap starts'); assert.match(f.Support.message, /Guard on Tank: changing weapons/);
  drive();
  assert.deepEqual(worn, [[2002, 300]], 'Guard is cast with the harp');
  assert.deepEqual(casts(f), ['select 60', 'skill 2002 60']);
  assert.equal(at(6), 100, 'the blade is back'); assert.equal(f.Hunt.running, true);
  f.World.gp.attachedEffects = [{ gid: 60, skill: 2002, token: 1 }]; f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.equal(f.BuffGear.run, null, 'Tank has it: no more swaps'); assert.deepEqual(casts(f), []);
});
test('a party buff swap ends at once when the member cannot take the buff', () => {
  const { f, gp, at } = partyGear();
  f.advance(1000); f.Controller.tick(); assert.ok(f.BuffGear.run?.party);
  let after = -1;
  for (let n = 0; n < 80 && f.BuffGear.run; n++) {
    f.advance(300); f.Controller.tick();
    const p = f.BuffGear.run?.pending;
    if (p) { const from = gp.inventory.find(i => i.slot === p.source), to = gp.inventory.find(i => i.slot === p.destination); from.slot = p.destination; if (to) to.slot = p.source; }
    if (after >= 0) after++;
    else if (f.BuffGear.run?.cast) { f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' }); after = 0; }
  }
  assert.equal(f.BuffGear.run, null, 'the swap is over');
  assert.ok(after >= 0 && after <= 10, `the gear came back within 3 s of the refusal (took ${after} ticks), not after the 10 s cast wait`);
  assert.equal(at(6), 100, 'the blade is back'); assert.equal(f.Hunt.running, true);
  assert.ok(f.Log.lines.some(l => /Tank has a buff that Guard does not stack with/.test(l.text)));
  f.commands.length = 0; f.advance(5000); f.Controller.tick();
  assert.equal(f.BuffGear.run, null, 'no new swap for Tank'); assert.deepEqual(casts(f), []);
});
test('a party buff can wear the secondary weapon while hunting is stopped, then the primary comes back', () => {
  const { f, c, gp, at, worn, drive } = partyGear();
  gp.inventory.push({ slot: 14, refObjId: 200, typeFlags: (15 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 });
  f.World.skill(2002).admit = null; f.Hunt.running = false; c.whileStopped = true;
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 100)));
  f.ItemRules.setGear('secondaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 200)));
  c.buffs[0].gear = 'secondary';
  f.advance(1000); f.Controller.tick(); drive();
  assert.deepEqual(worn, [[2002, 200]], 'cast with the secondary staff');
  assert.equal(at(6), 100, 'then the primary blade'); assert.equal(f.Hunt.running, false);
});
// Run a weapon change for buffs to its end. Each cast shows on its target unless show(command) says otherwise.
function batch(f, gp, show = () => true) {
  let seen = 0;
  for (let n = 0; n < 500; n++) {
    f.advance(300); f.Controller.tick();
    const p = f.BuffGear.run?.pending;
    if (p) { const from = gp.inventory.find(i => i.slot === p.source), to = gp.inventory.find(i => i.slot === p.destination); from.slot = p.destination; if (to) to.slot = p.source; }
    const skills = f.commands.filter(c => c.kind === 'skill');
    for (; seen < skills.length; seen++) {
      const s = skills[seen];
      if (show(s, n)) gp.attachedEffects = [...(gp.attachedEffects || []), { gid: s.gid || 1, skill: s.skillId, token: 100 + seen }];
    }
    if (!f.BuffGear.run) return;
  }
  throw Error('the weapon change for buffs did not finish');
}
const gearMoves = f => f.commands.filter(c => c.kind === 'inventory-move').length;
test('one weapon change casts a party buff on every member that needs it, then the weapon comes back once', () => {
  const { f, c, gp, at, worn } = partyGear();
  delete c.buffs[0].only;
  f.advance(1000); f.Controller.tick(); assert.ok(f.BuffGear.run?.party);
  batch(f, gp);
  assert.deepEqual(worn, [[2002, 300], [2002, 300], [2002, 300]], 'Tank, Mage and the caster, all with the harp');
  assert.deepEqual(casts(f), ['select 60', 'skill 2002 60', 'select 61', 'skill 2002 61', 'skill 2002 1']);
  assert.equal(gearMoves(f), 2, 'the harp goes on once and the blade comes back once');
  assert.equal(at(6), 100);
  f.commands.length = 0; f.advance(5000); f.Controller.tick();
  assert.equal(f.BuffGear.run, null, 'everyone has it: no second change'); assert.deepEqual(casts(f), []);
});
test('a party buff with less than a minute left is renewed in the same weapon change, a longer one is not', () => {
  for (const [left, renewed] of [[30000, true], [120000, false]]) {
    const { f, c, gp, worn } = partyGear();
    delete c.buffs[0].only;
    const at = f.World.simNow();
    gp.attachedEffects = [{ gid: 61, skill: 2002, token: 7, remainingMs: left, receivedAtMs: at }, { gid: 1, skill: 2002, token: 8, remainingMs: 600000, receivedAtMs: at }];
    f.advance(1000); f.Controller.tick(); batch(f, gp);
    assert.equal(casts(f).includes('skill 2002 61'), renewed, `Mage with ${left / 1000} s left`);
    assert.equal(worn.length, renewed ? 2 : 1); assert.equal(gearMoves(f), 2);
  }
});
test('a member who cannot take the party buff does not end the weapon change for the others', () => {
  const { f, c, gp, worn } = partyGear(); f.Combat.init();
  delete c.buffs[0].only;
  f.advance(1000); f.Controller.tick();
  let refused = false;
  batch(f, gp, s => {
    if (s.gid !== 60 || refused) return true;
    refused = true; f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' }); return false;
  });
  assert.deepEqual(casts(f).filter(x => x.startsWith('skill')), ['skill 2002 60', 'skill 2002 61', 'skill 2002 1'], 'Mage and the caster still get it');
  assert.equal(worn.length, 3); assert.equal(gearMoves(f), 2);
  assert.equal(f.Support.overlaps.has('Tank:901'), true);
});
test('your own buff on the same gear with less than a minute left is cast during a party buff weapon change', () => {
  const { f, gp, worn } = partyGear();
  f.World.rebuildCatalog([
    { id: 2001, group: 900, level: 1, name: 'Heal', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2002, group: 901, level: 1, name: 'Guard', targetRequired: true, targets: 1 | 16 | 32, actionMs: 1000, admit: { weaponKinds: [14, 255] } },
    { id: 2003, group: 902, level: 1, name: 'Healing circle', targetRequired: false, targets: 1 },
    { id: 2004, group: 904, level: 1, name: 'Song', targetRequired: false, targets: 1, actionMs: 1000, durationMs: 600000, admit: { weaponKinds: [14, 255] } },
  ]);
  gp.skills = [2001, 2002, 2003, 2004];
  gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 2004, remainingMs: 40000, receivedAtMs: f.World.simNow() } }];
  f.Settings.profile.macro.buffs = [{ id: 2004, group: 904, enabled: true }];
  f.advance(1000); f.Controller.tick(); assert.ok(f.BuffGear.run?.party, 'Guard on Tank starts the change');
  batch(f, gp, s => {
    if (s.skillId === 2004) gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 2004, remainingMs: 600000, receivedAtMs: f.World.simNow() } }];
    return true;
  });
  assert.deepEqual(worn, [[2002, 300], [2004, 300]], 'Guard on Tank, then your Song with the same harp');
  assert.equal(gearMoves(f), 2);
});
test('an early renewal the game refuses while the member still wears the buff waits for it to run out', () => {
  const { f, c, gp } = partyGear(); f.Combat.init();
  delete c.buffs[0].only;
  const t0 = f.World.simNow();
  gp.attachedEffects = [{ gid: 61, skill: 2002, token: 7, remainingMs: 30000, receivedAtMs: t0 }, { gid: 1, skill: 2002, token: 8, remainingMs: 600000, receivedAtMs: t0 }];
  f.advance(1000); f.Controller.tick();
  batch(f, gp, s => {
    if (s.gid !== 61) return true;
    f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_OVERLAP' }); return false;
  });
  assert.equal(f.Support.early.has('Mage:901'), true, 'Mage still wears Guard: an early renewal it does not take');
  assert.equal(f.Support.overlaps.has('Mage:901'), false, 'not a buff that does not stack');
  gp.attachedEffects = gp.attachedEffects.filter(e => e.gid !== 60);
  f.commands.length = 0; f.advance(1000); f.Controller.tick(); batch(f, gp);
  assert.deepEqual(casts(f).filter(x => x.startsWith('skill')), ['skill 2002 60'], 'the next change does not try Mage early again');
  assert.equal(f.Combat.stuck.has('2002:61'), false, "Combat's block from the refused renewal is lifted");
  const mage = gp.attachedEffects.find(e => e.gid === 61);
  Object.assign(mage, { remainingMs: 2000, receivedAtMs: f.World.simNow() });
  f.commands.length = 0; f.advance(500); f.Controller.tick();
  assert.equal(f.BuffGear.run, null, 'with 2 s left and still worn, it is not tried again'); assert.deepEqual(casts(f), []);
  gp.attachedEffects = gp.attachedEffects.filter(e => e.gid !== 61);
  f.commands.length = 0; f.advance(1000); f.Controller.tick(); batch(f, gp);
  assert.ok(casts(f).includes('skill 2002 61'), 'once it has run out, Mage gets it again');
  assert.equal(f.Support.early.has('Mage:901'), false);
});
test('a refusal that is not about stacking also moves the weapon change on to the next member at once', () => {
  const { f, c, gp } = partyGear(); f.Combat.init();
  delete c.buffs[0].only;
  f.advance(1000); f.Controller.tick();
  const step = {};
  batch(f, gp, (s, n) => {
    step[s.gid] = n;
    if (s.gid !== 60) return true;
    f.World.gp.target = 60; f.bus.emit('notice', { key: 'UIIT_SKILL_USE_FAIL_WRONGDISTANCE' }); return false;
  });
  assert.ok(step[61] - step[60] < 10, `Mage followed within 3 s of the refusal, not after 10 s (${(step[61] - step[60]) * 0.3} s)`);
  assert.equal(gearMoves(f), 2);
});
test('a long chain of casts that never show stops in time and restores the combat gear normally', () => {
  const { f, c, gp, at } = partyGear();
  delete c.buffs[0].only;
  for (let i = 0; i < 6; i++) {
    gp.social.members.push({ id: 20 + i, name: 'Extra' + i, status: 0x5a });
    f.World.ents.set(70 + i, { gid: 70 + i, kind: 'player', name: 'Extra' + i, regionId: 1, x: 130 + i, y: 0, z: 100, appearanceState: [0, 0, 0] });
  }
  f.advance(1000); f.Controller.tick();
  batch(f, gp, () => false);
  const tried = casts(f).filter(x => x.startsWith('skill')).length;
  assert.ok(tried >= 5 && tried < 9, `some casts, then the time budget (${tried} of 9)`);
  assert.equal(at(6), 100, 'the blade is back'); assert.equal(f.Hunt.running, true, 'hunting goes on');
  assert.equal(f.BuffGear.recovery, null, 'no gear left waiting for a manual restore');
});
test('when hunting stops in the middle, your own queued buffs are dropped and the party buffs still go out', () => {
  const { f, gp, worn } = partyGear();
  f.World.rebuildCatalog([
    { id: 2001, group: 900, level: 1, name: 'Heal', targetRequired: true, targets: 1 | 16 | 32 },
    { id: 2002, group: 901, level: 1, name: 'Guard', targetRequired: true, targets: 1 | 16 | 32, actionMs: 1000, admit: { weaponKinds: [14, 255] } },
    { id: 2003, group: 902, level: 1, name: 'Healing circle', targetRequired: false, targets: 1 },
    { id: 2004, group: 904, level: 1, name: 'Song', targetRequired: false, targets: 1, actionMs: 1000, durationMs: 600000, admit: { weaponKinds: [14, 255] } },
  ]);
  gp.skills = [2001, 2002, 2003, 2004];
  gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 2004, remainingMs: 40000, receivedAtMs: f.World.simNow() } }];
  f.Settings.profile.macro.buffs = [{ id: 2004, group: 904, enabled: true }];
  f.Settings.profile.party.support.whileStopped = true;
  f.advance(1000); f.Controller.tick(); assert.ok(f.BuffGear.run?.party);
  f.Hunt.running = false;
  batch(f, gp);
  assert.deepEqual(worn, [[2002, 300]], 'Guard on Tank only: your Song waits for hunting');
  assert.equal(gearMoves(f), 2);
});
test('a party buff that cannot swap now does not hold back the others, and a primary bow keeps its arrows', () => {
  let { f, c, gp, at, worn, drive } = partyGear();
  c.buffs.push({ id: 2001, group: 900, only: 'tank' }); f.BuffGear.blocked = () => true;
  f.advance(1000); f.Controller.tick();
  assert.equal(f.BuffGear.run, null); assert.deepEqual(casts(f), ['select 60', 'skill 2001 60'], 'Heal goes out while Guard waits for its swap');
  ({ f, c, gp, at, worn, drive } = partyGear());
  gp.inventory.push({ slot: 7, refObjId: 500, typeFlags: 108 | (4 << 7) | (1 << 11), quantity: 500 }, { slot: 14, refObjId: 400, typeFlags: (6 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 });
  f.World.skill(2002).admit = null; c.buffs[0].gear = 'primary';
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 400)));
  f.Hunt.running = false; c.whileStopped = true;
  f.advance(1000); f.Controller.tick();
  assert.ok(f.BuffGear.run?.party, 'the bow with its arrows passes the gear checks'); drive();
  assert.deepEqual(worn, [[2002, 400]]); assert.deepEqual([at(6), at(7)], [400, 500]);
});
test('a party buff that ends when the weapon changes back waits ten minutes instead of swapping again', () => {
  const { f, gp, at } = partyGear();
  f.advance(1000); f.Controller.tick();
  for (let n = 0; n < 80 && f.BuffGear.run; n++) {
    f.advance(300); f.Controller.tick();
    const p = f.BuffGear.run?.pending;
    if (p) { const from = gp.inventory.find(i => i.slot === p.source), to = gp.inventory.find(i => i.slot === p.destination); from.slot = p.destination; if (to) to.slot = p.source; }
    if (f.BuffGear.run?.cast) gp.attachedEffects = [{ gid: 60, skill: 2002, token: 1 }];
    if (at(6) === 100) gp.attachedEffects = [];
  }
  assert.equal(f.BuffGear.run, null); assert.equal(at(6), 100);
  assert.ok(f.Support.misses.get('Tank:901').until > f.World.simNow() + 9 * 60000, 'Guard on Tank waits ten minutes');
  assert.ok(f.Log.lines.some(l => /ended when the weapon changed back; trying again in ten minutes/.test(l.text)));
  f.advance(7000); f.Controller.tick(); assert.equal(f.BuffGear.run, null, 'no new swap right away');
});
test('party buffs keep the worn weapon with weapon swapping off, and say when no bag weapon fits', () => {
  let { f, gp, worn } = partyGear();
  f.Settings.profile.macro.buffSwap = false; f.advance(1000); f.Controller.tick();
  assert.equal(f.BuffGear.run, null); assert.deepEqual(worn, [[2002, 100]], 'cast with what is worn, as before');
  ({ f, gp, worn } = partyGear());
  gp.inventory = gp.inventory.filter(i => i.slot !== 13); f.advance(1000); f.Controller.tick();
  assert.equal(f.BuffGear.run, null); assert.deepEqual(worn, []);
  assert.match(f.Support.message, /needs a harp, and none you can use is in your bag/);
});
test('party support group heal, self heal and the stopped switch', () => {
  const f = fixture(), c = support(f);
  c.enabled = true; c.group = { id: 2003, group: 902, pct: 60, count: 2 };
  f.advance(1000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'only Tank is low: one below the count of two');
  f.World.gp.social.members[2].status = 0x93; f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2003 none'], 'two below 60%: the area heal, no target');
  c.group = { id: 0, group: 0, pct: 60, count: 2 }; c.heal = { id: 2001, group: 900, pct: 60, self: true };
  f.World.gp.social.members[1].status = 0x5a; f.World.gp.social.members[2].status = 0x9a;
  f.World.gp.vitals = [{ gid: 1, hp: 30, maxHp: 100, mp: 100, maxMp: 100 }]; f.commands.length = 0;
  f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2001 1'], 'heal myself at 30%');
  f.Hunt.stop(); f.commands.length = 0; f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), [], 'hunting stopped');
  c.whileStopped = true; f.advance(2000); f.Controller.tick(); assert.deepEqual(casts(f), ['skill 2001 1'], 'unless allowed while stopped');
});
test('party support MP heal, group MP heal and self MP restore', () => {
  const f = fixture(), c = support(f);
  c.enabled = true;
  f.World.gp.social.members[1].status = 0x45; // Tank: HP 50%, MP 40%
  c.mpHeal = { id: 2001, group: 900, pct: 60, self: false };
  f.advance(1000); f.Controller.tick();
  assert.deepEqual(casts(f), ['select 60', 'skill 2001 60'], 'Tank at 40% MP is restored first');
  f.World.gp.social.members[2].status = 0x43; // Mage: MP 40%
  c.mpHeal = { id: 0, group: 0, pct: 60, self: false };
  c.mpGroup = { id: 2003, group: 902, pct: 60, count: 2 };
  f.commands.length = 0; f.advance(2000); f.Controller.tick();
  assert.deepEqual(casts(f), ['skill 2003 none'], 'two below 60% MP: the area MP restore, no target');
  c.mpGroup = { id: 0, group: 0, pct: 60, count: 2 };
  c.mpHeal = { id: 2001, group: 900, pct: 60, self: true };
  f.World.gp.social.members[1].status = 0xa9; // Tank: HP 90%, MP 100%
  f.World.gp.social.members[2].status = 0x99;
  f.World.gp.vitals = [{ gid: 1, hp: 100, maxHp: 100, mp: 30, maxMp: 100 }];
  f.commands.length = 0; f.advance(2000); f.Controller.tick();
  assert.deepEqual(casts(f), ['skill 2001 1'], 'restore my own MP at 30%');
});
test('res travel defaults to 30m, approaches, casts and returns before resuming hunting', () => {
  const f = resurrectionTravel(); assert.equal(f.Settings.profile.party.resRadius, 300);
  f.Controller.tick(); assert.equal(f.Resurrect.trip.phase, 'approach'); assert.equal(f.commands.at(-1).kind, 'move');
  f.advance(1000); f.World.gp.pose.x = 270; f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'skill');
  assert.equal(f.Resurrect.trip.phase, 'cast'); assert.equal(f.Hunt.running, true);
  f.advance(2000); f.Controller.tick(); assert.equal(f.Resurrect.trip.phase, 'return');
  assert.equal(f.commands.at(-1).destination.x, 100);
  f.World.gp.pose.x = 100; f.advance(1000); f.Controller.tick(); assert.equal(f.Resurrect.trip, null); assert.equal(f.Hunt.running, true);
});
test('res radius is anchored to hunt spot and never selects outside it', () => {
  const f = resurrectionTravel(); f.Settings.profile.party.resRadius = 200;
  f.World.gp.pose.x = 340; f.Controller.tick(); assert.equal(f.Resurrect.trip, null);
  assert.equal(f.commands.some(c => c.kind === 'skill' || c.kind === 'select'), false);
  f.World.ents.get(50).x = 250; f.advance(1000); f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'skill');
});
test('res travel uses collision detours and skips blocked bodies with backoff', () => {
  const f = resurrectionTravel(); f.Navigation.plan = () => [];
  f.Controller.tick(); assert.equal(f.Resurrect.trip.phase, 'return');
  f.advance(500); f.Controller.tick(); assert.equal(f.Resurrect.trip, null);
  assert.equal(f.commands.some(c => c.kind === 'skill'), false); assert.ok(f.Resurrect.sent[11] > 100000);
  const g = resurrectionTravel();
  g.Navigation.install(navProduct([{x:0,y:0,z:0,yaw:0,mesh:{vertices:[200,0,0,200,0,200],edges:[0,1,0,65535,3,0]}}]));
  g.Controller.tick(); assert.equal(g.commands.at(-1).kind, 'move'); assert.ok(g.commands.at(-1).destination.z > 100);
});
test('res travel cancels on manual control, stop hotkey and explicit walk-back', () => {
  const f = resurrectionTravel(); f.Controller.tick(); f.Manual.lastAt = 100000;
  f.advance(500); f.Controller.tick(); assert.equal(f.Resurrect.trip, null);
  const g = resurrectionTravel(); g.Hunt.stop(); g.advance(1000); g.Controller.tick(); assert.ok(g.Resurrect.trip);
  g.toggleBot(); assert.equal(g.Resurrect.trip, null); assert.equal(g.Hunt.running, false);
  const h = resurrectionTravel(); h.Controller.tick(); h.advance(1000); h.WalkBack.start(); assert.equal(h.Resurrect.trip, null);
});
test('res travel returns if member revives and does not stall on missing collision coverage', () => {
  const f = resurrectionTravel(); f.Controller.tick(); f.World.gp.pose.x = 180;
  f.World.gp.social.members[1].status = 10; f.World.ents.get(50).appearanceState = [0];
  f.advance(1000); f.Controller.tick(); assert.equal(f.Resurrect.trip.phase, 'return'); assert.equal(f.commands.some(c => c.kind === 'skill'), false);
  const g = resurrectionTravel(); g.Navigation.scene = null; g.Controller.tick(); assert.ok(g.Resurrect.trip);
  g.advance(13000); g.Controller.tick(); assert.equal(g.Resurrect.trip, null);
});
function beginnerScroll(f) {
  f.Settings.profile.potion.speedScroll = true;
  f.World.gp.inventory.push({ slot: 15, refObjId: 24198, typeFlags: 3820, quantity: 2 });
  f.Hunt.start();
}
test('beginner speed scroll is opt-in, uses its exact item and waits for buff confirmation', () => {
  const f = fixture(); assert.equal(f.Settings.profile.potion.speedScroll, false); beginnerScroll(f);
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'item-use'); assert.equal(f.commands.at(-1).slot, 15);
  assert.equal(f.Controller.mode, 'speed scroll'); f.advance(1000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  f.World.gp.buffSlots = [{ state:'active', effect:{gid:1,skill:31107,remainingMs:3600000,receivedAtMs:101000} }];
  f.Controller.tick(); assert.equal(f.SpeedScroll.pending, null); assert.equal(f.SpeedScroll.attempts, 0);
  f.World.gp.buffSlots = []; f.advance(1000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 2);
});
test('speed scroll does not overwrite an existing speed buff or consume paid items', () => {
  const f = fixture(); beginnerScroll(f);
  f.World.gp.attachedEffects = [{gid:1,skill:5411}]; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.gp.attachedEffects = []; f.World.gp.inventory[0].refObjId = 12345; f.advance(1000); f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  f.World.gp.inventory[0].refObjId = 24198; f.World.rebuildCatalog([{id:123,group:123,speedBuff:{active:true}}]);
  f.World.gp.attachedEffects = [{gid:1,skill:123}]; f.Controller.tick(); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
});
test('speed scroll activates during continuous combat casts after inventory settles', () => {
  const f = fixture(); beginnerScroll(f);
  f.World.gp.casts = [{ caster: 1, receivedAtMs: 100000, results: [] }];
  f.World.gp.inventoryPending = true;
  f.Controller.tick(); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  f.World.gp.inventoryPending = false;
  f.advance(100); f.Controller.tick();
  assert.equal(f.World.isCasting(), true);
  assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 15).length, 1);
  assert.equal(f.Controller.mode, 'speed scroll');
  f.advance(500); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  f.World.gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 31107, remainingMs: 3600000, receivedAtMs: 100600 } }];
  f.Controller.tick(); assert.equal(f.SpeedScroll.pending, null); assert.equal(f.SpeedScroll.attempts, 0);
});
test('emergency potions precede speed scroll without waiting for combat to end', () => {
  const f = fixture(); beginnerScroll(f);
  f.World.gp.casts = [{ caster: 1, receivedAtMs: 100000, results: [] }];
  f.World.gp.inventory.push({ slot: 16, refObjId: 8, typeFlags: 2284, quantity: 50 });
  f.World.gp.vitals = [{ gid: 1, hp: 20, mp: 100, maxHp: 100, maxMp: 100 }];
  f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  assert.equal(f.commands.find(c => c.kind === 'item-use').slot, 16);
  f.advance(300); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 15).length, 1);
  assert.equal(f.World.isCasting(), true);
});
test('speed scroll respects idle, manual, busy inventory, return travel and shop gates', () => {
  for (const change of [f=>f.Hunt.stop(),f=>f.Manual.lastAt=100000,f=>f.World.gp.inventoryPending=true,
    f=>f.World.gp.returnScroll={},f=>f.Restock.activeShop=()=>({})]) {
    const f = fixture(); beginnerScroll(f); change(f); f.commands.length=0; f.Controller.tick();
    assert.equal(f.commands.some(c=>c.kind==='item-use'),false);
  }
});
test('speed scroll explains inventory and potion waits and resumes automatically', () => {
  const f = fixture(); beginnerScroll(f); f.World.gp.inventoryPending = true;
  f.Controller.tick(); assert.match(f.SpeedScroll.message, /inventory transaction/);
  f.World.gp.inventoryPending = false; f.Cmd.last['item-use'] = 100000;
  f.Controller.tick(); assert.match(f.SpeedScroll.message, /potions have priority/);
  assert.equal(f.SpeedScroll.attempts, 0);
  f.advance(300); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 15).length, 1);
});
test('unconfirmed speed activation has bounded backoff even for unlimited starter stacks', () => {
  const f=fixture(); beginnerScroll(f); f.Controller.tick();
  for(let i=0;i<4;i++) { f.advance(9000); f.Controller.tick(); f.advance(90000); f.Controller.tick(); }
  assert.equal(f.commands.filter(c=>c.kind==='item-use').length,3); assert.match(f.SpeedScroll.message,/3 attempts/);
});
test('speed scroll works during return travel and cannot interrupt a resurrection hold', () => {
  const f=fixture(); beginnerScroll(f); f.Hunt.stop(); f.Settings.profile.hunt.center.x=400;
  f.advance(1000); f.WalkBack.start(); f.Controller.tick(); assert.equal(f.commands.at(-1).kind,'item-use');
  const g=fixture(); beginnerScroll(g); g.Resurrect.holdUntil=110000;
  assert.equal(g.SpeedScroll.tick(),false); assert.equal(g.commands.filter(c=>c.kind==='item-use').length,0);
});
function wornWithHammer(f, durability = 4) {
  f.Settings.profile.potion.repairHammer.on = true;
  f.World.gp.inventory.push(
    { slot: 6, refObjId: 900, typeFlags: 44 | (6 << 7), durability, variance: '0', magic: [], tooltip: { fields: { canRepair: 1, varianceIntMin1c0: 10, varianceIntMax1c4: 10 } } },
    { slot: 16, refObjId: 2401, typeFlags: 3820, quantity: 3, codename: 'ITEM_MALL_REPAIR_HAMMER' });
  f.Hunt.start();
}
test('repair hammer is opt-in, used below the durability threshold and confirmed by the repair', () => {
  const f = fixture(); const R = f.Settings.profile.potion.repairHammer; assert.deepEqual([R.on, R.pct], [false, 50]);
  wornWithHammer(f); f.Settings.profile.potion.repairHammer.on = false;
  f.Controller.tick(); assert.equal(f.commands.some(c => c.kind === 'item-use'), false, 'off by default');
  f.Settings.profile.potion.repairHammer.on = true; f.Controller.tick();
  assert.equal(f.commands.at(-1).kind, 'item-use'); assert.equal(f.commands.at(-1).slot, 16);
  assert.equal(f.Controller.mode, 'repair hammer');
  f.advance(1000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1, 'waits for the repair');
  f.World.gp.inventory.find(i => i.slot === 6).durability = 10; f.Controller.tick();
  assert.equal(f.RepairHammer.pending, null); assert.equal(f.RepairHammer.attempts, 0); assert.match(f.RepairHammer.message, /fine/);
  f.advance(10000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
});
test('repair hammer waits for real wear, a hammer in the bag and hunting', () => {
  const f = fixture(); wornWithHammer(f, 6); f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false, '60% is above 50%');
  const g = fixture(); wornWithHammer(g); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 16);
  g.Controller.tick(); assert.equal(g.commands.some(c => c.kind === 'item-use'), false); assert.match(g.RepairHammer.message, /no repair hammer/);
  const h = fixture(); wornWithHammer(h); h.Hunt.stop(); h.commands.length = 0; h.Controller.tick();
  assert.equal(h.commands.some(c => c.kind === 'item-use'), false);
  const k = fixture(); wornWithHammer(k); delete k.World.gp.inventory.find(i => i.slot === 6).tooltip; k.Controller.tick();
  assert.equal(k.commands.some(c => c.kind === 'item-use'), false, 'an unknown maximum is not guessed');
});
test('unconfirmed repair hammer use backs off and stops after three attempts', () => {
  const f = fixture(); wornWithHammer(f); f.Controller.tick();
  for (let i = 0; i < 4; i++) { f.advance(9000); f.Controller.tick(); f.advance(90000); f.Controller.tick(); }
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 3); assert.match(f.RepairHammer.message, /3 attempts/);
});
test('a repair hammer or idle pet pickup error is logged without stopping the bot', () => {
  const f = fixture(); wornWithHammer(f); f.RepairHammer.tick = () => { throw Error('boom'); };
  f.Controller.tick(); assert.equal(f.Hunt.running, true); assert.notEqual(f.Controller.mode, 'error');
  const g = fixture(); g.Hunt.stop(); g.Loot.idleTick = () => { throw Error('boom'); };
  g.Controller.tick(); assert.equal(g.Controller.mode, 'idle');
});
test('res travel returns when radius shrinks and stops hunting if return cannot progress', () => {
  const f=resurrectionTravel(); f.Controller.tick(); f.World.gp.pose.x=270;
  f.Settings.profile.party.resRadius=200; f.advance(1000); f.Controller.tick();
  assert.equal(f.Resurrect.trip.phase,'return'); assert.equal(f.commands.some(c=>c.kind==='skill'),false);
  f.advance(31000); f.Controller.tick(); assert.equal(f.Resurrect.trip,null); assert.equal(f.Hunt.running,false);
});
test('resurrection takes priority over hunting until its cast finishes, then hunting resumes', () => {
  const f = fixture(); resurrection(f); f.Hunt.start(); let hunts = 0;
  f.Hunt.tick = () => { hunts++; };
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'skill');
  assert.equal(hunts, 0); assert.equal(f.Controller.mode, 'resurrect'); assert.equal(f.Hunt.running, true);
  f.advance(1000); f.Controller.tick(); assert.equal(hunts, 0);
  f.advance(6000); f.Controller.tick(); assert.equal(hunts, 1);
});
test('auto-res still works under attack and returns to the existing hunting target', () => {
  const f = fixture(); resurrection(f); f.Hunt.start();
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] });
  f.World.attackers.set(30, 100000); f.Hunt.targetGid = 30; f.Hunt.targetSince = 100000; f.World.gp.target = 30;
  f.Controller.tick(); assert.equal(f.commands.at(-1).skillId, 10067); assert.equal(f.Hunt.targetGid, 30);
  f.World.gp.target = 50; f.advance(7000); f.Controller.tick();
  assert.equal(f.commands.at(-1).kind, 'select'); assert.equal(f.commands.at(-1).gid, 30);
});
test('auto-res does not interrupt another cast, empty MP or an inventory transaction', () => {
  for (const change of [f => f.World.isCasting = () => true, f => f.World.gp.inventoryPending = true,
    f => f.World.skill(10067).mp = 101]) {
    const f = fixture(); resurrection(f); change(f); f.Controller.tick(); assert.equal(f.commands.length, 0);
  }
});
test('auto-res yields to shopping and return travel even though it works while idle', () => {
  for (const change of [f => f.Restock.activeShop = () => ({}), f => { f.Restock.recording = true; f.Restock.draft = { route: [{ ...f.World.pose() }] }; },
    f => { f.Settings.profile.hunt.center.x = 400; f.WalkBack.start(); }]) {
    const f = fixture(); resurrection(f); change(f); f.commands.length = 0; f.Controller.tick();
    assert.notEqual(f.Controller.mode, 'error');
    assert.equal(f.commands.some(c => c.kind === 'skill' || c.kind === 'select'), false);
  }
});
test('auto-res holds an observed cast beyond its estimate and walks before an out-of-range cast', () => {
  const f = fixture(); resurrection(f); f.Controller.tick(); f.advance(7000);
  f.World.isCasting = () => true; f.Controller.tick(); assert.equal(f.Controller.mode, 'resurrect');
  const g = fixture(); resurrection(g); g.World.skill(10067).range = 5;
  g.Controller.tick(); assert.equal(g.commands.at(-1).kind, 'move'); assert.equal(g.commands.some(c => c.kind === 'skill'), false);
});
test('auto-resurrect is opt-in and selects the corpse before offering the rebirth', () => {
  const f = fixture(); resurrection(f);
  f.Settings.profile.party.autoRes = false; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.Settings.profile.party.autoRes = true; f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands)), [
    { kind: 'select', gid: 50 },
    { kind: 'skill', skillId: 10067, gid: 50 },
  ]);
  assert.ok(f.notices.some(n => /Resurrection offered: Mate/.test(n)));
  assert.equal(f.Hunt.running, false);
});
test('auto-resurrect offers once per answer window and rearms after the member revives', () => {
  const f = fixture(), mate = resurrection(f);
  f.Controller.tick(); assert.equal(f.commands.length, 2);
  f.advance(2000); f.Controller.tick(); assert.equal(f.commands.length, 2);
  f.advance(30000); f.Controller.tick(); assert.equal(f.commands.length, 4);
  mate.status = 10; f.advance(7000); f.Controller.tick(); assert.equal(f.commands.length, 4);
  mate.status = 0; f.advance(800); f.Controller.tick(); assert.equal(f.commands.length, 6);
});
test('auto-resurrect needs a fallen party member whose corpse is in view', () => {
  const f = fixture(), mate = resurrection(f);
  f.World.ents.delete(50); f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.ents.set(50, { gid: 50, kind: 'player', name: 'Mate', regionId: 1, x: 110, y: 0, z: 100, appearanceState: [0] });
  f.World.hpSeen.set(50, 120); f.Controller.tick(); assert.equal(f.commands.length, 0, 'standing, and the server HP says alive');
  f.World.hpSeen.delete(50); f.World.ents.get(50).appearanceState = [2]; f.advance(31000); f.Controller.tick();
  assert.equal(f.commands.length, 2);
  mate.status = 10; f.advance(7000); f.Controller.tick(); mate.status = 0;
  f.World.ents.get(50).name = 'Stranger'; f.advance(800); f.Controller.tick(); assert.equal(f.commands.length, 2);
  f.World.ents.get(50).name = 'Mate'; f.advance(800); f.Controller.tick(); assert.equal(f.commands.length, 4);
});
test('auto-resurrect offers the rebirth to a member who died out of view and is drawn standing on return', () => {
  const f = fixture(), mate = resurrection(f);
  f.World.ents.get(50).appearanceState = [1, 0, 0];
  f.Controller.tick();
  assert.deepEqual(casts(f), ['select 50', 'skill 10067 50'], 'party list at 0 and no HP that says otherwise: the server decides');
  assert.ok(f.Log.lines.some(l => /Mate is at 0 HP in the party list but shown standing; offering resurrection/.test(l.text)));
  f.advance(2000); f.Controller.tick(); assert.equal(casts(f).length, 2, 'one offer per answer window');
  f.advance(30000); f.Controller.tick(); assert.equal(casts(f).length, 4, 'refused or unanswered: offered again after the window');
  mate.status = 10; f.advance(7000); f.Controller.tick(); assert.equal(casts(f).length, 4, 'revived: nothing more');
});
test('auto-resurrect leaves a standing member alone when the server reports it alive', () => {
  const f = fixture(); resurrection(f);
  f.World.ents.get(50).appearanceState = [1, 0, 0]; f.World.applyEvent({ kind: 'hp-seed', gid: 50, hp: 80 });
  f.Controller.tick(); assert.deepEqual(casts(f), [], 'alive with little HP (0 tenths in the party list): no rebirth');
  f.World.applyEvent({ kind: 'hp-seed', gid: 50, hp: 0 }); f.advance(20000); f.Controller.tick();
  assert.deepEqual(casts(f), [], 'not looked at again for 30 s');
  f.advance(11000); f.Controller.tick(); assert.deepEqual(casts(f), ['select 50', 'skill 10067 50'], 'then the server HP of 0 counts');
});
test('auto-resurrect idles without a learned corpse-targeted skill', () => {
  const f = fixture(); resurrection(f);
  f.World.gp.skills = []; f.Controller.tick(); assert.equal(f.commands.length, 0);
  assert.match(f.Resurrect.message, /No learned/);
  f.World.gp.skills = [10256];
  f.World.rebuildCatalog([{ id: 10256, group: 658, level: 1, name: 'Group Rebirth', targetRequired: false, targets: 0, masteries: [] }]);
  f.Controller.tick(); assert.equal(f.commands.length, 0);
});
test('auto-resurrect prefers the highest-tier corpse-targeted row', () => {
  const f = fixture(); resurrection(f);
  f.World.gp.skills = [10067, 10072];
  f.World.rebuildCatalog([
    { id: 10067, group: 638, level: 1, name: 'Rebirth A', targetRequired: true, targets: 178, masteries: [{ ID: 518, Level: 10 }] },
    { id: 10072, group: 639, level: 1, name: 'Rebirth B', targetRequired: true, targets: 178, masteries: [{ ID: 518, Level: 60 }] },
  ]);
  f.Controller.tick(); assert.equal(f.commands.at(-1).skillId, 10072);
});
test('corpse-targeted rows may press on a corpse; ordinary rows still refuse one', () => {
  const f = fixture(); resurrection(f);
  assert.equal(f.Cmd.skill(10067, 50), true);
  f.advance(300);
  f.World.rebuildCatalog([{ id: 10067, group: 638, level: 1, name: 'Rebirth', targetRequired: true, targets: 6, masteries: [] }]);
  assert.equal(f.Cmd.skill(10067, 50), false);
});
test('auto-resurrect waits for a pending target selection', () => {
  const f = fixture(); resurrection(f);
  f.World.gp.targetPending = 30; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.World.gp.targetPending = 0; f.advance(300); f.Controller.tick(); assert.equal(f.commands.length, 2);
});
test('auto-resurrect yields to fresh manual control', () => {
  const f = fixture(); resurrection(f);
  f.Manual.lastAt = 99000; f.Controller.tick(); assert.equal(f.commands.length, 0);
  f.advance(7000); f.Controller.tick(); assert.equal(f.commands.length, 2);
});
function petFight(f) {
  const pet = pickupPet(f); f.Hunt.start();
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] });
  f.Hunt.targetGid = 30; f.Hunt.targetSince = 100000; f.World.gp.target = 30;
  f.World.attackers.set(30, 100000);
  return pet;
}
function idleFor(f, ms) { for (let t = 0; t < ms; t += 100) { f.advance(100); f.Controller.tick(); } }
test('a support character with Attack monsters off never starts a fight, and is not stopped as stuck', () => {
  const f = fixture(); f.Hunt.start(); let fights = 0;
  f.Combat.fight = () => { fights++; };
  assert.equal(f.Settings.profile.hunt.attack, true, 'attacking is on by default');
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] });
  f.Hunt.targetGid = 30; f.World.gp.target = 30;
  f.Settings.profile.hunt.attack = false;
  idleFor(f, 1000);
  assert.equal(fights, 0, 'no fight, not even with the monster it was fighting');
  assert.equal(f.Hunt.targetGid, 0); assert.equal(f.Hunt.state, 'support only'); assert.equal(f.Controller.mode, 'support only');
  f.World.attackers.set(30, f.World.simNow() ?? 0);
  idleFor(f, 240000);
  assert.equal(fights, 0, 'a monster that hits it is not fought either');
  assert.equal(f.AntiStuck.recoveries, 0, 'no kills is not being stuck'); assert.equal(f.Hunt.running, true);
  assert.equal(f.commands.some(c => c.kind === 'select' && c.gid === 30 || c.kind === 'skill' && c.gid === 30), false);
  f.Settings.profile.hunt.attack = true; f.World.attackers.set(30, f.World.simNow() ?? 0);
  idleFor(f, 500);
  assert.notEqual(f.Hunt.state, 'support only'); assert.equal(f.Hunt.targetGid, 30, 'attacking again once switched back on');
});
test('Attack monsters off also keeps luring from starting fights', () => {
  const f = fixture(); f.Hunt.start(); let lured = 0;
  f.Lure.on = () => true; f.Lure.tick = () => { lured++; };
  f.Settings.profile.hunt.attack = false; idleFor(f, 1000); assert.equal(lured, 0);
  f.Settings.profile.hunt.attack = true; idleFor(f, 300); assert.ok(lured > 0);
});
test('alert chimes: a player near, death, a level up and a unique in view, each behind its own switch', () => {
  const f = fixture(); f.Sound.init();
  const played = []; f.Sound.play = kind => { played.push(kind); return true; };
  const S = f.Settings.profile.sounds;
  assert.deepEqual([S.player, S.died, S.levelUp, S.unique], [false, false, false, false], 'all off by default');
  f.bus.emit('alert', 'player', { gid: 9 }); assert.deepEqual(played, [], 'off means silent');
  S.player = true; f.bus.emit('alert', 'player', { gid: 9 }); assert.deepEqual(played, ['player']);
  f.bus.emit('death', { gid: f.World.localGid() }); assert.deepEqual(played, ['player'], 'the death chime is off');
  S.died = true; f.bus.emit('death', { gid: f.World.localGid() }); assert.deepEqual(played, ['player', 'died']);
  f.bus.emit('death', { gid: 42 }); assert.equal(played.length, 2, 'another entity dying stays silent');
  S.unique = true;
  f.bus.emit('spawn', { gid: 60, kind: 'monster', rarity: 3 }); assert.deepEqual(played, ['player', 'died', 'unique']);
  f.bus.emit('spawn', { gid: 61, kind: 'monster', rarity: 0 }); assert.equal(played.length, 3, 'ordinary monsters stay silent');
  f.bus.emit('spawn', { gid: 62, kind: 'player', rarity: 3 }); assert.equal(played.length, 3, 'only monsters count');
  S.levelUp = true;
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 10 };
  f.bus.emit('gameplay'); f.bus.emit('gameplay'); assert.equal(played.length, 3, 'the first snapshot only learns the level');
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 11 };
  f.bus.emit('gameplay'); assert.deepEqual(played, ['player', 'died', 'unique', 'levelUp']);
  f.bus.emit('profile');
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 20 };
  f.bus.emit('gameplay'); assert.equal(played.length, 4, 'a character switch does not chime on the level jump');
  assert.equal(f.Sound.anyOn(), true);
});

test('the lure can stop when other players come near, and after a chosen number of pulls', () => {
  const f = fixture(); f.Hunt.start();
  const c = f.Settings.profile.lure;
  c.enabled = true; c.points = [{ regionId: 1, x: 150, y: 0, z: 100 }];
  c.stopOnPlayers = 2;
  f.World.ents.set(50, { gid: 50, kind: 'player', name: 'Stranger', regionId: 1, x: 200, y: 0, z: 100 });
  f.Lure.tick(); assert.equal(f.Hunt.running, true, 'the character itself and one stranger are below the threshold of two');
  f.World.gp.social = { members: [{ name: 'Stranger' }] };
  f.World.ents.set(51, { gid: 51, kind: 'player', name: 'Party mate', regionId: 1, x: 150, y: 0, z: 100 });
  f.Lure.tick(); assert.equal(f.Hunt.running, true, 'the party member within 30 m does not count');
  f.World.gp.social = { members: [{ name: 'Party mate' }] };
  f.World.ents.set(52, { gid: 52, kind: 'player', name: 'Stranger 2', regionId: 1, x: 250, y: 0, z: 100 });
  f.Lure.tick(); assert.equal(f.Hunt.running, false, 'two strangers within 30 m stop the lure');
  assert.match(f.Lure.message, /2 players within 30 m/);
  const g = fixture(); g.Hunt.start();
  const gc = g.Settings.profile.lure;
  gc.enabled = true; gc.points = [{ regionId: 1, x: 150, y: 0, z: 100 }]; gc.stopAfter = 1;
  g.Lure.tick(); assert.equal(g.Hunt.running, true, 'nothing pulled yet: the pull budget is not spent');
  g.Lure.pulled = true; g.Lure.next(); assert.equal(g.Lure.pulls, 1, 'a completed pull counts once');
  g.Lure.tick(); assert.equal(g.Hunt.running, false, 'the pull budget stops the lure');
  assert.match(g.Lure.message, /1 pulls? done/);
});
test('anti-stuck drops the target, then walks back, then stops after the configured recoveries', () => {
  const f = fixture(); f.Hunt.start(); idleFor(f, 1000);
  assert.equal(f.Hunt.state, 'search');
  idleFor(f, 180000); assert.equal(f.AntiStuck.recoveries, 1);
  assert.equal(f.Hunt.running, true); assert.equal(f.WalkBack.active, null);
  idleFor(f, 180000); assert.equal(f.AntiStuck.recoveries, 2); assert.equal(f.Hunt.running, true);
  idleFor(f, 180000); assert.equal(f.AntiStuck.recoveries, 3); assert.equal(f.Hunt.running, true);
  idleFor(f, 180000); assert.equal(f.Hunt.running, false);
  assert.ok(f.notices.some(m => /stuck/.test(m)));
});
test('anti-stuck can go to town instead of stopping, as a recovery trip, only when the town cycle is on', () => {
  const f = fixture(); let began = 0;
  f.Town.begin = () => { began++; f.Town.trip = { phase: 'recall' }; };
  f.Settings.profile.hunt.antiStuck.recall = true; f.Hunt.start(); idleFor(f, 1000);
  idleFor(f, 180000 * 3); assert.equal(began, 0, 'the first recoveries stay in the field');
  idleFor(f, 180000); assert.equal(f.Hunt.running, false, 'the town cycle is off: it still stops');
  assert.equal(began, 0);
  const g = fixture(); let trip = null; g.Town.begin = () => { began++; g.Town.trip = trip = { phase: 'recall' }; };
  g.Settings.profile.hunt.antiStuck.recall = true; g.Settings.profile.potion.restock.town.enabled = true; g.Town.reason = () => ''; let recovers = 0; const rec = g.AntiStuck.recover; g.AntiStuck.recover = function () { recovers++; return rec.apply(this, arguments); }; g.Hunt.start(); idleFor(g, 1000);
  idleFor(g, 180000 * 4); assert.equal(recovers, 4); assert.equal(began, 1); assert.equal(trip.recovery, true, 'it is marked as a recovery trip');
  const h = fixture(); h.Settings.profile.potion.restock.town.enabled = true; h.Hunt.start(); idleFor(h, 1000);
  idleFor(h, 180000 * 4); assert.equal(h.Hunt.running, false, 'with the option off it stops as before');
});
test('anti-stuck is cleared by confirmed progress, damage and non-working states', () => {
  const f = fixture(); f.Hunt.start(); idleFor(f, 1000);
  idleFor(f, 150000); f.Stats.session.kills++; idleFor(f, 150000);
  assert.equal(f.AntiStuck.recoveries, 0);
  f.Hunt.tick = () => { f.Hunt.state = 'resting'; }; idleFor(f, 600000);
  assert.equal(f.AntiStuck.recoveries, 0); assert.equal(f.Hunt.running, true);
});
test('anti-stuck can be switched off and does not run while hunting is stopped', () => {
  const f = fixture(); f.Settings.profile.hunt.antiStuck.enabled = false; f.Hunt.start(); idleFor(f, 400000);
  assert.equal(f.AntiStuck.recoveries, 0); f.Settings.profile.hunt.antiStuck.enabled = true; f.Hunt.stop(); idleFor(f, 400000);
  assert.equal(f.AntiStuck.recoveries, 0);
});
test('the hunt-area search defaults off and survives profile import', () => {
  const f = fixture();
  assert.equal(f.Settings.profile.hunt.search.enabled, false);
  assert.equal(f.Settings.profile.hunt.search.range, 90);
  const saved = f.botProfile({ hunt: { search: { enabled: true, range: 70 } } });
  assert.equal(saved.hunt.search.enabled, true); assert.equal(saved.hunt.search.range, 70);
  const fresh = f.botProfile({}).hunt.search;
  assert.equal(fresh.enabled, false); assert.equal(fresh.range, 90);
});
test('search waypoints reach the four hunt-area edges and return through the centre', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 1, x: 500, y: 7, z: 500 }; H.radius = 400; H.search.range = 100;
  f.Search.reset();
  const steps = [];
  for (let i = 0; i < 8; i++) { steps.push(f.Search.dest(H)); f.Search.step++; }
  const xy = p => [p.x, p.z];
  assert.deepEqual(steps.map(xy), [[500, 900], [500, 500], [900, 500], [500, 500], [100, 500], [500, 500], [500, 100], [500, 500]]);
  assert.equal(steps[0].regionId, 1); assert.equal(steps[0].y, 7);
});
test('search waypoints stay in the dungeon region using local coordinates', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 0x8001, x: 1000, y: 3, z: 1000 }; H.radius = 1000; H.search.range = 90;
  f.Search.reset();
  const north = f.Search.dest(H);
  assert.equal(north.regionId, 0x8001);
  assert.equal(north.x, 1000); assert.equal(north.z, 1900); assert.equal(north.y, 3);
});
test('search sweep walks north, centre, east, centre, west, centre, south, centre and repeats', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 1, x: 500, y: 0, z: 500 };
  f.World.gp.pose = { regionId: 1, x: 500, y: 0, z: 500 };
  H.search.enabled = true;
  f.Hunt.start();
  const expected = [[500, 860], [500, 500], [860, 500], [500, 500], [140, 500], [500, 500], [500, 140], [500, 500]];
  const seen = [];
  for (let i = 0; i < 16; i++) {
    f.advance(2600); f.commands.length = 0; f.Hunt.tick();
    const move = f.commands.find(c => c.kind === 'move');
    if (move) { seen.push([move.destination.x, move.destination.z]); f.World.gp.pose.x = move.destination.x; f.World.gp.pose.z = move.destination.z; }
  }
  assert.deepEqual(seen, expected);
  f.advance(2600); f.commands.length = 0; f.Hunt.tick();
  const again = f.commands.find(c => c.kind === 'move');
  assert.deepEqual([again.destination.x, again.destination.z], [500, 860], 'repeats from the north after a full cycle');
});
test('with the search off, a distant hunter still returns to the centre', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 1, x: 500, y: 0, z: 500 };
  f.World.gp.pose = { regionId: 1, x: 1000, y: 0, z: 500 };
  H.search.enabled = false; H.returnToCenter = true;
  f.Hunt.start();
  f.advance(2600); f.Hunt.tick();
  const move = f.commands.find(c => c.kind === 'move');
  assert.deepEqual([move.destination.x, move.destination.z], [500, 500]);
  assert.equal(f.Hunt.state, 'return');
});
test('a support character does not sweep the area', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 1, x: 500, y: 0, z: 500 };
  f.World.gp.pose = { regionId: 1, x: 1000, y: 0, z: 500 };
  H.search.enabled = true; H.attack = false;
  f.Hunt.start();
  f.advance(2600); f.Hunt.tick();
  const move = f.commands.find(c => c.kind === 'move');
  assert.deepEqual([move.destination.x, move.destination.z], [500, 500], 'returns to centre, never sweeps north');
  assert.equal(f.Hunt.state, 'return');
});
test('reaching a sweep waypoint counts as progress for the anti-stuck watchdog', () => {
  const f = fixture();
  const H = f.Settings.profile.hunt;
  H.center = { regionId: 1, x: 500, y: 0, z: 500 };
  f.World.gp.pose = { regionId: 1, x: 500, y: 0, z: 500 };
  H.search.enabled = true;
  f.Search.reset();
  f.AntiStuck.idleMs = 123000;
  f.World.gp.pose.z = 860; // arrive at the first (north) waypoint
  f.Search.tick(f.Hunt);
  assert.equal(f.AntiStuck.idleMs, 0);
  assert.equal(f.Search.step, 1, 'moved on to the centre leg');
});

test('SoX-only filters equipment to Star, Moon and Sun gear and leaves other categories alone', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  const gear = (gid, ref) => { const e = f.drop(gid, 44); e.refObjId = ref; e.name = 'Sword'; return e; };
  const plain = gear(40, 900), star = gear(41, 901), moon = gear(42, 902), sun = gear(43, 903), potion = f.drop(44, 2284);
  const gold = f.drop(45, 0x2d0); gold.groundItem.goldAmount = 50;
  f.Items.data.set(900, { name: 'Plain', icon: '', code: 'ITEM_CH_SWORD_01_A' });
  f.Items.data.set(901, { name: 'Star', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(902, { name: 'Moon', icon: '', code: 'ITEM_CH_SWORD_01_B_RARE_HONOR' });
  f.Items.data.set(903, { name: 'Sun', icon: '', code: 'ITEM_CH_SWORD_01_C_LEGEND' });
  f.Items.filesLoaded = true;
  assert.equal(f.Loot.allowed(plain), true); assert.equal(f.Loot.allowed(potion), true); assert.equal(f.Loot.allowed(gold), true);
  P.soxOnly = true;
  assert.deepEqual([plain, star, moon, sun, potion, gold].map(e => f.Loot.allowed(e)), [false, true, true, true, true, true]);
  assert.deepEqual([star, moon, sun].map(e => f.Items.sox(e.refObjId)), [1, 2, 3]);
  P.include = 'sword'; assert.equal(f.Loot.allowed(plain), false); P.include = '';
  P.potions = false; P.others = false; P.gold = false; assert.equal(f.Loot.allowed(potion), false); assert.equal(f.Loot.allowed(gold), false);
  P.soxOnly = false; assert.equal(f.Loot.allowed(plain), true);
});
test('SoX-only takes nothing until the item catalogue is loaded', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; let loads = 0;
  f.Items.ready = () => { loads++; return Promise.resolve(); };
  const e = f.drop(41, 44); e.refObjId = 901; P.soxOnly = true;
  assert.equal(f.Loot.allowed(e), false); assert.equal(f.Loot.allowed(e), false); assert.equal(loads, 1);
});
test('SoX pickups are counted and announced once; gold, unknown items and stopped hunting are not', () => {
  const f = fixture(); let chimes = [];
  f.Sound.play = kind => { chimes.push(kind); return true; };
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(902, { name: 'Plain sword', icon: '', code: 'ITEM_CH_SWORD_01_A' });
  const pick = (ref, gold = false) => f.Stats.pickup({ ref, name: 'Sword', gold, petGid: 0, before: 0 });
  f.Hunt.start(); f.notices.length = 0; chimes = [];
  pick(901); assert.equal(f.Stats.session.sox, 1); assert.deepEqual(chimes, ['sox']);
  assert.ok(f.notices.some(n => /SoX found: Sword \(Star\)/.test(n))); assert.equal(f.Stats.display().sox, '1');
  pick(902); pick(999); pick(901, true); assert.equal(f.Stats.session.sox, 1); assert.equal(chimes.length, 1);
  f.Settings.profile.hunt.pickup.soxSound = false; f.notices.length = 0; pick(901);
  assert.equal(f.Stats.session.sox, 2); assert.equal(chimes.length, 1); assert.equal(f.notices.some(n => /SoX/.test(n)), false);
  f.Settings.profile.hunt.pickup.soxSound = true; f.Hunt.stop(); pick(901); assert.equal(f.Stats.session.sox, 2);
  f.Hunt.start(); f.Stats.reset(); assert.equal(f.Stats.session.sox, 0);
});
test('SoX pickups are counted per seal and the paused-session log line carries the totals', () => {
  const f = fixture();
  f.Sound.play = () => true;
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(902, { name: 'Moon sword', icon: '', code: 'ITEM_CH_SWORD_01_B_RARE' });
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start(); pick(903); pick(903); pick(902); pick(901);
  const d = f.Stats.display();
  assert.deepEqual([d.sox, d.sun, d.moon, d.star], ['4', '2', '1', '1']);
  f.Hunt.stop();
  const entry = f.Log.lines.filter(e => e.code === 'session-summary').at(-1);
  assert.match(f.Activity.userMessage(entry), /SoX 4 \(Sun 2, Moon 1, Star 1\)/);
  f.Stats.reset(); assert.deepEqual([f.Stats.session.sun, f.Stats.session.moon, f.Stats.session.star], [0, 0, 0]);
});
test('a confirmed SoX pickup is recorded in the session ring with its name and tier', () => {
  const f = fixture();
  f.Sound.play = () => true;
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start(); pick(901);
  assert.equal(f.Stats.soxList.length, 1);
  assert.equal(f.Stats.soxList[0].name, 'Sword');
  assert.equal(f.Stats.soxList[0].tier, 1);
  assert.equal(typeof f.Stats.soxList[0].at, 'number');
});
test('the SoX session ring lists the newest pickup first', () => {
  const f = fixture();
  f.Sound.play = () => true;
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start(); pick(901); f.advance(1000); pick(903);
  assert.deepEqual([f.Stats.soxList[0].tier, f.Stats.soxList[1].tier], [3, 1]);
});
test('the SoX session ring keeps only the last 10 pickups', () => {
  const f = fixture();
  f.Sound.play = () => true;
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start();
  for (let i = 0; i < 10; i++) { pick(901); f.advance(100); }
  pick(903);
  assert.equal(f.Stats.soxList.length, 10);
  assert.equal(f.Stats.soxList[0].tier, 3);
  assert.equal(f.Stats.soxList.at(-1).tier, 1);
});
test('resetting the session clears the SoX ring', () => {
  const f = fixture();
  f.Sound.play = () => true;
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start(); pick(901);
  assert.equal(f.Stats.soxList.length, 1);
  f.Stats.reset();
  assert.equal(f.Stats.soxList.length, 0);
});
test('SoX chime can be kept for Moon and Sun, or Sun only, while every pickup still counts', () => {
  const f = fixture(); let chimes = 0;
  f.Sound.play = kind => { if (kind === 'sox') chimes++; return true; };
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(903, { name: 'Sun sword', icon: '', code: 'ITEM_CH_SWORD_01_C_RARE' });
  assert.equal(f.Items.sox(903), 3);
  const pick = ref => f.Stats.pickup({ ref, name: 'Sword', gold: false, petGid: 0, before: 0 });
  f.Hunt.start(); f.Settings.profile.hunt.pickup.soxSoundFrom = 'sun';
  pick(901); assert.equal(chimes, 0); assert.equal(f.Stats.session.sox, 1);
  pick(903); assert.equal(chimes, 1); assert.equal(f.Stats.session.sox, 2);
  assert.equal(f.botProfile({ hunt: { pickup: { soxSoundFrom: 'bogus' } } }).hunt.pickup.soxSoundFrom, 'star');
  assert.equal(f.botProfile({ hunt: { pickup: { soxSoundFrom: 'moon' } } }).hunt.pickup.soxSoundFrom, 'moon');
});
test('SoX chime is a distinct audible alert and unknown sounds stay silent', () => {
  const f = fixture(), notes = [];
  f.Sound.ctx = { state: 'running', currentTime: 0, destination: {}, createOscillator: () => ({ frequency: {}, connect() {}, disconnect() {}, start() { notes.push(this.frequency.value); }, stop() {} }),
    createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }) };
  assert.equal(f.Sound.play('sox'), true); assert.equal(notes.length, 4);
  assert.equal(f.Sound.play('good'), false); assert.equal(notes.length, 4);
});
function masteryFixture(extra = {}) {
  const f = fixture(), m = f.Settings.profile.mastery;
  m.enabled = true; m.ids = [257, 273];
  f.Stats.levels = { 1: { masteryTrainSpCost: 1 }, 10: { masteryTrainSpCost: 9 }, 11: { masteryTrainSpCost: 10 }, 12: { masteryTrainSpCost: 11 } };
  const progression = { ...f.World.gp.progression, level: 30, skillPoints: 100, masteries: [{ id: 257, level: 10 }, { id: 273, level: 0 }, { id: 274, level: 30 }], ...extra };
  f.World.applyGameplay({ ...f.World.gp, progression });
  return f;
}
const trains = f => f.commands.filter(c => c.kind === 'mastery-train').map(c => c.id);
test('auto mastery raises the first selected mastery one confirmed level at a time', () => {
  const f = masteryFixture();
  f.Controller.tick(); assert.deepEqual(trains(f), [257]);
  f.advance(3000); f.Controller.tick(); assert.deepEqual(trains(f), [257], 'no second request before the first is confirmed');
  f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, skillPoints: 91, masteries: [{ id: 257, level: 11 }, { id: 273, level: 0 }, { id: 274, level: 30 }] } });
  f.advance(2000); f.Controller.tick();
  assert.ok(f.notices.some(n => /raised to 11/.test(n))); assert.deepEqual(trains(f), [257, 257]);
});
test('auto mastery follows the game rules: level cap, skill points, free level 0, selected only', () => {
  let f = masteryFixture({ skillPoints: 5 }); f.Controller.tick(); assert.deepEqual(trains(f), [273], 'level 0 is free; 257 needs 9 points');
  f = masteryFixture(); f.Settings.profile.mastery.ids = [274]; f.Controller.tick(); assert.deepEqual(trains(f), []);
  assert.match(f.AutoMastery.status(), /character level limit/);
  f = masteryFixture(); f.Settings.profile.mastery.ids = []; f.Controller.tick(); assert.deepEqual(trains(f), []);
  f = masteryFixture({ level: 10 }); f.Settings.profile.mastery.ids = [257]; f.Controller.tick(); assert.deepEqual(trains(f), [], 'a mastery cannot pass the character level');
  f = masteryFixture(); f.Stats.levels = { 1: { masteryTrainSpCost: 1 } }; f.Settings.profile.mastery.ids = [257]; f.Controller.tick();
  assert.deepEqual(trains(f), []); assert.match(f.AutoMastery.status(), /price unknown/);
});
test('auto mastery can leave a gap below the character level', () => {
  assert.equal(fixture().Settings.profile.mastery.gap, 0);
  // Level 30 character, mastery 257 at 28: gap 0 allows 29 and 30; gap 2 stops at 28.
  let f = masteryFixture({ masteries: [{ id: 257, level: 28 }, { id: 273, level: 0 }] }); f.Stats.levels = { 28: { masteryTrainSpCost: 5 }, 27: { masteryTrainSpCost: 5 }, 1: { masteryTrainSpCost: 1 } };
  f.Settings.profile.mastery.ids = [257]; f.Controller.tick(); assert.deepEqual(trains(f), [257]);
  f = masteryFixture({ masteries: [{ id: 257, level: 28 }, { id: 273, level: 0 }] }); f.Stats.levels = { 28: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.gap = 2; f.Controller.tick();
  assert.deepEqual(trains(f), []); assert.match(f.AutoMastery.status(), /at your limit \(28, 2 below your level\)/);
  f = masteryFixture({ masteries: [{ id: 257, level: 27 }, { id: 273, level: 0 }] }); f.Stats.levels = { 27: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.gap = 2; f.Controller.tick(); assert.deepEqual(trains(f), [257], 'one level of room remains');
  // The gap moves with the character level and the next selected mastery is used when one is held back.
  f = masteryFixture({ masteries: [{ id: 257, level: 28 }, { id: 273, level: 0 }] }); f.Stats.levels = { 28: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.gap = 2; f.Controller.tick(); assert.deepEqual(trains(f), [273]);
  f = masteryFixture({ level: 100, masteries: [{ id: 257, level: 119 }] }); f.Stats.levels = { 119: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.ids = [257]; f.Controller.tick(); assert.deepEqual(trains(f), [], 'never past 120 or the character level');
  // Bad saved values cannot widen the limit.
  f = masteryFixture({ masteries: [{ id: 257, level: 29 }] }); f.Stats.levels = { 29: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.gap = -5; f.Controller.tick(); assert.deepEqual(trains(f), [257]);
  f = masteryFixture({ masteries: [{ id: 257, level: 29 }] }); f.Stats.levels = { 29: { masteryTrainSpCost: 5 } };
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.gap = 'x'; f.Controller.tick(); assert.deepEqual(trains(f), [257]);
});
function statFixture(points = 3, weights = { str: 1, int: 0 }, extra = {}) {
  const f = fixture(), c = f.Settings.profile.statPoints;
  Object.assign(c, { enabled: true, reserve: 0, ...weights, ...extra });
  f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, statPoints: points } });
  f.spend = () => f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, statPoints: f.World.gp.progression.statPoints - 1 } });
  return f;
}
const statSends = f => f.commands.filter(c => c.kind === 'stat-increase').map(c => c.stat);
test('auto stat points spends one point at a time and confirms each by the unspent count going down', () => {
  const f = statFixture(2);
  f.Controller.tick(); assert.deepEqual(statSends(f), ['str']);
  for (let n = 0; n < 6; n++) { f.advance(200); f.Controller.tick(); }
  assert.deepEqual(statSends(f), ['str'], 'nothing more is sent before the game confirms');
  f.spend(); f.advance(600); f.Controller.tick(); assert.deepEqual(statSends(f), ['str', 'str']);
  f.spend(); f.advance(600); f.Controller.tick(); assert.deepEqual(statSends(f), ['str', 'str']); assert.match(f.StatPoints.status(), /No stat points to spend/);
});
test('auto stat points follows the Strength and Intelligence ratio and the reserve', () => {
  const f = statFixture(6, { str: 2, int: 1 });
  const order = [];
  for (let n = 0; n < 6; n++) { f.Controller.tick(); order.push(statSends(f).at(-1)); f.spend(); f.advance(600); f.Controller.tick(); f.advance(600); }
  assert.deepEqual(order, ['str', 'int', 'str', 'str', 'int', 'str']);
  const g = statFixture(5, { str: 0, int: 1 }); g.Controller.tick(); assert.deepEqual(statSends(g), ['int']);
  const h = statFixture(3, { str: 1, int: 0 }, { reserve: 3 }); h.Controller.tick(); assert.deepEqual(statSends(h), []); assert.match(h.StatPoints.status(), /Keeping 3 stat points unspent/);
  const z = statFixture(3, { str: 0, int: 0 }); z.Controller.tick(); assert.deepEqual(statSends(z), []); assert.match(z.StatPoints.status(), /share above zero/);
});
test('the auto stat points settings survive a reload of the saved profile', () => {
  const f = fixture(), saved = JSON.parse(JSON.stringify({ ...f.Settings.profile, statPoints: { enabled: true, str: 0, int: 3, reserve: 4 } }));
  const loaded = f.botProfile(saved);
  assert.deepEqual(JSON.parse(JSON.stringify(loaded.statPoints)), { enabled: true, str: 0, int: 3, reserve: 4 });
  assert.deepEqual(JSON.parse(JSON.stringify(f.botProfile({}).statPoints)), { enabled: false, str: 1, int: 0, reserve: 0 });
  for (const key of Object.keys(f.Settings.profile)) assert.ok(key in loaded, key + ' is kept when a profile loads');
  const kept = f.botProfile(saved); for (const key of Object.keys(saved)) assert.deepEqual(JSON.parse(JSON.stringify(kept[key])), saved[key], key + ' round-trips through botProfile');
});
test('auto stat points is off by default, waits for a living character and never resends an unconfirmed point', () => {
  const off = fixture(); off.World.applyGameplay({ ...off.World.gp, progression: { ...off.World.gp.progression, statPoints: 5 } });
  assert.equal(off.Settings.profile.statPoints.enabled, false); off.Controller.tick(); assert.deepEqual(statSends(off), []);
  const f = statFixture(2); f.Controller.tick(); assert.equal(statSends(f).length, 1);
  f.advance(6000); f.Controller.tick(); assert.match(f.StatPoints.status(), /not accepted; trying again in a minute/);
  f.advance(10000); f.Controller.tick(); assert.equal(statSends(f).length, 1, 'blocked for a minute');
  f.advance(60000); f.Controller.tick(); assert.equal(statSends(f).length, 2);
  const unknown = statFixture(0); unknown.World.applyGameplay({ ...unknown.World.gp, progression: { ...unknown.World.gp.progression, statPoints: undefined } });
  unknown.Controller.tick(); assert.deepEqual(statSends(unknown), []); assert.match(unknown.StatPoints.status(), /not known yet/);
});
const plain = v => JSON.parse(JSON.stringify(v));
function shareFixture() {
  const f = fixture(), p = f.Settings.profile;
  p.hunt.center = { regionId: 5, x: 10, y: 0, z: 20 }; p.hunt.radius = 250; p.mastery.enabled = true; p.mastery.ids = [257];
  p.potion.restock.town.arrival = { regionId: 7, x: 1, y: 2, z: 3 }; p.potion.restock.town.vendor = { regionId: 7, x: 4, y: 5, z: 6, name: 'Mine' };
  p.macro.buffSets = [{ id: 1, name: 'Cleric', weapon: 'w', shield: null }]; p.macro.buffs = [{ id: 20, group: 20, gearSet: 1, enabled: true }];
  p.wardrobe.presets = { a: { name: 'secret look' } }; p.statPoints.enabled = true; p.statPoints.int = 2; p.items.rules = { 100: { pick: 'yes' } };
  return f;
}
test('a share holds only what differs from the defaults and nothing personal', () => {
  const f = shareFixture(), data = JSON.parse(f.ProfileShare.text(true));
  assert.equal(data.app, 'nixxane-bot'); const p = data.profile;
  assert.equal(p.hunt.radius, 250); assert.equal(p.mastery.enabled, true); assert.equal(p.statPoints.int, 2); assert.deepEqual(plain(p.items.rules), { 100: { pick: 'yes' } });
  const text = JSON.stringify(p);
  for (const secret of ['regionId', 'Mine', 'Cleric', 'secret look']) assert.equal(text.includes(secret), false, secret + ' stays out of a share');
  assert.equal('potion' in p && 'restock' in p.potion && 'town' in p.potion.restock, false, 'unchanged town settings are not shared');
  assert.equal(p.macro.buffs[0].gearSet, 0, 'a weapon set assignment means nothing without the set');
  assert.ok(JSON.parse(f.ProfileShare.text(false)).profile.hunt.center, 'the full backup keeps the positions');
  const defaults = f.ProfileShare.text(true); assert.ok(defaults.length < 600, 'a share stays short');
});
test('the chosen weapons and shield are personal and the old two shields become one', () => {
  const f = shareFixture(); f.Settings.profile.items.gear.primaryWeapon = 'my-weapon';
  assert.equal(f.ProfileShare.text(true).includes('my-weapon'), false, 'not in a share');
  f.Settings.profile.items.gear.shield = 'my-shield';
  assert.equal(f.ProfileShare.build({ items: { gear: { shield: 'theirs' } } }).items.gear.shield, 'my-shield', 'an import keeps your own');
  assert.deepEqual(plain(f.botProfile({ items: { gear: { primaryWeapon: 'a', primaryShield: null, secondaryShield: 's2' } } }).items.gear),
    { primaryWeapon: 'a', secondaryWeapon: null, shield: 's2' });
  assert.equal(f.botProfile({ items: { gear: { primaryShield: 's1', secondaryShield: 's2' } } }).items.gear.shield, 's1', 'the primary shield first');
  assert.deepEqual(plain(f.botProfile({ items: { gear: { shield: 'x', primaryShield: 's1' } } }).items.gear), { primaryWeapon: null, secondaryWeapon: null, shield: 'x' });
});
test('importing previews the changes, keeps your own positions, applies once and can be undone', async () => {
  const sender = shareFixture(), code = await sender.ProfileShare.encode(sender.ProfileShare.text(true));
  assert.match(code, /^nixxane[01]:/);
  const f = fixture(), p = f.Settings.profile;
  p.hunt.center = { regionId: 99, x: 1, y: 1, z: 1 }; p.potion.restock.town.arrival = { regionId: 99, x: 9, y: 9, z: 9 }; p.macro.buffSets = [{ id: 4, name: 'Mine', weapon: 'k', shield: null }];
  const preview = await f.ProfileShare.preview(code);
  assert.ok(preview.rows.some(r => r.path === 'hunt.radius' && r.to === '250')); assert.equal(preview.rows.some(r => /center|arrival|buffSets|wardrobe/.test(r.path)), false);
  assert.match(f.ProfileShare.summary(preview.rows), /would change/);
  assert.equal(p.hunt.radius, 400, 'nothing changed by a preview');
  f.ProfileShare.pending = preview; assert.equal(f.ProfileShare.apply(), true);
  const now = f.Settings.profile; assert.equal(now.hunt.radius, 250); assert.equal(now.mastery.enabled, true); assert.equal(now.statPoints.int, 2);
  assert.equal(now.hunt.center.regionId, 99, 'your hunting spot is kept'); assert.equal(now.potion.restock.town.arrival.regionId, 99); assert.equal(now.macro.buffSets[0].name, 'Mine');
  assert.equal(f.ProfileShare.hasBackup(), true); assert.equal(f.ProfileShare.undo(), true);
  assert.equal(f.Settings.profile.hunt.radius, 400); assert.equal(f.Settings.profile.mastery.enabled, false); assert.equal(f.ProfileShare.hasBackup(), false);
  f.Hunt.running = true; f.ProfileShare.pending = preview; assert.equal(f.ProfileShare.apply(), false); assert.equal(f.Settings.profile.hunt.radius, 400, 'not while hunting');
});
test('a large full backup imports whole, and its positions load only when asked for', async () => {
  const sender = shareFixture(), q = sender.Settings.profile;
  for (let id = 1; id <= 8000; id++) q.items.rules[id] = { pick: 'no', act: 'sell' };
  q.potion.restock.route = Array.from({ length: 900 }, (_, i) => ({ regionId: 5, x: i, y: 0, z: 1 }));
  q.items.gear.shield = 'their-shield'; q.lure.points = [{ regionId: 1, x: 400, y: 0, z: 100 }]; q.trace.name = 'Leader';
  const backup = JSON.stringify({ app: 'sro-bot-lean', version: '1.2.294', profile: q }, null, 2);
  assert.ok(backup.length > 330 * 1024, 'bigger than the reported files');
  const f = fixture(), p = f.Settings.profile; p.hunt.center = { regionId: 99, x: 1, y: 1, z: 1 };
  const kept = await f.ProfileShare.preview(backup);
  assert.equal(Object.keys(kept.next.items.rules).length, 8000, 'no rule is dropped'); assert.equal(kept.next.hunt.center.regionId, 99); assert.equal(kept.next.potion.restock.route.length, 0);
  assert.equal(kept.backup, true); assert.match(f.ProfileShare.summary(kept.rows, kept), /tick "Also load positions"/);
  const full = await f.ProfileShare.preview(backup, true);
  assert.match(f.ProfileShare.summary(full.rows, full), /loaded from the backup/);
  f.ProfileShare.pending = full; assert.equal(f.ProfileShare.apply(), true);
  assert.deepEqual(plain(f.Settings.profile), plain(f.botProfile(plain(q))), 'everything in the backup came back');
  assert.equal(f.ProfileShare.undo(), true); assert.equal(f.Settings.profile.hunt.center.regionId, 99);
  assert.deepEqual(plain(f.Settings.profile.items.rules), {});
});
test('loading positions keeps your own where the file has none or a broken one', async () => {
  const sender = shareFixture(), f = fixture(), p = f.Settings.profile; p.hunt.center = { regionId: 99, x: 1, y: 1, z: 1 };
  p.macro.buffSets = [{ id: 4, name: 'Mine', weapon: 'k', shield: null }];
  const share = await f.ProfileShare.preview(await sender.ProfileShare.encode(sender.ProfileShare.text(true)), true);
  assert.equal(share.next.hunt.center.regionId, 99); assert.equal(share.next.macro.buffSets[0].name, 'Mine');
  assert.equal(share.backup, false); assert.equal(share.positions, false);
  const broken = await f.ProfileShare.preview(JSON.stringify({ app: 'nixxane-bot', profile: { hunt: { center: 'here' }, macro: { buffSets: [null] }, potion: { restock: { route: [1], vendor: 5, town: { gate: {} } } }, items: { gear: 3 }, wardrobe: [] } }), true);
  assert.equal(broken.backup, false); assert.equal(broken.next.hunt.center.regionId, 99); assert.equal(broken.next.macro.buffSets[0].name, 'Mine'); assert.deepEqual(plain(broken.next.potion.restock.route), []);
});
test('an import is refused when the previous settings cannot be kept for undo', async () => {
  const sender = shareFixture(), f = fixture();
  f.ProfileShare.pending = await f.ProfileShare.preview(sender.ProfileShare.text(true));
  f.win.localStorage.setItem = () => { throw Error('full'); };
  assert.equal(f.ProfileShare.apply(), false); assert.equal(f.Settings.profile.hunt.radius, 400);
});
test('an import is parsed as data: wrong files, prototype keys, wrong types and unknown fields are refused or dropped', async () => {
  const f = fixture(), share = obj => JSON.stringify({ app: 'nixxane-bot', format: 1, profile: obj });
  await assert.rejects(f.ProfileShare.preview(''), /Paste a share code/);
  await assert.rejects(f.ProfileShare.preview('hello'), /not a nixxane bot settings share/);
  await assert.rejects(f.ProfileShare.preview(JSON.stringify({ app: 'other', profile: {} })), /not a nixxane bot settings share/);
  await assert.rejects(f.ProfileShare.preview('{"app":"nixxane-bot","profile":{"hunt":{"__proto__":{"polluted":true}}}}'), /not allowed/);
  await assert.rejects(f.ProfileShare.preview('nixxane0:@@@'), /damaged/);
  await assert.rejects(f.ProfileShare.preview('x'.repeat(2000001)), /too large/);
  assert.equal({}.polluted, undefined);
  const odd = await f.ProfileShare.preview(share({ hunt: { radius: 'huge', chase: 650, extra: 1 }, evil: { a: 1 }, potion: { hp: { pct: 'x', on: false } } }));
  assert.equal(odd.next.hunt.radius, 400, 'a wrong type falls back to the default'); assert.equal(odd.next.hunt.chase, 650); assert.equal('extra' in odd.next.hunt, false); assert.equal('evil' in odd.next, false);
  assert.equal(odd.next.potion.hp.pct, 60); assert.equal(odd.next.potion.hp.on, false);
  const old = await f.ProfileShare.preview(JSON.stringify({ app: 'sro-bot-lean', version: '1.2.0', profile: { ...plain(f.Settings.profile), hunt: { ...plain(f.Settings.profile.hunt), radius: 123 } } }));
  assert.equal(old.next.hunt.radius, 123, 'an old full export still imports');
  const unicode = 'Jäger 狩猎 ✓'; assert.equal(f.ProfileShare.string(f.ProfileShare.fromBase64(f.ProfileShare.toBase64(f.ProfileShare.bytes(unicode)))), unicode);
});
test('the setup checklist reads the real state and each row says what is missing', () => {
  const f = fixture(), state = id => f.Setup.steps().find(s => s.id === id);
  f.Settings.profile.hunt.center = null; f.Settings.profile.macro.rotations.normal = [];
  assert.equal(state('spot').state, 'bad'); assert.equal(state('skills').state, 'warn', 'normal attacks still work, so it is a warning');
  f.Settings.profile.macro.normalAttack = false; assert.equal(state('skills').state, 'bad');
  assert.ok(f.Setup.nextFix(), 'something to fix first'); assert.equal(f.Setup.nextFix().state, 'bad');
  f.World.gp.pose = { regionId: 1, x: 100, y: 0, z: 100 }; state('spot').action.run(); assert.equal(state('spot').state, 'ok');
  f.Settings.profile.macro.rotations.normal = [{ id: 5, group: 5 }]; assert.equal(state('skills').state, 'ok'); assert.match(state('skills').text, /1 skill in/);
  f.Settings.profile.potion.enabled = false; assert.equal(state('potions').state, 'warn'); state('potions').action.run(); assert.equal(f.Settings.profile.potion.enabled, true);
  f.Settings.profile.hunt.pickup.enabled = false; assert.equal(state('pickup').state, 'warn'); state('pickup').action.run(); assert.equal(f.Settings.profile.hunt.pickup.enabled, true);
  f.Town.cfg().enabled = true; assert.equal(state('town').state, 'bad'); assert.ok(state('town').text.length > 10, 'the town row says what is missing');
  f.World.gp.inventory = [{ slot: 6, refObjId: 100, typeFlags: 44 | (6 << 7), name: 'Test blade' }];
  assert.match(state('character').text, /Test blade/); f.World.gp.inventory = []; assert.match(state('character').text, /no weapon equipped/);
  assert.ok(f.Setup.steps().every(s => s.title && s.text && ['ok', 'warn', 'bad'].includes(s.state)));
});
test('setup of a chosen town fills the town and only turns town trips on when nothing is missing', () => {
  const f = fixture(); f.Setup.townPick = 'KT';
  f.Setup.setupTown(); assert.equal(f.Town.cfg().vendor.refObjId, 2074); assert.equal(f.Town.cfg().arrival.regionId, 23687);
  assert.equal(f.Town.cfg().enabled, Boolean(!f.Town.validate()), 'town trips are on only when validation passes');
});
test('starter settings are previewed, laid over your settings, applied once and undone', () => {
  const f = fixture(), p = f.Settings.profile;
  p.hunt.center = { regionId: 5, x: 1, y: 0, z: 2 }; p.macro.rotations.normal = [{ id: 5, group: 5 }]; p.hunt.playerAlert.enabled = false;
  f.Setup.choose('safe'); assert.ok(f.Setup.preview.rows.some(r => r.path === 'hunt.playerAlert.enabled' && r.to === 'true'));
  assert.equal(p.hunt.playerAlert.enabled, false, 'a preview changes nothing');
  assert.equal(f.ProfileShare.apply(), true);
  const now = f.Settings.profile; assert.equal(now.hunt.playerAlert.enabled, true); assert.equal(now.hunt.stopInvFull, true);
  assert.equal(now.hunt.center.regionId, 5, 'your hunting spot stays'); assert.equal(now.macro.rotations.normal[0].id, 5, 'your skills stay');
  assert.equal(f.ProfileShare.undo(), true); assert.equal(f.Settings.profile.hunt.playerAlert.enabled, false);
  f.Setup.choose('levelup'); assert.ok(f.Setup.preview.rows.some(r => r.path === 'hunt.pickup.potions')); f.ProfileShare.apply();
  assert.equal(f.Settings.profile.hunt.pickup.potions, false); assert.equal(f.Settings.profile.hunt.classes.giant, true);
  f.Setup.choose('drops'); f.ProfileShare.apply(); assert.equal(f.Settings.profile.hunt.pickup.potions, true); assert.equal(f.Settings.profile.hunt.classes.elite, true);
  f.Setup.choose('drops'); assert.equal(f.Setup.preview.rows.length, 0, 'applying the same preset again changes nothing');
});
test('the setup page opens first only for a character that has never been set up', () => {
  const f = fixture(); f.Settings.profile.hunt.center = null; f.Settings.profile.macro.rotations.normal = [];
  assert.equal(f.Setup.isNew(), true);
  f.Settings.profile.hunt.center = { regionId: 5, x: 1, y: 0, z: 2 }; assert.equal(f.Setup.isNew(), false);
});
function traceFixture(offset = 500, member = {}) {
  const f = fixture(), pose = f.World.gp.pose;
  f.Hunt.running = true; Object.assign(f.Settings.profile.trace, { enabled: true, name: '', distance: 12, fight: true });
  f.Settings.profile.hunt.center = { regionId: pose.regionId, x: pose.x - 5000, y: 0, z: pose.z };
  f.World.gp.social = { localName: 'Hunter', self: 10, leader: 11, options: 1, members: [{ id: 10, name: 'Hunter', status: 0x8a, region: pose.regionId, x: pose.x, y: 0, z: pose.z },
    { id: 11, name: 'Leader', level: 60, status: 0x8a, region: pose.regionId, x: pose.x + offset, y: 0, z: pose.z, ...member }, { id: 12, name: 'Archer', level: 60, status: 0x8a, region: pose.regionId, x: pose.x, y: 0, z: pose.z + 200 }] };
  f.huntedAround = []; f.Hunt.tick = () => { f.huntedAround.push(f.Settings.profile.hunt.center); };
  return f;
}
const moves = f => f.commands.filter(c => c.kind === 'move');
function caveTrace(offset, region = 0x8005) {
  const f = traceFixture(offset), pose = f.World.gp.pose;
  Object.assign(pose, { regionId: region, x: 3000, y: 0, z: 9000 });
  for (const m of f.World.gp.social.members) Object.assign(m, { region, x: m.name === 'Leader' ? 3000 + offset : 3000, z: m.name === 'Archer' ? 9200 : 9000 });
  f.Settings.profile.hunt.center = { regionId: region, x: -2000, y: 0, z: 9000 };
  return f;
}
test('following works inside a cave: the move keeps the cave region and its own coordinates', () => {
  const f = caveTrace(500), region = 0x8005;
  assert.equal(f.Trace.tick(), true); assert.equal(f.Trace.code, 'walking');
  const m = moves(f); assert.equal(m.length, 1);
  assert.equal(m[0].destination.regionId, region, 'a cave region id is never rebuilt from sector arithmetic');
  assert.ok(m[0].destination.x > 3100 && m[0].destination.x < 3500 && m[0].destination.z === 9000, 'the point stays on the line to the leader in cave coordinates');
  const near = caveTrace(100); near.Trace.tick(); assert.equal(near.huntedAround.length, 1, 'close enough: hunts around the member');
  const other = caveTrace(500); other.World.gp.social.members[1].region = 0x8006; assert.equal(other.Trace.tick(), false); assert.equal(other.Trace.code, 'other-area');
});
test('following walks to a party member who is too far away and keeps the saved hunting spot', () => {
  const f = traceFixture(500), spot = JSON.stringify(f.Settings.profile.hunt.center), pose = f.World.gp.pose;
  assert.equal(f.Trace.tick(), true); assert.equal(f.huntedAround.length, 0, 'it walks, it does not hunt yet');
  const m = moves(f); assert.equal(m.length, 1); assert.ok(m[0].destination.x > pose.x + 100 && m[0].destination.x < pose.x + 500, 'it heads towards the leader and stops short of them');
  assert.equal(f.Hunt.state, 'follow'); assert.match(f.Trace.status(), /Following Leader: 50 m away/); assert.equal(f.Trace.code, 'walking');
  assert.equal(JSON.stringify(f.Settings.profile.hunt.center), spot, 'the saved spot is never changed');
  f.Trace.tick(); assert.equal(moves(f).length, 1, 'one move per second at most'); f.advance(1000); f.Trace.tick(); assert.equal(moves(f).length, 2);
});
test('following hunts around the member once close, and restores the saved spot afterwards', () => {
  const f = traceFixture(60), spot = JSON.stringify(f.Settings.profile.hunt.center), pose = f.World.gp.pose;
  assert.equal(f.Trace.tick(), true); assert.equal(f.huntedAround.length, 1);
  assert.equal(f.huntedAround[0].x, pose.x + 60, 'hunting happens around the member'); assert.equal(JSON.stringify(f.Settings.profile.hunt.center), spot);
  assert.match(f.Trace.status(), /Hunting around Leader/);
  f.Hunt.tick = () => { throw Error('boom'); }; f.Trace.tick(); assert.equal(JSON.stringify(f.Settings.profile.hunt.center), spot, 'restored even when the hunting step fails');
});
test('following picks the chosen member or the leader and leaves the tick to normal hunting when it cannot follow', () => {
  const off = traceFixture(500); off.Settings.profile.trace.enabled = false; assert.equal(off.Trace.tick(), false); assert.equal(moves(off).length, 0);
  const named = traceFixture(500); named.Settings.profile.trace.name = 'Archer'; named.Trace.tick(); assert.match(named.Trace.status(), /Following Archer: 20 m away/, 'the chosen member, not the leader');
  const gone = traceFixture(500); gone.Settings.profile.trace.name = 'Nobody'; assert.equal(gone.Trace.tick(), false); assert.match(gone.Trace.status(), /Nobody is not in your party/); assert.equal(gone.Trace.code, 'no-member');
  const lead = traceFixture(500); lead.World.gp.social.leader = 10; assert.equal(lead.Trace.tick(), false); assert.match(lead.Trace.status(), /No party leader to follow/);
  const dead = traceFixture(500, { status: 0x80 }); assert.equal(dead.Trace.tick(), false); assert.equal(dead.Trace.code, 'member-dead');
  const far = traceFixture(5000); assert.equal(far.Trace.tick(), false); assert.equal(far.Trace.code, 'too-far'); assert.equal(moves(far).length, 0);
  const blind = traceFixture(500, { region: undefined }); assert.equal(blind.Trace.tick(), false); assert.equal(blind.Trace.code, 'no-position');
  const stopped = traceFixture(500); stopped.Hunt.running = false; assert.equal(stopped.Trace.tick(), false);
  const sitting = traceFixture(500); sitting.World.isSitting = () => true; assert.equal(sitting.Trace.tick(), false); assert.equal(moves(sitting).length, 0);
});
test('following fights what attacks on the way, never wanders while stuck-checking, and stays out of shares', () => {
  const f = traceFixture(500); f.Hunt.underAttack = () => true; assert.equal(f.Trace.tick(), true); assert.equal(f.huntedAround.length, 0, 'too far to fight: it keeps walking');
  const near = traceFixture(300); near.Hunt.underAttack = () => true; near.Trace.tick(); assert.equal(near.huntedAround.length, 1, 'attacked while within three times the distance: it fights');
  near.Settings.profile.trace.fight = false; near.Trace.tick(); assert.equal(near.huntedAround.length, 1, 'with the option off it keeps walking');
  const stuck = traceFixture(60); stuck.AntiStuck.idleMs = 5000; stuck.AntiStuck.tick(); assert.equal(stuck.AntiStuck.idleMs, 0, 'waiting for the leader is not being stuck');
  const share = traceFixture(60); share.Settings.profile.trace.name = 'Leader';
  assert.equal(JSON.parse(share.ProfileShare.text(true)).profile.trace?.name, undefined); assert.equal(share.ProfileShare.text(true).includes('Leader'), false);
  assert.equal(share.Settings.profile.trace.name, 'Leader');
  const loaded = share.botProfile(JSON.parse(JSON.stringify(share.Settings.profile))); assert.equal(loaded.trace.name, 'Leader'); assert.equal(loaded.trace.enabled, true);
});
function skillFixture(extra = {}, learned = [1001]) {
  const f = masteryFixture(extra); f.Settings.profile.mastery.enabled = false; f.Settings.profile.mastery.skills = true;
  const row = (id, level, more = {}) => ({ id, group: 100, level, trainable: true, spCost: 50, masteries: [{ ID: 257, Level: 10 }], prerequisites: [], reqStr: 0, reqInt: 0, ...more });
  f.World.rebuildCatalog([row(1001, 1), row(1002, 2), row(1003, 3, { spCost: 80 }), { id: 2001, group: 200, level: 1, trainable: true, spCost: 10, masteries: [], prerequisites: [], reqStr: 0, reqInt: 0 }]);
  f.World.applyGameplay({ ...f.World.gp, skills: learned });
  f.Settings.profile.macro.rotations.normal = [{ id: 1001, group: 100 }];
  return f;
}
const skillTrains = f => f.commands.filter(c => c.kind === 'skill-train').map(c => c.id);
test('the auto mastery status says why skills are not raised: switch off, nothing in the rotation, not learned, already highest', () => {
  let f = skillFixture(); f.Settings.profile.mastery.enabled = true; f.Settings.profile.mastery.order = 'skills'; f.Settings.profile.mastery.skills = false; f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.gap = 50;
  f.Controller.tick(); assert.deepEqual(skillTrains(f), []);
  assert.match(f.AutoMastery.status(), /skills are not raised: "Upgrade my rotation and buff skills automatically" is off/, 'Skills first alone does nothing');
  f = skillFixture(); f.Settings.profile.macro.rotations.normal = []; f.Controller.tick();
  assert.match(f.AutoMastery.status(), /no skills in your attack rotations, buffs or imbue yet/);
  f = skillFixture({}, []); f.Controller.tick(); assert.match(f.AutoMastery.status(), /Skill 100: not learned yet|: not learned yet/);
  f = skillFixture({}, [1001, 1002, 1003]); f.Controller.tick(); assert.match(f.AutoMastery.status(), /already at its highest level \(3\)/);
});
test('Skills to upgrade can cover every learned skill line, with the ones in use first', () => {
  const learned = [1001, 2001], extra = f => f.World.rebuildCatalog([...f.World.catalog.values(), { id: 2002, group: 200, level: 2, trainable: true, spCost: 10, masteries: [], prerequisites: [], reqStr: 0, reqInt: 0 }]);
  let f = skillFixture({}, learned); extra(f); f.Settings.profile.macro.rotations.normal = [];
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [], 'rotation only: a skill in no list is left alone');
  f = skillFixture({}, [2001]); extra(f); f.Settings.profile.macro.rotations.normal = []; f.Settings.profile.mastery.scope = 'all';
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [2002], 'all learned skills: a line that is in no rotation is raised');
  f = skillFixture({}, learned); extra(f); f.Settings.profile.mastery.scope = 'all';
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [1002], 'the skill in the rotation goes first');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001, 1002, 2001], progression: { ...f.World.gp.progression, skillPoints: 500 } }); f.advance(3000); f.Controller.tick(); f.advance(3000); f.Controller.tick();
  assert.ok(skillTrains(f).includes(1003) || skillTrains(f).includes(2002), 'then the rest');
  assert.equal(skillFixture().Settings.profile.mastery.scope, 'rotation', 'off by default');
});
test('auto skill upper learns the next level of skills in the rotation, one confirmed level at a time', () => {
  const f = skillFixture();
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [1002]);
  f.advance(3000); f.Controller.tick(); assert.deepEqual(skillTrains(f), [1002], 'no second request before the first is confirmed');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001, 1002], progression: { ...f.World.gp.progression, skillPoints: 90 } });
  f.advance(2000); f.Controller.tick();
  assert.ok(f.notices.some(n => /learned/.test(n))); assert.deepEqual(skillTrains(f), [1002, 1003]);
  f.World.applyGameplay({ ...f.World.gp, skills: [1001, 1002, 1003] }); f.advance(2000); f.Controller.tick(); f.advance(2000); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1002, 1003], 'no further level exists');
  const buffs = skillFixture(); buffs.Settings.profile.macro.rotations.normal = []; buffs.Settings.profile.macro.buffs = [{ id: 1001, group: 100 }];
  buffs.Controller.tick(); assert.deepEqual(skillTrains(buffs), [1002], 'buff skills are upgraded too');
});
test('Skills to upgrade can cover every skill of the chosen masteries, learning new ones', () => {
  const f = skillFixture({}, []);
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.scope = 'masteries';
  f.World.rebuildCatalog([...f.World.catalog.values(), { id: 3001, group: 300, level: 1, trainable: true, spCost: 10, masteries: [{ ID: 273, Level: 1 }], prerequisites: [], reqStr: 0, reqInt: 0 }]);
  f.Settings.profile.macro.rotations.normal = [];
  assert.deepEqual([...f.AutoMastery.masteryGroups()], [100], 'only skills that need the chosen mastery');
  f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001], 'an unlearned skill of the mastery is learned');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001] }); f.advance(2000); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001, 1002], 'then raised like any other');
});
function levelingSkillFixture(weaponTid4 = 2, stats = { strength: 20, intellect: 20 }) {
  const f = skillFixture({ stats }, []);
  const M = f.Settings.profile.mastery;
  M.enabled = false; M.ids = []; M.skills = false; M.scope = 'rotation';
  f.Settings.profile.leveling.on = true; f.World.charName = 'Tester';
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 6, refObjId: 71, typeFlags: 44 | (6 << 7) | (weaponTid4 << 11), quantity: 1 }] });
  f.World.rebuildCatalog([...f.World.catalog.values()].map(s => ({ ...s, targetRequired: true, active: true })));
  f.Settings.profile.macro.rotations.normal = [];
  return f;
}
test('zero-setup leveling sets up the weapon mastery, its skills and stat points once per character', () => {
  let f = levelingSkillFixture();
  f.Leveling.skillTick();
  const M = f.Settings.profile.mastery, S = f.Settings.profile.statPoints;
  assert.deepEqual([...M.ids], [257, 273, 274, 275], 'a sword trains Bicheon, then Cold, Lightning and Fire (skipped when the character has none)');
  assert.equal(M.enabled, true); assert.equal(M.skills, true); assert.equal(M.scope, 'masteries');
  assert.deepEqual([S.enabled, S.str, S.int], [true, 1, 0], 'a Chinese melee character puts points into Strength');
  assert.match(f.Leveling.message, /Bicheon mastery/);
  M.ids = [258]; f.advance(6000); f.Leveling.skillTick();
  assert.deepEqual([...M.ids], [258], 'once done, the player\'s later changes stay');
  f = levelingSkillFixture(11);
  f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.mastery.ids], [514, 273, 274, 275], 'a two-handed staff trains Wizard, then the elements');
  assert.deepEqual([f.Settings.profile.statPoints.str, f.Settings.profile.statPoints.int], [0, 1], 'a caster puts points into Intelligence');
  f = levelingSkillFixture(2, { strength: 20, intellect: 40 });
  f.Leveling.skillTick();
  assert.equal(f.Settings.profile.statPoints.int, 1, 'more Intelligence than Strength already: Intelligence');
  f = levelingSkillFixture();
  Object.assign(f.Settings.profile.mastery, { enabled: true, ids: [259] });
  Object.assign(f.Settings.profile.statPoints, { enabled: true, str: 2, int: 1 });
  f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.mastery.ids], [259], 'masteries the player chose are kept');
  assert.deepEqual([f.Settings.profile.statPoints.str, f.Settings.profile.statPoints.int], [2, 1], 'and their stat share');
  f = levelingSkillFixture(); f.Settings.profile.leveling.skills = false;
  f.Leveling.skillTick();
  assert.equal(f.Settings.profile.mastery.enabled, false, 'the skills switch off: nothing is set up');
});
test('newly learned attack skills of the mastery join the rotation once; one the player removes stays out', () => {
  const f = levelingSkillFixture();
  f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.macro.rotations.normal], [], 'nothing learned yet');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001] });
  f.advance(6000); f.Leveling.skillTick();
  assert.deepEqual(f.Settings.profile.macro.rotations.normal.map(e => e.group), [100], 'the new attack skill is used');
  assert.match(f.Leveling.message, /New skills in use/);
  f.Settings.profile.macro.rotations.normal = [];
  f.World.applyGameplay({ ...f.World.gp, skills: [1001, 1002] });
  f.advance(6000); f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.macro.rotations.normal], [], 'taken out by the player: it stays out, even after a new level');
});
// Real group ids from the game data: Crystal Wall A 246, Fire Wall A 283, Wolf bite spear A/B 196/197, Dancing demon spear A 202,
// Soul spear A 205, Ghost spear A 208, Flying dragon A 213.
function buildSkills(f, rows) {
  const row = ([id, group, symbol, targeted, mastery, level = 1]) => ({ id, group, level, nameSymbol: 'SN_SKILL_' + symbol, trainable: true, spCost: 10, masteries: [{ ID: mastery, Level: 1 }],
    prerequisites: [], reqStr: 0, reqInt: 0, targetRequired: targeted, targets: targeted ? 4 : 1, active: true });
  f.World.rebuildCatalog(rows.map(row));
}
const WALL_ROWS = [[99, 246, 'CH_COLD_BINGBYEOK_A', false, 273], [136, 283, 'CH_FIRE_HWABYEOK_A', false, 275], [300, 270, 'CH_FIRE_GONGUP_A', false, 275], [301, 271, 'CH_SWORD_SMASH_A', true, 257]];
const gs = l => [...l].map(e => e.group);
const learnNow = (f, ids) => { f.World.applyGameplay({ ...f.World.gp, skills: ids }); f.advance(6000); f.Leveling.skillTick(); };
test('zero-setup leveling in Auto never uses Crystal Wall or Fire Wall, as attack or buff', () => {
  const f = levelingSkillFixture(); buildSkills(f, WALL_ROWS);
  assert.equal(f.Leveling.blockedGroups[246], 'roots the character'); assert.equal(f.Leveling.blockedGroups[283], 'roots the character');
  f.Leveling.skillTick(); learnNow(f, [99, 136, 300, 301]);
  const M = f.Settings.profile.macro;
  assert.deepEqual(gs(M.buffs), [270], 'only the ordinary buff is used');
  assert.deepEqual(gs(M.rotations.normal), [271]);
  assert.deepEqual([...f.Settings.profile.leveling.added].sort(), [270, 271], 'a blocked skill is not marked as added either');
});
test('walls that leveling added come out of existing profiles; walls the player added stay', () => {
  const f = levelingSkillFixture(); buildSkills(f, WALL_ROWS);
  const M = f.Settings.profile.macro, L = f.Settings.profile.leveling;
  M.buffs = [{ id: 99, group: 246, enabled: true }, { id: 136, group: 283, enabled: true }, { id: 300, group: 270, enabled: true }];
  M.rotations.normal = [{ id: 99, group: 246 }, { id: 301, group: 271 }];
  L.added = [246, 270, 271];
  f.Leveling.skillTick();
  assert.deepEqual(gs(M.buffs), [283, 270], 'Crystal Wall went (leveling added it); the Fire Wall the player chose stays');
  assert.deepEqual(gs(M.rotations.normal), [271]);
  assert.match(f.Leveling.message, /Taken out: .*keep the character from moving/);
  assert.equal(f.Leveling.warned.has(283), true, 'the one the player added is noted once, not removed');
});
const GLAIVE_ROWS = [[208, 208, 'CH_SPEAR_ROUNDAREA_A', true, 258], [202, 202, 'CH_SPEAR_FRONTAREA_A', true, 258], [205, 205, 'CH_SPEAR_STUN_A', true, 258], [196, 196, 'CH_SPEAR_PIERCE_A', true, 258],
  [197, 197, 'CH_SPEAR_PIERCE_B', true, 258], [213, 213, 'CH_SPEAR_SHOOT_A', true, 258], [300, 270, 'CH_FIRE_GONGUP_A', false, 275], [302, 272, 'CH_FIRE_SHIELD_A', false, 275],
  [310, 310, 'CH_FIRE_GIGONGTA_A', false, 275], [311, 311, 'CH_LIGHTNING_GIGONGTA_A', false, 274], [320, 320, 'CH_SPEAR_PASSIVE_A', false, 258], [321, 321, 'CH_COLD_PASSIVE_A', false, 273]];
test('a build raises its masteries in order, learns and uses only its skills in its order, and one imbue', () => {
  const f = levelingSkillFixture(5); buildSkills(f, GLAIVE_ROWS);
  f.Leveling.setBuild('glaive');
  f.Leveling.skillTick();
  const M = f.Settings.profile.mastery, R = f.Settings.profile.macro;
  assert.deepEqual([...M.ids], [258, 275, 274], 'Heuksal, Fire, Lightning');
  assert.equal(M.scope, 'build'); assert.equal(M.enabled, true);
  assert.match(f.Leveling.message, /Heuksal, Fire, Lightning for the Glaive nuker build/);
  assert.deepEqual([...f.AutoMastery.wanted()].sort((a, b) => a - b), [196, 197, 202, 205, 208, 270, 310, 320], 'only the build skills are learned: no Flying dragon, Fire shield, Lightning imbue or Cold passive');
  learnNow(f, [196]);
  learnNow(f, [196, 208]);
  learnNow(f, [196, 208, 213, 205, 202, 302, 300]);
  assert.deepEqual(gs(R.rotations.normal), [208, 202, 205, 196], 'the build order, whatever order they were learned in; Flying dragon is left out');
  assert.deepEqual(gs(R.buffs), [270], 'Fire Force yes, Fire Shield no');
  learnNow(f, [196, 197, 208, 213, 205, 202, 302, 300]);
  assert.deepEqual(gs(R.rotations.normal), [208, 202, 205, 197], 'a higher tier replaces the lower one of the same skill');
  learnNow(f, [196, 197, 208, 213, 205, 202, 302, 300, 310, 311]);
  assert.equal(R.imbue.group, 310, 'the build own imbue, one only');
  assert.equal(f.Settings.profile.statPoints.str, 1, 'a Chinese glaive goes Strength');
});
test('changing the build starts the setup again; an old profile and an unknown build are Auto', () => {
  const f = levelingSkillFixture(5), L = f.Settings.profile.leveling;
  Object.assign(L, { prepared: 'Tester', elements: 'Tester', added: [1, 2], imbued: [3] });
  f.Leveling.setBuild('bow');
  assert.deepEqual([L.build, L.prepared, L.elements, [...L.added], [...L.imbued]], ['bow', '', '', [], []]);
  assert.equal(f.Leveling.build().label, 'Bow nuker');
  f.Leveling.setBuild('nonsense'); assert.equal(L.build, 'auto'); assert.equal(f.Leveling.build(), null);
  L.build = 'gone'; assert.equal(f.Leveling.build(), null, 'a build that no longer exists is Auto');
  assert.equal(f.botProfile({ leveling: { on: true, reserve: 77 } }).leveling.build, 'auto', 'an old profile has no build: Auto');
  assert.equal(f.DEFAULT_PROFILE.leveling.build, 'auto');
  assert.ok(f.Leveling.builds.every(b => b.masteries.length && b.rotation.length && b.weapon.length), 'every preset is complete');
});
test('the gear plan buys the build weapon type and a shield, never over enhanced gear', () => {
  const f = gearFixture(), gp = f.World.gp;
  gp.progression.gold = '100000';
  f.Leveling.gear.T.push([80, 'smith', 6, 6, 0, 2, 8, 3000], [90, 'smith', 4, 1, 0, 2, 1, 500]);
  f.Leveling.index = null;
  const plan = () => f.Leveling.plan().map(w => w.socket + ':' + w.row[0]).join(' ');
  f.Settings.profile.leveling.build = 'bow';
  assert.ok(plan().split(' ').includes('6:80'), 'a bow build wearing a sword buys the bow');
  f.Settings.profile.leveling.build = 'sword';
  assert.ok(!plan().includes('6:80') && plan().split(' ').includes('7:90'), 'a sword build keeps its sword type and fills the empty shield socket');
  f.Settings.profile.leveling.build = 'bow';
  gp.inventory.find(i => i.slot === 6).plus = 5;
  assert.ok(!plan().includes('6:80'), 'an enhanced weapon is never replaced for a build');
  gp.inventory.find(i => i.slot === 6).plus = 0;
  f.Settings.profile.leveling.build = 'auto';
  assert.ok(!plan().includes('6:80'), 'Auto keeps the worn weapon type');
});
test('Max every skill learns every skill group, unlearned ones too, one confirmed level at a time, then says what is left', () => {
  const f = skillFixture({}, []);
  f.Settings.profile.mastery.skills = false; f.Settings.profile.mastery.reserve = 1000; f.Settings.profile.mastery.gap = 25;
  assert.equal(f.AutoMastery.active(), false);
  f.AutoMastery.startMax(); f.Controller.tick();
  assert.equal(f.AutoMastery.active(), true); assert.deepEqual(skillTrains(f), [1001], 'an unlearned skill line starts at level 1; the reserve setting does not apply');
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [1001], 'no second request before the first is confirmed');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001], progression: { ...f.World.gp.progression, skillPoints: 50 } }); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001, 1002], 'the next request follows at once, with no spacing delay');
  f.World.applyGameplay({ ...f.World.gp, skills: [1001, 1002], progression: { ...f.World.gp.progression, skillPoints: 0 } }); f.Controller.tick();
  assert.equal(f.AutoMastery.maxAll, false, 'it ends when nothing more is allowed');
  assert.match(f.AutoMastery.maxMessage, /done, 2 learned or upgraded; still blocked: .*needs (80|10) skill points/);
  assert.deepEqual(skillTrains(f), [1001, 1002]);
});
test('Max every skill raises a mastery only when it is what blocks a skill, and ignores the gap and reserve', () => {
  const f = skillFixture({}, []);
  f.Settings.profile.mastery.skills = false; f.Settings.profile.mastery.reserve = 1000; f.Settings.profile.mastery.gap = 25;
  f.World.rebuildCatalog([...f.World.catalog.values()].map(s => s.id === 1001 ? { ...s, masteries: [{ ID: 257, Level: 11 }] } : s));
  f.AutoMastery.startMax(); f.Controller.tick();
  assert.deepEqual(trains(f), [257]); assert.deepEqual(skillTrains(f), [], 'the mastery comes first');
  f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, masteries: [{ id: 257, level: 11 }, { id: 273, level: 0 }, { id: 274, level: 30 }], skillPoints: 90 } }); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001], 'then the skill it unlocked');
  f.AutoMastery.stopMax('Max every skill: stopped.'); assert.equal(f.AutoMastery.maxAll, false);
});
test('Max every skill stops by itself when the game world is left', () => {
  const f = skillFixture({}, []);
  f.AutoMastery.startMax(); f.Controller.tick();
  assert.equal(f.AutoMastery.maxAll, true);
  f.World.inWorld = () => false;
  f.intervals.at(-1).fn();
  assert.equal(f.AutoMastery.maxAll, false, 'the fast loop does not spin outside the world');
});
test('Max every skill is a saved switch: it starts on its own, stays on and spends new skill points later', () => {
  const f = skillFixture({}, []);
  f.Settings.profile.mastery.skills = false;
  assert.equal(f.Settings.profile.mastery.max, false, 'off by default');
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [], 'nothing while off');
  f.Settings.profile.mastery.max = true;
  assert.equal(f.AutoMastery.active(), true);
  f.Controller.tick(); assert.equal(f.AutoMastery.maxAll, true, 'switching on starts a pass without a button');
  f.Controller.tick(); assert.deepEqual(skillTrains(f), [1001]);
  f.World.applyGameplay({ ...f.World.gp, skills: [1001], progression: { ...f.World.gp.progression, skillPoints: 0 } }); f.Controller.tick();
  assert.equal(f.AutoMastery.maxAll, false, 'the pass ends when nothing more is allowed');
  assert.match(f.AutoMastery.maxMessage, /Stays on/);
  const toasts = f.notices.length;
  f.advance(1000); f.Controller.tick(); assert.equal(f.AutoMastery.maxAll, false, 'no new pass straight away');
  f.advance(5000); f.Controller.tick(); f.Controller.tick();
  assert.equal(f.AutoMastery.maxAll, false, 'a pass with nothing to do ends quietly');
  assert.equal(f.notices.length, toasts, 'and does not toast every few seconds');
  f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, skillPoints: 500 } });
  f.advance(6000); f.Controller.tick(); f.Controller.tick();
  assert.deepEqual(skillTrains(f).slice(-1), [1002], 'new skill points are spent later without pressing anything');
  f.Settings.profile.mastery.max = false; f.AutoMastery.stopMax('', true);
  f.advance(6000); f.Controller.tick(); assert.equal(f.AutoMastery.maxAll, false, 'switched off stays off');
});
test('Max every skill sees a refusal at once, does not repeat it and leaves other skills alone', () => {
  const f = skillFixture({}, []);
  f.Settings.profile.mastery.skills = false;
  f.AutoMastery.startMax(); f.Controller.tick(); assert.deepEqual(skillTrains(f), [1001]);
  f.World.applyGameplay({ ...f.World.gp, trainingError: 'The game refused this' }); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001, 2001], 'the refused skill is skipped and the next line goes on');
  f.World.applyGameplay({ ...f.World.gp, skills: [2001], trainingError: 'The game refused this' }); f.Controller.tick();
  assert.deepEqual(skillTrains(f), [1001, 2001], 'the refused skill is not sent again');
  assert.equal(f.AutoMastery.maxAll, false); assert.match(f.AutoMastery.maxMessage, /refused by the game/);
  f.AutoMastery.stopMax();
});
test('auto skill upper follows the game requirements and never trains skills you do not use', () => {
  let f = skillFixture(); f.Settings.profile.macro.rotations.normal = []; f.Controller.tick(); assert.deepEqual(skillTrains(f), [], 'only skills in rotations, buffs or imbue');
  f = skillFixture({ masteries: [{ id: 257, level: 9 }, { id: 273, level: 0 }] }); f.Controller.tick(); assert.deepEqual(skillTrains(f), []); assert.match(f.AutoMastery.status(), /mastery level too low/);
  f = skillFixture({ skillPoints: 49 }); f.Controller.tick(); assert.deepEqual(skillTrains(f), []); assert.match(f.AutoMastery.status(), /needs 50 skill points/);
  f = skillFixture(); f.World.rebuildCatalog([...f.World.catalog.values()].map(s => s.id === 1002 ? { ...s, reqStr: 99 } : s)); f.Controller.tick();
  assert.deepEqual(skillTrains(f), []); assert.match(f.AutoMastery.status(), /strength too low/);
  f = skillFixture(); f.World.rebuildCatalog([...f.World.catalog.values()].map(s => s.id === 1002 ? { ...s, prerequisites: [{ ID: 300, Level: 1 }] } : s)); f.Controller.tick();
  assert.deepEqual(skillTrains(f), []); assert.match(f.AutoMastery.status(), /prerequisite/);
  f = skillFixture(); f.World.rebuildCatalog([...f.World.catalog.values()].map(s => s.id === 1002 ? { ...s, trainable: false } : s)); f.Controller.tick(); assert.deepEqual(skillTrains(f), []);
  f = skillFixture(); f.Settings.profile.mastery.skills = false; f.Controller.tick(); assert.deepEqual(skillTrains(f), []);
});
test('the skill point reserve is never spent on masteries or skills', () => {
  let f = masteryFixture({ skillPoints: 20 }); f.Settings.profile.mastery.ids = [257]; f.Settings.profile.mastery.reserve = 12; f.Controller.tick();
  assert.deepEqual(trains(f), [], '20 points leaves 8 after the reserve, below the price of 9'); assert.match(f.AutoMastery.status(), /beyond the 12 reserve/);
  f.Settings.profile.mastery.reserve = 11; f.advance(2000); f.Controller.tick(); assert.deepEqual(trains(f), [257]);
  f = skillFixture({ skillPoints: 60 }); f.Settings.profile.mastery.reserve = 11; f.Controller.tick(); assert.deepEqual(skillTrains(f), []);
  f.Settings.profile.mastery.reserve = 10; f.advance(2000); f.Controller.tick(); assert.deepEqual(skillTrains(f), [1002]);
  f = skillFixture({ skillPoints: 60 }); f.Settings.profile.mastery.reserve = 'x'; f.Controller.tick(); assert.deepEqual(skillTrains(f), [1002], 'bad saved values mean no reserve');
});
test('spend order: masteries first, skills first, or alternating', () => {
  const both = order => { const f = skillFixture(); f.Settings.profile.mastery.enabled = true; f.Settings.profile.mastery.ids = [273]; f.Settings.profile.mastery.order = order; return f; };
  let f = both('masteries'); f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'mastery-train');
  f = both('skills'); f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'skill-train');
  f = both('alternate'); f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'mastery-train');
  f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, masteries: [{ id: 257, level: 10 }, { id: 273, level: 1 }, { id: 274, level: 30 }] } });
  f.advance(2000); f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'skill-train', 'alternates to skills after a mastery is confirmed');
  assert.equal(fixture().Settings.profile.mastery.skills, false); assert.equal(fixture().Settings.profile.mastery.order, 'masteries');
});
function combatFixture(change = {}) {
  const f = fixture();
  f.World.rebuildCatalog([{ id: 500, group: 50, level: 1, name: 'Slash', targetRequired: true, mp: 5, cooldownGroup: 0 }]);
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 120, z: 100, attackFlags: 16, appearanceState: [0] });
  f.World.applyGameplay({ ...f.World.gp, skills: [500], target: 30, vitals: [{ gid: 1, hp: 100, mp: 100, maxHp: 100, maxMp: 100 }], skillCooldowns: [], ...change });
  f.Settings.profile.macro.rotations.normal = [{ id: 500, group: 50 }];
  f.Settings.profile.macro.imbueBeforeAttack = false;
  return f;
}
const sentKinds = f => f.commands.map(c => c.kind);
test('combat uses the rotation skill when it can, and explains every normal attack that replaces one', () => {
  let f = combatFixture(); f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(sentKinds(f), ['skill']); assert.equal(f.Combat.fallbackNote(), '');
  f = combatFixture({ skillCooldowns: [{ skill: 500, group: 0, startedAtMs: 99900, durationMs: 5000 }] }); f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(sentKinds(f), ['attack']); assert.match(f.Combat.fallbackNote(), /1 cooling down/);
  f = combatFixture({ vitals: [{ gid: 1, hp: 100, mp: 0, maxHp: 100, maxMp: 100 }] }); f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(sentKinds(f), ['attack']); assert.match(f.Combat.fallbackNote(), /1 not enough MP/);
  f = combatFixture(); f.Combat.fail(500); f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(sentKinds(f), ['attack']); assert.match(f.Combat.fallbackNote(), /1 paused after a server rejection/);
  f = combatFixture({ skills: [] }); f.Combat.fight(f.World.ents.get(30)); assert.match(f.Combat.fallbackNote(), /1 not learned/);
  f = combatFixture(); f.Settings.profile.macro.rotations.normal = []; f.Combat.fight(f.World.ents.get(30)); assert.match(f.Combat.fallbackNote(), /no skills in the rotation/);
  f = combatFixture(); f.Settings.profile.macro.minMpPct = 101; f.Combat.fight(f.World.ents.get(30)); assert.match(f.Combat.fallbackNote(), /MP below the minimum/);
  f = combatFixture({ skillCooldowns: [{ skill: 500, group: 0, startedAtMs: 99900, durationMs: 5000 }] }); f.Hunt.state = 'fight'; f.Hunt.running = true;
  f.Combat.fight(f.World.ents.get(30)); assert.match(f.Diagnostics.main(), /Combat: normal attack \(1 cooling down\)/);
  f.advance(9000); assert.equal(f.Combat.fallbackNote(), '', 'the reason expires once skills are used again');
  assert.ok(f.Combat.fallbackNote(true), 'but the log wording stays available');
});
test('approaching a monster outside skill reach does not poison the rotation', () => {
  const f = combatFixture();
  f.World.catalog.get(500).range = 50;
  f.World.ents.get(30).x = 300;
  for (let i = 0; i < 8; i++) {
    f.Combat.fight(f.World.ents.get(30));
    f.advance(800); f.World.applyGameplay({ ...f.World.gp });
  }
  assert.equal(f.Combat.blocked(500), false);
  assert.ok(f.commands.every(c => c.kind === 'skill'));
});

test('a rejected attack on one monster does not pause skills against the next monster', () => {
  const f = combatFixture();
  f.Combat.cast(500, 30); f.Combat.fail(500);
  assert.equal(f.Combat.blocked(500), true);
  f.World.ents.set(31, { ...f.World.ents.get(30), gid: 31 });
  f.World.applyGameplay({ ...f.World.gp, target: 31 }); f.advance(800);
  f.Combat.fight(f.World.ents.get(31));
  assert.equal(f.commands.at(-1).kind, 'skill');
  assert.equal(f.commands.at(-1).gid, 31);
  f.World.applyGameplay({ ...f.World.gp, target: 30 });
  assert.equal(f.Combat.blocked(500), true, 'the failed monster retains its backoff');
});

test('unknown reach and pending movement cannot establish silent attack rejection', () => {
  for (const change of [f => {}, f => { f.World.catalog.get(500).range = 50; f.World.gp.pendingMoves = 1; }]) {
    const f = combatFixture(); change(f);
    for (let i = 0; i < 5; i++) {
      assert.equal(f.Combat.cast(500, 30), true);
      f.advance(800); f.World.applyGameplay({ ...f.World.gp });
    }
    assert.equal(f.Combat.blocked(500), false);
  }
});

test('confirmed local casts clear the matching target failure and preserve self-skill backoff', () => {
  const f = combatFixture(); f.Combat.init();
  f.Combat.cast(500, 30); f.Combat.fail(500);
  f.bus.emit('cast', { caster: 2, skill: 500, target: 30, results: [] });
  assert.equal(f.Combat.blocked(500), true, 'another player cannot confirm our skill');
  f.bus.emit('cast', { caster: 1, skill: 500, results: [{ target: 30, impacts: [] }] });
  assert.equal(f.Combat.blocked(500), false);
  f.advance(800); f.Combat.cast(500, 0); f.Combat.fail(500);
  f.World.applyGameplay({ ...f.World.gp, target: 31 });
  assert.equal(f.Combat.blocked(500), true, 'self-skill failures still apply across targets');
});

test('silent rejection evidence never transfers between monsters', () => {
  const f = combatFixture(); f.World.catalog.get(500).range = 50;
  f.World.ents.set(31, { ...f.World.ents.get(30), gid: 31 });
  f.Combat.cast(500, 30);
  f.advance(800); f.World.applyGameplay({ ...f.World.gp }); f.Combat.cast(500, 30);
  f.advance(800); f.World.applyGameplay({ ...f.World.gp, target: 31 });
  assert.equal(f.Combat.cast(500, 31), true);
  assert.equal(f.Combat.blocked(500), false);
});

test('the game clock comes from the snapshot object the game sends since its December 2026 update', () => {
  // The worker now posts { kind: 'snapshot', snapshot: { sequence, timeMs, ... }, clock } and no buffer. Without
  // the clock every skill looked off cooldown: the bot kept pressing the first rotation skill and got refused.
  const f = fixture();
  f.World.simOffset = null;
  f.onSimulationMessage({ data: { kind: 'snapshot', snapshot: { sequence: 5, timeMs: 50000, publishedAtMs: 1, acceptedInputSequence: 0 }, clock: {} } });
  assert.equal(f.World.simNow(), 50000);
  f.World.gp.skillCooldowns = [{ skill: 500, group: 0, startedAtMs: 49000, durationMs: 5000 }];
  assert.equal(f.World.cooldownLeft(500), 4000, 'a skill on cooldown is seen as cooling down');
  f.advance(1000);
  assert.equal(f.World.cooldownLeft(500), 3000);
  // The older 32-byte header buffer still works.
  const buffer = new ArrayBuffer(32); new DataView(buffer).setFloat64(8, 70000, true);
  f.onSimulationMessage({ data: { buffer } });
  assert.equal(f.World.simNow(), 70000);
  // Anything else leaves the clock alone.
  f.onSimulationMessage({ data: { kind: 'snapshot', snapshot: { timeMs: 'soon' } } });
  f.onSimulationMessage({ data: { kind: 'snapshot' } });
  assert.equal(f.World.simNow(), 70000);
});

test('a skill is not blamed for a slow game snapshot, only for a real rejection', () => {
  const f = combatFixture(), target = f.World.ents.get(30);
  f.World.catalog.get(500).range = 50;
  assert.equal(f.Combat.cast(500, 30), true);
  f.advance(400); f.World.applyGameplay({ ...f.World.gp }); assert.equal(f.Combat.cast(500, 30), true);
  assert.ok(!f.Combat.stuck.get(f.Combat.failureKey(500, 30))?.miss, 'under 700 ms after a send is never a rejection');
  f.advance(1000); assert.equal(f.Combat.cast(500, 30), true);
  assert.ok(!f.Combat.stuck.get(f.Combat.failureKey(500, 30))?.miss, 'without a newer snapshot nothing can be concluded');
  f.advance(800); f.World.applyGameplay({ ...f.World.gp }); assert.equal(f.Combat.cast(500, 30), true);
  assert.equal(f.Combat.stuck.get(f.Combat.failureKey(500, 30))?.miss, 1);
  f.advance(800); f.World.applyGameplay({ ...f.World.gp }); assert.equal(f.Combat.cast(500, 30), false);
  assert.equal(f.Combat.blocked(500), true, 'two real rejections still pause the skill');
});
test('town never deposits SoX gear that a buff set, alchemy or the Keep names rely on', () => {
  const f = townFixture(), gp = f.World.gp;
  const gear = (slot, ref, name) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, name, magic: [], plus: 0, tooltip: { fields: { rarity: 2, itemClass: 1 } } });
  const buffWeapon = gear(20, 3001, 'Buff staff'), spare = gear(21, 3002, 'Spare sword'), alchemy = gear(22, 3003, 'Alchemy sword'), favorite = gear(23, 3004, 'Favorite blade');
  gp.inventory.push(buffWeapon, spare, alchemy, favorite);
  f.Settings.profile.macro.buffSets = [{ id: 1, name: 'Cleric', weapon: f.BuffGear.key(buffWeapon), shield: null }];
  f.Alchemy.selected = { slot: 22, fingerprint: 'x' };
  assert.deepEqual([buffWeapon, spare, alchemy, favorite].map(i => f.Town.depositItem(i, true)), [false, true, false, false]);
  assert.equal(f.Town.depositItem(alchemy, false), true, 'an alchemy slot number means nothing for pet items');
});
test('an error in an optional feature is logged and skipped instead of stopping the bot', () => {
  const f = fixture(); f.Hunt.start(); f.notices.length = 0;
  f.Settings.profile.mastery.enabled = true; f.Settings.profile.mastery.ids = [257]; f.AutoMastery.rows = () => { throw Error('boom'); };
  f.Stats.levels = {}; f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, level: 30, skillPoints: 5, masteries: [{ id: 257, level: 1 }] } });
  f.Controller.tick(); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.equal(f.notices.some(n => /Bot stopped/.test(n)), false);
  f.Party.tick = f.Party.tick; f.Controller.guard('x', () => { throw Error('again'); });
  assert.equal(f.Controller.guard('y', () => 7), 7);
});
function levelGear(slot, ref, level, more = {}) {
  return { slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Glaive', magic: [], plus: 0, tooltip: { fields: { rarity: 0, reqLevelType1: 1, requiredLevel: level } }, ...more };
}
test('town deposits gear requiring the listed levels and never sells it', () => {
  const f = townFixture(), c = f.Town.cfg();
  const g85 = levelGear(0, 4001, 85), g84 = levelGear(1, 4002, 84), g90 = levelGear(2, 4003, 90), mastery = levelGear(3, 4004, 85, { tooltip: { fields: { reqLevelType1: 2, requiredLevel: 85 } } });
  assert.deepEqual([g85, g84, g90, mastery].map(i => f.Town.depositItem(i)), [false, false, false, false], 'off until levels are listed');
  c.storeLevels = '85';
  assert.deepEqual([g85, g84, g90, mastery].map(i => f.Town.depositItem(i)), [true, false, false, false]);
  c.storeLevels = '80-84, 90'; assert.deepEqual([g85, g84, g90].map(i => f.Town.depositItem(i)), [false, true, true]);
  c.storeLevels = '90-80'; assert.equal(f.Town.depositItem(g85), true, 'reversed ranges are normalised');
  for (const bad of ['abc', '', '8x', '1000', '85-']) { c.storeLevels = bad; assert.equal(f.Town.depositItem(g85), false, 'ignored: ' + bad); }
  c.storeLevels = '85';
  assert.equal(f.Town.eligible(g85), true); assert.equal(f.Town.sellable(g85), false, 'listed gear is never sold, even if storing is not possible');
  assert.equal(f.Town.sellable(g84), true, 'other ordinary gear is still sold');
  const potion = { slot: 5, refObjId: 15, typeFlags: 4332, quantity: 1, tooltip: { fields: { reqLevelType1: 1, requiredLevel: 85 } } };
  assert.equal(f.Town.depositItem(potion), false, 'only equipment');
  c.keep = 'glaive'; assert.equal(f.Town.depositItem(g85), false, 'Keep names win');
});
test('town trip stores level-listed gear from the bag and the pet, and protects buff and alchemy weapons', () => {
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().storeLevels = '85'; f.Town.cfg().storeSox = false; f.Town.cfg().keep = '';
  const bag = levelGear(20, 5001, 85), keepBuff = levelGear(21, 5002, 85), keepAlchemy = levelGear(22, 5003, 85), plain = levelGear(23, 5004, 60);
  gp.inventory.push(bag, keepBuff, keepAlchemy, plain);
  f.Settings.profile.macro.buffSets = [{ id: 1, name: 'Cleric', weapon: f.BuffGear.key(keepBuff), shield: null }]; f.Alchemy.selected = { slot: 22, fingerprint: 'x' };
  f.pet.inventory = [levelGear(0, 5005, 85), levelGear(1, 5006, 70)];
  f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  const stored = [];
  for (let n = 0; n < 16 && f.Town.trip?.phase === 'store'; n++) {
    f.advance(1000); f.Town.store(); const c = f.commands.at(-1);
    if (c.kind === 'cos-transfer') { const i = f.pet.inventory.find(i => i.slot === c.source); gp.inventory.push({ ...i, slot: c.destination }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== c.source); }
    else if (c.kind === 'storage-move' && f.Town.trip?.pending) { const i = gp.inventory.find(i => i.slot === c.move.source); stored.push(i.refObjId); gp.storage.items.push({ ...i, slot: c.move.destination }); gp.inventory = gp.inventory.filter(i => i.slot !== c.move.source); }
    f.advance(600); f.Town.store();
  }
  assert.deepEqual(stored.sort(), [5001, 5005]);
  assert.ok([5002, 5003, 5004].every(ref => gp.inventory.some(i => i.refObjId === ref)), 'buff, alchemy and ordinary bag gear stay');
  assert.ok(f.pet.inventory.some(i => i.refObjId === 5006), 'other pet gear stays for the selling step');
});
const PET_KIT = 8428; // consumable 3/3/1/4: the companion HP recovery kit
function petPotionFixture(change = {}) {
  const f = fixture(); f.Settings.profile.potion.petHp.on = true;
  f.PetPotion.seenMax.set(50, 1000); // the pet was seen at full HP when summoned: that pins its real maximum
  const kit = (slot, ref, heal, quantity = 5) => ({ slot, refObjId: ref, typeFlags: PET_KIT, quantity, name: 'Recovery kit', tooltip: { fields: { itemParam1_29c: heal } } });
  f.World.applyGameplay({ ...f.World.gp, inventory: [kit(20, 2143, 360), kit(21, 2144, 800), kit(22, 9237, 3000)],
    cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, mp: 0, status: 5, dead: false }], ...change });
  return f;
}
const petUses = f => f.commands.filter(c => c.kind === 'item-use');
test('pet auto potion heals a low attack or pickup pet with the smallest kit that covers the damage', () => {
  assert.equal(fixture().Settings.profile.potion.petHp.on, false);
  const f = petPotionFixture(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(petUses(f))), [{ kind: 'item-use', slot: 21, companionGid: 50 }], '300/1000 HP is 700 missing: the 800 kit is the smallest that covers it');
  let g = petPotionFixture(); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 900, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g).length, 0, 'above the threshold');
  g = petPotionFixture(); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 10, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g)[0].slot, 22, 'very low HP takes the biggest kit when none covers it exactly');
  g = petPotionFixture(); g.PetPotion.seenMax.set(51, 1000); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 51, refObjId: 500, band: 4, hp: 300, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g)[0].companionGid, 51, 'pickup pets are healed too');
  g = petPotionFixture({ progression: { gold: '100000', level: 100, stats: { maxHp: 100, maxMp: 100, strength: 300 } } });
  g.Controller.tick(); assert.equal(petUses(g)[0].slot, 20, 'the small kit already covers the deficit once its heal is scaled by strength and level like the server does');
});
test('pet auto potion never touches the wrong pets, the player potions or an unconfirmed retry', () => {
  let f = petPotionFixture(); f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 60, refObjId: 500, band: 2, hp: 100, status: 5, dead: false }, { gid: 61, refObjId: 500, band: 3, hp: 100, status: 5, dead: true }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 0, 'transports and dead pets are ignored');
  f = petPotionFixture(); f.Settings.profile.potion.petHp.on = false; f.Controller.tick(); assert.equal(petUses(f).length, 0);
  f = petPotionFixture(); f.Settings.profile.potion.enabled = false; f.Controller.tick(); assert.equal(petUses(f).length, 0, 'the master potion switch also stops pet kits');
  f = petPotionFixture(); f.World.applyGameplay({ ...f.World.gp, inventory: [] }); f.Controller.tick(); assert.equal(petUses(f).length, 0); assert.match(f.PetPotion.message, /no pet recovery kits/);
  f = petPotionFixture({ vitals: [{ gid: 1, hp: 30, mp: 100, maxHp: 100, maxMp: 100 }] }); f.World.applyGameplay({ ...f.World.gp, inventory: [...f.World.gp.inventory, { slot: 30, refObjId: 8, typeFlags: 2284, quantity: 5 }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 1); assert.equal(petUses(f)[0].companionGid, undefined, 'the player potion went first, the pet waits for the next tick');
  f = petPotionFixture(); f.Controller.tick(); assert.equal(petUses(f).length, 1);
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 1, 'no second kit until the first is seen consumed');
  f.advance(4000); f.Controller.tick(); assert.equal(petUses(f).length, 1); assert.match(f.PetPotion.message, /consumption unconfirmed/);
  f.advance(31000); f.Controller.tick(); assert.equal(petUses(f).length, 2, 'retried after the 30 s pause');
  f = petPotionFixture(); f.Controller.tick(); assert.equal(petUses(f).length, 1);
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 21 ? { ...i, quantity: 4 } : i), cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, status: 5, dead: false }] });
  f.advance(2000); f.Controller.tick();
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 2, 'consumption confirms the first and the next kit may follow');
  f = petPotionFixture(); f.PetPotion.seenMax.clear(); f.Controller.tick(); assert.equal(petUses(f).length, 0, 'a first-seen pet measures against itself and stays untouched while full');
  f = petPotionFixture(); assert.equal(f.Cmd.itemUseOnPet(20, 999), false, 'unknown pet'); assert.equal(f.Cmd.itemUseOnPet(99, 50), false, 'unknown item');
  assert.equal(f.Cmd.itemUseOnPet(20, 50), true);
});
test('pet auto potion measures against the learned maximum, never a vitals row', () => {
  let f = petPotionFixture({ vitals: [{ gid: 50, hp: 1000, maxHp: 999999 }] });
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 1000, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 0, 'a full pet stays full even when a vitals row claims a huge maximum');
  assert.match(f.PetPotion.message, /heals at/);
  f = petPotionFixture({ vitals: [{ gid: 50, hp: 100, maxHp: 999999 }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 1, 'the live vitals HP still drives the percentage of the learned maximum');
});
test('a pet first seen wounded and the learned memory across resets and switches', () => {
  // The bot meets the pet mid-fight at 600 of a real 11000: measured against the highest HP seen, and the
  // memory survives an option toggle or reset — it is observation, not a setting.
  const f = petPotionFixture(); f.PetPotion.seenMax.clear();
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 600, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 0, 'its first-seen HP is its scale, so it reads full and waits');
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 250, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 1, 'dropping below the threshold of the seen scale heals');
  f.PetPotion.reset(); f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 250, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(f.PetPotion.pets()[0].max, 600, 'a reset keeps the learned maximum');
  assert.equal(petUses(f).length, 2, 'and healing continues at the same scale');
  // Watching runs even with the feature off: summoning a pet while off, then switching on, is correct at once.
  const g = petPotionFixture(); g.PetPotion.seenMax.clear(); g.Settings.profile.potion.petHp.on = false; g.Settings.profile.potion.petHgp.on = false;
  g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 53, refObjId: 500, band: 3, hp: 2000, status: 5, dead: false }] });
  g.Controller.tick();
  assert.equal(g.PetPotion.seenMax.get(53), 2000, 'the high-water mark collects with every switch off');
  g.Settings.profile.potion.petHp.on = true;
  g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 53, refObjId: 500, band: 3, hp: 700, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g).length, 1, 'so switching on later heals against the right maximum');
});
test('the maximum is learned from the observed HP, not the catalogue (live regression)', () => {
  // Live report: the catalogue asset is gone from the server (404) and the game's own asset cache serves a
  // stale copy claiming max 39434 while the pet is really full at 11000. The first read of a summoned pet
  // pins the true maximum instead.
  const f = petPotionFixture(); f.PetPotion.seenMax.set(50, 11000);
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 11000, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 0, 'a full pet is full against its observed maximum, whatever any stale catalogue said');
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 5000, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 1, 'wounded against the observed maximum, the kit goes out');
  f.advance(2000); f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 22 ? { ...i, quantity: 4 } : i), cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 11000, status: 5, dead: false }] });
  f.Controller.tick(); f.advance(2000); f.Controller.tick();
  assert.equal(petUses(f).length, 1, 'healed back to the observed maximum, the kits stop');
  let g = petPotionFixture(); g.PetPotion.seenMax.clear();
  g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 52, refObjId: 500, band: 3, hp: 300, status: 5, dead: false }] });
  g.Controller.tick();
  assert.equal(g.PetPotion.pets()[0].max, 300, 'a first-seen pet measures against its own current HP until a higher value shows');
  g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 52, refObjId: 500, band: 3, hp: 500, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(g.PetPotion.pets()[0].max, 500, 'a later higher HP raises the learned maximum');
});
// ---- Attack pet assist (cos-pet-attack / cos-follow) ----
// The player stands at (100, 100); distances below are in world units, 10 per metre (radius default 15 m = 150).
function petAttackFixture(petX = 300) {
  const f = fixture(); f.Settings.profile.pet.attack.on = true;
  f.World.ents.set(50, { gid: 50, kind: 'cos', refObjId: 500, ownerGid: 1, regionId: 1, x: petX, y: 0, z: 100, movementMode: 0, appearanceState: [0, 0, 0] });
  f.World.gp.cosRecords = [{ gid: 50, refObjId: 500, band: 3, hp: 1000, mp: 0, status: 5, dead: false, commandMode: 0 }];
  return f;
}
const petOrders = f => JSON.parse(JSON.stringify(f.commands.filter(c => c.kind === 'cos-pet-attack' || c.kind === 'cos-follow')));
const attackMob = (f, gid, x) => { const e = { gid, kind: 'monster', name: 'Mob ' + gid, regionId: 1, x, y: 0, z: 100, attackFlags: 16, appearanceState: [0] }; f.World.ents.set(gid, e); return e; };
test('the attack pet follows every new bot target, and a near pet attacks at once', () => {
  assert.equal(fixture().Settings.profile.pet.attack.on, false, 'off by default');
  const f = petAttackFixture(110); // 1 m from the player: inside the call-back radius
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.deepEqual(petOrders(f), [{ kind: 'cos-pet-attack', gid: 30, pet: 50 }], 'no call-back for a pet already at my side');
  f.advance(750); f.World.ents.delete(30); attackMob(f, 31, 130); f.World.gp.target = 31; f.Hunt.tick();
  assert.deepEqual(petOrders(f).slice(1), [{ kind: 'cos-pet-attack', gid: 31, pet: 50 }], 'each new target is handed over at once');
  assert.match(f.PetAttack.message, /Pet attacking Mob 31/);
});
test('a far pet is called back first and ordered onto the target once it is home', () => {
  const f = petAttackFixture(300); // 20 m from the player: outside the radius
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.deepEqual(petOrders(f), [{ kind: 'cos-follow', gid: 50 }], 'the far pet is called home before anything else');

  assert.equal(f.PetAttack.message, 'Pet returning before the next attack.');
  f.World.ents.get(50).x = 105; // the pet arrives at my side
  f.Hunt.tick();
  assert.deepEqual(petOrders(f).slice(1), [{ kind: 'cos-pet-attack', gid: 30, pet: 50 }], 'from my side it sets out to the target');
});
test('the call-back gives up after the timeout and orders the attack anyway', () => {
  const f = petAttackFixture(300); f.Settings.profile.pet.attack.timeout = 2;
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.equal(petOrders(f)[0].kind, 'cos-follow');
  f.advance(2100); f.Hunt.tick();
  assert.deepEqual(petOrders(f).slice(1), [{ kind: 'cos-pet-attack', gid: 30, pet: 50 }], 'the order goes out even though the pet never came home');
});
test('no orders without an owned living attack pet, with the feature off, or for a target that died', () => {
  const f = petAttackFixture(110);
  f.World.gp.cosRecords = [{ gid: 50, refObjId: 500, band: 4, hp: 100, status: 5, dead: false }]; // pickup pet only
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.equal(petOrders(f).length, 0, 'the pickup pet is never commanded by the assist');
  f.World.ents.get(50).ownerGid = 999; f.World.gp.cosRecords = [{ gid: 50, refObjId: 500, band: 3, hp: 100, status: 5, dead: false }];
  f.Hunt.tick(); assert.equal(petOrders(f).length, 0, 'someone else\'s pet is not ours');
  f.World.ents.get(50).ownerGid = 1; f.World.gp.cosRecords[0].dead = true;
  f.Hunt.tick(); assert.equal(petOrders(f).length, 0, 'a dead pet is left to the revive feature');
  const g = petAttackFixture(110); g.Settings.profile.pet.attack.on = false;
  g.Hunt.start(); attackMob(g, 30, 120); g.World.gp.target = 30; g.Hunt.tick();
  assert.equal(petOrders(g).length, 0, 'the feature off sends nothing');
  const h = petAttackFixture(300); h.Hunt.start(); attackMob(h, 30, 120); h.World.gp.target = 30; h.Hunt.tick();
  assert.equal(petOrders(h)[0].kind, 'cos-follow');
  h.World.ents.delete(30); h.advance(4000); h.Hunt.tick();
  assert.equal(petOrders(h).filter(c => c.kind === 'cos-pet-attack').length, 0, 'no order for a target that died meanwhile; the pet finishes coming home');
});
test('the attack order repeats, the pet waits at my side between targets, and trips pause everything', () => {
  const f = petAttackFixture(110);
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.equal(petOrders(f).length, 1);
  f.advance(4999); f.Hunt.tick(); assert.equal(petOrders(f).length, 1, 'within the repeat window nothing is resent');
  f.advance(300); f.Hunt.tick(); assert.equal(petOrders(f).length, 2, 'the order repeats so a lost one never leaves the pet idle');
  f.World.ents.delete(30); f.World.gp.target = 0; f.Hunt.targetGid = 0;
  f.World.ents.get(50).x = 300; f.advance(5000); f.Hunt.tick();
  assert.deepEqual(petOrders(f).at(-1), { kind: 'cos-follow', gid: 50 }, 'between targets the pet is called back to my side');
  const before = petOrders(f).length;
  f.Town.trip = { at: 1 }; f.advance(6000); f.Hunt.tick();
  assert.equal(petOrders(f).length, before, 'no pet order while a trip owns the character');
  f.Town.trip = null;
});
test('a pet summoned mid-fight adopts the target the bot is already on', () => {
  const f = fixture(); f.Settings.profile.pet.attack.on = true; // no attack pet yet
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.equal(petOrders(f).length, 0, 'no pet yet: no orders');
  // the attack pet appears next to the player while the same monster is still being fought
  f.World.ents.set(50, { gid: 50, kind: 'cos', refObjId: 500, ownerGid: 1, regionId: 1, x: 110, y: 0, z: 100, movementMode: 0, appearanceState: [0, 0, 0] });
  f.World.gp.cosRecords = [{ gid: 50, refObjId: 500, band: 3, hp: 1000, mp: 0, status: 5, dead: false, commandMode: 0 }];
  f.advance(500); f.Hunt.tick();
  assert.deepEqual(petOrders(f), [{ kind: 'cos-pet-attack', gid: 30, pet: 50 }], 'it joins the current target at once');
});
test('a target the bot released while still alive is released by the pet too', () => {
  const f = petAttackFixture(110);
  f.Hunt.start(); attackMob(f, 30, 120); f.World.gp.target = 30; f.Hunt.tick();
  assert.equal(petOrders(f).length, 1);
  // the obstacle logic drops this target and the search finds nothing: the bot no longer wants it while it lives
  f.Hunt.targetGid = 0; f.advance(60000); f.Hunt.tick();
  assert.equal(petOrders(f).length, 1, 'no re-send for a target the bot no longer wants');
  assert.equal(f.PetAttack.pending, 0);
  assert.match(f.PetAttack.message, /Waiting for a target/);
});
test('pet attack settings are kept with the character profile', () => {
  const f = fixture();
  f.Settings.profile.pet.attack = { on: true, recall: false, radius: 25, timeout: 7, resend: 9 };
  assert.deepEqual(JSON.parse(JSON.stringify(f.botProfile(JSON.parse(JSON.stringify(f.Settings.profile))).pet.attack)), { on: true, recall: false, radius: 25, timeout: 7, resend: 9 });
});
test('the mall probe is read-only: it opens the catalogue and never buys', () => {
  const f = fixture();
  assert.equal(f.MallProbe.state(), null);
  assert.equal(f.MallProbe.dump(), 'No catalogue yet: call SROLean.mall.open() first, then dump() a few seconds later.');
  f.World.gp.inventoryPending = true;
  assert.equal(f.MallProbe.open(), 'An inventory transaction is pending; try again in a moment.');
  f.World.gp.inventoryPending = false;
  assert.equal(f.MallProbe.open(), 'Catalogue requested; read it with SROLean.mall.dump() a few seconds later.');
  assert.deepEqual(f.commands.map(c => c.kind), ['mall-open'], 'mall-open is the only command the probe can ever send');
  f.World.applyGameplay({ ...f.World.gp, itemMall: { tabs: [], offers: [
    { group: 852, shop: 2, tab: 3, slot: 4, packageId: 100, name: 'HP potion pack', silk: 30, giftSilk: 0, purchaseLimit: 5, itemIds: [3, 4] },
    { group: 852, shop: 2, tab: 3, slot: 5, packageId: 101, name: 'Premium blessing', silk: 120, giftSilk: 2, purchaseLimit: 1, itemIds: [9] },
  ], silk: 500, giftSilk: 10, points: 0, pending: false, revision: 2 } });
  const table = console.table; console.table = () => {};
  try {
    const all = JSON.parse(JSON.stringify(f.MallProbe.dump()));
    assert.deepEqual(all, { silk: 500, giftSilk: 10, points: 0, offers: 2, shown: 2, pending: false, revision: 2, error: null });
    assert.equal(f.MallProbe.dump('potion').shown, 1);
    assert.equal(f.MallProbe.dump('avatar').shown, 0);
  } finally { console.table = table; }
});
// ---- Item mall buyer and battle scrolls ----
function mallFixture(change = {}) {
  const f = fixture();
  f.Settings.profile.mall = { on: true, budgetSilk: 200, hp: { on: true, low: 500, target: 2000 }, mp: { on: false, low: 500, target: 2000 }, damageInc: { on: false, low: 5, target: 20 }, damageAbs: { on: false, low: 5, target: 20 }, reverse: { on: false, low: 10, target: 50 } };
  f.World.gp.itemMall = { tabs: [], silk: 152, giftSilk: 0, points: 0, pending: false, revision: 1, ...change.itemMall,
    offers: [
      { group: 852, shop: 2, tab: 2, slot: 6, packageId: 19981, name: 'HP SuperSet 5 bag', silk: 82, giftSilk: 0, purchaseLimit: 5, itemIds: [5912] },
      { group: 852, shop: 2, tab: 2, slot: 7, packageId: 19982, name: 'MP SuperSet 5 bag', silk: 82, giftSilk: 0, purchaseLimit: 5, itemIds: [5913] },
      { group: 852, shop: 2, tab: 1, slot: 5, packageId: 19974, name: 'Reverse Return Scroll', silk: 14, giftSilk: 0, purchaseLimit: 5, itemIds: [3795] },
      { group: 852, shop: 2, tab: 1, slot: 0, packageId: 19963, name: 'Damage scroll', silk: 25, giftSilk: 0, purchaseLimit: 5, itemIds: [3767] },
    ] };
  return f;
}
const mallBuys = f => f.commands.filter(c => c.kind === 'mall-buy');
test('the mall buyer tops up HP from the live catalogue, one measured order at a time', () => {
  const f = mallFixture();
  f.Settings.profile.mall.budgetSilk = 300; f.World.gp.itemMall.silk = 200;
  f.Hunt.start();
  f.MallBuyer.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(mallBuys(f))), [{ kind: 'mall-buy', request: { group: 852, shop: 2, tab: 2, slot: 6, quantity: 1, points: 0, packageId: 19981 } }], 'one bag at the live address');
  f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 1, 'the order owns the loop until confirmed');
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5912, typeFlags: 2284, quantity: 1000, name: 'HP Recovery potion (X-large)' }],
    itemMall: { ...f.World.gp.itemMall, revision: 2, silk: 118 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 82, 'the delivered bag is paid from the budget');
  assert.match(f.MallBuyer.message, /delivered/);
  f.advance(2000); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 2, 'still below the refill target: the refill continues');
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5912, typeFlags: 2284, quantity: 2000, name: 'HP Recovery potion (X-large)' }],
    itemMall: { ...f.World.gp.itemMall, revision: 3, silk: 36 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 164, 'both bags are paid');
  f.advance(2000); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 2, 'the refill target is reached: no third order');
});
test('the mall buyer stops at the budget, an empty wallet or a full bag', () => {
  let f = mallFixture({ itemMall: { silk: 152 } });
  f.Settings.profile.mall.budgetSilk = 50; // below the 82 silk price
  f.Hunt.start(); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'a budget below the price buys nothing');
  assert.match(f.MallBuyer.message, /budget/);
  f = mallFixture({ itemMall: { silk: 10 } });
  f.Hunt.start(); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'an empty wallet buys nothing');
  f = mallFixture({ itemMall: { silk: 152 } });
  f.World.gp.inventorySlotCount = 13; // equipment slots only: no free bag slot
  f.Hunt.start(); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'a full bag is not ordered into');
  assert.match(f.MallBuyer.message, /bag slot/);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5912, typeFlags: 2284, quantity: 1, name: 'HP' }] });
  f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 1, 'an existing stack with room takes the delivery');
  f = mallFixture(); f.Settings.profile.mall.on = false; f.Hunt.start(); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0);
  f = mallFixture(); f.Settings.profile.mall.budgetSilk = 0; f.Hunt.start(); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'a zero budget never buys');
});
test('a refused mall order backs off without poisoning the session', () => {
  const f = mallFixture();
  f.Hunt.start();
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 1);
  f.advance(500);
  // A real refusal bumps the revision exactly like a delivery, with the error set (game mall.ts reject()).
  f.World.applyGameplay({ ...f.World.gp, itemMall: { ...f.World.gp.itemMall, pending: false, revision: 2, error: 'Mall purchase rejected: 128' } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.pending, null, 'the refusal is absorbed');
  assert.equal(f.MallBuyer.spentSilk, 0, 'a refusal is never paid from the budget');
  assert.match(f.MallBuyer.message, /refused/);
  f.advance(10000); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 1, 'the refused item backs off for a minute, not re-ordered');
  assert.equal(f.MallBuyer.poison, false, 'a refusal is not a timeout');
});
test('an error left over from an earlier refusal never refuses the next live order', () => {
  const f = mallFixture();
  f.Hunt.start();
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 1);
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, itemMall: { ...f.World.gp.itemMall, pending: false, revision: 2, error: 'Mall purchase rejected: 128' } });
  f.MallBuyer.tick(); // the refusal is absorbed and backed off
  f.MallBuyer.refused.clear(); f.advance(61000); // the backoff lapses while HP is still low
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 2, 'a new order goes out despite the stale error');
  f.advance(200); // the next tick still sees the pre-order snapshot: error present, revision unchanged
  f.MallBuyer.tick();
  assert.ok(f.MallBuyer.pending, 'a stale error does not refuse an order in flight');
  assert.match(f.MallBuyer.message, /waiting for delivery/);
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5912, typeFlags: 2284, quantity: 1000, name: 'HP Recovery potion (X-large)' }],
    itemMall: { ...f.World.gp.itemMall, pending: false, revision: 3, error: null } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 82, 'the delivery is charged once, correctly');
});
test('an unconfirmed mall order blocks all mall buying until the world is re-entered', () => {
  const f = mallFixture();
  f.Hunt.start();
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 1);
  f.advance(10000); f.MallBuyer.tick();
  assert.equal(f.MallBuyer.poison, true, 'the 10 s client deadline poisons further orders');
  assert.match(f.MallBuyer.message, /blocked/);
  f.advance(60000); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 1);
  assert.ok(f.commands.some(c => c.kind === 'mall-open'), 'the blocked buyer keeps probing the catalogue read-only');
  f.bus.emit('hunt', true); // a fresh bot run keeps the poison: the client state is the limit
  assert.equal(f.MallBuyer.poison, true);
  assert.equal(f.MallBuyer.spentSilk, 0, 'the budget itself resets per run');
  f.MallBuyer.unpoison(); f.MallBuyer.tick(); // re-entering the world unblocks
  assert.equal(mallBuys(f).length, 2, 'after the resync buying resumes');
});
test('the mall silk budget survives world transitions and counts an unconfirmed order; only a fresh run clears it', () => {
  const f = mallFixture();
  f.Settings.profile.mall.budgetSilk = 300; f.World.gp.itemMall.silk = 200;
  f.Hunt.start();
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 1);
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5912, typeFlags: 2284, quantity: 1000, name: 'HP Recovery potion (X-large)' }],
    itemMall: { ...f.World.gp.itemMall, revision: 2, silk: 118 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 82);
  f.bus.emit('phase', 'loading'); // a recall / reverse scroll / town trip leaves the world
  assert.equal(f.MallBuyer.spentSilk, 82, 'a world transition keeps what was spent');
  f.bus.emit('hunt', true);
  assert.equal(f.MallBuyer.spentSilk, 0, 'a fresh bot run gets a fresh budget');
  const g = mallFixture();
  g.Hunt.start(); g.MallBuyer.tick(); assert.equal(mallBuys(g).length, 1);
  g.advance(10000); g.MallBuyer.tick();
  assert.equal(g.MallBuyer.poison, true);
  assert.equal(g.MallBuyer.spentSilk, 82, 'an unconfirmed order may have been delivered: it counts against the budget');
});
test('a quest visit restarting the hunt keeps the mall silk budget; a user start clears it', () => {
  const f = mallFixture();
  f.Hunt.start(); f.MallBuyer.spentSilk = 82;
  f.Hunt.stop('visiting a quest NPC'); f.Quest.resumeHunt();
  assert.ok(f.Hunt.running, 'the visit resumes hunting');
  assert.equal(f.MallBuyer.spentSilk, 82, 'the same bot run keeps what it spent');
  f.Hunt.stop(); f.Hunt.start();
  assert.equal(f.MallBuyer.spentSilk, 0, 'a user-started run gets a fresh budget');
});
test('the hunting spot follows the character level and walks to the new spot', () => {
  const f = mallFixture();
  const here = f.Settings.profile.hunt.center = { regionId: 1, x: 100, y: 0, z: 100 };
  assert.equal(f.LevelSpot.add(10), '', 'the current spot is saved for level 10');
  f.Settings.profile.hunt.center = { regionId: 1, x: 5000, y: 0, z: 5000 };
  assert.equal(f.LevelSpot.add(20), '');
  assert.match(f.LevelSpot.add(0), /level/, 'a bad level is refused');
  f.Settings.profile.hunt.center = { ...here };
  f.Settings.profile.hunt.levelSpots.on = true;
  f.Hunt.start();
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 25 };
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true, 'level 25 uses the level 20 spot');
  assert.equal(f.Settings.profile.hunt.center.x, 5000);
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false, 'already there: nothing changes');
  f.Settings.profile.hunt.levelSpots.on = false;
  f.Settings.profile.hunt.center = { ...here };
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false, 'off by default: never moves the spot');
  assert.equal(f.Settings.profile.hunt.center.x, 100);
  f.Settings.profile.hunt.levelSpots.on = true; f.Hunt.stop();
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false, 'only while hunting');
});
test('zero-setup leveling picks a spot for the level from the game data, keeps it for a while and moves on', () => {
  const f = mallFixture(), H = f.Settings.profile.hunt;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  // [regionId, x, y, z, level, lowest, highest, spawn points]
  f.Leveling.spots = [[1, 300, 0, 300, 6, 6, 6, 9], [1, 400, 0, 100, 9, 8, 10, 6], [1, 900, 0, 900, 9, 9, 9, 3], [1, 1000, 0, 100, 12, 12, 12, 9], [1, 100, 0, 9000, 30, 30, 30, 9]];
  f.Settings.profile.leveling.on = true;
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 10 };
  const pick = f.Leveling.spot(10);
  assert.equal(pick.level, 9, 'the highest level at or below the character');
  assert.equal(pick.center.x, 400, 'more spawns and nearer win between equal levels');
  f.Leveling.reset();
  assert.equal(f.Leveling.spot(3), null, 'nothing under the lowest spot');
  f.Town.cfg().arrival = { regionId: 7681, x: 100, y: 0, z: 100 }; // about 5.7 km from every spot, no route data
  f.Leveling.reset();
  assert.equal(f.Leveling.spot(10), null, 'spots beyond the reach are not used without route data');
  f.Route.setAreas([{ name: 'x', nodes: 1 }]); f.Route.commonArea = () => ({ name: 'x' });
  assert.equal(f.Leveling.spot(10).level, 9, 'inside one route area there is no distance limit');
  f.Route.setAreas([]); f.Route.commonArea = () => null;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 }; f.Leveling.reset();
  f.Hunt.start();
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true, 'the spot is applied with the level spot rules');
  assert.equal(H.center.x, 400);
  f.World.gp.progression.level = 11;
  f.Leveling.spots.push([1, 500, 0, 100, 11, 11, 11, 9]);
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false, 'a spot two levels better is not worth the walk yet');
  assert.equal(H.center.x, 400);
  f.Leveling.spots.pop();
  f.World.gp.progression.level = 13;
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true, 'three levels better is');
  assert.equal(H.center.x, 1000);
  f.World.gp.progression.level = 15;
  f.Leveling.spots.push([1, 1100, 0, 100, 15, 15, 15, 9]);
  f.advance(4000);
  f.WalkBack.active = null; f.Hunt.start(); // arrived at the level 12 spot; hunting resumes
  assert.equal(f.LevelSpot.tick(), true, 'a clearly better spot moves hunting');
  assert.equal(H.center.x, 1100);
  assert.equal(f.LevelSpot.advanceOnNoXp(), true, 'no XP passes over the spot');
  assert.equal(H.center.x, 1000, 'and takes the next best one');
  f.Settings.profile.leveling.on = false;
  assert.equal(f.LevelSpot.spotFor(15), null, 'off: the saved list (empty here) is used again');
});
test('an auto spot the walk cannot reach is skipped and the next best one is taken', () => {
  const f = mallFixture(), H = f.Settings.profile.hunt;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Leveling.spots = [[1, 300, 0, 300, 6, 6, 6, 9], [1, 400, 0, 100, 9, 8, 10, 6], [1, 1000, 0, 100, 9, 9, 9, 3]];
  f.Settings.profile.leveling.on = true;
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 10 };
  f.Hunt.start(); f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true); const first = H.center.x;
  assert.equal(first, 400);
  f.WalkBack.cancel('Walk back stopped: no walkable route to the hunting spot.'); // no walk was running: nothing happens
  assert.equal(f.Leveling.skipped.size, 0);
  f.WalkBack.active = { resume: true, destination: { ...H.center }, onFail: null };
  f.WalkBack.cancel('Walk back stopped: no walkable route to the hunting spot.');
  assert.equal(f.Leveling.skipped.size, 1, 'the spot is passed over');
  f.advance(1000); f.Hunt.stop();
  assert.equal(f.LevelSpot.tick(), true, 'the next tick picks another spot');
  assert.equal(H.center.x, 1000); assert.notEqual(H.center.x, first);
  f.WalkBack.active = { resume: true, destination: { ...H.center }, onFail: null };
  f.WalkBack.cancel('Walk back interrupted.', false);
  assert.equal(f.Leveling.skipped.size, 1, 'an interrupted walk is not a failed one');
});
test('after five failed walks to auto spots in a row the bot stops trying new ones', () => {
  const f = mallFixture(), H = f.Settings.profile.hunt;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Leveling.spots = [1, 2, 3, 4, 5, 6, 7].map(i => [1, 100 + i * 50, 0, 100, 9, 9, 9, 6]);
  f.Settings.profile.leveling.on = true;
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 10 };
  f.Hunt.start(); f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true);
  const fail = () => { f.WalkBack.active = { resume: true, destination: { ...H.center }, onFail: null }; f.WalkBack.cancel('Walk back stopped: no walkable route to the hunting spot.'); };
  for (let i = 0; i < 5; i++) { fail(); assert.equal(f.LevelSpot.retry, true, 'failure ' + (i + 1) + ': another spot is tried'); f.LevelSpot.retry = false; f.Leveling.current = f.Leveling.spot(10); H.center = { ...f.Leveling.current.center }; }
  fail();
  assert.equal(f.LevelSpot.retry, false, 'the sixth failure in a row: no more spots are tried');
});
test('a new character with no spot at its level takes the nearest one a level or two up, not the saved spot', () => {
  const f = mallFixture(), H = f.Settings.profile.hunt;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Leveling.spots = [[1, 300, 0, 300, 2, 2, 2, 3], [1, 350, 0, 100, 3, 3, 3, 9], [1, 400, 0, 400, 5, 5, 5, 9]];
  f.Settings.profile.leveling.on = true;
  assert.equal(f.Leveling.spot(1).level, 2, 'the lowest level above wins, not the bigger spot further up');
  f.Leveling.reset();
  assert.equal(f.Leveling.spot(2).level, 2, 'at its own level it is a normal pick');
  f.Leveling.reset();
  f.Leveling.spots = [[1, 400, 0, 400, 5, 5, 5, 9]];
  assert.equal(f.Leveling.spot(1), null, 'never more than two levels up');
});
test('with zero-setup spots, a walk back to an old saved spot turns to the spot for the level at once', () => {
  const f = mallFixture(), H = f.Settings.profile.hunt;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Leveling.spots = [[1, 300, 0, 300, 1, 1, 1, 5]];
  f.Settings.profile.leveling.on = true;
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 1 };
  H.center = { regionId: 1, x: 5000, y: 0, z: 5000 };
  f.Hunt.start(); f.WalkBack.start(true);
  assert.ok(f.WalkBack.active, 'walking to the old spot');
  f.Hunt.running = false; // the walk holds hunting until it arrives
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true, 'the leveling check runs during the walk');
  assert.equal(H.center.x, 300, 'and the walk now goes to the spot for the level');
  f.Settings.profile.leveling.on = false;
  H.center = { regionId: 1, x: 5000, y: 0, z: 5000 };
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false, 'without zero-setup spots a walk back is never interrupted');
});
function gearFixture() {
  const f = townFixture(), gp = f.World.gp;
  f.pet.inventory = [];
  gp.inventory.find(i => i.slot === 15).quantity = 40; // enough MP potions: no other reason for a trip
  f.Settings.profile.leveling.on = true; f.Settings.profile.leveling.reserve = 1000; f.Settings.profile.leveling.accessories = false;
  f.Leveling.town = () => ({ key: 'T', name: 'Test' });
  // [refObjId, shop, TID3, TID4, country, sex, level, price]
  f.Leveling.gear = { T: [[71, 'smith', 6, 2, 0, 2, 1, 900], [74, 'smith', 6, 2, 0, 2, 8, 3500], [75, 'smith', 6, 3, 0, 2, 8, 3500],
    [395, 'armor', 3, 3, 0, 1, 1, 520], [396, 'armor', 3, 3, 0, 1, 8, 2000], [397, 'armor', 3, 3, 0, 0, 8, 2000], [400, 'armor', 3, 4, 0, 1, 6, 1500],
    [1799, 'accessory', 5, 3, 0, 2, 1, 365]] };
  f.Leveling.shopsData = { T: { armor: { refObjId: 640, regionId: 1, x: 400, y: 0, z: 100 } } };
  f.Leveling.index = null;
  const sword = gp.inventory.find(i => i.slot === 6);
  Object.assign(sword, { refObjId: 71, typeFlags: 44 | (6 << 7) | (2 << 11), plus: 0, tooltip: { fields: { ...sword.tooltip.fields, rarity: 0, reqLevelType1: 1, requiredLevel: 1 } } });
  gp.inventory.push({ slot: 1, refObjId: 395, typeFlags: 44 | (3 << 7) | (3 << 11), plus: 0, magic: [], tooltip: { fields: { canRepair: 0, rarity: 0, reqLevelType1: 1, requiredLevel: 1 } } });
  gp.progression = { ...(gp.progression || {}), level: 8, gold: '10000' };
  return f;
}
test('leveling keeps the weapon type the character started with (live: a blade character bought swords)', () => {
  const f = gearFixture(), gp = f.World.gp, c = f.Settings.profile.leveling; f.World.charName = 'Tester';
  const sword = gp.inventory.find(i => i.slot === 6);
  // Started with a blade (TID4 3), now holds a sword (TID4 2): the next blade is bought, not the next sword.
  c.weapon = { name: f.World.charName, tid4: 3 };
  assert.ok(f.Leveling.plan().some(w => w.socket === 6 && w.row[0] === 75), 'the blade');
  assert.ok(!f.Leveling.plan().some(w => w.row[0] === 74), 'never the sword');
  // A new character: the weapon in its hands is remembered, and that type is bought.
  c.weapon = null;
  assert.equal(f.Leveling.homeWeapon(), 2);
  assert.equal(JSON.stringify(c.weapon), JSON.stringify({ name: 'Tester', tid4: 2 }));
  assert.ok(f.Leveling.plan().some(w => w.socket === 6 && w.row[0] === 74));
  sword.typeFlags = 44 | (6 << 7) | (3 << 11);
  assert.equal(f.Leveling.homeWeapon(), 2, 'a later weapon of another type does not change it');
  // A build decides instead.
  c.weapon = { name: f.World.charName, tid4: 2 };
  f.Leveling.builds = [{ key: 'b', label: 'Blade', race: 0, weapon: [3], masteries: [257] }]; c.build = 'b';
  assert.equal(JSON.stringify(f.Leveling.weaponTypes()), '[3]');
  c.on = false;
  assert.equal(f.Leveling.weaponTypes(), null, 'leveling off: no type is forced');
});
test('auto-equip never swaps a weapon for another weapon type', () => {
  const f = gearFixture(), gp = f.World.gp, c = f.Settings.profile.leveling; f.World.charName = 'Tester';
  f.Settings.profile.items.autoEquip = true;
  gp.progression.level = 30;
  const fields = hi => ({ canRepair: 1, canSell: 1, reqLevelType1: 1, requiredLevel: 1,
    varianceIntMin240: 10, varianceIntMax244: hi, varianceIntMin248: 10, varianceIntMax24c: hi, varianceFloatPerPlus250: 0,
    varianceIntMin254: 1, varianceIntMax258: 2, varianceIntMin25c: 1, varianceIntMax260: 2, varianceFloatPerPlus264: 0 });
  const rolls = String(31n << 20n);
  const weapon = (slot, ref, tid4, hi) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7) | (tid4 << 11), quantity: 1, plus: 0, magic: [], variance: rolls, durability: 10, tooltip: { fields: fields(hi) } });
  gp.inventory = gp.inventory.filter(i => i.slot !== 6);
  gp.inventory.push(weapon(6, 900, 3, 20), weapon(20, 901, 2, 90));
  c.weapon = { name: f.World.charName, tid4: 3 };
  assert.equal(f.Equip.pick(), null, 'a much better sword does not replace the blade');
  gp.inventory.push(weapon(21, 902, 3, 60));
  assert.equal(f.Equip.pick()?.item.refObjId, 902, 'a better blade does');
  c.on = false; gp.inventory = gp.inventory.filter(i => i.slot !== 21);
  assert.equal(f.Equip.pick(), null, 'without leveling, the worn weapon type rules');
});
test('the gear plan buys the next tier of the same kind, fills empty armour parts and stays inside the gold', () => {
  const f = gearFixture(), gp = f.World.gp;
  const plan = () => f.Leveling.plan().map(w => w.socket + ':' + w.row[0]).join(' ');
  assert.equal(plan(), '6:74 1:396 4:400', 'same weapon type, same material and sex, the empty legs are filled');
  f.Settings.profile.leveling.accessories = true; gp.progression.gold = '8000';
  assert.equal(plan(), '6:74 1:396 4:400', 'accessories are bought only while the gold lasts');
  gp.progression.gold = '100000';
  assert.equal(plan(), '6:74 1:396 4:400 11:1799 12:1799', 'both ring hands are filled');
  f.Settings.profile.leveling.accessories = false;
  gp.progression.gold = '5000';
  assert.equal(plan(), '6:74', 'what the gold above the reserve cannot pay for waits');
  gp.progression.gold = '100000';
  gp.inventory.find(i => i.slot === 6).plus = 5;
  assert.equal(plan().includes('6:'), false, 'an enhanced weapon is never replaced');
  gp.inventory.find(i => i.slot === 6).plus = 0;
  gp.inventory.find(i => i.slot === 6).tooltip.fields.rarity = 2;
  assert.equal(plan().includes('6:74'), true, 'a Seal weapon of a lower level is replaced too (live: a Seal blade stayed for good)');
  gp.inventory.find(i => i.slot === 6).tooltip.fields.requiredLevel = 20;
  assert.equal(plan().includes('6:'), false, 'a Seal weapon as good as the town tier stays');
  gp.inventory.find(i => i.slot === 6).tooltip.fields.requiredLevel = 1;
  gp.inventory.find(i => i.slot === 6).tooltip.fields.rarity = 0;
  gp.progression.level = 7;
  assert.equal(plan(), '4:400', 'level 7: only the empty legs, nothing above the worn tier yet');
  f.Settings.profile.leveling.gear = false;
  f.Leveling.checkAt = 0;
  assert.equal(f.Leveling.due(), '', 'gear buying off: no trip');
});
test('gear is bought for the own sex of the character, read from its model, never guessed (live: different sex)', () => {
  const f = gearFixture(), gp = f.World.gp;
  gp.progression.gold = '100000';
  const plan = () => f.Leveling.plan().map(w => w.socket + ':' + w.row[0]).join(' ');
  f.World.ents.get(1).refObjId = 1925; // CHAR_CH_WOMAN_KANGSI
  assert.equal(plan(), '6:74 1:397', 'a woman gets the female chest; the male-only legs are not bought');
  f.World.ents.get(1).refObjId = 1911; // CHAR_CH_MAN_MONK
  assert.equal(plan(), '6:74 1:396 4:400', 'a man the male pieces');
  f.World.ents.get(1).refObjId = undefined;
  gp.inventory = gp.inventory.filter(i => i.slot !== 1); // nothing worn says the sex
  gp.inventory.push({ slot: 1, refObjId: 9999, typeFlags: 44 | (3 << 7) | (3 << 11), plus: 0, tooltip: { fields: { rarity: 0, reqLevelType1: 1, requiredLevel: 1 } } });
  assert.equal(plan(), '6:74', 'sex unknown: only what either sex can wear');
});
test('empty slots alone never start a town trip; a real upgrade does (live: a trip at level 2 for level 1 gear)', () => {
  const f = gearFixture(), gp = f.World.gp;
  gp.progression = { ...gp.progression, level: 7, gold: '100000' };
  f.Settings.profile.leveling.accessories = true;
  assert.ok(f.Leveling.plan().length > 0, 'there are empty slots to fill');
  assert.ok(f.Leveling.plan().every(w => w.fill), 'and nothing above the worn tier');
  assert.equal(f.Leveling.due(), '', 'so no trip for them');
  gp.progression.level = 8; f.Leveling.checkAt = 0;
  assert.match(f.Leveling.due(), /better gear to buy/, 'the next weapon tier is worth a trip');
});
function moveFixture() {
  const f = gearFixture(), gp = f.World.gp;
  const town = (key, name, x, ref) => ({ key, name, arrival: { regionId: 1, x, y: 0, z: 100 }, services: Object.fromEntries(['storage', 'vendor', 'smith', 'gate'].map((role, i) =>
    [role, { refObjId: ref + i, regionId: 1, x: x + 30 + i * 40, y: 0, z: 100 }])) });
  f.Town.towns = [town('CH', 'Jangan', 100, 600), town('WC', 'Donwhang', 1500, 700)];
  f.Leveling.town = () => f.Town.detect(f.Town.cfg().vendor || f.Town.cfg().arrival);
  f.Town.detect = p => f.Town.towns.find(t => Math.abs(p.x - t.arrival.x) < 600) || null;
  // Jangan's gear ends at level 8, Donwhang's next tier opens at 12.
  f.Leveling.gear = { CH: f.Leveling.gear.T, WC: [[80, 'smith', 6, 2, 0, 2, 12, 9000], [81, 'smith', 6, 2, 0, 2, 4, 900]] };
  f.Leveling.index = null;
  gp.progression = { ...gp.progression, level: 11, gold: '100000' };
  return f;
}
// From the fixture's town trip state to the walk to the new town's statue: the move rides on a town trip.
function moveTrip(f) {
  f.Leveling.moveAt = 0;
  assert.match(f.Town.reason(), /moving to Donwhang/, 'the open tier is a town trip reason');
  f.Town.begin();
  assert.equal(f.Town.trip.move, 'WC', 'the trip carries the move');
  const t = f.Town.trip;
  f.Town.trip = null; f.Leveling.startMove(t.move);
}
function statueReady(f) {
  const gp = f.World.gp, done = f.WalkBack.active.onDone; f.WalkBack.active = null; done();
  f.World.ents.set(990, { gid: 990, refObjId: 703, kind: 'teleport', name: 'gate', regionId: 1, x: 1650, y: 0, z: 100 });
  gp.target = 990; gp.targetCapabilities = 0x40;
}
test('leveling moves to the next town once its gear tier opens: town trip, statue menu, return point, first trip there', () => {
  const f = moveFixture(), gp = f.World.gp, c = f.Town.cfg();
  assert.equal(f.Leveling.nextTown(11), null, 'level 11: Donwhang has nothing open above Jangan yet');
  assert.equal(f.Leveling.nextTown(12)?.key, 'WC', 'level 12: its next tier is open');
  gp.progression.level = 12;
  f.Settings.profile.leveling.move = false; f.Leveling.moveAt = 0;
  assert.doesNotMatch(f.Town.reason() || '', /moving/, 'the switch off: no move');
  f.Settings.profile.leveling.move = true;
  moveTrip(f);
  assert.equal(f.Leveling.move?.phase, 'walk');
  assert.equal(f.Hunt.running, false, 'hunting stops for the walk');
  assert.ok(f.WalkBack.active?.onDone, 'it walks to the Donwhang world statue');
  assert.equal(f.WalkBack.active.destination.x > 1500, true);
  statueReady(f);
  assert.equal(f.Leveling.move.phase, 'select');
  f.Leveling.moveTick();
  assert.equal(f.Leveling.move.phase, 'menu');
  f.advance(1500); f.Leveling.moveTick();
  assert.equal(f.commands.filter(x => x.kind === 'recall-appoint').length, 0, 'no appoint before the statue menu is open (the game drops it)');
  assert.ok(f.commands.some(x => x.kind === 'npc-talk'), 'the statue menu is opened');
  gp.npcConversation = { gid: 990, phase: 'menu' };
  f.Leveling.moveTick();
  assert.deepEqual(f.commands.filter(x => x.kind === 'recall-appoint').map(x => x.gid), [990], 'the return point is set at the statue');
  assert.equal(c.arrival.x, 100, 'nothing switches before the game confirms');
  f.bus.emit('notice', { key: 'UIIT_MSG_STATE_REBIRTH_POINT_APPOINT', sequence: 1 });
  f.Leveling.moveTick();
  assert.equal(f.Leveling.move, null);
  assert.equal(c.arrival.x, 1500, 'the town trips now go to Donwhang');
  assert.equal(c.smith.refObjId, 702);
  assert.equal(f.Leveling.nextTown(12), null, 'and it stays there');
  assert.ok(f.Town.trip, 'a first town trip starts right there');
  assert.match(f.Town.lastTrip.why, /first visit to Donwhang/);
  assert.ok(f.Town.trip.gear.some(w => w.row[0] === 80), 'and buys the Donwhang gear');
});
test('a trip without the open tier walks back as before; a refused or unanswered statue gives the town up for the session', () => {
  const f = moveFixture(), gp = f.World.gp;
  f.Town.begin();
  assert.equal(f.Town.trip.move, '', 'level 11: no move on this trip');
  f.Town.trip = null;
  gp.progression.level = 12;
  moveTrip(f); statueReady(f);
  gp.npcConversation = { gid: 990, phase: 'menu' };
  for (let i = 0; i < 3; i++) { f.Leveling.moveTick(); f.Leveling.moveTick(); f.advance(16000); f.Leveling.moveTick(); }
  assert.equal(f.Leveling.move, null);
  assert.match(f.Leveling.message, /did not set the return point/);
  assert.equal(f.Leveling.nextTown(12), null, 'Donwhang is left alone for the session');
  assert.equal(f.Town.cfg().arrival.x, 100, 'the town is unchanged');
  const h = moveFixture();
  h.World.gp.progression.level = 12; moveTrip(h); statueReady(h); h.World.gp.targetCapabilities = 0;
  h.Leveling.moveTick();
  assert.match(h.Leveling.message, /offers no return point/);
  const g = moveFixture();
  g.World.gp.progression.level = 12; moveTrip(g);
  g.World.gp.dead = true; g.World.isDead = () => true;
  g.WalkBack.active.onFail('Walk back interrupted.');
  assert.equal(g.Leveling.move, null);
  assert.equal(g.Leveling.nextTown(12)?.key, 'WC', 'a death only puts the move off');
});
test('the end of a moving trip goes to the new town statue instead of back to the spot', () => {
  const f = moveFixture(), gp = f.World.gp;
  gp.progression.level = 12; f.Leveling.moveAt = 0;
  f.Town.begin();
  assert.equal(f.Town.trip.move, 'WC');
  // The services are done (the fixture's potions are under the refill target, its gear worn down).
  f.Town.supplyShort = () => false; f.Town.damaged = () => [];
  f.Town.leave();
  assert.equal(f.Town.trip, null);
  assert.equal(f.Leveling.move?.phase, 'walk', 'the move takes over from the walk back');
  assert.match(f.WalkBack.active?.label || '', /Donwhang world statue/);
});
test('started in the old town (live: recalled to Jangan, then started), the town trip carries the move', () => {
  const f = moveFixture(), gp = f.World.gp;
  gp.progression.level = 12; f.Hunt.running = true;
  f.World.pose = () => ({ regionId: 1, x: 120, y: 0, z: 100 });
  const detect = f.Town.detect; f.Town.detect = (p = f.World.pose()) => detect(p);
  assert.equal(f.Controller.townReturn(), true, 'in the town of the saved services: the town cycle takes over');
  assert.equal(f.Town.trip?.move, 'WC', 'and goes on to Donwhang after the services');
  f.Town.supplyShort = () => false; f.Town.damaged = () => [];
  f.Town.leave();
  assert.equal(f.Leveling.move?.phase, 'walk');
  assert.match(f.WalkBack.active?.label || '', /Donwhang world statue/);
});
test('services saved in Donwhang with the character in Jangan (live: walked to the Donwhang warehouse): the Jangan services are used, and the move comes', () => {
  const f = moveFixture(), gp = f.World.gp, c = f.Town.cfg();
  f.Town.fill(f.Town.towns[1], true);
  assert.equal(c.arrival.x, 1500, 'saved in Donwhang');
  gp.progression.level = 12; f.Hunt.running = true;
  f.World.pose = () => ({ regionId: 1, x: 120, y: 0, z: 100 });
  const detect = f.Town.detect; f.Town.detect = (p = f.World.pose()) => detect(p);
  f.Town.begin();
  assert.equal(c.arrival.x, 100, 'standing in Jangan: Jangan is the town now');
  assert.ok(f.Town.point('storage').x < 600, 'the warehouse is the Jangan one');
  assert.equal(f.Town.trip.move, 'WC', 'and the trip goes on to Donwhang, making it the return point');
  assert.equal(f.Town.trip.config, JSON.stringify(c));
  f.Settings.profile.leveling.on = false; f.Town.trip = null;
  f.Town.fill(f.Town.towns[1], true); f.Town.begin();
  assert.equal(c.arrival.x, 1500, 'without leveling the saved town is never changed');
});
test('a return scroll that lands in another town: leveling takes that town and the trip goes on', () => {
  const f = moveFixture(), gp = f.World.gp, c = f.Town.cfg();
  gp.progression.level = 11;
  f.Town.fill(f.Town.towns[1], true);
  let pose = { regionId: 1, x: 900, y: 0, z: 100 };
  f.World.pose = () => pose;
  const detect = f.Town.detect; f.Town.detect = (p = f.World.pose()) => detect(p);
  f.Hunt.running = true; f.Town.begin();
  const t = f.Town.trip;
  t.phase = 'recall-wait'; t.transition = true;
  pose = { regionId: 1, x: 100, y: 0, z: 100 }; gp.returnScroll = null; gp.inventoryPending = false;
  f.Town.tick(); f.advance(3500); f.Town.tick();
  assert.equal(c.arrival.x, 100, 'the scroll landed in Jangan: Jangan it is');
  assert.equal(f.Town.trip?.phase === 'recall-wait', false, 'and the trip is past the arrival');
});
test('spots around the town of the return point come first (live: Donwhang spots picked with the return point in Jangan)', () => {
  const f = moveFixture();
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  // Jangan's best spot is level 9; Donwhang has a level 11 one, nearer Donwhang.
  f.Leveling.spots = [[1, 300, 0, 100, 9, 9, 9, 6], [1, 1400, 0, 100, 11, 11, 11, 9]];
  f.Leveling.reset(); f.Leveling.owners = null;
  assert.equal(f.Leveling.spot(11).level, 9, 'the Jangan spot, not the higher one nearer Donwhang');
  f.Leveling.reset();
  assert.equal(f.Leveling.spot(16).level, 11, 'far under the level, another town at the level is better');
  f.Leveling.spots = [[1, 1400, 0, 100, 11, 11, 11, 9]]; f.Leveling.reset();
  assert.equal(f.Leveling.spot(11).level, 11, 'no Jangan spot at all: the other town is used');
});
function foreignSpotFixture() {
  const f = moveFixture(), gp = f.World.gp;
  f.Settings.profile.leveling.spots = true;
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  // Jangan has no spot near level 11; Donwhang has one (live: Donwhang spots hunted with the return point in Jangan).
  f.Leveling.spots = [[1, 1400, 0, 100, 11, 11, 11, 9]];
  f.Leveling.reset(); f.Leveling.owners = null;
  f.Hunt.cfg().center = { regionId: 1, x: 300, y: 0, z: 100 };
  f.Hunt.running = true; f.LevelSpot.nextAt = 0;
  return { f, gp };
}
test('a hunting spot in another town moves there first: the return point is set at its statue before hunting (live: Donwhang spot, Jangan return point)', () => {
  const { f, gp } = foreignSpotFixture(), c = f.Town.cfg();
  const old = JSON.stringify(f.Hunt.cfg().center);
  assert.equal(f.LevelSpot.tick(), true);
  assert.equal(f.Leveling.move?.key, 'WC', 'the move to Donwhang starts');
  assert.equal(JSON.stringify(f.Hunt.cfg().center), old, 'the hunting spot is not switched before the return point is set');
  assert.equal(f.Hunt.running, false);
  assert.match(f.WalkBack.active?.label || '', /Donwhang world statue/);
  statueReady(f);
  f.Leveling.moveTick(); f.advance(1500); f.Leveling.moveTick();
  gp.npcConversation = { gid: 990, phase: 'menu' };
  f.Leveling.moveTick();
  assert.deepEqual(f.commands.filter(x => x.kind === 'recall-appoint').map(x => x.gid), [990]);
  assert.equal(c.arrival.x, 100, 'not confirmed yet');
  f.bus.emit('notice', { key: 'UIIT_MSG_STATE_REBIRTH_POINT_APPOINT', sequence: 1 });
  f.Leveling.moveTick();
  assert.equal(c.arrival.x, 1500, 'confirmed: Donwhang is the return point');
  assert.equal(f.Hunt.cfg().center.x, 1400, 'and only now the hunting spot is the Donwhang one');
});
test('without the move (switch off or failed) another town\'s spot is never walked to', () => {
  const { f } = foreignSpotFixture();
  f.Settings.profile.leveling.move = false;
  assert.equal(f.Leveling.spot(11), null, 'move off: no spot in the other town');
  assert.equal(f.LevelSpot.tick(), false);
  assert.equal(f.Leveling.move, null);
  assert.equal(f.Hunt.cfg().center.x, 300);
  f.Settings.profile.leveling.move = true;
  f.World.gp.progression.level = 12; moveTrip(f); statueReady(f); f.World.gp.targetCapabilities = 0; f.Leveling.moveTick();
  assert.ok(f.Leveling.moveFailed.has('WC'));
  assert.equal(f.Leveling.spot(11), null, 'a failed move: not hunting there with the old return point');
});
test('a failed move to the next town is tried again after a while, and the failure says the return point is unchanged', () => {
  const f = moveFixture();
  f.World.gp.progression.level = 12; moveTrip(f); statueReady(f);
  f.World.gp.targetCapabilities = 0; f.Leveling.moveTick();
  assert.match(f.Leveling.message, /return point is unchanged/);
  assert.equal(f.Leveling.nextTown(12), null, 'not at once');
  f.advance(11 * 60000);
  assert.equal(f.Leveling.nextTown(12)?.key, 'WC', 'a later trip tries again');
});
test('a trip for gear alone waits for the last piece of the tier (live: a trip at every level from 8 to 13)', () => {
  const f = gearFixture(), gp = f.World.gp;
  // The tier opens at 8 (weapon) and ends at 11 (a helmet); the next tier starts at 16.
  f.Leveling.gear.T.push([410, 'armor', 3, 1, 0, 1, 9, 900], [411, 'armor', 3, 1, 0, 1, 11, 900], [76, 'smith', 6, 2, 0, 2, 16, 9000]);
  f.Leveling.index = null;
  gp.progression = { ...gp.progression, gold: '100000' };
  for (const level of [8, 9, 10]) {
    gp.progression.level = level; f.Leveling.checkAt = 0;
    assert.equal(f.Leveling.due(), '', 'level ' + level + ': more of the tier opens soon, no trip');
  }
  gp.progression.level = 11; f.Leveling.checkAt = 0;
  assert.match(f.Leveling.due(), /better gear to buy \(level 11\)/, 'level 11: the whole tier is open, one trip');
  assert.equal(f.Leveling.unlocking(15), false, 'the next tier is three levels or more away: not this tier');
  assert.equal(f.Leveling.unlocking(16), false);
});
test('a gear plan starts one town trip and visits the armour merchant before the way back', () => {
  const f = gearFixture(), gp = f.World.gp;
  gp.progression.gold = '100000';
  assert.match(f.Town.reason(), /better gear to buy/);
  f.Town.begin();
  assert.deepEqual([...f.Town.trip.gear.map(w => w.row[0])], [74, 396, 400]);
  f.Town.arrived();
  assert.deepEqual([...f.Town.trip.order], ['smith', 'vendor', 'armor'], 'leveling sells the bag first (the weapon merchant), the armour merchant is the last stop: leveling walks back, so there is no statue; nothing to store, so no warehouse');
  assert.equal(f.Town.point('armor').refObjId, 640, 'its place comes from the game data, not from the saved town');
  assert.equal(f.Town.cfg().armor, undefined, 'and nothing is saved in the town settings');
  f.Town.trip = null; f.Leveling.checkAt = 0;
  assert.doesNotMatch(f.Town.reason() || '', /better gear/, 'the same plan never starts a second trip');
});
function smithShop(f, price) {
  const gp = f.World.gp;
  gp.progression.gold = '100000';
  f.Town.begin(); f.Town.arrived();
  f.Town.trip.gear = f.Town.trip.gear.filter(w => w.role === 'smith');
  gp.target = 62;
  gp.shop = { npc: 62, name: 'smith', offers: [{ tab: 0, slot: 4, refObjId: 74, name: 'Sword', price, currency: 1, maxStack: 1 }] };
  f.Restock.activeShop = () => gp.shop;
}
test('in the shop the bot buys, wears and sells back the old piece, one confirmed step at a time', () => {
  const f = gearFixture(), gp = f.World.gp;
  smithShop(f, '3500');
  f.Town.enter('sell'); f.Town.afterSell();
  assert.equal(f.Town.trip.phase, 'gear');
  f.Leveling.shop(f.Town.trip);
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'shop-buy', tab: 0, slot: 4, quantity: 1 });
  f.Leveling.shop(f.Town.trip);
  assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1, 'nothing is sent again before the result');
  gp.inventory.push({ slot: 20, refObjId: 74, typeFlags: 44 | (6 << 7) | (2 << 11), plus: 0, quantity: 1 });
  f.advance(600); f.Leveling.shop(f.Town.trip);
  f.Leveling.shop(f.Town.trip);
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'inventory-move', source: 20, destination: 6, quantity: 0 });
  const bought = gp.inventory.find(i => i.slot === 20), old = gp.inventory.find(i => i.slot === 6);
  bought.slot = 6; old.slot = 20;
  old.codename = 'ITEM_CH_SWORD_01_A'; old.tooltip.fields.canSell = 1;
  f.advance(600); f.Leveling.shop(f.Town.trip);
  f.Leveling.shop(f.Town.trip);
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'shop-sell', slot: 20, quantity: 1 }, 'the old sword goes back to the merchant');
  gp.inventory = gp.inventory.filter(i => i.slot !== 20);
  f.advance(600); f.Leveling.shop(f.Town.trip);
  f.Leveling.shop(f.Town.trip);
  assert.equal(f.Town.trip.phase, 'repair', 'then the smith repairs as before');
});
test('a piece the game will not let the character wear is sold back and never bought again', () => {
  const f = gearFixture(), gp = f.World.gp;
  smithShop(f, '3500');
  f.Town.enter('gear'); f.Town.trip.gearRole = 'smith';
  f.Leveling.shop(f.Town.trip);
  gp.inventory.push({ slot: 20, refObjId: 74, codename: 'ITEM_CH_SWORD_02_A', typeFlags: 44 | (6 << 7) | (2 << 11), plus: 0, quantity: 1, tooltip: { fields: { canSell: 1, rarity: 0 } } });
  f.advance(600); f.Leveling.shop(f.Town.trip);
  f.Leveling.shop(f.Town.trip);
  assert.equal(f.commands.at(-1).kind, 'inventory-move');
  gp.error = 'Requirement not met'; f.advance(600); f.Leveling.shop(f.Town.trip);
  gp.error = ''; f.Leveling.shop(f.Town.trip);
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'shop-sell', slot: 20, quantity: 1 }, 'the unwearable piece goes back');
  assert.equal(f.Leveling.plan().some(w => w.row[0] === 74), false, 'and is left out of every later plan');
});
test('a refused or unaffordable purchase is skipped and the trip carries on', () => {
  const f = gearFixture();
  smithShop(f, '99500');
  f.Town.enter('gear'); f.Town.trip.gearRole = 'smith';
  f.Leveling.shop(f.Town.trip);
  assert.equal(f.commands.some(c => c.kind === 'shop-buy'), false, 'the live price above the gold and reserve is not paid');
  assert.match(f.Leveling.message, /not enough gold/);
  f.Leveling.shop(f.Town.trip);
  assert.equal(f.Town.trip.phase, 'repair');
  const g = gearFixture();
  smithShop(g, '3500');
  g.Town.enter('gear'); g.Town.trip.gearRole = 'smith';
  g.Leveling.shop(g.Town.trip);
  g.World.gp.error = 'Not enough room'; g.advance(600); g.Leveling.shop(g.Town.trip);
  assert.match(g.Leveling.message, /refused/);
  g.World.gp.error = ''; g.Leveling.shop(g.Town.trip);
  assert.equal(g.Town.trip?.phase, 'repair', 'the trip goes on without it');
  assert.equal(g.commands.filter(c => c.kind === 'shop-buy').length, 1, 'never sent twice');
});
test('icon paths accept names with or without the .ddj extension (setup checklist icons were blank)', () => {
  const f = fixture(), base = '/assets/images/Media_extracted/icon/';
  assert.equal(f.Icons.iconPath('action\\icon_cha_helper.ddj'), base + 'action/icon_cha_helper.png');
  assert.equal(f.Icons.iconPath('action\\icon_cha_helper'), base + 'action/icon_cha_helper.png', 'no extension');
  assert.equal(f.Icons.iconPath('item\\etc\\mall_return_scroll'), base + 'item/etc/mall_return_scroll.png');
  assert.equal(f.Icons.iconPath('action/a.png'), base + 'action/a.png', 'png is left alone');
  assert.equal(f.Icons.iconPath('../x'), '', 'traversal is still refused');
});
test('an order never races an in-flight inventory transaction (live regression)', () => {
  // Live: the scroll buff's item-use and the mall order went out in the same second; the worker silently
  // refuses mall commands inside an inventory transaction and the unconfirmed order looked like a poison.
  const f = mallFixture();
  f.Hunt.start();
  f.World.gp.inventoryPending = true;
  f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'nothing is ordered inside a transaction');
  f.World.gp.inventoryPending = false;
  f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 0, 'the calm window is waited out before ordering');
  f.advance(1600); f.MallBuyer.tick();
  assert.equal(mallBuys(f).length, 1, 'after the calm window the order goes out');
});
test('a blocked buyer recovers by itself when the catalogue answers again', () => {
  const f = mallFixture();
  f.Hunt.start();
  f.MallBuyer.tick(); f.advance(10000); f.MallBuyer.tick();
  assert.equal(f.MallBuyer.poison, true);
  f.advance(10000); f.MallBuyer.tick(); // the probe goes out
  assert.equal(f.MallBuyer.poison, true, 'a silent catalogue keeps the block');
  f.World.applyGameplay({ ...f.World.gp, itemMall: { ...f.World.gp.itemMall, revision: f.World.gp.itemMall.revision + 1 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.poison, false, 'a moved revision proves the mall is responsive');
  assert.match(f.MallBuyer.message, /responsive|ordered/, 'and the very next order goes out');
  assert.equal(mallBuys(f).length, 2, 'buying resumes in the same tick');
});
test('battle scrolls are re-used only when their buff runs out', () => {
  const f = fixture();
  f.Settings.profile.scroll.damageInc = true;
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 3767, typeFlags: 3820, quantity: 43, name: '20% damage increase scroll' }] });
  f.Hunt.start();
  f.ScrollBuff.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.filter(c => c.kind === 'item-use'))), [{ kind: 'item-use', slot: 16 }], 'the scroll is used when no buff is active');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 3109 }] });
  f.ScrollBuff.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1, 'the active buff stops re-use');
  assert.match(f.ScrollBuff.message, /active/);
  f.ScrollBuff.reset();
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [], inventory: [] });
  f.ScrollBuff.tick();
  assert.match(f.ScrollBuff.message, /No .*scroll in your bag/);
  f.Settings.profile.scroll.damageInc = false;
  f.ScrollBuff.tick();
  assert.match(f.ScrollBuff.message, /off/);
});
test('new live buff scrolls: the 2-minute scrolls come first and one stuck kind does not stop the others', () => {
  const f = fixture();
  Object.assign(f.Settings.profile.scroll, { damageAbs: true, hpUp: true });
  f.World.applyGameplay({ ...f.World.gp, inventory: [
    { slot: 13, refObjId: 3768, typeFlags: 3820, quantity: 5, name: '20% damage resistance scroll' },
    { slot: 14, refObjId: 23276, typeFlags: 3820, quantity: 1, name: 'Damage Absorption Scroll' },
    { slot: 15, refObjId: 23277, typeFlags: 3820, quantity: 1, name: 'HP 1000 Increase Scroll' }] });
  f.Hunt.start();
  const uses = () => f.commands.filter(c => c.kind === 'item-use').map(c => c.slot);
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14], 'the Damage Absorption Scroll is used before the Item mall one');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 30538 }] });
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14, 15], 'then the HP 1000 scroll');
  for (let i = 0; i < 6; i++) { f.advance(100000); f.ScrollBuff.tick(); }
  assert.match(f.ScrollBuff.message, /HP increase scroll was not confirmed after 3 attempts/);
  const before = uses().length;
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [] });
  f.ScrollBuff.tick();
  assert.deepEqual(uses().slice(before), [14], 'absorption keeps going while HP is set aside');
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 3110 }] });
  f.ScrollBuff.tick();
  assert.equal(f.ScrollBuff.active('damageAbs'), true, 'the Item mall buff counts for the same kind');
});
test('Item mall HP+/MP+ potions keep the HP and MP increase buffs, biggest first', () => {
  const f = fixture();
  Object.assign(f.Settings.profile.scroll, { hpUp: true, mpUp: true });
  f.World.applyGameplay({ ...f.World.gp, inventory: [
    { slot: 13, refObjId: 3771, typeFlags: 3820, quantity: 5, name: 'HP+800 potion' },
    { slot: 14, refObjId: 3773, typeFlags: 3820, quantity: 5, name: 'HP+1900 potion' },
    { slot: 15, refObjId: 3779, typeFlags: 3820, quantity: 5, name: 'MP+1900 potion' }] });
  f.Hunt.start();
  const uses = () => f.commands.filter(c => c.kind === 'item-use').map(c => c.slot);
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14], 'the HP+1900 potion is used before the HP+800 one');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 3114 }] });
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14, 15], 'its buff confirms the HP kind, then the MP+1900 potion goes');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 3114 }, { gid: 1, skill: 3120 }] });
  f.ScrollBuff.tick();
  assert.equal(uses().length, 2, 'both buffs active: nothing more is used');
  assert.match(f.ScrollBuff.message, /active/);
  assert.equal(f.Potion.count('hp') + f.Potion.count('mp'), 0, 'they are buff items, never recovery potions');
});
test('the later mall HP+2000 and MP+2000 potions are used, their buffs found by name or learned from the first use', () => {
  const f = fixture();
  Object.assign(f.Settings.profile.scroll, { hpUp: true, mpUp: true });
  // The HP buff is in the catalogue under its name symbol; the MP one is not.
  f.World.rebuildCatalog([...f.World.catalog.values(), { id: 40001, group: 9001, level: 1, name: 'HP+2000', nameSymbol: 'SN_ITEM_MALL_HP_INC_2000_POTION' }]);
  f.World.applyGameplay({ ...f.World.gp, inventory: [
    { slot: 13, refObjId: 3771, typeFlags: 3820, quantity: 5, name: 'HP+800 potion' },
    { slot: 14, refObjId: 51782, typeFlags: 3820, quantity: 5, name: 'HP+2000 potion' },
    { slot: 15, refObjId: 51784, typeFlags: 3820, quantity: 5, name: 'MP+2000 potion' }] });
  f.Hunt.start();
  const uses = () => f.commands.filter(c => c.kind === 'item-use').map(c => c.slot);
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14], 'the HP+2000 potion goes before the HP+800 one');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 40001 }] });
  f.ScrollBuff.tick();
  assert.equal(f.ScrollBuff.active('hpUp'), true, 'the catalogue name confirms the HP buff');
  assert.deepEqual(uses(), [14, 15], 'then the MP+2000 potion');
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 40001 }, { gid: 1, skill: 40003 }] });
  f.ScrollBuff.tick();
  assert.equal(f.ScrollBuff.active('mpUp'), true, 'the one new buff after the use is learned as the MP+2000 buff');
  assert.equal(f.ScrollBuff.pending, null);
  f.advance(60000); f.ScrollBuff.tick();
  assert.equal(uses().length, 2, 'both active: nothing is used again');
  f.World.applyGameplay({ ...f.World.gp, attachedEffects: [{ gid: 1, skill: 40001 }] });
  f.ScrollBuff.tick();
  assert.deepEqual(uses(), [14, 15, 15], 'when the MP buff runs out the potion is used again');
});
test('reverse return scrolls have one switch: the Item mall one; an old merchant switch carries over', () => {
  const f = fixture();
  f.Settings.profile.potion.restock.reverse.on = true;
  assert.equal(f.Restock.supplies().some(s => s.kind === 'reverse'), false, 'no merchant sells them for gold: never a restock supply or a trip reason');
  const migrated = f.botProfile({ potion: { restock: { reverse: { on: true, low: 10, target: 50 } } } });
  assert.equal(migrated.mall.reverse.on, true, 'the old merchant switch turns the mall switch on');
  assert.equal(migrated.potion.restock.reverse.on, false);
  assert.equal(f.botProfile({}).mall.reverse.on, false, 'off by default');
});
test('reverse scrolls buy from the mall with the general mall switch off, at the low mark inclusive', () => {
  const f = mallFixture();
  f.Settings.profile.mall.on = false;
  f.Settings.profile.mall.reverse = { on: true, low: 1, target: 3 };
  f.World.gp.inventory = [{ slot: 16, refObjId: 3795, typeFlags: 0x19ec, quantity: 1, name: 'Reverse' }];
  f.Hunt.start(); f.MallBuyer.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(mallBuys(f).map(c => c.request.packageId))), [19974], 'one in the bag is "low stock ≤ 1"');
  const g = mallFixture(); g.Settings.profile.mall.on = false; g.Settings.profile.mall.reverse.on = false;
  g.Hunt.start(); g.MallBuyer.tick();
  assert.equal(mallBuys(g).length, 0, 'HP bags still need the general switch');
});
test('the mall prefers a single-item package over a bundle or a pricier listing of the same item', () => {
  const f = mallFixture();
  f.World.gp.itemMall.offers = [
    { group: 852, shop: 1, tab: 0, slot: 0, packageId: 500, name: 'Travel bundle', silk: 10, giftSilk: 0, purchaseLimit: 5, itemIds: [3795, 61] },
    { group: 852, shop: 2, tab: 9, slot: 1, packageId: 501, name: 'Reverse (hot)', silk: 20, giftSilk: 0, purchaseLimit: 5, itemIds: [3795] },
    { group: 852, shop: 2, tab: 1, slot: 5, packageId: 19974, name: 'Reverse Return Scroll', silk: 14, giftSilk: 0, purchaseLimit: 5, itemIds: [3795] },
  ];
  assert.equal(f.MallBuyer.offerFor(3795).packageId, 19974);
});
test('a town trip without a reverse scroll buys one from the mall, then reverses; a blocked mall walks back', () => {
  const setup = () => {
    const f = townFixture(), gp = f.World.gp;
    gp.inventory = gp.inventory.filter(i => i.slot !== 14);
    gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory.find(i => i.slot === 6).durability = 10;
    f.Settings.profile.mall = { on: false, budgetSilk: 100, hp: { on: false, low: 1, target: 2 }, mp: { on: false, low: 1, target: 2 }, damageInc: { on: false, low: 1, target: 2 }, damageAbs: { on: false, low: 1, target: 2 }, reverse: { on: true, low: 1, target: 5 } };
    gp.itemMall = { tabs: [], silk: 50, giftSilk: 0, points: 0, pending: false, revision: 1,
      offers: [{ group: 852, shop: 2, tab: 1, slot: 5, packageId: 19974, name: 'Reverse Return Scroll', silk: 14, giftSilk: 0, purchaseLimit: 5, itemIds: [3795] }] };
    f.Town.begin();
    return f;
  };
  let f = setup(), gp = f.World.gp;
  assert.equal(f.Town.closeNext('close-smith'), 'mall-reverse', 'the mall is tried before walking');
  // A town trip ticking the mall buyer must not hold the purchase in its calm window.
  f.MallBuyer.tick();
  f.Town.enter('mall-reverse'); f.advance(2000); f.Town.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(mallBuys(f).map(c => c.request.packageId))), [19974], f.Town.message);
  assert.equal(f.Town.trip.phase, 'mall-reverse', 'waits for the delivery');
  f.advance(1000);
  f.World.applyGameplay({ ...gp, inventory: [...gp.inventory, { slot: 20, refObjId: 3795, typeFlags: 0x19ec, quantity: 1, name: 'Reverse' }], itemMall: { ...gp.itemMall, revision: 2, silk: 36 } });
  f.Town.tick();
  assert.equal(f.Town.trip.phase, 'reverse', 'with the scroll bought the trip goes to reverse');
  assert.equal(f.MallBuyer.spentSilk, 14);

  f = setup(); f.Settings.profile.mall.budgetSilk = 0;
  assert.equal(f.Town.closeNext('close-smith'), 'leave', 'no budget: straight to the walk back');
  f = setup(); f.World.gp.itemMall.silk = 5;
  f.Town.enter('mall-reverse'); f.advance(2000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'leave', 'an empty wallet walks back'); assert.match(f.notices.join(' | '), /silk.*Walking back/);
  f = setup();
  f.Town.enter('mall-reverse'); f.advance(2000); f.Town.tick();
  assert.equal(mallBuys(f).length, 1);
  f.advance(500);
  f.World.applyGameplay({ ...f.World.gp, itemMall: { ...f.World.gp.itemMall, revision: 2, error: 'Mall purchase rejected: 128' } });
  f.Town.tick(); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'leave', 'a refusal walks back'); assert.match(f.notices.join(' | '), /refused.*Walking back/);
  f = setup(); f.Town.cfg().returnBy = 'walk';
  assert.equal(f.Town.closeNext('close-smith'), 'leave', 'Walk never buys');
});
test('the mall buyer also refills MP bags and reverse scrolls from the live catalogue', () => {
  const f = mallFixture();
  f.Settings.profile.mall.hp.on = false;
  f.Settings.profile.mall.mp = { on: true, low: 8000, target: 9000 };
  f.Settings.profile.mall.reverse = { on: true, low: 90, target: 95 };
  f.Hunt.start();
  f.MallBuyer.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(mallBuys(f).map(c => c.request.packageId))), [19982], 'MP goes first among the armed buyers');
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5913, typeFlags: 4332, quantity: 1000, name: 'MP' }], itemMall: { ...f.World.gp.itemMall, revision: 2 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 82);
  f.Settings.profile.mall.mp.on = false;
  f.advance(2000); f.MallBuyer.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(mallBuys(f).map(c => c.request.packageId))), [19982, 19974], 'the reverse scroll pack follows');
  f.advance(2000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [{ slot: 16, refObjId: 5913, typeFlags: 4332, quantity: 1000, name: 'MP' }, { slot: 17, refObjId: 3795, typeFlags: 6636, quantity: 5, name: 'Reverse' }], itemMall: { ...f.World.gp.itemMall, revision: 3 } });
  f.MallBuyer.tick();
  assert.equal(f.MallBuyer.spentSilk, 96, '82 + 14, both measured deliveries');
  assert.match(f.MallBuyer.message, /delivered/);
});
test('a rested pet is unblocked the moment its HP moves again', () => {
  const f = petPotionFixture();
  const consume = quantity => f.World.applyGameplay({ ...f.World.gp,
    inventory: f.World.gp.inventory.map(i => i.slot === 21 ? { ...i, quantity } : i),
    cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, status: 5, dead: false }] });
  for (let n = 0; n < 3; n++) {
    f.Controller.tick(); consume(4 - n); f.advance(2000);
    f.Controller.tick(); f.advance(2000);
  }
  f.Controller.tick();
  assert.equal(petUses(f).length, 3, 'the flat guard rests the pet');
  assert.ok((f.PetPotion.blocked.get(50) ?? 0) > 0, 'rested');
  // The reading comes back to life (the pet takes damage): the rest lifts at once instead of letting it die.
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 240, status: 5, dead: false }] });
  f.Controller.tick();
  assert.equal(f.PetPotion.blocked.has(50), false, 'a moving HP lifts the rest immediately');
  assert.equal(petUses(f).length, 4, 'and the kits flow again');
});
test('a pet whose HP never rises on confirmed kits is rested, not drained', () => {
  const f = petPotionFixture();
  const events = []; f.Activity.emit = e => events.push(e);
  const consume = quantity => f.World.applyGameplay({ ...f.World.gp,
    inventory: f.World.gp.inventory.map(i => i.slot === 21 ? { ...i, quantity } : i),
    cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, status: 5, dead: false }] });
  for (let n = 0; n < 3; n++) {
    f.Controller.tick(); assert.equal(petUses(f).length, n + 1, 'kit ' + (n + 1) + ' goes out');
    consume(4 - n); f.advance(2000);
    f.Controller.tick(); f.advance(2000);
  }
  f.Controller.tick(); assert.equal(petUses(f).length, 3, 'no fourth kit after three confirmed kits with no HP movement');
  assert.match(f.PetPotion.message, /5 min/);
  assert.ok(events.some(e => e.code === 'pet-kit-flat' && e.details.gid === 50), 'the rest is reported as an activity event');
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 3, 'the five-minute rest holds');
  f.advance(300000); f.Controller.tick(); assert.equal(petUses(f).length, 4, 'after the rest a wrong reading only burns one kit per round');
});
test('a heal that lands a snapshot after the consumption is never counted flat', () => {
  const f = petPotionFixture();
  f.Controller.tick(); assert.equal(petUses(f).length, 1);
  f.advance(1000);
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 21 ? { ...i, quantity: 4 } : i), cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, status: 5, dead: false }] });
  f.Controller.tick();
  assert.equal(f.PetPotion.stale.size, 0, 'the grace window holds the judgement while the HP update is still on its way');
  f.advance(1000);
  f.World.applyGameplay({ ...f.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 1000, status: 5, dead: false }] });
  f.Controller.tick();
  assert.equal(f.PetPotion.stale.size, 0, 'the late heal clears the flat check');
  assert.equal(petUses(f).length, 1, 'and no extra kit was burned');
});
test('kits that raise the pet HP keep flowing without the flat-HP rest', () => {
  const f = petPotionFixture();
  const healTo = (hp, quantity) => f.World.applyGameplay({ ...f.World.gp,
    inventory: f.World.gp.inventory.map(i => i.slot === 21 ? { ...i, quantity } : i),
    cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f).length, 1);
  healTo(500, 4); f.advance(2000);
  f.Controller.tick(); assert.equal(petUses(f).length, 2, 'a partial heal clears the flat counter and the next kit goes out');
  healTo(1000, 3); f.advance(2000);
  f.Controller.tick(); assert.equal(petUses(f).length, 2, 'full HP stops the kits');
});
const PET_FOOD = (9 << 11) | 236; // consumable 3/3/1/9: the companion HGP recovery potion
function petFoodFixture(change = {}) {
  const f = fixture(); f.Settings.profile.potion.petHp.on = false; f.Settings.profile.potion.petHgp.on = true;
  const food = (slot, ref, pct, quantity = 5) => ({ slot, refObjId: ref, typeFlags: PET_FOOD, quantity, name: 'HGP potion', tooltip: { fields: { itemParam1_29c: pct } } });
  f.World.applyGameplay({ ...f.World.gp, inventory: [food(30, 3001, 25), food(31, 3002, 60), food(32, 3003, 90)],
    cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 900, satiety: 2000, status: 5, dead: false }], ...change });
  return f;
}
test('pet auto potion feeds a hungry attack pet with the smallest HGP potion that covers the deficit', () => {
  assert.equal(fixture().Settings.profile.potion.petHgp.on, false);
  const f = petFoodFixture(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(petUses(f))), [{ kind: 'item-use', slot: 32, companionGid: 50 }], '20% satiety misses 8000: the 90% potion is the smallest that covers it');
  let g = petFoodFixture(); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 900, satiety: 9500, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g).length, 0, 'above the threshold');
  g = petFoodFixture(); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 51, refObjId: 500, band: 4, hp: 900, satiety: 1000, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g).length, 0, 'pickup pets have no HGP gauge and are never fed');
  g = petFoodFixture(); g.World.applyGameplay({ ...g.World.gp, cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 900, status: 5, dead: false }] });
  g.Controller.tick(); assert.equal(petUses(g).length, 0, 'a record without satiety data waits');
});
test('pet HGP feeding confirms consumption, rests when unconfirmed, and yields to recovery kits', () => {
  let f = petFoodFixture(); f.Controller.tick(); assert.equal(petUses(f).length, 1);
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 1, 'no second potion until the first is seen consumed');
  f.advance(4000); f.Controller.tick(); assert.equal(petUses(f).length, 1); assert.match(f.PetPotion.message, /HGP potion consumption unconfirmed/);
  f.advance(31000); f.Controller.tick(); assert.equal(petUses(f).length, 2, 'retried after the 30 s pause');
  f = petFoodFixture(); f.Controller.tick(); assert.equal(petUses(f).length, 1);
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 32 ? { ...i, quantity: 4 } : i), cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 900, satiety: 9500, status: 5, dead: false }] });
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 1, 'a fed pet above the threshold gets no second potion');
  f = petFoodFixture(); f.Settings.profile.potion.petHp.on = true; f.PetPotion.seenMax.set(50, 1000);
  f.World.applyGameplay({ ...f.World.gp, inventory: [...f.World.gp.inventory, { slot: 20, refObjId: 2143, typeFlags: 8428, quantity: 5, tooltip: { fields: { itemParam1_29c: 360 } } }], cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 300, satiety: 2000, status: 5, dead: false }] });
  f.Controller.tick(); assert.equal(petUses(f)[0].slot, 20, 'the recovery kit goes first');
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 20 ? { ...i, quantity: 4 } : i), cosRecords: [{ gid: 50, refObjId: 500, band: 3, hp: 1000, satiety: 2000, status: 5, dead: false }] });
  f.advance(2000); f.Controller.tick(); assert.equal(petUses(f).length, 2); assert.equal(petUses(f)[1].slot, 32, 'then the HGP potion follows');
  f = petFoodFixture(); f.Settings.profile.potion.enabled = false; f.Controller.tick(); assert.equal(petUses(f).length, 0, 'the master potion switch stops feeding too');
});
test('vigor potions are a restock supply with a chosen size, bought on town trips and recognised in shops', () => {
  const f = townFixture(), r = f.Restock.cfg(), c = f.Town;
  assert.equal(fixture().Restock.cfg().vigor.on, false); assert.equal(fixture().Restock.cfg().vigor.refObjId, 22);
  const offer = (ref, tf) => ({ refObjId: ref, name: 'Vigor', tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: ref, typeFlags: tf }] });
  const vigorTf = (3 << 11) | 236;
  assert.equal(f.Restock.offerKind(offer(22, vigorTf)), 'vigor'); assert.equal(f.Restock.offerKind(offer(15, 4332)), 'mp');
  r.vigor.on = true; r.vigor.refObjId = 21; r.vigor.low = 5; r.vigor.target = 40;
  assert.deepEqual(JSON.parse(JSON.stringify(c.supplies().map(s => [s.kind, s.refObjId]))), [['mp', 15], ['vigor', 21]], 'HP/MP keep their fixed X-Large ids; vigor uses the chosen size');
  r.mp.on = false; c.cfg().petFull = false; assert.equal(c.reason(), 'potions running low', 'an empty vigor stock alone triggers a trip'); c.cfg().petFull = true;
  c.begin(); c.enter('buy');
  const gp = f.World.gp; gp.target = 61; gp.targetCapabilities = 1;
  gp.shop = { npc: 61, offers: [offer(15, 4332), offer(21, vigorTf)] }; gp.inventory = gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  c.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'shop-buy', tab: 0, slot: 0, quantity: 40 });
  const g = townFixture(); g.Restock.cfg().vigor.on = true; g.Restock.cfg().vigor.refObjId = 20; g.Restock.cfg().vigor.target = 40;
  g.Town.begin(); g.Town.enter('buy'); g.World.gp.target = 61; g.World.gp.targetCapabilities = 1;
  g.World.gp.shop = { npc: 61, offers: [offer(15, 4332)] }; g.World.gp.inventory = g.World.gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  g.Town.tick(); assert.equal(g.Town.trip, null); assert.match(g.Town.message, /vigor potion size is unavailable/);
});
test('hgp potions are a restock supply bought at the merchant and skipped, not fatal, when not sold', () => {
  const f = townFixture(), r = f.Restock.cfg(), c = f.Town;
  assert.equal(fixture().Restock.cfg().hgp.on, false); assert.equal(fixture().Restock.cfg().hgp.refObjId, 0);
  const offer = (ref, tf) => ({ refObjId: ref, name: 'Pet food', tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: ref, typeFlags: tf }] });
  const hgpTf = (9 << 11) | 236;
  assert.equal(f.Restock.offerKind(offer(3001, hgpTf)), 'hgp', 'companion food is its own shop kind');
  assert.equal(f.Restock.offerKind(offer(2145, (5 << 11) | 236)), '', 'pet MP potions are no shop supply');
  r.hgp.on = true; r.hgp.refObjId = 3001; r.hgp.low = 5; r.hgp.target = 40;
  assert.deepEqual(JSON.parse(JSON.stringify(c.supplies().map(s => [s.kind, s.refObjId]))), [['mp', 15], ['hgp', 3001]], 'the pet food rides the same refill trips');
  c.begin(); c.enter('buy');
  const gp = f.World.gp; gp.target = 61; gp.targetCapabilities = 1;
  gp.shop = { npc: 61, offers: [offer(15, 4332), offer(3001, hgpTf)] }; gp.inventory = gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  c.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'shop-buy', tab: 0, slot: 0, quantity: 40 }, 'the pet food is bought like a potion');
  const g = townFixture(); g.Restock.cfg().hgp.on = true; g.Restock.cfg().hgp.refObjId = 3001; g.Town.cfg().petFull = false;
  g.Town.begin(); g.Town.enter('buy'); g.World.gp.target = 61; g.World.gp.targetCapabilities = 1;
  g.World.gp.shop = { npc: 61, offers: [offer(15, 4332)] }; g.World.gp.inventory = g.World.gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  g.Town.tick(); assert.match(g.Town.message, /does not sell HGP recovery potions/);
  g.Town.tick(); assert.ok(g.Town.trip && g.Town.trip.phase !== 'buy', 'a merchant without pet food skips it and the trip goes on');
  assert.ok(g.Restock.unbuyable.has(3001), 'the merchant is remembered as not selling the pet food');
  assert.ok(!g.Town.supplies().some(s => s.kind === 'hgp'), 'an unsold pet food leaves the refill supplies');
  assert.equal(g.Town.reason(), '', 'and no longer re-triggers town trips for it');
  const h = townFixture(); h.Restock.cfg().hgp.on = true; h.Town.cfg().petFull = false; h.World.gp.inventory = h.World.gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  assert.ok(!h.Town.supplies().some(s => s.kind === 'hgp'), 'an unchosen pet food never rides the trips');
  assert.equal(h.Town.reason(), '', 'and never blocks or triggers restock on its own');
});
test('pet recovery kits are a restock supply bought at the merchant and skipped, not fatal, when not sold', () => {
  const f = townFixture(), r = f.Restock.cfg(), c = f.Town;
  assert.equal(fixture().Restock.cfg().kit.on, false); assert.equal(fixture().Restock.cfg().kit.refObjId, 0);
  const offer = (ref, tf) => ({ refObjId: ref, name: 'Recovery kit', tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: ref, typeFlags: tf }] });
  const kitTf = (4 << 11) | 236;
  assert.equal(f.Restock.offerKind(offer(2143, kitTf)), 'kit', 'companion kits are their own shop kind');
  r.kit.on = true; r.kit.refObjId = 2143; r.kit.low = 5; r.kit.target = 40;
  assert.deepEqual(JSON.parse(JSON.stringify(c.supplies().map(s => [s.kind, s.refObjId]))), [['mp', 15], ['kit', 2143]], 'the kits ride the same refill trips');
  c.begin(); c.enter('buy');
  const gp = f.World.gp; gp.target = 61; gp.targetCapabilities = 1;
  gp.shop = { npc: 61, offers: [offer(15, 4332), offer(2143, kitTf)] }; gp.inventory = gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  c.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'shop-buy', tab: 0, slot: 0, quantity: 40 }, 'the kit is bought like a potion');
  const g = townFixture(); g.Restock.cfg().kit.on = true; g.Restock.cfg().kit.refObjId = 2143;
  g.Town.begin(); g.Town.enter('buy'); g.World.gp.target = 61; g.World.gp.targetCapabilities = 1;
  g.World.gp.shop = { npc: 61, offers: [offer(15, 4332)] }; g.World.gp.inventory = g.World.gp.inventory.map(i => i.refObjId === 15 ? { ...i, quantity: 50 } : i);
  g.Town.tick(); assert.match(g.Town.message, /does not sell pet recovery kits/);
  g.Town.tick(); assert.ok(g.Town.trip && g.Town.trip.phase !== 'buy', 'a merchant without kits skips them and the trip goes on');
});
const GRASS = (6 << 11) | 236; // consumable 3/3/1/6: the companion revival item (Grass of life)
function deadPetFixture() {
  const f = townFixture(), c = f.Town;
  c.cfg().petFull = false; c.cfg().revivePet = true;
  c.detect = () => ({ key: 'KT' });
  f.World.gp.inventory.push({ slot: 16, refObjId: 7001, typeFlags: 2284, quantity: 1, name: 'Wolf collar', summon: { state: 4, refObjId: 600, name: 'Wolf', rentals: [] } },
    { slot: 17, refObjId: 7552, typeFlags: GRASS, quantity: 3, name: 'Grass of life' });
  return f;
}
test('a dead pet starts a town trip and is revived with a Grass of life, then summoned again', () => {
  assert.equal(fixture().Town.cfg().revivePet, false);
  const f = deadPetFixture(), c = f.Town;
  assert.equal(c.reason(), 'a pet is down');
  let g = deadPetFixture(); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.refObjId !== 7552);
  assert.equal(g.Town.reason(), 'potions running low', 'a dead pet without a grass does not start a trip for it');
  g = deadPetFixture(); g.Town.cfg().revivePet = false;
  assert.equal(g.Town.reason(), 'potions running low', 'the pet revival is off by default');
  c.begin(); assert.equal(c.trip.phase, 'pet-revive', 'the revival comes first, before the services');
  c.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'item-use', slot: 17, revivalSlot: 16 }, 'the grass names the dead pet collar');
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 16 ? { ...i, summon: { ...i.summon, state: 3 } } : i.slot === 17 ? { ...i, quantity: 2 } : i) });
  f.advance(2000); c.tick(); f.advance(2000); c.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'item-use', slot: 16 }, 'the collar is used again to summon the pet');
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.map(i => i.slot === 16 ? { ...i, summon: { ...i.summon, state: 2 } } : i), cosRecords: [...f.World.gp.cosRecords, { gid: 71, refObjId: 600, band: 3, hp: 900, status: 5, dead: false }] });
  f.advance(2000); c.tick();
  assert.equal(c.trip.phase, 'walk-storage', 'the services continue once the pet is back');
});
test('an unaccepted Grass of life never stops the town trip and rests the retry', () => {
  const f = deadPetFixture(), c = f.Town;
  c.begin(); assert.equal(c.trip.phase, 'pet-revive');
  c.tick(); assert.equal(f.commands.at(-1).kind, 'item-use');
  f.advance(13000); c.tick();
  assert.equal(c.trip.phase, 'walk-storage', 'the trip continues without the pet');
  assert.match(c.message, /was not accepted/);
  assert.equal(c.reason(), 'potions running low', 'the dead pet does not start another trip at once');
  f.advance(610000); assert.equal(c.reason(), 'a pet is down', 'retried ten minutes later');
});
test('a collar that vanishes while the grass is in flight is not a revival', () => {
  const f = deadPetFixture(), c = f.Town;
  c.begin(); c.tick(); assert.equal(f.commands.at(-1).kind, 'item-use');
  f.World.applyGameplay({ ...f.World.gp, inventory: f.World.gp.inventory.filter(i => i.slot !== 16) });
  f.advance(2000); c.tick();
  assert.equal(c.trip.phase, 'pet-revive', 'a missing collar confirms nothing');
  assert.ok(!f.commands.some(x => x.kind === 'item-use' && x.slot === 16), 'no summon is sent for it');
  f.advance(12000); c.tick();
  assert.equal(c.trip.phase, 'walk-storage', 'the timeout ends the attempt and the trip goes on');
});
function reconnectFixture() {
  const f = fixture(), sent = []; f.World.charName = 'Tester'; f.Hunt.start();
  f.Hook.post = msg => { if (msg.kind === 'session') sent.push(JSON.parse(JSON.stringify(msg.command))); };
  const lose = (phase = 'disconnected') => { f.World.phase = phase; f.bus.emit('phase', phase, 'world', true); f.stopAll(); f.World.gp = null; };
  const back = () => { f.World.phase = 'world'; f.World.gp = { ...fixture().World.gp }; };
  return { f, sent, lose, back };
}
test('the bot reconnects by itself after a server restart: resume first, then a fresh entry, then hunting again', () => {
  const { f, sent, lose } = reconnectFixture();
  lose(); assert.equal(f.Reconnect.active(), true); assert.equal(f.Hunt.running, false);
  f.advance(3000); f.Controller.tick(); assert.deepEqual(sent, [{ kind: 'reconnect' }], 'the game\'s own resume first');
  f.advance(3000); f.Controller.tick(); assert.equal(sent.length, 1, 'waits for the attempt to play out');
  f.advance(9000); f.Controller.tick(); assert.deepEqual(sent.at(-1), { kind: 'enter-world', character: 'Tester' }, 'then a fresh entry with the held login');
  f.advance(8000); f.Controller.tick(); f.advance(11000); f.Controller.tick(); assert.ok(sent.length >= 3);
  assert.ok(f.notices.some(n => /reconnecting automatically/.test(n)));
  assert.match(f.Diagnostics.main(), /Reconnecting/);
});
test('after reconnecting, hunting that was running resumes at the hunting spot, and only then', () => {
  let { f, lose, back } = reconnectFixture();
  lose(); back(); f.advance(100); f.Controller.tick(); assert.equal(f.Hunt.running, false, 'settles for a moment first');
  f.advance(3500); f.Controller.tick(); assert.equal(f.Hunt.running, true); assert.equal(f.Reconnect.active(), false);
  ({ f, lose, back } = reconnectFixture()); f.Hunt.stop(); lose('reconnecting'); back(); f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'a stopped bot is reconnected but not started');
  ({ f, lose, back } = reconnectFixture()); lose(); back(); f.World.gp.pose = { ...f.World.gp.pose, x: 200000 }; f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.equal(f.Reconnect.active(), false);
  ({ f, lose, back } = reconnectFixture()); f.Hunt.cfg().onDeath = 'revive'; lose(); back(); f.World.isDead = () => true; f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, true, 'killed while disconnected: hunting restarts so the death handling revives and returns');
  assert.equal(f.Reconnect.active(), false);
  ({ f, lose, back } = reconnectFixture()); lose('reconnecting'); back(); f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, true, 'a short drop the game recovered from resumes too');
});
test('after reconnecting in town, far from the hunting spot, the bot does town services and reverses instead of walking', () => {
  const { f, lose, back } = reconnectFixture(); let began = null;
  f.Town.autoRevive = () => true; f.Town.detect = () => ({}); f.Town.begin = revival => { began = revival; f.Town.trip = { phase: 'revive-arrival' }; };
  lose(); back(); f.World.gp.pose = { ...f.World.gp.pose, x: 200000 }; f.World.pose = () => f.World.gp.pose;
  f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(began, true, 'revival-style town trip'); assert.equal(f.WalkBack.active, null); assert.equal(f.Reconnect.active(), false);
});
test('hunting from town far from the spot (dead at login, woke in town) does town services and reverses instead of walking', () => {
  const f = fixture(); let began = null, arrived = 0;
  f.Town.cfg().enabled = true; f.Town.detect = () => ({ key: 'KT' });
  f.Town.begin = revival => { began = revival; f.Town.trip = { phase: 'revive-arrival' }; };
  f.Town.arrived = () => { arrived++; };
  f.Settings.profile.hunt.center = { regionId: 1, x: 1500, y: 0, z: 100 };
  f.Hunt.start(); f.commands.length = 0;
  f.Hunt.tick();
  assert.equal(began, true, 'revival-style town trip'); assert.equal(arrived, 1, 'services start from where the character stands');
  assert.equal(f.commands.some(c => c.kind === 'move' && c.destination?.x === 1500), false, 'no straight walk from town to the spot');
  assert.equal(f.WalkBack.active, null);
});
test('far from the spot outside the town, hunting still returns the old way (town cycle untouched)', () => {
  const f = fixture(); let began = null;
  f.Town.cfg().enabled = true; f.Town.detect = () => null;
  f.Town.begin = revival => { began = revival; };
  f.Settings.profile.hunt.center = { regionId: 1, x: 1500, y: 0, z: 100 };
  f.Hunt.start(); f.commands.length = 0;
  f.Hunt.tick();
  assert.equal(began, null, 'no town trip outside town');
  assert.ok(f.commands.some(c => c.kind === 'move' && c.destination?.x === 1500), 'moves back toward the spot as before');
});
test('resume hunting in town with the town cycle on reverses instead of walking; elsewhere it still walks', () => {
  let f = fixture(), began = null;
  f.Town.cfg().enabled = true; f.Town.detect = () => ({ key: 'KT' });
  f.Town.begin = revival => { began = revival; f.Town.trip = { phase: 'buy' }; };
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  assert.equal(f.Controller.resumeHunting('Back in the game'), 'town'); assert.equal(began, true); assert.equal(f.WalkBack.active, null);
  f = fixture(); f.Town.cfg().enabled = false; f.Town.detect = () => ({ key: 'KT' });
  f.Settings.profile.hunt.center = { regionId: 6, x: 500, y: 0, z: 100 };
  assert.equal(f.Controller.resumeHunting('Back in the game'), 'walking', 'town cycle off: walks as before');
});
test('after reconnecting in town away from the scroll landing spot, the services start from where the character stands', () => {
  const town = { key: 'KT' }, setup = f => {
    const c = f.Town.cfg(); c.enabled = true; c.revive = true; c.arrival = { regionId: 1, x: 190000, y: 0, z: 100 };
    for (const [index, role] of ['storage', 'vendor', 'smith', 'gate'].entries()) c[role] = { gid: 60 + index, refObjId: 600 + index, regionId: 1, x: 200100 + index * 40, y: 0, z: 100 };
    const r = f.Restock.cfg(); r.hp.on = false; r.mp.refObjId = 15; r.mp.low = 5; r.mp.target = 50;
    f.World.gp.inventory = [{ slot: 13, refObjId: 200, typeFlags: 0x09ec, quantity: 3 }, { slot: 14, refObjId: 201, typeFlags: 0x19ec, quantity: 2 }, { slot: 15, refObjId: 15, typeFlags: 4332, quantity: 1 }];
  };
  const { f, lose, back } = reconnectFixture(); f.Town.detect = () => town; setup(f);
  lose(); back(); setup(f); f.World.gp.pose = { ...f.World.gp.pose, x: 200000 }; f.World.pose = () => f.World.gp.pose;
  f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.ok(f.Town.trip, f.Town.message); assert.equal(f.Town.trip.revival, true);
  assert.equal(f.Town.trip.phase, 'walk-vendor', 'no waiting at the landing spot 1 km away (nothing to store: the potion merchant first)');
  assert.equal(f.Reconnect.active(), false);
  // In another town none of the saved services are near: no town cycle (it would only time out).
  const g = reconnectFixture(); let n = 0; g.f.Town.detect = () => (n++ % 2 ? { key: 'KT' } : { key: 'DW' }); setup(g.f);
  g.lose(); g.back(); setup(g.f); g.f.World.gp.pose = { ...g.f.World.gp.pose, x: 200000 }; g.f.World.pose = () => g.f.World.gp.pose;
  g.f.advance(4000); g.f.Controller.tick(); g.f.advance(4000); g.f.Controller.tick();
  assert.equal(g.f.Town.trip, null); assert.equal(g.f.Reconnect.active(), false);
});
test('reconnect never fights the player: logout, disconnect, exit or a manual login cancel it; a lost login is reported', () => {
  for (const kind of ['logout', 'disconnect', 'exit', 'restart', 'login', 'enter-world']) {
    const { f, sent, lose } = reconnectFixture(); lose(); f.Hook.observers.forEach(fn => fn({ kind, password: 'secret' }));
    assert.equal(f.Reconnect.active(), false, kind); f.advance(60000); f.Controller.tick(); assert.equal(sent.length, 0, kind);
  }
  const { f, sent, lose } = reconnectFixture(); lose(); f.World.phase = 'signed-out'; f.advance(5000); f.Controller.tick();
  assert.equal(sent.length, 0, 'no credentials, no attempts'); assert.match(f.Reconnect.message, /login is gone/);
  const g = reconnectFixture(); g.lose(); g.f.World.session = { phase: 'disconnected', error: 'Authentication required' }; g.f.advance(5000); g.f.Controller.tick();
  assert.equal(g.sent.length, 0); assert.match(g.f.Reconnect.message, /login is gone/);
  const h = reconnectFixture(); h.lose(); h.f.advance(13 * 3600 * 1000); h.f.Controller.tick(); assert.equal(h.f.Reconnect.active(), false); assert.match(h.f.Reconnect.message, /Gave up/);
  assert.equal(JSON.stringify(h.sent).includes('secret'), false);
});
const LOGIN = { kind: 'login', apiBase: 'https://opensro.online/api', id: 'acc1', password: 'secret', serverId: 's1' };
test('auto-login is off by default: a login typed by the player is not remembered', () => {
  const { f, sent, lose } = reconnectFixture();
  f.Hook.observers.forEach(fn => fn({ ...LOGIN }));
  assert.equal(f.AutoLogin.saved(), null); assert.equal([...f.storage.values()].join('').includes('secret'), false);
  lose(); f.World.phase = 'signed-out'; f.advance(60000); f.Controller.tick();
  assert.equal(sent.length, 0);
});
test('with auto-login on, a signed-out reconnect logs in with the remembered login, enters the character and hunts again', () => {
  const { f, sent, lose, back } = reconnectFixture();
  f.AutoLogin.setEnabled(true); f.Hook.observers.forEach(fn => fn({ ...LOGIN }));
  assert.equal(f.AutoLogin.saved().id, 'acc1');
  lose(); f.World.phase = 'signed-out'; f.World.session = { phase: 'signed-out' };
  f.advance(2000); f.Controller.tick(); assert.equal(sent.length, 0, 'a short wait before the first login');
  f.advance(10000); f.Controller.tick();
  assert.deepEqual(sent, [{ kind: 'login', apiBase: LOGIN.apiBase, id: 'acc1', password: 'secret', serverId: 's1' }]);
  f.World.phase = 'authenticating'; f.World.session = { phase: 'authenticating' }; f.advance(60000); f.Controller.tick();
  assert.equal(sent.length, 1, 'no second login while one is in flight');
  f.World.phase = 'character-select'; f.World.session = { phase: 'character-select' }; f.advance(5000); f.Controller.tick();
  assert.deepEqual(sent.at(-1), { kind: 'enter-world', character: 'Tester' });
  back(); f.advance(4000); f.Controller.tick(); f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.equal(f.Reconnect.active(), false);
  assert.equal(JSON.stringify(f.Activity.visible()).includes('secret') || JSON.stringify(f.Activity.visible()).includes('acc1'), false, 'the log never carries the login');
  assert.equal(/secret|acc1/.test(f.Reconnect.message + f.Diagnostics.main()), false);
});
test('auto-login stops after the server refuses the login three times, but keeps waiting for an unreachable server', () => {
  const { f, sent, lose } = reconnectFixture();
  f.AutoLogin.setEnabled(true); f.Hook.observers.forEach(fn => fn({ ...LOGIN }));
  lose(); f.World.phase = 'signed-out'; f.World.session = { phase: 'signed-out' }; f.Controller.tick();
  for (let i = 0; i < 8; i++) {
    f.advance(10 * 60000); f.Controller.tick();
    f.World.phase = 'failed'; f.World.session = { phase: 'failed', code: 'invalid-credentials', error: 'Wrong password' };
  }
  assert.equal(sent.filter(c => c.kind === 'login').length, 3); assert.match(f.Reconnect.message, /refused/);
  const g = reconnectFixture();
  g.f.AutoLogin.setEnabled(true); g.f.Hook.observers.forEach(fn => fn({ ...LOGIN }));
  g.lose(); g.f.World.phase = 'signed-out'; g.f.World.session = { phase: 'signed-out' }; g.f.Controller.tick();
  for (let i = 0; i < 8; i++) {
    g.f.advance(10 * 60000); g.f.Controller.tick();
    g.f.World.phase = 'failed'; g.f.World.session = { phase: 'failed', error: 'Authentication request failed' };
  }
  assert.equal(g.sent.filter(c => c.kind === 'login').length, 8, 'a server that is still down is tried again');
});
test('turning auto-login off forgets the saved login', () => {
  const { f } = reconnectFixture();
  f.AutoLogin.setEnabled(true); f.Hook.observers.forEach(fn => fn({ ...LOGIN }));
  assert.equal([...f.storage.values()].join('').includes('secret'), true);
  f.AutoLogin.setEnabled(false);
  assert.equal(f.AutoLogin.saved(), null); assert.equal([...f.storage.values()].join('').includes('secret'), false);
});
function deathFixture(onDeath = 'stop') {
  const f = fixture(); f.Settings.profile.party.acceptRes = true; f.Settings.profile.hunt.onDeath = onDeath;
  f.World.ents.set(77, { gid: 77, kind: 'player', name: 'Healer', appearanceState: [0] });
  const social = (extra = {}) => ({ localName: 'Me', self: 10, leader: 10, options: 1, members: [{ id: 10, name: 'Me', status: 0 }, { id: 11, name: 'Healer', status: 10 }], ...extra });
  f.World.gp.social = social(); f.Hunt.start();
  const state = { dead: false }; f.World.isDead = () => state.dead;
  return { f, state, social, die() { state.dead = true; f.World.ents.get(1).appearanceState = [2, 0, 0]; f.Controller.tick(); }, offer() { f.World.gp.social = social({ resurrection: { gid: 77 } }); }, live() { state.dead = false; f.World.ents.get(1).appearanceState = [0, 0, 0]; } };
}
const consents = f => f.commands.filter(c => c.kind === 'resurrection-consent').length;
test('hunting that was on when the character died resumes after an accepted resurrection, whatever On death does', () => {
  for (const mode of ['stop', 'wait', 'revive']) {
    const { f, die, offer, live } = deathFixture(mode); die();
    if (mode === 'stop') assert.equal(f.Hunt.running, false, 'stop mode stops at death as before');
    offer(); f.advance(300); f.Controller.tick(); assert.equal(consents(f), 1, mode);
    f.World.gp.social = { ...f.World.gp.social, resurrection: undefined }; live(); f.advance(300); f.Controller.tick(); f.advance(2500); f.Controller.tick();
    assert.equal(f.Hunt.running, true, mode + ' resumes hunting'); assert.equal(f.Party.resumeHunt, null, mode + ' resume memory consumed');
    assert.equal(f.commands.filter(c => c.kind === 'rebirth').length, 0, mode + ': the bot never revived itself');
  }
});
test('resurrection resume is only for accepted resurrections, expires, and respects where the character is', () => {
  let t = deathFixture('stop'); t.die(); t.live(); t.f.advance(300); t.f.Controller.tick(); t.f.advance(11000); t.f.Controller.tick(); t.f.advance(3000); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false, 'a revive that was not an accepted resurrection resumes nothing'); assert.equal(t.f.Party.huntAtDeath, null);
  t = deathFixture('stop'); t.die(); t.f.advance(16 * 60000); t.offer(); t.f.Controller.tick(); t.live(); t.f.advance(300); t.f.Controller.tick(); t.f.advance(2500); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false, 'after 15 minutes the memory is gone');
  t = deathFixture('stop'); t.f.Hunt.stop(); t.die(); t.offer(); t.f.Controller.tick(); t.live(); t.f.advance(300); t.f.Controller.tick(); t.f.advance(2500); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false, 'a bot that was not hunting stays stopped');
  t = deathFixture('stop'); t.die(); t.offer(); t.f.Controller.tick(); t.live(); t.f.World.gp.pose = { ...t.f.World.gp.pose, x: 100 + 3000 }; t.f.advance(300); t.f.Controller.tick(); t.f.advance(2500); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false); assert.ok(t.f.WalkBack.active, 'a little way off, it walks back to the hunting spot first');
  t = deathFixture('stop'); t.die(); t.offer(); t.f.Controller.tick(); t.live(); t.f.World.gp.pose = { ...t.f.World.gp.pose, regionId: 32769, x: 100 }; t.f.advance(300); t.f.Controller.tick(); t.f.advance(2500); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false); assert.equal(t.f.WalkBack.active, null, 'another world or dungeon stays stopped');
  assert.ok(t.f.notices.some(n => /not at the hunting spot/.test(n)));
  t = deathFixture('stop'); t.die(); t.offer(); t.f.Controller.tick(); t.live(); t.f.World.gp.pose = { ...t.f.World.gp.pose, regionId: 100, x: 100 }; t.f.advance(300); t.f.Controller.tick(); t.f.advance(2500); t.f.Controller.tick();
  assert.equal(t.f.Hunt.running, false); assert.equal(t.f.WalkBack.active, null, 'a spot beyond the safety cap stays stopped');
  assert.ok(t.f.notices.some(n => /too far to walk/.test(n)));
});
test('with Accept resurrection on and a helper in view the bot waits before reviving itself, never during an open offer', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth').length;
  let t = deathFixture('revive'); t.die(); t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 0, 'helper nearby: still waiting after 6 s');
  t.f.advance(15000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'then it revives itself');
  t = deathFixture('revive'); t.f.World.ents.delete(77); t.die(); t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'nobody in view: the usual 5 s');
  t = deathFixture('revive'); t.f.Settings.profile.party.acceptRes = false; t.die(); t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'switch off: unchanged');
  t = deathFixture('revive'); t.f.World.ents.set(77, { gid: 77, kind: 'player', name: 'Healer', appearanceState: [2] }); t.die(); t.f.advance(6000); t.f.Controller.tick();
  assert.equal(rebirths(t.f), 1, 'a dead helper cannot resurrect us');
  t = deathFixture('revive'); t.f.Settings.profile.party.acceptRes = false; t.die(); t.offer(); t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 0, 'an open resurrection offer is never answered by reviving');
});
test('an offer the bot leaves alone (beast form switched off) never keeps the character dead', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth').length;
  const t = deathFixture('revive'); t.f.Settings.profile.party.acceptBeast = false; t.die();
  t.f.World.gp.social = { ...t.f.World.gp.social, resurrection: { gid: 77, mutation: true } };
  assert.equal(t.f.Party.resBusy(), false);
  t.f.advance(25000); t.f.Controller.tick();
  assert.equal(t.f.commands.filter(c => c.kind === 'resurrection-consent').length, 0, 'the beast-form question is not answered');
  assert.equal(rebirths(t.f), 1, 'the bot revives itself after the usual wait instead of staying dead');
});
test('the wait for a party resurrection before reviving in town is configurable', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth').length;
  let t = deathFixture('revive'); t.f.Settings.profile.party.reviveWaitS = 120; t.die();
  assert.match(t.f.Party.waitNote(), /waiting 120 s/);
  t.f.advance(21000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 0, 'past the default 20 s the configured window is still open');
  t.f.advance(100000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'at the configured wait the bot revives itself');
  t = deathFixture('revive'); t.f.Settings.profile.party.reviveWaitS = 120; t.f.World.ents.delete(77); t.die();
  assert.match(t.f.Party.waitNote(), /no party member in view/);
  t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'nobody around: the short 5 s wait is untouched');
});
// Town needed while dead (no return scroll, broken gear, a chosen potion gone): a party resurrection would put the
// character back at the spot where the town cycle cannot start, and it would die there again and again.
function townDeathFixture(onDeath, { scroll = false, broken = false, potion = true } = {}) {
  const t = deathFixture(onDeath), f = t.f;
  const spot = { regionId: 1, x: 0, y: 0, z: 0 };
  Object.assign(f.Settings.profile.potion.restock.town, { enabled: true, revive: true, arrival: spot, vendor: spot, smith: spot, gate: spot, storage: spot });
  f.Town.supplies = () => [{ kind: 'vigor', refObjId: 990, low: 5, target: 50 }];
  f.World.gp.inventory = [{ slot: 1, refObjId: 300, typeFlags: (1 << 7) | 44, durability: broken ? 0 : 40 },
    ...(scroll ? [{ slot: 13, refObjId: 200, typeFlags: 0x09ec, quantity: 3 }] : []), ...(potion ? [{ slot: 14, refObjId: 990, quantity: 20 }] : [])];
  return t;
}
const consentAnswers = f => JSON.parse(JSON.stringify(f.commands.filter(c => c.kind === 'resurrection-consent').map(c => c.accept)));
test('town needed: reasons come from the return scroll, broken gear and potions, only with the town cycle on', () => {
  let { f } = townDeathFixture('revive', { scroll: true });
  assert.equal(f.Town.reviveNeeds().length, 0);
  ({ f } = townDeathFixture('revive', { broken: true, potion: false }));
  assert.deepEqual(JSON.parse(JSON.stringify(f.Town.reviveNeeds())), ['no return scroll', 'armor broken', 'out of vigor potions']);
  f.Settings.profile.potion.restock.town.enabled = false; assert.equal(f.Town.reviveNeeds().length, 0, 'town cycle off: nothing to refill in town');
  ({ f } = townDeathFixture('revive', { scroll: true })); f.World.gp.progression.gold = '0';
  assert.deepEqual(JSON.parse(JSON.stringify(f.Town.reviveNeeds())), ['carry gold for potions, storage and repairs'], 'every reason the town cycle refuses');
  ({ f } = townDeathFixture('revive')); f.Settings.profile.potion.restock.town.revive = false;
  assert.equal(f.Town.reviveNeeds().length, 0, 'Revive in town off: nothing would bring the character to the town services');
});
test('town needed but Revive in town off: the resurrection is accepted as before, whatever On death says', () => {
  for (const mode of ['wait', 'stop', 'revive']) {
    const t = townDeathFixture(mode); t.f.Settings.profile.potion.restock.town.revive = false; t.die();
    t.offer(); t.f.advance(300); t.f.Controller.tick();
    assert.deepEqual(consentAnswers(t.f), [true], mode);
    assert.equal(t.f.commands.filter(c => c.kind === 'rebirth').length, 0, mode + ': no revive in town');
  }
});
test('town needed while hunting, end to end: No, revive in town, then the town cycle starts as a revival trip', () => {
  for (const mode of ['wait', 'stop', 'revive']) {
    const t = townDeathFixture(mode), f = t.f; f.UI.mount = () => {}; f.UI.draw = () => {}; f.UI.update = () => {}; f.Ticker.start = () => {};
    f.boot(); f.Settings.profileKey = 'profile:Me';
    t.die(); assert.equal(f.Hunt.running, true, mode + ': Revive in town keeps hunting on at death');
    t.offer(); f.advance(300); f.Controller.tick(); assert.deepEqual(consentAnswers(f), [false], mode);
    f.World.gp.social = { ...f.World.gp.social, resurrection: undefined };
    f.advance(6000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'rebirth').length, 1, mode + ': revived at the return point');
    f.bus.emit('phase', 'entering-world'); assert.equal(f.Controller.resumeAfterRevive, true, mode);
    f.bus.emit('character', 'Me'); t.live(); f.World.gp.pose.x = 5000; f.advance(300); f.Controller.tick();
    assert.equal(f.Town.trip?.revival, true, mode + ': town services as after any death in the field');
  }
});
test('a No the game does not take is given up after 8 s: the offer is accepted, nothing deadlocks', () => {
  const t = townDeathFixture('wait'); t.die(); t.offer(); t.f.advance(300); t.f.Controller.tick();
  assert.deepEqual(consentAnswers(t.f), [false]);
  t.f.advance(3000); t.f.Controller.tick(); assert.deepEqual(consentAnswers(t.f), [false], 'the No is sent once');
  t.f.advance(6000); t.f.Controller.tick();
  assert.deepEqual(consentAnswers(t.f), [false, true], 'question still open: accepted');
  assert.ok(t.f.Log.lines.some(l => /stayed open after answering No/.test(l.text)));
});
test('town needed: the party resurrection is declined and the character revives in town without the long wait', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth');
  let t = townDeathFixture('wait'); t.f.Settings.profile.party.reviveWaitS = 120; t.die();
  assert.match(t.f.Party.waitNote(), /town needed \(no return scroll\), reviving in town in 5 s/);
  assert.equal(t.f.Party.reviveDelay(), 5000, 'no wait for a helper');
  t.offer(); t.f.advance(300); t.f.Controller.tick();
  assert.deepEqual(consentAnswers(t.f), [false], 'answered No');
  assert.ok(t.f.Log.lines.some(l => /Resurrection from Healer declined: town needed \(no return scroll\); reviving in town\./.test(l.text)));
  t.f.World.gp.social = { ...t.f.World.gp.social, resurrection: undefined };
  t.f.advance(6000); t.f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(rebirths(t.f).map(c => c.choice))), [1], 'revived at the return point');
  // Return scroll carried and gear fine: accepted as before.
  t = townDeathFixture('revive', { scroll: true }); t.die(); t.offer(); t.f.advance(300); t.f.Controller.tick();
  assert.deepEqual(consentAnswers(t.f), [true]);
  // The switch off: accepted as before.
  t = townDeathFixture('revive'); t.f.Settings.profile.party.resTownCheck = false; t.die(); t.offer(); t.f.advance(300); t.f.Controller.tick();
  assert.deepEqual(consentAnswers(t.f), [true]);
});
test('town needed while stopped: declined, and the bot revives in town itself, retrying an unanswered revive', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth').length;
  const t = townDeathFixture('revive'); t.f.Hunt.stop(); t.die(); assert.equal(t.f.Hunt.running, false);
  t.offer(); t.f.advance(300); t.f.Controller.tick(); assert.deepEqual(consentAnswers(t.f), [false]);
  t.f.World.gp.social = { ...t.f.World.gp.social, resurrection: undefined };
  t.f.advance(2000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 0, 'the usual 5 s first');
  t.f.advance(4000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1);
  t.f.advance(3000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'not repeated at once');
  t.f.advance(8000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 2, 'asked again after 10 s');
  t.live(); t.f.advance(300); t.f.Controller.tick(); assert.equal(t.f.Hunt.running, false, 'stopped hunting stays stopped');
});
test('an unanswered rebirth is asked again instead of latching the dead state forever', () => {
  const rebirths = f => f.commands.filter(c => c.kind === 'rebirth').length;
  const t = deathFixture('revive'); t.f.World.ents.delete(77); t.die();
  t.f.advance(6000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'nobody around: the first revive goes out');
  t.f.advance(10000); t.f.Controller.tick(); assert.equal(rebirths(t.f), 1, 'not yet ten seconds since the send: no resend');
  t.f.advance(1001); t.f.Controller.tick(); assert.equal(rebirths(t.f), 2, 'an unanswered rebirth is asked again');
  assert.equal(t.f.Hunt.running, true, 'hunting stays on through it all');
});
test('auto mastery is off by default, ignores dead characters and pending training, and backs off after a refusal', () => {
  assert.equal(fixture().Settings.profile.mastery.enabled, false);
  let f = masteryFixture(); f.Settings.profile.mastery.enabled = false; f.Controller.tick(); assert.deepEqual(trains(f), []);
  f = masteryFixture(); f.World.isDead = () => true; f.Controller.tick(); assert.deepEqual(trains(f), []);
  f = masteryFixture(); f.World.applyGameplay({ ...f.World.gp, trainingPending: true }); f.Controller.tick(); assert.deepEqual(trains(f), []);
  f = masteryFixture(); f.World.applyGameplay({ ...f.World.gp, trainingError: 'Training result is unknown. Reconnect before trying again.' }); f.Controller.tick();
  assert.deepEqual(trains(f), []); assert.match(f.AutoMastery.status(), /Reconnect/);
  f = masteryFixture(); f.Controller.tick(); assert.deepEqual(trains(f), [257]);
  f.advance(11000); f.Controller.tick(); assert.deepEqual(trains(f), [257, 273], 'refused mastery is skipped, the next one is tried');
  f.advance(3000); f.Controller.tick(); assert.deepEqual(trains(f), [257, 273]);
  f.advance(61000); f.World.applyGameplay({ ...f.World.gp, progression: { ...f.World.gp.progression, masteries: [{ id: 257, level: 10 }, { id: 273, level: 1 }, { id: 274, level: 30 }] } });
  f.Controller.tick(); assert.equal(trains(f).at(-1), 257, 'retried after the backoff');
});
test('pet picks up during combat and casting even with finish-fight enabled', () => {
  const f = fixture(); petFight(f); f.drop(20, 3436); let fights = 0;
  f.Combat.fight = () => { fights++; }; f.World.isCasting = () => true;
  assert.equal(f.Settings.profile.hunt.pickup.afterKillOnly, true);
  f.Hunt.tick(); assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 1);
  assert.equal(fights, 1); assert.equal(f.Hunt.state, 'fight'); assert.ok(f.Loot.active);
  f.advance(500); f.Hunt.tick(); assert.equal(fights, 2); assert.ok(f.Loot.active);
  assert.equal(f.commands.some(c => c.kind === 'pickup' || c.kind === 'move'), false);
});
test('pet pickup confirmation and retries do not pause combat or move the player', () => {
  const f = fixture(), pet = petFight(f); f.drop(20, 3436); let fights = 0;
  f.Combat.fight = () => { fights++; }; f.Hunt.tick();
  f.advance(9000); f.Hunt.tick(); f.advance(800); f.Hunt.tick();
  assert.equal(f.commands.filter(c => c.kind === 'cos-pickup').length, 2); assert.equal(fights, 3);
  pet.inventory.push({ slot: 0, refObjId: 101, quantity: 1 }); f.Hunt.tick();
  assert.equal(f.Stats.values.loot, 1); assert.equal(fights, 4);
  assert.equal(f.commands.some(c => c.kind === 'move'), false);
});
test('pet waits for inventory and potion priority without holding up combat', () => {
  const f = fixture(); petFight(f); f.drop(20, 3436); let fights = 0;
  f.Combat.fight = () => { fights++; }; f.World.gp.inventoryPending = true;
  f.Hunt.tick(); assert.equal(fights, 1); assert.equal(f.Loot.active, null);
  f.World.gp.inventoryPending = false; f.Potion.lastUse = 100000;
  f.Hunt.tick(); assert.equal(fights, 2); assert.equal(f.Loot.active, null);
});
function townFixture() {
  const f = fixture(), c = f.Town.cfg(), r = f.Restock.cfg(), gp = f.World.gp;
  c.enabled = true; c.arrival = { regionId: 1, x: 100, y: 0, z: 100 }; c.keep = 'favorite';
  for (const [index, role] of ['storage', 'vendor', 'smith', 'gate'].entries()) {
    const npc = { gid: 60 + index, refObjId: 600 + index, kind: role === 'gate' ? 'teleport' : 'npc', name: role, regionId: 1, x: 130 + index * 40, y: 0, z: 100 };
    c[role] = { ...npc }; f.World.ents.set(npc.gid, npc);
  }
  r.hp.on = false; r.mp.refObjId = 15; r.mp.low = 5; r.mp.target = 50;
  gp.inventory = [
    { slot: 6, refObjId: 900, typeFlags: 44 | (6 << 7), durability: 5, variance: '0', magic: [], tooltip: { fields: { canRepair: 1, varianceIntMin1c0: 10, varianceIntMax1c4: 10 } } },
    { slot: 13, refObjId: 200, typeFlags: 0x09ec, quantity: 3 },
    { slot: 14, refObjId: 201, typeFlags: 0x19ec, quantity: 2 },
    { slot: 15, refObjId: 15, typeFlags: 4332, quantity: 1 },
  ];
  const pet = pickupPet(f);
  pet.inventory = [
    { slot: 0, refObjId: 1000, typeFlags: 3436, quantity: 2, name: 'Elixir' },
    { slot: 1, refObjId: 1001, typeFlags: 5484, quantity: 1, name: 'Powder' },
    { slot: 2, refObjId: 1002, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Favorite sword' },
    { slot: 3, refObjId: 15, typeFlags: 4332, quantity: 5, name: 'MP potion' },
    { slot: 4, refObjId: 1003, typeFlags: 108, quantity: 1, name: 'Other item' },
  ];
  gp.pose.x = 700; f.Settings.profile.hunt.center.x = 700;
  f.Hunt.start();
  // The death-return tests below exercise the death-location choice; the default is covered by its own test.
  c.deathReturn = 'death'; f.Town.deathPoint = { ...f.Settings.profile.hunt.center };
  return { ...f, pet };
}
test('a reverse phase whose game state never settles stops the trip instead of hanging', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('reverse');
  gp.inventoryPending = true;
  f.Town.tick(); assert.ok(f.Town.trip, 'a short busy state is waited out');
  f.advance(30000); f.Town.tick();
  assert.ok(f.Town.trip, 'still waiting after half a minute'); assert.match(f.Town.message, /settle before the return scroll/);
  f.advance(31000); f.Town.tick();
  assert.equal(f.Town.trip, null, f.Town.message); assert.equal(f.Hunt.running, false);
  assert.match(f.Town.message, /stayed busy for a full minute/);
});
test('a wrong saved arrival point is replaced by where the return scroll actually lands', () => {
  const f = townFixture(), c = f.Town.cfg(), gp = f.World.gp;
  f.Town.detect = () => ({ key: 'KT' });
  c.arrivalRadius = 500; c.arrival = { ...gp.pose, x: gp.pose.x + 760 };
  f.Town.begin(); const t = f.Town.trip; t.phase = 'recall-wait'; t.at = f.now ? f.now() : t.at; t.transition = true;
  t.scrollRequest = { slot: 13, ref: 200, quantity: 3, state: gp, accepted: true, at: t.at };
  f.World.gp.returnScroll = false; const here = { ...gp.pose };
  assert.equal(f.Town.tick(), true); assert.match(f.Town.message, /Waiting for arrival area: 76 m/);
  f.advance(1500); f.Town.tick(); assert.notDeepEqual(JSON.parse(JSON.stringify(c.arrival)), JSON.parse(JSON.stringify(here)), 'not yet: it must settle first');
  f.advance(1600); f.Town.tick();
  assert.equal(c.arrival.x, here.x); assert.notEqual(f.Town.trip, null, 'the trip carries on after the point is replaced');
  assert.equal(f.Town.trip.phase, 'walk-storage');
  const g = townFixture(); g.Town.detect = () => null; g.Town.cfg().arrival = { ...g.World.gp.pose, x: g.World.gp.pose.x + 760 };
  g.Town.begin(); g.Town.trip.phase = 'recall-wait'; g.Town.trip.transition = true; g.Town.trip.scrollRequest = { slot: 13, ref: 200, quantity: 3, state: g.World.gp, accepted: true, at: 0 };
  g.World.gp.returnScroll = false; g.Town.tick(); g.advance(4000); g.Town.tick();
  assert.equal(g.Town.cfg().arrival.x, g.World.gp.pose.x + 760, 'outside any known town the saved point is left alone');
});
test('a town can be chosen and set up from anywhere, with the arrival point where its return scroll lands', () => {
  const f = fixture(), c = f.Town.cfg();
  f.World.gp.pose = { regionId: 1, x: 100, y: 0, z: 100 };
  assert.equal(f.Town.autoSetup(false, 'KT') && c.arrival.regionId, 23687, 'chosen town is set up although the character is far away');
  assert.deepEqual([c.arrival.x, c.arrival.y, c.arrival.z], [1138, 250, 153], 'Hotan arrival is the recall spawn from the server data');
  assert.equal(c.storage.refObjId, 2083); assert.equal(f.Town.validate().includes('Save missing town services'), false);
  const other = f.Town.autoSetup(true, 'CH');
  assert.equal(other.town, 'Jangan'); assert.deepEqual([c.arrival.regionId, c.arrival.x, c.arrival.z], [25000, 969, 1369]); assert.equal(c.vendor.refObjId, 2005);
  for (const town of f.Town.towns) assert.ok(town.arrival && Number.isFinite(town.arrival.x), town.name + ' has an arrival point');
  assert.equal(f.Town.autoSetup(true, 'nowhere'), null);
});
test('automatic town setup detects the town and fills only what is missing', () => {
  const f = fixture(), c = f.Town.cfg(), at = (regionId, x, z) => ({ regionId, x, y: 243, z });
  assert.deepEqual(JSON.parse(JSON.stringify(f.Town.towns.map(t => t.name))), ['Constantinople', 'Donwhang', 'Hotan', 'Jangan', 'Samarkand']);
  f.World.gp.pose = at(23687, 1100, 600);
  assert.equal(f.Town.detect().name, 'Hotan'); assert.equal(f.Town.detect(at(25000, 900, 900)).name, 'Jangan');
  assert.equal(f.Town.detect(at(27244, 900, 400)).name, 'Samarkand', 'a town spread over three regions is recognised');
  assert.equal(f.Town.detect(at(1, 100, 100)), null);
  f.Hunt.running = true; assert.equal(f.Town.autoSetup(), null); assert.equal(c.arrival, null); f.Hunt.running = false;
  const done = f.Town.autoSetup();
  assert.equal(done.town, 'Hotan'); assert.deepEqual(JSON.parse(JSON.stringify(done.saved)), ['arrival point', 'warehouse', 'potion merchant', 'repair merchant']);
  assert.equal(c.arrival.regionId, 23687); assert.equal(c.storage.refObjId, 2083); assert.equal(c.vendor.refObjId, 2074);
  assert.equal(c.smith.refObjId, 2072); assert.equal(f.Town.validate().includes('Save missing town services'), false);
  for (const role of ['storage', 'vendor', 'smith']) {
    const npc = c[role].npc, spot = c[role];
    const gap = Math.hypot(spot.x - npc.x, spot.z - npc.z); assert.ok(gap >= 39 && gap <= 81, role + ' stands a few metres from the NPC');
    assert.equal(spot.regionId, npc.regionId);
  }
  c.vendor = { ...c.vendor, name: 'Mine' }; c.smith = null;
  assert.deepEqual(JSON.parse(JSON.stringify(f.Town.autoSetup().saved)), ['repair merchant']); assert.equal(c.vendor.name, 'Mine', 'saved services are kept');
  assert.equal(f.Town.autoSetup().saved.length, 0); assert.match(f.Town.message, /already saved/);
  assert.equal(f.Town.autoSetup(true).saved.length, 4); assert.equal(c.vendor.name, 'Hotan potion merchant');
  f.World.gp.pose = at(25000, 900, 900); const other = f.Town.autoSetup();
  assert.equal(other.town, 'Jangan'); assert.equal(other.saved.length, 4, 'an arrival point from another town replaces everything');
  assert.equal(c.arrival.regionId, 25000); assert.equal(c.gate, null, 'no statue is saved');
  f.World.gp.pose = at(1, 100, 100); const before = JSON.stringify(c); assert.equal(f.Town.autoSetup(), null); assert.equal(JSON.stringify(c), before);
  assert.match(f.Town.message, /no known town around you/);
});
test('town cycle recalls, confirms pet storage and purchases, repairs, reverses and resumes', () => {
  const f = townFixture(), gp = f.World.gp, commands = f.commands;
  f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  const stored = [], sold = [], buys = [], phases = [];
  let handled = 0;
  for (let n = 0; n < 140; n++) {
    f.Controller.tick();
    if (f.Town.trip) phases.push(f.Town.trip.phase);
    while (handled < commands.length) {
      const c = commands[handled++];
      if (c.reverseChoice !== undefined) {
        assert.deepEqual({ ...c }, { kind: 'item-use', slot: 14, reverseChoice: 2 }); gp.inventory.find(i => i.slot === 14).quantity--;
        f.bus.emit('phase', 'entering-world'); f.bus.emit('reset'); gp.pose.x = 700;
      } else if (c.kind === 'item-use') {
        assert.equal(c.slot, 13); gp.inventory.find(i => i.slot === 13).quantity--;
        f.bus.emit('phase', 'entering-world'); f.bus.emit('reset');
        gp.pose.x = 100; f.Navigation.install(navProduct());
      } else if (c.kind === 'move') gp.pose = { ...c.destination };
      else if (c.kind === 'select') {
        // Issue #114: the statue no longer carries the reverse bit 0x20000000.
        gp.target = c.gid; gp.targetCapabilities = {60:4,61:1,62:9,63:0xc0}[c.gid];
      } else if (c.kind === 'storage-open') gp.storage = { npc: c.gid, phase: 'open', capacity: 30, items: [] };
      else if (c.kind === 'cos-transfer') {
        const i = f.pet.inventory.find(i => i.slot === c.source);
        gp.inventory.push({ ...i, slot: c.destination }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== c.source);
      } else if (c.kind === 'storage-move') {
        const i = gp.inventory.find(i => i.slot === c.move.source);
        stored.push(i.refObjId); gp.storage.items.push({ ...i, slot: c.move.destination });
        gp.inventory = gp.inventory.filter(i => i.slot !== c.move.source);
      } else if (c.kind === 'shop-open') {
        gp.shop = { npc: c.gid, offers: [{ refObjId: 15, name: 'MP', tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: 15, typeFlags: 4332 }] }] };
        gp.shopCompletionRevision++;
      } else if (c.kind === 'shop-sell') {
        assert.equal(gp.shop.npc, 62);
        const item = gp.inventory.find(i => i.slot === c.slot);
        assert.ok(item, 'a sold pet item reached the bag'); assert.equal(c.quantity, item.quantity ?? 1);
        sold.push(item.refObjId); gp.inventory = gp.inventory.filter(i => i.slot !== c.slot);
      } else if (c.kind === 'shop-buy') { buys.push(c.quantity); gp.inventory.find(i => i.refObjId === 15).quantity += c.quantity; }
      else if (c.kind === 'shop-repair') gp.inventory.find(i => i.slot === 6).durability = 10;
      else if (c.kind === 'npc-close') { gp.target = 0; gp.shop = null; gp.storage = null; }
    }
    f.advance(600);
    if (!f.Town.trip && phases.includes('reverse-wait')) break;
  }
  assert.equal(f.Town.trip, null, f.Town.message); assert.equal(f.Hunt.running, true, f.Town.message);
  assert.deepEqual(stored, [1000]); assert.deepEqual(sold, [1001, 1003]); assert.deepEqual(buys, [49]);
  assert.equal(f.pet.inventory.length, 2); assert.equal(gp.inventory.find(i => i.slot === 6).durability, 10);
  assert.equal(commands.filter(c => c.kind === 'item-use').length, 2, 'the return scroll and the reverse scroll');
  assert.equal(commands.some(c => c.kind === 'travel-gate' || c.kind === 'select' && c.gid === 63), false, 'the statue is not used');
  assert.equal(phases.some(p => /gate/.test(p)), false);
  assert.match(f.Town.message, /complete/);
});
test('without a reverse scroll the town cycle still runs, skips the statue and walks back to hunt', () => {
  const f = townFixture(), gp = f.World.gp, commands = f.commands;
  gp.inventory = gp.inventory.filter(i => i.slot !== 14);
  f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  const phases = [];
  let handled = 0;
  for (let n = 0; n < 200; n++) {
    f.Controller.tick();
    if (f.Town.trip) phases.push(f.Town.trip.phase);
    while (handled < commands.length) {
      const c = commands[handled++];
      if (c.kind === 'item-use') {
        gp.inventory.find(i => i.slot === 13).quantity--;
        f.bus.emit('phase', 'entering-world'); f.bus.emit('reset');
        gp.pose.x = 100; f.Navigation.install(navProduct());
      } else if (c.kind === 'move') gp.pose = { ...c.destination };
      else if (c.kind === 'select') { gp.target = c.gid; gp.targetCapabilities = {60:4,61:1,62:9,63:0xc0}[c.gid]; }
      else if (c.kind === 'storage-open') gp.storage = { npc: c.gid, phase: 'open', capacity: 30, items: [] };
      else if (c.kind === 'cos-transfer') {
        const i = f.pet.inventory.find(i => i.slot === c.source);
        gp.inventory.push({ ...i, slot: c.destination }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== c.source);
      } else if (c.kind === 'storage-move') {
        const i = gp.inventory.find(i => i.slot === c.move.source);
        gp.storage.items.push({ ...i, slot: c.move.destination }); gp.inventory = gp.inventory.filter(i => i.slot !== c.move.source);
      } else if (c.kind === 'shop-open') {
        gp.shop = { npc: c.gid, offers: [{ refObjId: 15, name: 'MP', tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: 15, typeFlags: 4332 }] }] };
        gp.shopCompletionRevision++;
      } else if (c.kind === 'shop-sell') gp.inventory = gp.inventory.filter(i => i.slot !== c.slot);
      else if (c.kind === 'shop-buy') gp.inventory.find(i => i.refObjId === 15).quantity += c.quantity;
      else if (c.kind === 'shop-repair') gp.inventory.find(i => i.slot === 6).durability = 10;
      else if (c.kind === 'npc-close') { gp.target = 0; gp.shop = null; gp.storage = null; }
    }
    f.advance(600);
    if (phases.includes('leave') && !f.Town.trip && !f.WalkBack.active) break;
  }
  assert.equal(f.Town.trip, null, f.Town.message);
  assert.ok(phases.includes('leave'), 'the trip ends with the walk back');
  assert.equal(phases.some(p => /gate|reverse/.test(p)), false, 'the world statue is not visited');
  assert.equal(commands.some(c => c.kind === 'travel-gate'), false);
  assert.equal(commands.some(c => c.kind === 'select' && c.gid === 63), false);
  assert.equal(f.WalkBack.active, null, 'the walk reached the hunting spot');
  const center = f.Settings.profile.hunt.center;
  assert.ok(Math.hypot(gp.pose.x - center.x, gp.pose.z - center.z) <= 12, JSON.stringify(gp.pose));
  assert.equal(f.Hunt.running, true, 'hunting resumes on arrival');
});
test('Back to the hunting spot: Walk needs no world statue, never refills or spends reverse scrolls', () => {
  const f = townFixture(), c = f.Town.cfg(), gp = f.World.gp;
  assert.equal(f.botProfile({}).potion.restock.town.returnBy, 'reverse', 'the default keeps the reverse return');
  assert.equal(f.botProfile({ potion: { restock: { town: { returnBy: 'fly' } } } }).potion.restock.town.returnBy, 'reverse');
  assert.equal(f.botProfile({ potion: { restock: { town: { returnBy: 'walk' } } } }).potion.restock.town.returnBy, 'walk');
  c.returnBy = 'walk'; c.gate = null;
  assert.equal(f.Town.validate(), ''); assert.equal(f.Town.reverses(), false, 'a carried reverse scroll is kept, not used');
  assert.deepEqual([...f.Town.order(false)], ['storage', 'smith', 'vendor']);
  assert.equal(f.Town.closeNext('close-vendor'), 'leave');
  f.Town.begin(); f.Town.enter('buy'); gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.target = 61;
  gp.inventory = gp.inventory.filter(i => i.slot !== 14);
  gp.shop = { npc: 61, offers: [{ refObjId: 201, tab: 0, slot: 4, maxStack: 50, price: '50', currency: 1, previews: [{ refObjId: 201, typeFlags: 0x19ec }] }] };
  f.Town.buy(); assert.equal(f.commands.some(cmd => cmd.kind === 'shop-buy'), false, 'no reverse scroll is bought');
  assert.equal(f.Town.trip.phase, 'close-vendor');
});
test('reverse chosen but none carried: the vendor refill is tried, else the trip walks back instead of stopping', () => {
  const f = townFixture(), gp = f.World.gp;
  gp.inventory = gp.inventory.filter(i => i.slot !== 14);
  assert.equal(f.Town.validate(), ''); assert.equal(f.Town.validate(true), '', 'revival no longer needs a reverse scroll');
  assert.equal(f.Town.closeNext('close-vendor'), 'leave');
  f.Town.begin(); f.Town.enter('buy'); gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.target = 61;
  const offer = { refObjId: 201, tab: 0, slot: 4, maxStack: 50, price: '50', currency: 1, previews: [{ refObjId: 201, typeFlags: 0x19ec }] };
  gp.shop = { npc: 61, offers: [offer] }; f.Town.buy();
  assert.equal(f.commands.at(-1).kind, 'shop-buy'); assert.equal(f.commands.at(-1).slot, 4, 'a gold reverse offer is still used');
  gp.inventory.push({ slot: 14, refObjId: 201, typeFlags: 0x19ec, quantity: 2 });
  assert.equal(f.Town.closeNext('close-vendor'), 'reverse', 'with a bought reverse scroll the trip reverses');
  const g = townFixture(); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 14);
  g.Town.begin(); g.Town.enter('buy'); g.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50; g.World.gp.target = 61;
  g.World.gp.shop = { npc: 61, offers: [] }; g.Town.buy();
  assert.ok(g.Town.trip, g.Town.message); assert.equal(g.Town.trip.phase, 'close-vendor', 'no reverse offer is not an error');
});
test('the walk back leaves only after the final checks and stops clearly when it cannot start', () => {
  const ready = f => {
    const gp = f.World.gp; gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory.find(i => i.slot === 6).durability = 10;
    gp.inventory = gp.inventory.filter(i => i.slot !== 14); gp.pose.x = 100; f.Town.begin(); f.Town.enter('leave');
  };
  let f = townFixture(); ready(f); f.World.gp.inventory.find(i => i.slot === 6).durability = 5;
  f.Town.tick(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /Final supply, repair/);
  f = townFixture(); ready(f); f.World.gp.inventoryPending = true;
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'leave', 'waits for the inventory to settle');
  f = townFixture(); ready(f); f.Settings.profile.hunt.center = null;
  f.Town.tick(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /No saved hunting spot/);
  f = townFixture(); ready(f); f.World.gp.inventoryPending = false; f.Town.tick();
  assert.equal(f.Town.trip, null); assert.ok(f.WalkBack.active, f.Town.message); assert.equal(f.WalkBack.active.resume, true);
  assert.equal(f.Hunt.running, false, 'hunting waits for the arrival'); assert.match(f.Town.message, /walking back to the hunting spot/);
  assert.ok(f.Town.blocked(), 'no new trip starts during the walk');
});
test('a trapped-character recovery trip stops in town instead of walking back into the trap', () => {
  for (const setup of [f => f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 14), f => f.Town.cfg().returnBy = 'walk']) {
    const f = townFixture(), gp = f.World.gp; setup(f);
    gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory.find(i => i.slot === 6).durability = 10; gp.pose.x = 100;
    f.Town.begin(); f.Town.trip.recovery = true;
    assert.equal(f.Town.closeNext('close-smith'), 'leave');
    f.Hunt.running = true; f.Town.enter('leave'); f.Town.tick();
    assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.equal(f.WalkBack.active, null);
    assert.ok(f.notices.some(n => /Recovery town services completed/.test(n)), f.notices.join(' | '));
  }
});
test('resume hunting in town says it walks back when no reverse scroll is carried', () => {
  const f = townFixture(); f.Hunt.stop(); f.Town.detect = () => ({ key: 'KT' });
  f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 14);
  f.Settings.profile.hunt.center = { regionId: 1, x: 1500, y: 0, z: 100 }; f.World.gp.pose.x = 60;
  assert.equal(f.Controller.resumeHunting('Back in the game'), 'town');
  assert.ok(f.Town.trip, f.Town.message); assert.ok(f.notices.some(n => /then walking to the hunting spot/.test(n)), f.notices.join(' | '));
});
test('travel plans Hotan to a spot across the western river through the ferry, and walks when it can', () => {
  const f = fixture(), hotan = { regionId: 23687, x: 844, y: 0, z: 1055 }, spot = { regionId: 22388, x: 1130, y: 0, z: 1730 };
  const steps = f.Travel.plan(hotan, spot);
  assert.ok(steps, 'a route exists');
  assert.equal(steps.map(s => s.kind).join(), 'walk,hop,walk');
  const hop = steps[1];
  assert.ok([20, 21].includes(hop.from.id), 'boards a ferry on the Hotan bank (SN_ZONE_25031)');
  assert.ok([22, 23].includes(hop.to.id), 'lands on the western bank (SN_ZONE_25033)');
  assert.equal(hop.fee, 500); assert.equal(steps[0].to, hop.from.pose); assert.deepEqual(steps[2].to, spot);
  f.World.gp.progression.gold = '499';
  assert.equal(f.Travel.plan(hotan, spot), null, 'an unaffordable ferry is never planned');
  f.World.gp.progression.gold = '100000';
  const banned = new Set(['20>22', '20>23', '21>22', '21>23']), detour = f.Travel.plan(hotan, spot, banned);
  assert.ok(detour, 'another crossing further north is found');
  assert.equal(detour.some(s => s.kind === 'hop' && banned.has(s.from.id + '>' + s.to.id)), false, 'refused links stay out');
  assert.ok(detour.filter(s => s.kind === 'hop').length >= 2);
  assert.equal(f.Travel.begin(hotan, { ...hotan, x: 1500 }, false), false, 'a walkable spot stays a plain walk');
  f.Settings.profile.hunt.travel = false; assert.equal(f.Travel.begin(hotan, spot, false), false, 'switched off');
  assert.equal(f.Travel.nodes().get(11).label, 'the Hotan world statue', 'town statues are placed from the town table');
});
function travelFixture() {
  const f = fixture(); f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  const near = { regionId: 1, x: 300, y: 0, z: 100 }, far = { regionId: 5, x: 300, y: 0, z: 100 }, spot = { regionId: 5, x: 900, y: 0, z: 100 };
  f.Travel.places = new Map([[1, { id: 1, refObjId: 900, label: 'the teleporter', pose: near }], [2, { id: 2, refObjId: 901, label: 'the teleporter', pose: far }]]);
  f.Travel.links = () => [[1, 2, 500]];
  f.Travel.walkable = (a, b) => (a.regionId === 5) === (b.regionId === 5);
  f.Route.setAreas([]);
  f.World.ents.set(77, { gid: 77, kind: 'npc', refObjId: 900, regionId: 1, x: 310, y: 0, z: 100 });
  f.Settings.profile.hunt.center = { ...spot };
  return { ...f, near, far, spot };
}
test('both banks in one route area: a walk the long way round, or none, gives way to the ferry (live: Jangan, north into the Water Ghost Marshland)', () => {
  const f = travelFixture();
  f.Travel.walkable = () => true; // the route area's box holds both banks
  const walk = (route, opts) => { f.Travel.active = null; f.WalkBack.active = { destination: { ...f.spot }, resume: true, label: 'the hunting spot', ...opts }; return f.WalkBack.ferry(route); };
  assert.equal(walk({ length: 900, points: [{ ...f.spot }] }), false, 'a walk about as long as the straight line stays a walk');
  assert.equal(f.Travel.active, null);
  assert.equal(walk({ length: 60000, points: [{ ...f.spot }] }), true, 'a long detour takes the ferry');
  assert.equal(f.Travel.active.steps.map(x => x.kind).join(), 'walk,hop,walk');
  assert.equal(walk(null), true, 'no walk found at all: the ferry');
  let done = 0, failed = '';
  assert.equal(walk(null, { label: 'the Donwhang world statue', resume: false, onDone: () => done++, onFail: r => { failed = r; } }), true);
  const a = f.Travel.active;
  assert.equal(a.label, 'the Donwhang world statue');
  a.index = a.steps.length; f.Travel.next();
  assert.equal(done, 1, 'the caller hears of the arrival');
  walk(null, { onDone: () => {}, onFail: r => { failed = r; } }); f.Travel.fail('the ferry refused');
  assert.match(failed, /ferry refused/, 'and of a failure');
  f.Settings.profile.hunt.travel = false;
  assert.equal(walk(null), false, 'travel switched off: never');
});
test('real route data: the level 21 spot west of Jangan is reached by the China East Ferry, not on foot or by the statue', () => {
  const fs = require('fs'), path = require('path');
  const f = fixture(); f.World.gp.progression.gold = '100000';
  for (const m of f.Route.areas) f.Route.cache.set(m.name, f.Route.decode(fs.readFileSync(path.join(__dirname, 'navdata-lean', m.file)), m));
  const ch = f.Town.towns.find(t => t.key === 'CH');
  f.Town.cfg().arrival = { ...ch.arrival }; f.Settings.profile.leveling.on = true;
  const spot = f.Leveling.spot(21).center, walks = f.Travel.walks(ch.arrival, spot);
  assert.equal(walks.from(spot), Infinity, 'no walk joins Jangan and the spot, although one route area box holds both');
  const steps = f.Travel.plan(ch.arrival, spot, new Set(), walks);
  assert.equal(steps.map(x => x.kind === 'hop' ? x.from.id + '>' + x.to.id : x.kind).join(), 'walk,3>9,walk', 'the 500 gold ferry, not the 5000 gold statue');
  f.Leveling.current = null;
  const near = f.Leveling.spot(16).center;
  assert.equal(f.Travel.plan(ch.arrival, near, new Set(), f.Travel.walks(ch.arrival, near)).map(x => x.kind).join(), 'walk', 'a spot on foot stays a walk');
});
test('a walk to a place across the water (the leveling move) takes the ferry with its own handlers (live: Jangan to Donwhang walked into the river)', () => {
  const f = travelFixture();
  let done = 0, failed = '';
  assert.equal(f.WalkBack.startTo({ ...f.spot }, { label: 'the Donwhang world statue', onDone: () => done++, onFail: r => { failed = r; } }), true);
  assert.ok(f.Travel.active, 'the ferry trip starts, not a straight walk');
  assert.equal(f.Travel.active.label, 'the Donwhang world statue');
  assert.equal(f.WalkBack.active.label, 'the teleporter', 'it first walks to the ferry');
  f.Travel.active.index = f.Travel.active.steps.length; f.Travel.next();
  assert.equal(done, 1, 'the arrival reaches the caller');
  f.Travel.active = null; f.WalkBack.active = null;
  f.Trade.run = { stage: 'walk' };
  f.WalkBack.startTo({ ...f.spot }, { label: 'the trade merchant' });
  assert.equal(f.Travel.active, null, 'auto trade never takes the ferry');
  f.Trade.run = null;
});
test('with leveling on, a summoned pickup pet collects the drops, once; a pickup the player set up is kept', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  f.Settings.profile.leveling.on = true;
  assert.equal(P.collector, 'character');
  assert.equal(f.Leveling.petTick(), false, 'no pet out: nothing changes');
  pickupPet(f); P.collector = 'character';
  assert.equal(f.Leveling.petTick(), true);
  assert.equal(P.collector, 'pet', 'gold and gear go to the pet');
  P.collector = 'character';
  assert.equal(f.Leveling.petTick(), false, 'switched back by hand: it stays');
  const g = fixture(); g.World.charName = 'Tester'; g.Settings.profile.leveling.on = true; pickupPet(g);
  g.Settings.profile.hunt.pickup.collector = 'character'; g.Settings.profile.hunt.pickup.by = { gold: 'character' };
  assert.equal(g.Leveling.petTick(), false, 'a per-item choice is the player\'s');
  assert.equal(g.Settings.profile.hunt.pickup.collector, 'character');
});
test('travel walks to the teleporter, opens its menu, hops, walks on and resumes hunting', () => {
  const f = travelFixture(), gp = f.World.gp;
  f.WalkBack.start(true);
  assert.ok(f.Travel.active, f.notices.join(' | ')); assert.equal(f.WalkBack.active.label, 'the teleporter');
  gp.pose = { ...f.near }; f.Controller.tick();
  assert.equal(f.WalkBack.active, null); assert.equal(f.Travel.active.phase, 'select');
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'select'); assert.equal(f.commands.at(-1).gid, 77);
  gp.target = 77; gp.targetCapabilities = 0x80; gp.npcConversation = { gid: 77, phase: 'menu' };
  f.advance(1000); f.Controller.tick(); f.Controller.tick();
  const hop = f.commands.find(c => c.kind === 'travel-gate');
  assert.ok(hop, 'the portal request is sent'); assert.equal(hop.gid, 77); assert.equal(hop.type, 2); assert.equal(hop.target, 2);
  f.bus.emit('phase', 'entering-world'); assert.ok(f.Travel.active, 'the load screen is expected');
  f.World.phase = 'world'; gp.pose = { ...f.far }; f.advance(3000); f.Controller.tick();
  assert.ok(f.WalkBack.active, 'walks on from the landing'); assert.equal(f.WalkBack.active.label, 'the hunting spot');
  gp.pose = { ...f.spot }; f.Controller.tick();
  assert.equal(f.Travel.active, null); assert.equal(f.WalkBack.active, null); assert.equal(f.Hunt.running, true);
});
test('a refused or unanswered hop is left out; with no other way the trip stops with the reason', () => {
  let f = travelFixture(), gp = f.World.gp;
  f.WalkBack.start(true); gp.pose = { ...f.near }; f.Controller.tick(); f.Controller.tick();
  gp.target = 77; gp.targetCapabilities = 0x80; gp.npcConversation = { gid: 77, phase: 'menu' };
  f.Controller.tick(); f.Controller.tick(); assert.equal(f.Travel.active.phase, 'arrive');
  f.bus.emit('notice', { sequence: 1, key: 'UIIT_MSG_INTERACTION_FAIL_NOT_ENOUGH_MONEY' }); f.Controller.tick();
  assert.equal(f.Travel.active, null); assert.match(f.Travel.message, /not enough gold/); assert.equal(f.Hunt.running, false);
  f = travelFixture(); gp = f.World.gp;
  f.WalkBack.start(true); gp.pose = { ...f.near }; f.Controller.tick(); f.Controller.tick();
  gp.target = 77; gp.targetCapabilities = 0x80; gp.npcConversation = { gid: 77, phase: 'menu' };
  f.Controller.tick(); f.Controller.tick(); f.advance(16000); f.Controller.tick();
  assert.equal(f.Travel.active, null); assert.match(f.Travel.message, /no answer from the game/);
  f = travelFixture(); gp = f.World.gp;
  f.WalkBack.start(true); gp.pose = { ...f.near }; f.Controller.tick(); f.Controller.tick();
  gp.target = 77; gp.targetCapabilities = 0x01; f.Controller.tick();
  assert.equal(f.Travel.active, null); assert.match(f.Travel.message, /offers no teleport/);
  assert.equal(f.commands.some(c => c.kind === 'travel-gate'), false);
});
test('a world change during a travel walk, manual control or Stop end the trip without a hop', () => {
  let f = travelFixture();
  f.WalkBack.start(true); f.bus.emit('phase', 'entering-world');
  assert.equal(f.Travel.active, null); assert.equal(f.WalkBack.active, null); assert.match(f.Travel.message, /unexpected travel/);
  f = travelFixture(); f.WalkBack.start(true); f.World.gp.pose = { ...f.near }; f.Controller.tick();
  f.Manual.lastAt = 123; f.Controller.tick(); assert.equal(f.Travel.active, null); assert.match(f.Travel.message, /manual control/);
  f = travelFixture(); f.WalkBack.start(true); f.World.gp.pose = { ...f.near }; f.Controller.tick();
  f.toggleBot(); assert.equal(f.Travel.active, null); assert.equal(f.Hunt.running, false);
  f = travelFixture(); f.WalkBack.start(true);
  f.AutoStart.entry = { at: 0 }; f.Settings.profile.hunt.autoStart = true; f.AutoStart.tick();
  assert.equal(f.AutoStart.entry, null, 'auto-start never starts the bot during a trip');
  assert.ok(f.Travel.active);
});
test('abnormal pill restocking uses only the strongest universal pill and preserves existing profiles', () => {
  const f = fixture(), r = f.Restock.cfg();
  assert.equal(r.cure.on, false); assert.equal(r.cure.target, 50);
  f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ potion: { restock: { mp: { target: 1000 } } } }));
  f.Settings.importOriginal();
  assert.equal(f.Restock.cfg().mp.target, 1000); assert.equal(f.Restock.cfg().cure.on, false);
  assert.equal(f.Restock.cfg().cure.target, 50);
  const current = f.Restock.cfg();
  Object.assign(current.cure, { on: true, low: 10, target: 100 });
  Object.assign(current.cure, { on: true, refObjId: 55, low: 10, target: 100 });
  assert.equal(f.Restock.supplies().find(s => s.kind === 'cure').refObjId, 58);
  assert.equal(f.Town.supplies().find(s => s.kind === 'cure').refObjId, 58);
  const offer = refObjId => ({ refObjId, previews: [{ refObjId, typeFlags: 12652 }] });
  assert.equal(f.Restock.offerKind(offer(58)), 'cure');
  for (const ref of [55, 56, 57, 10371]) assert.equal(f.Restock.offerKind(offer(ref)), '');
  assert.equal(f.Restock.offerKind({ ...offer(58), currency: 2 }), '');
  assert.equal(f.Restock.offerKind({ ...offer(58), contents: [{ refObjId: 58, quantity: 10 }] }), '');
});

test('town refills best abnormal pills by exact missing amount and waits for settlement', () => {
  const f = townFixture(), gp = f.World.gp;
  gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  gp.inventory.push({ slot: 20, refObjId: 58, typeFlags: 12652, quantity: 40 });
  Object.assign(f.Restock.cfg().cure, { on: true, low: 10, target: 50 });
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [{ refObjId: 58, tab: 0, slot: 7, maxStack: 50, price: '260', previews: [{ refObjId: 58, typeFlags: 12652 }] }] };
  f.Town.buy(); assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'shop-buy', tab: 0, slot: 7, quantity: 10 });
  f.advance(1000); f.Town.buy(); assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
  gp.inventory.find(i => i.refObjId === 58).quantity = 50; f.Town.buy();
  assert.equal(f.Town.trip.phase, 'close-vendor'); assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
});

test('town refuses cheaper pills and insufficient gold without a substitute purchase', () => {
  for (const cheapOnly of [true, false]) {
    const f = townFixture(), gp = f.World.gp;
    gp.inventory.find(i => i.refObjId === 15).quantity = 50;
    Object.assign(f.Restock.cfg().cure, { on: true, low: 10, target: 50 });
    f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
    const ref = cheapOnly ? 57 : 58;
    gp.shop = { npc: 61, offers: [{ refObjId: ref, tab: 0, slot: 7, maxStack: 50, price: '260', previews: [{ refObjId: ref, typeFlags: 12652 }] }] };
    if (!cheapOnly) gp.progression.gold = '1';
    f.Town.buy(); assert.equal(f.commands.some(c => c.kind === 'shop-buy'), false); assert.equal(f.Town.trip, null);
    assert.match(f.Town.message, cheapOnly ? /Special Universal Pill/ : /gold/);
  }
});

test('walking restock triggers on low best pills and never repeats a partially confirmed purchase', () => {
  const f = fixture(), r = f.Restock.cfg(), gp = f.World.gp;
  r.enabled = true; r.hp.on = r.mp.on = false;
  Object.assign(r.cure, { on: true, low: 10, target: 50 });
  r.vendor = { gid: 7, refObjId: 99, name: 'Merchant', kind: 'npc', regionId: 1, x: 100, y: 0, z: 100 };
  r.route = [{ ...r.vendor }, { ...r.vendor, x: 140 }]; f.World.ents.set(7, r.vendor);
  f.Restock.tick(); assert.ok(f.Restock.trip); assert.equal(f.Restock.trip.supplies[0].refObjId, 58);
  f.Restock.trip.phase = 'buy'; gp.target = 7;
  gp.shop = { npc: 7, offers: [{ refObjId: 58, tab: 0, slot: 7, maxStack: 50, price: '260', previews: [{ refObjId: 58, typeFlags: 12652 }] }] };
  f.Restock.tick(); assert.equal(f.commands.at(-1).quantity, 50);
  gp.inventory = [{ slot: 13, refObjId: 58, typeFlags: 12652, quantity: 1 }];
  f.advance(600); f.Restock.tick(); assert.ok(f.Restock.trip.pending);
  assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
  gp.inventory[0].quantity = 50; f.Restock.tick(); assert.equal(f.Restock.trip.phase, 'return');
  assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
  assert.equal(f.commands.at(-1).kind, 'npc-close');
});

test('best pills participate in low-stock, full-bag and revival town trips with shared targets', () => {
  for (const mode of ['low', 'full', 'revival']) {
    const f = townFixture(), gp = f.World.gp; f.pet.inventory = [];
    gp.inventory.find(i => i.refObjId === 15).quantity = 50;
    Object.assign(f.Restock.cfg().cure, { on: true, low: 10, target: 100 });
    if (mode === 'full') f.World.freeBagSlots = () => 1;
    assert.equal(f.Town.reason(), mode === 'full' ? 'character bag nearly full' : 'potions running low');
    f.Town.begin(mode === 'revival');
    assert.ok(f.Town.trip); const supply = f.Town.trip.supplies.find(s => s.kind === 'cure');
    assert.equal(supply.refObjId, 58); assert.equal(supply.target, 100);
    f.Restock.cfg().cure.target = 200; assert.equal(supply.target, 100);
    assert.equal(f.Town.disposable({ refObjId: 58, typeFlags: 12652 }), false);
  }
});

test('town preflight stops before consuming scrolls when setup, scrolls or gold are missing', () => {
  for (const change of [f => f.Town.cfg().smith = null, f => f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 13),
      f => f.World.gp.progression.gold = '0']) {
    const f = townFixture(); change(f); f.Town.tick();
    assert.equal(f.Hunt.running, false); assert.equal(f.Town.trip, null);
    assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  }
});
test('town cycle is opt-in, hunting-only and overrides walking restock without recording', () => {
  const f = townFixture(); f.Restock.cfg().enabled = true;
  f.Town.cfg().enabled = false; assert.equal(f.Town.tick(), false);
  f.Town.cfg().enabled = true; f.Hunt.stop(); assert.equal(f.Town.tick(), false);
  f.Hunt.start(); f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.pet.inventory = []; f.Hunt.tick(); assert.equal(f.Restock.trip, null); assert.equal(f.Hunt.running, true);
  f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 5;
  f.Town.tick(); f.advance(600); f.Town.tick(); f.advance(100); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'recall-wait');
});
test('town trip started while already in town never uses a return scroll', () => {
  const f = townFixture(); f.Hunt.start();
  f.Town.detect = () => ({ key: 'town' });
  f.Town.begin();
  assert.ok(f.Town.trip, 'the trip starts');
  assert.ok(f.Town.trip.phase.startsWith('walk-'), 'goes straight to the services');
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  f.Town.cancel();
  f.World.gp.inventory = f.World.gp.inventory.filter(i => i.typeFlags !== 0x09ec);
  f.Town.begin(); assert.ok(f.Town.trip, 'no return scroll needed in town');
});
test('town trip started in town returns to the hunt, not the town', () => {
  const f = townFixture(); f.Hunt.start(); f.Town.detect = () => ({ key: 'town' });
  const hunt = { ...f.Hunt.cfg().center }; f.Town.lastScrollPoint = null;
  f.Town.begin();
  assert.deepEqual({ x: f.Town.trip.origin.x, y: f.Town.trip.origin.y }, { x: hunt.x, y: hunt.y }, 'return target is the hunt point');
  assert.equal(f.Town.trip.inTown, true);
  f.Town.enter('reverse-wait'); f.Town.phase('entering-world'); f.World.gp.pose = { ...f.World.gp.pose, x: hunt.x, y: hunt.y };
  f.Town.tick(); assert.equal(f.Town.trip, null, f.Town.message);
  const g = townFixture(); g.Hunt.start(); g.Town.detect = () => ({ key: 'town' }); g.Town.lastScrollPoint = { ...g.World.pose(), x: 1500 };
  g.Town.begin(); assert.equal(g.Town.trip.origin.x, 1500, 'uses the remembered scroll point');
  g.Hunt.cfg().center = null; g.Town.cancel(); g.Town.lastScrollPoint = null; g.Town.begin();
  assert.equal(g.Town.trip, null); assert.match(g.Town.message, /hunting/);
});
test('pet storage protects supplies, keep names and items with missing metadata', () => {
  const f = townFixture(); f.Town.cfg().store.others = true;
  for (const item of [...f.World.items(), f.pet.inventory[2], f.pet.inventory[3], { name: 'Unknown', refObjId: 123 }]) assert.equal(f.Town.eligible(item), false);
  assert.equal(f.Town.eligible(f.pet.inventory[0]), true);
  assert.equal(f.Town.eligible({ refObjId: 24198, typeFlags: 3820 }), false);
  f.Town.cfg().store.elixirs = false; assert.equal(f.Town.eligible(f.pet.inventory[0]), true, 'Legacy category switches cannot store other items or sell elixirs');
  assert.equal(f.Town.eligible(f.pet.inventory[1]), false);
});
test('the pet status says why drops in view are not collected', () => {
  const f = fixture(); pickupPet(f, 7); f.Hunt.running = true;
  assert.match(f.Diagnostics.pet(), /waiting for eligible drops\. No drops in view/);
  const near = f.drop(40, 3436); near.x = 110; f.Loot.preset('all');
  const far = f.drop(41, 3436); far.x = 5000; f.Settings.profile.hunt.center = null;
  const off = f.drop(42, 2284); off.x = 112; f.Settings.profile.hunt.pickup.potions = false;
  const foreign = f.drop(43, 3436); foreign.x = 114; foreign.groundItem.ownerJid = 999;
  const text = f.Diagnostics.pet();
  assert.match(text, /Drops in view: 4, ready to collect: 1\./); assert.match(text, /1: not wanted by your Loot settings \(1 potions #101\)/);
  assert.match(text, /1: too far from you/); assert.match(text, /1: it belongs to another player/);
  assert.equal(f.Loot.whyNot(near), ''); assert.equal(f.Loot.choose()?.gid, 40, 'whyNot agrees with the drop choose() takes');
  f.Settings.profile.hunt.pickup.finishFight = true; f.Settings.profile.hunt.pickup.afterKillOnly = true;
  assert.equal(f.Loot.whyNot(near), '', 'finish-fight never blocks the pet');
});
test('party members and their pets do not make a monster another player\'s target', () => {
  const f = fixture(); f.World.gp.social = { localName: 'Me', members: [{ id: 5, name: 'Mate' }, { id: 1, name: 'Me' }] };
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Wolf', regionId: 1, x: 120, y: 0, z: 100, attackFlags: 16, appearanceState: [0] });
  f.World.ents.set(5, { gid: 5, kind: 'player', name: 'Mate' }); f.World.ents.set(6, { gid: 6, kind: 'player', name: 'Stranger' });
  f.World.ents.set(7, { gid: 7, kind: 'cos', ownerGid: 5, name: 'Pet' }); f.World.ents.set(8, { gid: 8, kind: 'cos', ownerGid: 6, name: 'Pet' });
  const cast = caster => f.World.onCast({ caster, target: 30, results: [{ target: 30 }] });
  cast(5); assert.equal(f.World.hitByOthers.has(30), false, 'a party member');
  cast(7); assert.equal(f.World.hitByOthers.has(30), false, 'a party member\'s pet');
  cast(6); assert.equal(f.World.hitByOthers.has(30), true, 'a stranger still counts');
  f.World.hitByOthers.clear(); cast(8); assert.equal(f.World.hitByOthers.has(30), true, 'a stranger\'s pet still counts');
  const stamp = f.World.hitByOthers.get(30); f.advance(1000); cast(5); assert.equal(f.World.hitByOthers.get(30), stamp, 'a member does not refresh a stranger\'s mark');
  f.Hunt.running = true; f.Hunt.state = 'search'; f.World.hitByOthers.clear(); cast(5);
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'the monster the party is fighting can be chosen');
});
function nearbyFixture() {
  const f = fixture();
  f.World.gp.social = { localName: 'Me', members: [{ id: 5, name: 'Mate' }, { id: 1, name: 'Me' }] };
  const player = (gid, name, x) => f.World.ents.set(gid, { gid, kind: 'player', name, regionId: 1, x, y: 0, z: 100 });
  player(5, 'Mate', 110);
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Wolf', regionId: 1, x: 120, y: 0, z: 100, attackFlags: 16, appearanceState: [0] });
  f.Nearby.init();
  return { f, player };
}
test('nearby lists the nearest non-party players within the alert radius', () => {
  const { f, player } = nearbyFixture(); player(6, 'Near', 130); player(7, 'Far', 200); player(8, 'Out', 400);
  const s = f.Nearby.snapshot();
  assert.equal(s.total, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(s.players)), [{ name: 'Near', m: 3 }, { name: 'Far', m: 10 }]);
  assert.equal(s.attacker, null);
});
test('nearby names a stranger fighting the current target', () => {
  const { f, player } = nearbyFixture(); f.World.gp.target = 30; player(6, 'Stranger', 150);
  f.World.onCast({ caster: 6, target: 30, results: [{ target: 30 }] });
  assert.equal(f.Nearby.snapshot().attacker, 'Stranger');
});
test('nearby does not name a party member fighting the current target', () => {
  const { f } = nearbyFixture(); f.World.gp.target = 30;
  f.World.onCast({ caster: 5, target: 30, results: [{ target: 30 }] });
  assert.equal(f.Nearby.snapshot().attacker, null);
});
test('nearby forgets an attacker older than eight seconds', () => {
  const { f, player } = nearbyFixture(); f.World.gp.target = 30; player(6, 'Stranger', 150);
  f.World.onCast({ caster: 6, target: 30, results: [{ target: 30 }] });
  assert.equal(f.Nearby.snapshot().attacker, 'Stranger');
  f.advance(9000);
  assert.equal(f.Nearby.snapshot().attacker, null);
});
test('nearby clears every attacker on a world reset', () => {
  const { f, player } = nearbyFixture(); f.World.gp.target = 30; player(6, 'Stranger', 150);
  f.World.onCast({ caster: 6, target: 30, results: [{ target: 30 }] });
  f.bus.emit('reset');
  assert.equal(f.Nearby.snapshot().attacker, null);
});
test('nearby reports no attacker when nothing is targeted', () => {
  const { f, player } = nearbyFixture(); player(6, 'Stranger', 150);
  f.World.onCast({ caster: 6, target: 30, results: [{ target: 30 }] });
  assert.equal(f.World.target(), null);
  assert.equal(f.Nearby.snapshot().attacker, null);
});
test('nearby tolerates a missing pose', () => {
  const { f, player } = nearbyFixture(); player(6, 'Stranger', 150);
  f.World.pose = () => null;
  assert.deepEqual(JSON.parse(JSON.stringify(f.Nearby.snapshot())), { total: 0, players: [], attacker: null });
});
test('the anti-KS scope can spare every monster but normal and champion', () => {
  const f = fixture();
  f.Settings.profile.hunt.classes.party = true; f.Settings.profile.hunt.classes.elite = true;
  const mob = (gid, rarity, aux = 0) => f.World.ents.set(gid, { gid, kind: 'monster', name: 'Mob' + gid, regionId: 1, x: 100 + gid, y: 0, z: 100, rarity, rarityAuxIcon: aux, level: 5, attackFlags: 16, appearanceState: [0] }).get(gid);
  mob(30, 0); mob(31, 1); mob(32, 4); mob(33, 0, 1); mob(34, 6);
  for (const gid of [30, 31, 32, 33, 34]) f.World.hitByOthers.set(gid, f.World.simNow());
  f.Hunt.running = true; f.Hunt.state = 'search';
  assert.equal(f.Hunt.chooseTarget(), null, 'the default scope skips every monster another player fights');
  f.Settings.profile.hunt.avoidKsScope = 'minor';
  assert.equal(f.Hunt.chooseTarget()?.gid, 32, 'the giant is taken even while someone else fights it');
  f.World.ents.delete(32);
  assert.equal(f.Hunt.chooseTarget()?.gid, 33, 'a party monster too');
  f.World.ents.delete(33);
  assert.equal(f.Hunt.chooseTarget()?.gid, 34, 'an elite too');
  f.World.ents.delete(34);
  assert.equal(f.Hunt.chooseTarget(), null, 'normal and champion monsters stay skipped');
  assert.match(f.Diagnostics.noTarget(), /2: another player is fighting it/, 'the skipped count still explains it');
  f.Settings.profile.hunt.avoidKs = false;
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'the switch off still disables the filter entirely');
});
test('giant and party monsters stay fair game unless the kill can no longer be won', () => {
  const f = fixture(), H = f.Settings.profile.hunt;
  H.classes.party = true; H.classes.elite = true; H.avoidKsScope = 'minor';
  const mob = (gid, rarity, aux = 0) => f.World.ents.set(gid, { gid, kind: 'monster', name: 'Mob' + gid, regionId: 1, x: 100 + gid, y: 0, z: 100, rarity, rarityAuxIcon: aux, level: 5, attackFlags: 16, appearanceState: [0] }).get(gid);
  mob(30, 4); mob(31, 0, 1); mob(32, 6); mob(33, 0);
  for (const gid of [30, 31, 32, 33]) f.World.hitByOthers.set(gid, f.World.simNow());
  f.World.gp.vitals.push({ gid: 33, hp: 90, maxHp: 100 });
  f.Hunt.running = true; f.Hunt.state = 'search';
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'an engaged giant with unknown HP is still taken');
  f.World.gp.vitals.push({ gid: 30, hp: 60, maxHp: 100 });
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'at 60% the kill can still be won');
  f.World.gp.vitals.find(v => v.gid === 30).hp = 50;
  assert.equal(f.Hunt.chooseTarget()?.gid, 31, 'at exactly the 50% cutoff the giant is spared');
  f.World.gp.vitals.find(v => v.gid === 30).hp = 10;
  assert.equal(f.Hunt.chooseTarget()?.gid, 31, 'a nearly finished giant is spared');
  f.World.gp.vitals.push({ gid: 31, hp: 30, maxHp: 100 });
  assert.equal(f.Hunt.chooseTarget()?.gid, 32, 'a low party monster is spared too');
  f.World.gp.vitals.push({ gid: 32, hp: 10, maxHp: 100 });
  assert.equal(f.Hunt.chooseTarget()?.gid, 32, 'an engaged elite is never spared by the cutoff');
  H.avoidKsBelow = 0;
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'the cutoff off restores the old behaviour');
  f.World.ents.delete(32);
  assert.equal(f.Hunt.chooseTarget()?.gid, 30, 'the old behaviour also holds for the party monster');
  H.avoidKsBelow = 50;
  assert.equal(f.Hunt.chooseTarget(), null, 'a normal monster stays skipped by the scope whatever its HP');
  H.avoidKsScope = 'all';
  assert.equal(f.Hunt.chooseTarget(), null, 'the full scope still skips everything engaged');
  assert.equal(f.botProfile({ hunt: { avoidKsBelow: 999 } }).hunt.avoidKsBelow, 50, 'the cutoff is capped at 50');
  assert.equal(f.botProfile({ hunt: { avoidKsBelow: -3 } }).hunt.avoidKsBelow, 0, 'and never below zero');
});
test('the imbue is renewed as it runs out, ahead of skills and normal attacks', () => {
  const setup = (change = {}) => {
    const f = combatFixture();
    f.World.rebuildCatalog([{ id: 500, group: 50, level: 1, name: 'Slash', targetRequired: true, mp: 5, cooldownGroup: 0 },
      { id: 501, group: 51, level: 1, name: 'Imbue', targetRequired: false, mp: 5, cooldownGroup: 0 }]);
    f.World.applyGameplay({ ...f.World.gp, skills: [500, 501], target: 30 });
    f.Settings.profile.macro.imbue = { id: 501, group: 51 }; f.Settings.profile.macro.imbueBeforeAttack = true;
    Object.assign(f.Settings.profile.macro, change); return f;
  };
  const first = f => f.commands.find(c => c.kind === 'skill')?.skillId;
  let f = setup(); f.World.buffRemaining = () => 300; f.Combat.fight(f.World.ents.get(30));
  assert.equal(first(f), 501, 'about to run out, so the imbue goes first');
  f = setup(); f.World.buffRemaining = () => 2500; f.Combat.fight(f.World.ents.get(30)); assert.equal(first(f), 500, 'time left (its cooldown is as long): the attack skill goes first');
  f = setup(); f.World.buffRemaining = () => -1; f.Combat.fight(f.World.ents.get(30)); assert.equal(first(f), 501, 'an expired imbue is cast first');
  f = setup(); f.Settings.profile.macro.rotations.normal = []; f.World.buffRemaining = () => 300; f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(f.commands.map(c => c.kind), ['skill'], 'with no rotation skill the imbue is renewed before a normal attack'); assert.equal(first(f), 501);
  f = setup(); f.Settings.profile.macro.rotations.normal = []; f.World.buffRemaining = () => 9000; f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(f.commands.map(c => c.kind), ['attack']);
  // No answer yet: the game still shows the old timer, so the imbue is not sent again into its cooldown.
  f = setup(); f.World.buffRemaining = () => 300; f.Combat.fight(f.World.ents.get(30));
  const imbues = () => f.commands.filter(c => c.skillId === 501).length;
  f.advance(500); f.World.gp = { ...f.World.gp }; f.Combat.fight(f.World.ents.get(30));
  assert.equal(imbues(), 1, 'an unanswered imbue is not resent while the old one still shows time left');
  assert.equal(f.commands.at(-1).skillId, 500, 'the rotation goes on meanwhile');
  f.advance(1500); f.World.gp = { ...f.World.gp }; f.Combat.fight(f.World.ents.get(30));
  assert.equal(imbues(), 2, 'it is retried once the wait is over');
});
test('an imbue that comes back during another skill\'s cast is used at once, before that skill releases', () => {
  const setup = (rem, sinceCast = 1000) => {
    const f = combatFixture();
    f.World.rebuildCatalog([{ id: 500, group: 50, level: 1, name: 'Slash', targetRequired: true, mp: 5, cooldownGroup: 0 },
      { id: 501, group: 51, level: 1, name: 'Imbue', targetRequired: false, mp: 5, cooldownGroup: 0 }]);
    f.World.applyGameplay({ ...f.World.gp, skills: [500, 501], target: 30,
      casts: [{ caster: 1, skill: 500, receivedAtMs: 100000 - sinceCast }] });
    f.Settings.profile.macro.imbue = { id: 501, group: 51 }; f.Settings.profile.macro.imbueBeforeAttack = true;
    f.Combat.lastCastAt = 100000 - sinceCast; f.World.buffRemaining = () => rem; return f;
  };
  let f = setup(-1); assert.equal(f.World.isCasting(), true); f.Combat.fight(f.World.ents.get(30));
  assert.deepEqual(f.commands.map(c => c.skillId), [501], 'the imbue ran out mid-cast: it is cast without waiting');
  f = setup(300); f.Combat.fight(f.World.ents.get(30)); assert.deepEqual(f.commands.map(c => c.skillId), [501], 'about to run out');
  f = setup(2500); f.Combat.fight(f.World.ents.get(30));
  assert.equal(f.commands.length, 0, 'with time left it waits: a cooldown the game has not shown yet would only earn refusals');
  f = setup(-1, 100); f.Combat.fight(f.World.ents.get(30)); assert.equal(f.commands.length, 0, 'not on top of the skill just sent');
  f = setup(-1); f.Settings.profile.macro.imbueBeforeAttack = false; f.Combat.fight(f.World.ents.get(30)); assert.equal(f.commands.length, 0);
  f = setup(-1); f.Combat.fight(f.World.ents.get(30)); f.advance(500); f.World.gp = { ...f.World.gp }; f.Combat.fight(f.World.ents.get(30));
  assert.equal(f.commands.length, 1, 'no other skill is sent while the cast is still running');
});
test('the Discord invite is real and the update notice shows once per version', () => {
  const f = fixture(), invite = /^https:\/\/discord\.gg\/[\w-]+$/;
  assert.match(source.match(/const DISCORD_URL = '([^']+)'/)?.[1], invite); assert.doesNotMatch(source, /INVITE-CODE/);
  assert.equal(f.Updates.announce(), true); assert.match(f.notices.at(-1), /Welcome/);
  assert.equal(f.Updates.announce(), false); assert.equal(f.notices.length, 1, 'shown once');
  f.storage.set('sroBotLean:v1:seenVersion', JSON.stringify('0.0.1')); assert.equal(f.Updates.announce(), true); assert.match(f.notices.at(-1), /Updated to/);
  f.storage.delete('sroBotLean:v1:seenVersion'); f.storage.set('sroBotLean:v1:profile:default', JSON.stringify({}));
  assert.equal(f.Updates.announce(), true); assert.match(f.notices.at(-1), /Updated to/, 'an existing install is not welcomed as new');
});
test('after an update the patch notes of every version since the last one open once; a new install is welcomed', () => {
  const version = source.match(/const VERSION = '([\d.]+)'/)[1];
  const setup = (seen, profile = true) => {
    const f = fixture(), shown = [];
    f.UI.showNotes = notes => { shown.push(Array.from(notes, n => n.version)); return true; };
    if (seen !== undefined) f.storage.set('sroBotLean:v1:seenVersion', JSON.stringify(seen));
    if (profile) f.storage.set('sroBotLean:v1:profile:default', JSON.stringify({}));
    return { f, shown };
  };
  const notes = vm.runInNewContext(source.match(/const RELEASE_NOTES = (\[[^\n]+\]);/)[1]);
  assert.equal(notes[0].version, version, 'the installed version has built-in notes');
  assert.ok(notes.every(n => n.title && n.items.length && n.items.every(i => typeof i === 'string' && i)), 'every release has a title and items');
  const all = Array.from(notes, n => n.version), [latest, previous] = all;
  assert.ok(previous, 'notes of the previous version are kept too');
  let { f, shown } = setup('0.0.1');
  assert.equal(f.Updates.announce(), true); assert.deepEqual(shown, [all], 'skipped versions are included, newest first');
  assert.equal(f.notices.length, 0, 'no Discord toast when the notes open');
  assert.equal(f.Updates.announce(), false); assert.equal(shown.length, 1, 'once per version');
  ({ f, shown } = setup(previous)); f.Updates.announce(); assert.deepEqual(shown, [[latest]]);
  ({ f, shown } = setup(undefined)); f.Updates.announce(); assert.deepEqual(shown, [[latest]], 'an install without a stored version sees this version only');
  ({ f, shown } = setup('garbage')); f.Updates.announce(); assert.deepEqual(shown, [[latest]]);
  ({ f, shown } = setup(undefined, false)); f.Updates.announce(); assert.deepEqual(shown, []); assert.match(f.notices.at(-1), /Welcome/, 'a new install gets no patch notes');
  ({ f, shown } = setup('9.0.0')); f.Updates.announce(); assert.deepEqual(shown, []); assert.match(f.notices.at(-1), /Updated to/, 'a downgrade has no notes to show');
  assert.equal(f.Updates.newer('1.2.10', '1.2.9'), true); assert.equal(f.Updates.newer('1.2.9', '1.2.10'), false); assert.equal(f.Updates.newer('x', '1.0.0'), false);
});
test('the Discord news notice shows once, waits for the mount and the patch notes, and is seen only when closed', () => {
  const setup = () => {
    const f = fixture(), state = { shown: 0, seen: null, mounted: true };
    f.UI.showNews = onSeen => { if (!state.mounted) return false; state.shown++; state.seen = onSeen; f.UI.newsBox = { hidden: false }; return true; };
    return { f, state, close() { f.UI.newsBox.hidden = true; state.seen(); } };
  };
  const key = 'sroBotLean:v1:seenNews';
  let { f, state, close } = setup();
  assert.equal(f.Updates.news(), true); assert.equal(state.shown, 1);
  assert.equal(f.Updates.news(), false); assert.equal(state.shown, 1, 'no second window');
  assert.equal(f.storage.has(key), false, 'not seen until closed');
  close(); assert.equal(JSON.parse(f.storage.get(key)), 'headless-client-2026-12');
  assert.equal(f.Updates.news(), false); assert.equal(state.shown, 1, 'seen: not shown again');
  ({ f, state } = setup()); f.storage.set(key, JSON.stringify('headless-client-2026-12'));
  assert.equal(f.Updates.news(), false); assert.equal(state.shown, 0, 'already seen in an earlier session');
  ({ f, state } = setup()); f.storage.set(key, JSON.stringify('older')); assert.equal(f.Updates.news(), true, 'an older id does not count');
  ({ f, state } = setup()); state.mounted = false;
  assert.equal(f.Updates.news(), false); assert.equal(f.storage.has(key), false, 'before mount: not marked seen');
  assert.equal(f.timers.at(-1).ms, 4000); f.Updates.news(); assert.equal(f.timers.filter(t => t.ms === 4000).length, 1, 'one retry timer');
  state.mounted = true; f.timers.at(-1).fn(); assert.equal(state.shown, 1, 'shown after the mount');
  ({ f, state, close } = setup()); f.UI.notesBox = { hidden: false };
  assert.equal(f.Updates.news(), false); assert.equal(state.shown, 0, 'waits while the patch notes are open');
  f.UI.notesBox.hidden = true; f.timers.at(-1).fn(); assert.equal(state.shown, 1, 'shown after they close');
  ({ f, state, close } = setup()); f.Updates.news();
  f.win.localStorage.setItem = () => { throw new Error('quota'); };
  close(); assert.equal(f.Updates.news(), false); assert.equal(state.shown, 1, 'no reappearance when the write fails');
  ({ f } = setup()); f.Updates.start(); assert.ok(f.timers.some(t => t.ms === 8000), 'start schedules the notice');
});
test('the news window: Join Discord, Not now and the close button all mark it seen', () => {
  const node = () => { const n = { children: [], style: {}, hidden: false, listeners: {}, textContent: '', className: '',
    classList: { add() {} }, setAttribute() {}, remove() {}, getBoundingClientRect: () => ({ left: 500, right: 800, top: 10, width: 300, height: 100 }),
    append(...c) { n.children.push(...c); }, addEventListener(k, fn) { n.listeners[k] = fn; } }; return n; };
  const all = n => [n, ...n.children.flatMap(all)];
  for (const which of ['Join Discord', 'Not now', '×']) {
    const f = fixture({ createElement: node }), opened = [];
    f.UI.root = node(); f.UI.root.host = node(); f.UI.dragBy = () => {}; f.UI.fitWindow = () => {}; f.UI.front = () => {};
    f.win.open = (...a) => opened.push(a);
    assert.equal(f.Updates.news(), true);
    const buttons = all(f.UI.newsBox).filter(n => n.listeners.click);
    assert.deepEqual(buttons.map(n => n.textContent), ['×', 'Join Discord', 'Not now']);
    assert.match(all(f.UI.newsBox).map(n => n.textContent).join('|'), /^News\||\|News\|/);
    assert.equal(f.storage.has('sroBotLean:v1:seenNews'), false);
    buttons.find(n => n.textContent === which).listeners.click();
    assert.equal(f.UI.newsBox.hidden, true);
    assert.equal(JSON.parse(f.storage.get('sroBotLean:v1:seenNews')), 'headless-client-2026-12', which);
    assert.equal(opened.length, which === 'Join Discord' ? 1 : 0);
    if (opened.length) assert.deepEqual(opened[0], [source.match(/const DISCORD_URL = '([^']+)'/)[1], '_blank', 'noopener,noreferrer']);
  }
  const f = fixture(); assert.equal(f.UI.showNews(), false, 'before mount');
});
test('the searching status says why no monster is eligible', () => {
  const f = fixture(), mob = (gid, extra = {}) => f.World.ents.set(gid, { gid, kind: 'monster', name: 'Wolf', level: 40, regionId: 1, x: 120, y: 0, z: 100, attackFlags: 16, appearanceState: [0], ...extra });
  f.Hunt.running = true; f.Hunt.state = 'search';
  assert.match(f.Diagnostics.main(), /searching for an eligible target\. No monsters in view/);
  mob(30, { rarity: 1 }); mob(31, { x: 5000 }); mob(32, { level: 5 });
  f.Settings.profile.hunt.classes.champion = false; f.Settings.profile.hunt.levelMin = 20;
  const text = f.Diagnostics.main();
  assert.match(text, /Monsters in view: 3\./); assert.match(text, /1: level is outside/); assert.match(text, /1: too far/);
  mob(33, { name: 'Boar' }); f.Settings.profile.hunt.exclude = 'boar';
  assert.match(f.Diagnostics.main(), /1: name is not in/);
  f.Hunt.ban.set(32, 1e12); assert.match(f.Diagnostics.main(), /1: recently given up/);
});
test('magic and attribute stones are stored in the warehouse, never sold, and have their own pickup switches', () => {
  const f = townFixture(), magic = { slot: 5, refObjId: 1010, typeFlags: 108 | (11 << 7) | (1 << 11), quantity: 4, name: 'Magic stone' };
  const astral = { slot: 6, refObjId: 1011, typeFlags: 108 | (11 << 7) | (7 << 11), quantity: 1, name: 'Astral stone' };
  const attr = { slot: 7, refObjId: 1012, typeFlags: 108 | (11 << 7) | (2 << 11), quantity: 3, name: 'Attribute stone' };
  const tablet = { slot: 8, refObjId: 1013, typeFlags: 108 | (11 << 7) | (3 << 11), quantity: 1, name: 'Attribute tablet' };
  assert.equal(f.Loot.category(magic.typeFlags), 'magicStones'); assert.equal(f.Loot.category(astral.typeFlags), 'magicStones');
  assert.equal(f.Loot.category(attr.typeFlags), 'attrStones'); assert.equal(f.Loot.category(tablet.typeFlags), 'alchemy');
  for (const stone of [magic, astral, attr]) { assert.equal(f.Town.eligible(stone), true); assert.equal(f.Town.sellable(stone), false); }
  assert.equal(f.Town.eligible(tablet), false); assert.equal(f.Town.sellable(tablet), true);
  f.Town.cfg().keep = 'magic'; assert.equal(f.Town.eligible(magic), false, 'Keep names still protect the stone from every town step');
  f.Town.cfg().keep = 'favorite';
  const g = fixture(); g.Settings.profile.hunt.pickup.magicStones = false; assert.equal(g.Loot.allowed(g.drop(30, magic.typeFlags)), false);
  g.Settings.profile.hunt.pickup.magicStones = true; assert.equal(g.Loot.allowed(g.drop(31, magic.typeFlags)), true);
  g.Settings.profile.hunt.pickup.attrStones = false; assert.equal(g.Loot.allowed(g.drop(32, attr.typeFlags)), false);
  f.Loot.preset('elixirs'); assert.equal(f.Settings.profile.hunt.pickup.magicStones, false); assert.equal(f.Settings.profile.hunt.pickup.attrStones, false);
  assert.equal(f.Town.stone(magic), true); assert.equal(f.Town.stone(f.pet.inventory[0]), false, 'Elixirs stay in the character bag for alchemy');
});
test('stones follow the old alchemy switch and Berserk migrates to Giants only', () => {
  let f = fixture(); f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ hunt: { pickup: { alchemy: false } }, macro: { berserk: 'strong' } }));
  f.Settings.importOriginal();
  assert.equal(f.Settings.profile.hunt.pickup.magicStones, false); assert.equal(f.Settings.profile.hunt.pickup.attrStones, false);
  assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.macro.berserkClasses)), { normal: false, champion: false, giant: true, giantParty: false, party: false, elite: false, unique: false, titan: false });
  f = fixture(); f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ macro: { berserk: 'off' } })); f.Settings.importOriginal();
  assert.equal(Object.values(f.Settings.profile.macro.berserkClasses).some(Boolean), false);
  f = fixture(); f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ macro: { berserk: 'always' } })); f.Settings.importOriginal();
  assert.equal(Object.values(f.Settings.profile.macro.berserkClasses).every(Boolean), true);
  f = fixture(); f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ macro: { berserk: 'always', berserkClasses: { giant: false, titan: true } } })); f.Settings.importOriginal();
  assert.equal(f.Settings.profile.macro.berserkClasses.titan, true); assert.equal(f.Settings.profile.macro.berserkClasses.giant, false, 'Saved class choices win over the legacy dropdown');
});
test('Berserk fires only on ticked classes, with a full gauge', () => {
  const f = fixture(), kinds = () => f.commands.filter(c => c.kind === 'berserk').length;
  f.World.berserkGauge = 5;
  assert.equal(f.Combat.berserk('champion'), false); assert.equal(f.Combat.berserk('normal'), false); assert.equal(kinds(), 0);
  assert.equal(f.Combat.berserk('giant'), true); assert.equal(kinds(), 1);
  f.advance(2000); f.World.berserkGauge = 4; assert.equal(f.Combat.berserk('giant'), false);
  f.World.berserkGauge = 5; f.Settings.profile.macro.berserkClasses.champion = true; assert.equal(f.Combat.berserk('champion'), true);
  f.advance(2000); f.Settings.profile.macro.berserkClasses.giant = false; assert.equal(f.Combat.berserk('giant'), false);
});
test('cornered berserk: a full gauge fires when enough living monsters attack at once, whatever their class', () => {
  const f = fixture(), kinds = () => f.commands.filter(c => c.kind === 'berserk').length;
  const mob = (gid, alive = true) => ({ gid, kind: 'monster', rarity: 0, x: 100, y: 0, z: 100, appearanceState: alive ? [0] : [2, 0, 0] });
  const attack = (gid, alive = true) => { f.World.ents.set(gid, mob(gid, alive)); f.World.attackers.set(gid, f.World.simNow()); };
  f.Settings.profile.macro.berserkCornered = 3;
  f.Hunt.start();
  f.World.berserkGauge = 5;
  attack(30); attack(31);
  assert.equal(f.Combat.corneredBerserk(), false, 'two attackers are below the threshold of three');
  attack(32);
  assert.equal(f.Combat.corneredBerserk(), true, 'three living attackers fire it whatever their class');
  assert.equal(kinds(), 1);
  f.advance(2000); f.World.berserkGauge = 4;
  assert.equal(f.Combat.corneredBerserk(), false, 'an empty gauge never fires');
  f.World.berserkGauge = 5; f.World.ents.get(1).appearanceState = [0, 0, 1];
  assert.equal(f.Combat.corneredBerserk(), false, 'already in berserk form');
  f.World.ents.get(1).appearanceState = [0, 0, 0];
  f.advance(6000);
  assert.equal(f.Combat.corneredBerserk(), false, 'old attacks expire');
  attack(33, false);
  assert.equal(f.Combat.corneredBerserk(), false, 'dead attackers do not count');
  const g = fixture(); g.Hunt.start(); g.World.berserkGauge = 5;
  for (const gid of [40, 41, 42]) { g.World.ents.set(gid, mob(gid)); g.World.attackers.set(gid, g.World.simNow()); }
  assert.equal(g.Settings.profile.macro.berserkCornered, 0, 'off by default');
  assert.equal(g.Combat.corneredBerserk(), false);
  // The hunt tick fires it before luring, where no target class is ever consulted.
  const h = fixture(); h.Settings.profile.macro.berserkCornered = 2; h.World.berserkGauge = 5;
  h.Settings.profile.lure.enabled = true; h.Settings.profile.lure.points = [{ regionId: 1, x: 130, y: 0, z: 100 }];
  h.Hunt.start();
  for (const gid of [50, 51]) { h.World.ents.set(gid, mob(gid)); h.World.attackers.set(gid, h.World.simNow()); }
  const before = h.commands.filter(c => c.kind === 'berserk').length;
  h.Controller.tick();
  assert.equal(h.commands.filter(c => c.kind === 'berserk').length, before + 1, 'the hunt tick fires the cornered berserk before luring');
});
test('Berserk on party Giants follows its own switch', () => {
  const f = fixture(), kinds = () => f.commands.filter(c => c.kind === 'berserk').length, B = f.Settings.profile.macro.berserkClasses;
  f.World.berserkGauge = 5;
  f.World.ents.set(70, { gid: 70, rarity: 4, rarityAuxIcon: 1 }); f.World.ents.set(71, { gid: 71, rarity: 0, rarityAuxIcon: 1 });
  B.party = true; f.World.gp.target = 70; assert.equal(f.Combat.berserk('party'), false, 'Party monsters alone does not cover party Giants');
  B.giantParty = true; assert.equal(f.Combat.berserk('party'), true); assert.equal(kinds(), 1);
  f.advance(2000); B.party = false; f.World.gp.target = 71; assert.equal(f.Combat.berserk('party'), false, 'Giant party does not cover other party monsters');
  B.party = true; assert.equal(f.Combat.berserk('party'), true); assert.equal(kinds(), 2);
});
test('saved Berserk choices give party Giants the old Party monsters setting', () => {
  const f = fixture();
  assert.equal(f.botProfile({ macro: { berserkClasses: { giant: true, party: true } } }).macro.berserkClasses.giantParty, true);
  assert.equal(f.botProfile({ macro: { berserkClasses: { giant: true, party: false } } }).macro.berserkClasses.giantParty, false);
  assert.equal(f.botProfile({ macro: { berserkClasses: { party: true, giantParty: false } } }).macro.berserkClasses.giantParty, false, 'A saved Giant party choice wins');
  assert.equal(f.botProfile({}).macro.berserkClasses.giantParty, false);
});
// Lure: points A (30 m east of the spot) and B (20 m north), a single-target taunt and an area taunt.
function lure() {
  const f = fixture();
  f.World.gp.skills = [3001, 3002];
  f.World.rebuildCatalog([
    { id: 3001, group: 950, level: 1, name: 'Taunt', targetRequired: true, targets: 4, range: 150 },
    { id: 3002, group: 951, level: 1, name: 'Howling', targetRequired: false, targets: 1 },
  ]);
  Object.assign(f.Settings.profile.lure, { enabled: true, points: [{ regionId: 1, x: 400, y: 0, z: 100 }, { regionId: 1, x: 100, y: 0, z: 300 }],
    taunt: { id: 3001, group: 950 }, area: { id: 3002, group: 951 }, holdS: 4 });
  const mob = (gid, x, z = 100) => { const e = { gid, kind: 'monster', name: 'Mob ' + gid, rarity: 0, regionId: 1, x, y: 0, z, attackFlags: 16, appearanceState: [0] }; f.World.ents.set(gid, e); return e; };
  const at = (x, z = 100) => { f.World.gp.pose = { regionId: 1, x, y: 0, z }; };
  const step = () => { f.advance(1000); f.Hunt.tick(); };
  const casts = id => f.commands.filter(c => c.kind === 'skill' && c.skillId === id);
  // The game's cooldowns: 5 s for the single-target taunt, 10 s for the area taunt.
  const post = f.Hook.post; f.World.gp.skillCooldowns = [];
  f.Hook.post = msg => { post(msg); const c = msg.command.command; if (c.kind === 'skill') f.World.gp.skillCooldowns.push({ skill: c.skillId, startedAtMs: f.World.simNow(), durationMs: c.skillId === 3001 ? 5000 : 10000 }); };
  f.Hunt.start();
  return { f, mob, at, step, casts };
}
test('the lure walks to a pull point, taunts the nearest monster there and never attacks', () => {
  const { f, mob, at, step, casts } = lure();
  mob(40, 410); mob(41, 520);
  step(); assert.equal(f.Lure.index, 0, 'starts with point A'); step(); assert.equal(f.Hunt.state, 'lure'); assert.equal(f.Lure.phase, 'out');
  assert.equal(f.commands.at(-1).kind, 'move', 'walks towards point A');
  assert.equal(casts(3002).length, 0, 'no area taunt with no monster near');
  at(400); step(); assert.equal(casts(3002).length, 1, 'the area taunt goes out as soon as a monster is near');
  step(); assert.equal(f.Lure.phase, 'taunt');
  step(); assert.deepEqual(f.commands.filter(c => c.kind === 'select').map(c => c.gid), [40], 'the monster nearest the point');
  f.World.gp.target = 40; step();
  assert.equal(casts(3001).length, 1); assert.equal(casts(3001)[0].gid, 40);
  assert.equal(f.Lure.phase, 'back'); assert.equal(f.Lure.pulled, true);
  assert.equal(f.commands.some(c => c.kind === 'attack'), false, 'the lure never attacks');
});
test('the lure waits for the next pull while enough monsters are already in the training area', () => {
  const { f, mob, step } = lure();
  f.Settings.profile.lure.stopAt = 2; mob(50, 110); mob(51, 120);
  step(); step(); step(); assert.equal(f.Lure.phase, 'out');
  assert.match(f.Lure.message, /Enough monsters at the spot \(2\)/);
  const moves = () => f.commands.filter(c => c.kind === 'move').length, before = moves();
  step(); step(); assert.equal(moves(), before, 'does not walk to the pull point');
  f.World.ents.delete(51); step(); step(); step();
  assert.ok(moves() > before, 'one left: the next pull starts');
  const g = lure(); g.f.Settings.profile.lure.stopAt = 0; g.mob(50, 110); g.mob(51, 120); g.step(); g.step(); g.step();
  assert.ok(g.f.commands.some(c => c.kind === 'move'), 'off by default');
});
test('after a pull the lure brings the monsters back, holds without the area taunt, then goes to the next point', () => {
  const { f, mob, at, step, casts } = lure();
  mob(40, 410); step(); at(400); step(); step(); step(); f.World.gp.target = 40; step();
  assert.equal(f.Lure.phase, 'back');
  const area = casts(3002).length;
  at(100); f.World.ents.get(40).x = 110; step();
  assert.equal(f.Lure.phase, 'hold');
  f.World.gp.skillCooldowns = []; // the area taunt is ready and the monster is near
  step(); step(); assert.equal(f.Lure.phase, 'hold', 'holds for the configured 4 s');
  assert.equal(casts(3002).length, area, 'no area taunt while the party takes over');
  assert.equal(f.commands.some(c => c.kind === 'attack'), false);
  step(); step(); assert.equal(f.Lure.phase, 'out'); assert.equal(f.Lure.index, 1);
  f.World.ents.delete(40); step(); const move = f.commands.at(-1);
  assert.equal(move.kind, 'move'); assert.ok(move.destination.z > 100, 'walks towards point B');
});
test('bringing monsters back, the lure stops for 4 s after every 10 m; a 10 s hold by default', () => {
  assert.equal(fixture().Settings.profile.lure.holdS, 10);
  const { f, mob, at, step } = lure();
  f.Settings.profile.lure.area = { id: 0, group: 0 }; // only the single-target taunt, so no cast interrupts the timing
  mob(40, 410); step(); at(400); step(); step(); step(); f.World.gp.target = 40; step();
  assert.equal(f.Lure.phase, 'back');
  step(); assert.equal(f.commands.at(-1).kind, 'move'); assert.ok(f.commands.at(-1).destination.x < 400, 'heads back');
  at(350); step(); assert.notEqual(f.Lure.message, 'Waiting for the monsters to follow.', 'only 5 m so far');
  const moves = f.commands.filter(c => c.kind === 'move').length;
  at(300); step(); assert.equal(f.Lure.message, 'Waiting for the monsters to follow.', '10 m walked: pause');
  assert.deepEqual([f.commands.at(-1).kind, f.commands.at(-1).destination.x], ['move', 300], 'stops where it stands');
  step(); step(); step(); assert.equal(f.commands.filter(c => c.kind === 'move').length, moves + 1, 'stands still during the pause');
  step(); assert.equal(f.Lure.message, 'Bringing monsters back to the party.'); assert.ok(f.commands.at(-1).destination.x < 300, 'walks on after 4 s');
  f.Settings.profile.lure.pauseEveryM = 0; at(150); step(); assert.equal(f.Lure.message, 'Bringing monsters back to the party.', '0 m turns the pauses off');
});
test('a pull point with no monster sends the lure straight back with no hold', () => {
  const { f, at, step } = lure();
  step(); at(400); step(); assert.equal(f.Lure.phase, 'taunt');
  step(); assert.equal(f.Lure.phase, 'back'); assert.equal(f.Lure.pulled, false);
  at(100); step(); assert.equal(f.Lure.phase, 'out', 'nothing pulled, so no hold'); assert.equal(f.Lure.index, 1);
});
test('the lure gives up a pull below the HP threshold and brings the character back', () => {
  const { f, mob, at, step } = lure();
  mob(40, 410); step(); at(300); step(); assert.equal(f.Lure.phase, 'out');
  f.World.me = () => ({ hpPct: 30, mpPct: 100 }); step();
  assert.equal(f.Lure.phase, 'back'); assert.ok(f.commands.at(-1).destination.x < 300, 'walks back to the spot');
});
test('the Lure panel picks the two taunts and adds or removes pull points', () => {
  const nodes = [];
  const document = { createElement(tag) {
    const events = {}, node = { tag, children: [], className: '', value: '', dataset: {}, style: {},
      classList: { add() {} }, setAttribute() {}, append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      addEventListener(name, fn) { events[name] = fn; }, click() { events.click?.(); }, querySelectorAll() { return []; } };
    nodes.push(node); return node;
  } };
  const f = fixture(document); f.UI.draw = () => {};
  f.World.gp.skills = [3001, 3002];
  f.World.rebuildCatalog([{ id: 3001, group: 950, level: 1, name: 'Taunt', targetRequired: true, targets: 4 }, { id: 3002, group: 951, level: 1, name: 'Howling', targetRequired: false, targets: 1 }]);
  f.Lure.draw(document.createElement('div'));
  const text = n => n.textContent ?? '', labels = nodes.map(text);
  for (const label of ['Lure instead of hunting', 'Single-target taunt', 'Area taunt', 'Hold at the spot (s)', 'Add pull point here']) assert.ok(labels.includes(label), label);
  f.World.gp.pose = { regionId: 1, x: 400, y: 0, z: 100 };
  nodes.find(n => n.tag === 'button' && text(n) === 'Add pull point here').click();
  assert.deepEqual(JSON.parse(JSON.stringify(f.Settings.profile.lure.points)), [{ regionId: 1, x: 400, y: 0, z: 100 }]);
  nodes.length = 0; f.Lure.draw(document.createElement('div'));
  assert.ok(nodes.some(n => text(n) === 'Point A: 30 m from the spot'));
  nodes.find(n => n.tag === 'button' && text(n) === 'Remove point A').click();
  assert.equal(f.Settings.profile.lure.points.length, 0);
});
test('the lure needs points and a saved spot, and pull points stay with their character', () => {
  const { f, step } = lure();
  f.Settings.profile.lure.points = []; assert.equal(f.Lure.on(), false, 'no points: hunting as usual');
  f.Settings.profile.lure.points = [{ regionId: 1, x: 400, y: 0, z: 100 }]; f.Settings.profile.hunt.center = null; step();
  assert.equal(f.Hunt.running, false, 'no hunting spot: stops instead of guessing');
  const points = [{ regionId: 1, x: 1, y: 0, z: 2 }];
  assert.deepEqual(JSON.parse(JSON.stringify(f.botProfile({ lure: { points } }).lure.points)), points);
  assert.equal(f.botProfile({}).lure.enabled, false);
  assert.deepEqual(JSON.parse(JSON.stringify(f.ProfileShare.personal(f.Settings.profile).pullPoints)), [{ regionId: 1, x: 400, y: 0, z: 100 }]);
});
test('town cycle does not repeat unconfirmed pet transfers and stops on full storage', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('store');
  f.World.gp.storage = { npc: 60, phase: 'open', capacity: 1, items: [] }; f.World.gp.target = 60;
  f.Town.store(); assert.equal(f.commands.at(-1).kind, 'cos-transfer');
  f.advance(600); f.Town.store(); assert.equal(f.commands.filter(c => c.kind === 'cos-transfer').length, 1);
  f.advance(15000); f.Town.store(); assert.equal(f.Town.trip.phase, 'settle'); assert.equal(f.Hunt.running, true);
  f.Town.tick(); assert.equal(f.commands.filter(c => c.kind === 'cos-transfer').length, 1);
  assert.equal(f.commands.at(-1).kind, 'npc-close');
  const g = townFixture(); g.Town.begin(); g.Town.enter('store');
  g.World.gp.storage = { npc: 60, phase: 'open', capacity: 1, items: [{ slot: 0, refObjId: 999 }] }; g.World.gp.target = 60;
  g.Town.store(); assert.match(g.Town.message, /Storage is full/); assert.equal(g.commands.some(c => c.kind === 'cos-transfer'), false);
});
test('town trips start for a broken weapon, worn gear, no XP and a timer, each with its own switch', () => {
  const f = townFixture(), c = f.Town.cfg(), gp = f.World.gp, weapon = gp.inventory.find(i => i.slot === 6);
  f.pet.inventory = []; gp.inventory.find(i => i.refObjId === 15).quantity = 500;
  gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
  assert.equal(f.Town.reason(), '', 'nothing else would start a trip');
  assert.deepEqual([c.broken, c.wear.on, c.noXp.on, c.every.on], [true, false, false, false], 'only the broken weapon is on by default');
  weapon.durability = 0; assert.equal(f.Town.reason(), 'weapon broken');
  c.broken = false; assert.equal(f.Town.reason(), '', 'switched off');
  weapon.durability = 1; c.wear.on = true; c.wear.pct = 15;
  assert.match(f.Town.reason(), /^gear durability low \(.+ at 10%\)$/, '1 of 10 is under 15%');
  weapon.durability = 2; assert.equal(f.Town.reason(), '', '20% is enough');
  weapon.durability = 1; const fields = weapon.tooltip; delete weapon.tooltip;
  assert.equal(f.Town.reason(), '', 'an unknown maximum is not guessed'); weapon.tooltip = fields; weapon.durability = 10;
  gp.inventory.push({ slot: 20, refObjId: 901, typeFlags: 44 | (6 << 7), durability: 0, variance: '0', magic: [], tooltip: weapon.tooltip });
  assert.equal(f.Town.reason(), '', 'gear in the bag is not worn gear');
  c.noXp.on = true; c.noXp.minutes = 10; f.Town.watch();
  f.advance(9 * 60000); f.Town.watch(); assert.equal(f.Town.reason(), '');
  f.advance(60000); f.Town.watch(); assert.equal(f.Town.reason(), 'no XP for 10 minutes');
  gp.progression.experience = '150'; f.Town.watch(); assert.equal(f.Town.reason(), '', 'XP came in');
  c.noXp.on = false; c.every.on = true; c.every.minutes = 60;
  // The timer counts from when hunting started: 10 minutes have already passed above.
  f.advance(40 * 60000); f.Town.watch(); assert.equal(f.Town.reason(), '');
  f.advance(10 * 60000); f.Town.watch(); assert.equal(f.Town.reason(), 'every 60 minutes');
  f.Town.begin(); assert.ok(f.Town.trip, 'the trip starts');
  assert.equal(f.Town.cycleFrom, f.Town.lastXpAt, 'starting the trip restarts both clocks');
  f.Town.cancel(); assert.equal(f.Town.reason(), '', 'so the next one is a full interval away');
  f.Hunt.stop(); f.Town.watch(); assert.deepEqual([f.Town.lastXpAt, f.Town.cycleFrom], [0, 0], 'the clocks only run while hunting');
});

test('no XP can move hunting to the next level spot instead of going to town', () => {
  const f = townFixture(), c = f.Town.cfg(), gp = f.World.gp;
  f.pet.inventory = []; gp.inventory.find(i => i.refObjId === 15).quantity = 500;
  gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
  const here = { ...f.Settings.profile.hunt.center };
  f.Settings.profile.hunt.radius = 20000;
  f.Settings.profile.hunt.center = { regionId: 1, x: 5000, y: 0, z: 5000 };
  assert.equal(f.LevelSpot.add(20), '');
  f.Settings.profile.hunt.center = { regionId: 1, x: 9000, y: 0, z: 9000 };
  assert.equal(f.LevelSpot.add(40), '');
  f.Settings.profile.hunt.center = { ...here };
  c.noXp.on = true; c.noXp.minutes = 10; c.noXp.action = 'nextSpot';
  f.Town.watch();
  f.advance(10 * 60000); f.Town.watch();
  assert.equal(f.Town.reason(), 'no XP for 10 minutes');
  f.Town.tick();
  assert.equal(f.Town.trip, null, 'no town trip: hunting moves instead');
  assert.equal(f.Settings.profile.hunt.center.x, 9000, 'the spot from level 40 is used next');
  const restarted = f.Town.lastXpAt;
  assert.ok(restarted > 0, 'the no-XP window restarts for the new spot');
  // The level rule alone must not pull the spot back while the character is below the held level.
  f.Settings.profile.hunt.levelSpots.on = true;
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), false);
  assert.equal(f.Settings.profile.hunt.center.x, 9000, 'the held spot stays');
  // Once the character's level reaches the held spot's gate, the hold ends and the level rule moves on.
  f.Settings.profile.hunt.center = { regionId: 1, x: 5000, y: 0, z: 5000 };
  assert.equal(f.LevelSpot.add(60), '', 'the level 60 spot is saved elsewhere');
  f.Settings.profile.hunt.center = { regionId: 1, x: 9000, y: 0, z: 9000 };
  gp.progression = { ...(gp.progression || {}), level: 61 };
  f.advance(4000);
  assert.equal(f.LevelSpot.tick(), true, 'the level rule takes over past the gate');
  assert.equal(f.Settings.profile.hunt.center.x, 5000, 'hunting moves to the level 60 spot');
  assert.equal(f.LevelSpot.heldLevel, 0, 'the hold is cleared, not pinned until reload');
  f.Town.watch(); // the level jump reads as progress: start the no-XP window from here
  // Still no XP at the new spot and no higher entry: town is the fallback.
  f.advance(10 * 60000); f.Town.watch(); assert.equal(f.Town.reason(), 'no XP for 10 minutes');
  f.Town.tick(); assert.ok(f.Town.trip, 'the level list ran out: the trip starts');
  f.Town.cancel(); f.Hunt.stop();
  // A potions-low reason still goes to town even with the switch on.
  const low = townFixture(); const lc = low.Town.cfg();
  low.pet.inventory = []; low.World.gp.inventory.find(i => i.refObjId === 15).quantity = 1;
  low.World.gp.progression = { ...(low.World.gp.progression || {}), level: 30, experience: '100' };
  lc.noXp.on = true; lc.noXp.minutes = 10; lc.noXp.action = 'nextSpot';
  low.Town.watch(); low.advance(10 * 60000); low.Town.watch();
  assert.equal(low.Town.reason(), 'potions running low', 'a supply reason outranks the spot move');
  low.Town.tick(); assert.ok(low.Town.trip, 'the town trip starts anyway');
  // Off by default the behaviour is unchanged: no XP starts a town trip.
  const plain = townFixture(); const pc = plain.Town.cfg();
  plain.pet.inventory = []; plain.World.gp.inventory.find(i => i.refObjId === 15).quantity = 500;
  plain.World.gp.progression = { ...(plain.World.gp.progression || {}), level: 30, experience: '100' };
  pc.noXp.on = true; pc.noXp.minutes = 10;
  plain.Town.watch(); plain.advance(10 * 60000); plain.Town.watch();
  plain.Town.tick(); assert.ok(plain.Town.trip, 'the default action is still a town trip');
});
test('a town trip says why it started, in the log, the status line and the diagnostics', () => {
  const f = townFixture(); f.Town.reason = () => 'gear durability low (Iron Sword at 12%)';
  f.Town.begin();
  assert.ok(f.Log.lines.some(l => /Town trip started: gear durability low \(Iron Sword at 12%\)\./.test(l.text)));
  assert.match(f.Town.status(), /\(reason: gear durability low/);
  const text = f.Diagnostics.townReason(); assert.match(text, /^gear durability low \(\d+ s ago\)$/, 'no item names in the report');
  f.Town.trip = null; f.Town.reason = () => ''; f.Town.begin();
  assert.ok(f.Log.lines.some(l => /Town trip started: started by you\./.test(l.text)));
});
test('town trips buy arrows and bolts at the weapon merchant, count the equipped stack and skip what cannot be bought', () => {
  const f = townFixture(), gp = f.World.gp, c = f.Restock.cfg().ammo;
  assert.deepEqual(JSON.parse(JSON.stringify(f.Town.ammoSupplies())), [], 'off by default');
  c.arrow.on = true; c.arrow.low = 100; c.arrow.target = 1000; c.bolt.on = true; c.bolt.low = 100; c.bolt.target = 1200;
  gp.inventory = gp.inventory.filter(i => i.refObjId !== 62 && i.refObjId !== 10376);
  gp.inventory.push({ slot: 7, refObjId: 62, typeFlags: 3, quantity: 150 }); gp.inventory.push({ slot: 20, refObjId: 62, typeFlags: 3, quantity: 40 });
  assert.equal(f.Town.ammoCount(62), 190, 'the equipped stack and the spare stack together');
  f.pet.inventory = []; f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 500;
  assert.equal(f.Town.reason(), 'ammunition running low', 'no bolts at all');
  gp.inventory.push({ slot: 21, refObjId: 10376, typeFlags: 3, quantity: 900 }); gp.inventory.find(i => i.slot === 20).quantity = 90; gp.inventory.find(i => i.slot === 7).quantity = 10;
  assert.equal(f.Town.reason(), 'ammunition running low', 'arrows are down to 100');
  gp.inventory.find(i => i.slot === 7).quantity = 300; assert.equal(f.Town.reason(), '', 'enough of both');
  gp.inventory.find(i => i.slot === 7).quantity = 10;
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.targetCapabilities = 8;
  gp.shop = { npc: 62, offers: [{ refObjId: 62, tab: 2, slot: 0, maxStack: 500, price: '2', previews: [{ refObjId: 62, typeFlags: 3 }] }] };
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'ammo', 'selling is finished, ammunition comes next');
  f.Town.tick(); const buy = f.commands.at(-1);
  assert.deepEqual(JSON.parse(JSON.stringify(buy)), { kind: 'shop-buy', tab: 2, slot: 0, quantity: 500 }, 'a full stack, limited by the stack size');
  gp.inventory.find(i => i.slot === 20).quantity += 500; f.advance(1000); f.Town.tick();
  assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 2, 'the rest is bought next');
  assert.equal(f.commands.at(-1).quantity, 1000 - 600, 'only what is still missing');
  gp.inventory.find(i => i.slot === 20).quantity += 400; f.advance(1000); f.Town.tick();
  assert.match(f.Town.message, /no bolts bought, this merchant does not sell them/, 'bolts are not on offer: reported, not fatal');
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'repair', 'the trip goes on');
  assert.equal(f.Diagnostics.main().includes('undefined'), false);
});
test('town cycle rejects cached shops and waits for fresh catalogue acknowledgement', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('open-vendor'); gp.target = 61; gp.targetCapabilities = 1; gp.shop = { npc: 61, offers: [] };
  f.Town.tick(); f.advance(1000); f.Town.tick(); assert.equal(f.Town.trip.phase, 'open-vendor');
  assert.equal(f.commands.filter(c => c.kind === 'shop-open').length, 1);
  gp.shopCompletionRevision++; f.Town.tick(); assert.equal(f.Town.trip.phase, 'buy');
});
test('town cycle cancels on manual control, F8, disabled settings and unexpected travel', () => {
  for (const change of [f => { f.Manual.lastAt++; f.Town.tick(); }, f => f.toggleBot(),
      f => { f.Town.cfg().enabled = false; f.Town.tick(); }, f => f.Town.phase('reconnecting')]) {
    const f = townFixture(); f.Town.tick(); change(f);
    assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  }
});
test('town scroll wait times out while outside world and wrong arrival never starts service', () => {
  const f = townFixture(); f.Town.tick(); f.Town.phase('entering-world');
  f.World.gp.pose.x = 1000; f.Town.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  f.World.phase = 'entering-world'; f.advance(91000); f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /timed out/);
});
test('town movement waits for collision coverage without timing out or blindly crossing obstacles', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('walk-storage'); f.Navigation.scene = null;
  const moves = f.commands.filter(c => c.kind === 'move').length;
  f.Town.tick(); assert.equal(f.commands.filter(c => c.kind === 'move').length, moves);
  f.advance(960000); f.Town.tick(); assert.ok(f.Town.trip); assert.equal(f.Hunt.running, true);
  assert.equal(f.commands.filter(c => c.kind === 'move').length, moves);
  f.Navigation.install(navProduct()); f.advance(6000); f.Town.tick();
  assert.ok(f.commands.filter(c => c.kind === 'move').length > moves);
});
test('a town walk that never gets collision data reloads the page, keeping hunting, and waits longer each time', () => {
  // Only Controller.tick(), as in the game: the collision watch runs before the town walker, which retries every 5 s.
  const run = (f, ms) => { for (let i = 0; i < ms / 100; i++) { f.advance(100); f.Controller.tick(); } };
  const setup = () => { const f = townFixture(); let reloads = 0; f.Reconnect.doReload = () => { reloads++; }; f.Reconnect.jitter = () => 0; f.World.charName = 'Tester'; f.Town.begin(); f.Town.enter('walk-storage'); f.Navigation.scene = null; return { f, reloads: () => reloads }; };
  const { f, reloads } = setup();
  run(f, 170000); assert.ok(f.Town.trip, 'the town walk is still waiting'); assert.equal(reloads(), 0, 'waits three minutes first');
  run(f, 15000); assert.equal(reloads(), 1);
  const saved = JSON.parse(f.storage.get('sro-lean-reload'));
  assert.equal(saved.pending.character, f.World.charName); assert.equal(saved.pending.hunting, true);
  f.Reconnect.snapshot(); f.Town.enter('walk-storage');
  run(f, 300000); assert.equal(reloads(), 1, 'the second reload in a row waits six minutes');
  run(f, 70000); assert.equal(reloads(), 2);
  f.Navigation.install(navProduct()); f.Controller.tick(); assert.equal(f.storage.get('sro-lean-reload-nav'), undefined, 'collision data clears the count');
  let removes = 0; const remove = f.win.localStorage.removeItem; f.win.localStorage.removeItem = k => { removes++; remove(k); };
  run(f, 2000); assert.equal(removes, 0, 'the count is cleared once, not on every tick');
  const g = setup(); g.f.Town.cancel(); g.f.Hunt.stop(); run(g.f, 400000); assert.equal(g.reloads(), 0, 'an idle bot never reloads');
  const h = setup(); run(h.f, 120000); h.f.Navigation.install(navProduct()); run(h.f, 120000); assert.equal(h.reloads(), 0, 'collision data that arrives late is fine');
  const e = setup(); e.f.Navigation.error = 'Unsupported collision data'; run(e.f, 400000); assert.equal(e.reloads(), 0, 'data the bot cannot use is not fixed by a reload');
});
test('a stalled walk to a town service says why, in plain words and without NPC names, on the panel and in reports', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('walk-vendor'); f.Navigation.scene = null; f.Navigation.error = 'Unsupported collision data';
  f.World.gp.pose.x = 5000; f.Town.tick();
  assert.match(f.Town.message, /to the potion merchant: waiting; retrying collision route\. Unsupported collision data/);
  assert.equal(f.Town.message.includes('vendor'), false); assert.equal(f.Town.message.includes('Merchant'), false);
  assert.equal(f.Diagnostics.main(), f.Town.message, 'the panel shows the walking detail instead of a generic line');
  const snap = f.Diagnostics.snapshot();
  assert.equal(snap.townDetail, f.Town.message); assert.equal(snap.navigationReady, false); assert.equal(snap.navigationError, 'Unsupported collision data');
  f.Town.cancel(); assert.equal(f.Diagnostics.snapshot().townDetail, '');
});
test('a warehouse walk that cannot get around an obstacle is skipped, other services still stop the trip', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('walk-storage'); f.World.gp.pose.x = 50;
  f.Navigation.watch = () => 'giveup';
  f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-storage', 'first another spot beside the merchant is tried'); assert.ok(f.Town.trip.stand.storage);
  f.Town.trip.tried.storage.length = 7; delete f.Town.trip.stand.storage; // the other spots tried too
  f.Town.tick();
  assert.ok(f.Town.trip, 'the trip carries on'); assert.equal(f.Town.trip.phase, 'walk-smith');
  const g = townFixture(); g.Town.begin(); g.Town.enter('walk-vendor'); g.World.gp.pose.x = 50;
  g.Navigation.watch = () => 'giveup';
  g.Town.tick(); g.Town.trip.tried.vendor.length = 7; delete g.Town.trip.stand.vendor; g.Town.tick();
  assert.equal(g.Town.trip, null); assert.match(g.Town.message, /Blocked on the way to the potion merchant/);
});
test('a blocked standing point is replaced by another beside the merchant, and the one that works is saved', () => {
  const f = townFixture(), original = { ...f.Town.cfg().vendor };
  f.Town.begin(); f.Town.enter('walk-vendor'); f.World.gp.pose.x = 50;
  f.Navigation.watch = () => 'giveup';
  f.Town.tick();
  const swapped = f.Town.trip.stand.vendor;
  assert.ok(swapped && (swapped.x !== original.x || swapped.z !== original.z), 'a different spot');
  assert.equal(swapped.refObjId, original.refObjId, 'the same merchant');
  f.Navigation.watch = () => ''; f.World.gp.pose = { ...f.World.gp.pose, regionId: swapped.regionId, x: swapped.x, y: swapped.y, z: swapped.z };
  f.Town.tick();
  assert.equal(f.Town.cfg().vendor.x, swapped.x, 'the spot that works is kept for the next trips');
  f.Town.tick(); f.Town.tick();
  assert.ok(f.Town.trip, 'the trip the spot rescued is still alive two ticks later'); assert.doesNotMatch(f.Town.message, /Settings or character changed/);
});
test('town movement retries blocked routes at intervals and remains cancellable', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('walk-storage'); f.World.gp.pose.x = 50;
  let plans = 0;
  f.Navigation.next = () => { plans++; return { error: 'No walkable route found.' }; };
  const moves = f.commands.filter(c => c.kind === 'move').length;
  f.Town.tick();
  for (let i = 0; i < 10; i++) { f.advance(100); f.Town.tick(); }
  assert.equal(plans, 1); assert.ok(f.Town.trip); assert.match(f.Town.message, /waiting/);
  assert.equal(f.commands.filter(c => c.kind === 'move').length, moves);
  f.advance(5000); f.Town.tick(); assert.equal(plans, 2);
  f.Navigation.next = () => ({ point: f.Town.cfg().storage });
  f.advance(5000); f.Town.tick();
  assert.equal(f.commands.filter(c => c.kind === 'move').length, moves + 1);
  f.Town.trip.travel = { stale: true };
  f.advance(21000); f.Town.tick();
  assert.equal(f.Town.trip.travel, null); assert.match(f.Town.message, /blocked route/);
  assert.equal(f.commands.filter(c => c.kind === 'move').length, moves + 1);
  f.advance(5000); f.Town.tick();
  assert.equal(f.commands.filter(c => c.kind === 'move').length, moves + 2);
  f.toggleBot(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
});

test('town can use a reachable service approach beside a blocked saved tile without crossing walls', () => {
  const f = townFixture(), blocked = new Uint8Array(9216);
  blocked[5 * 96 + 8] = 1;
  f.Navigation.install(navProduct([], blocked));
  const dest = f.Town.cfg().vendor;
  assert.equal(f.Navigation.plan(f.World.pose(), dest).length, 0);
  f.Town.begin(); f.Town.enter('walk-vendor');
  f.advance(1000);
  const from = f.Navigation.local(f.World.pose());
  f.Town.tick(); const command = f.commands.at(-1);
  assert.equal(command.kind, 'move');
  const end = f.Navigation.local(command.destination);
  assert.equal(f.Navigation.clear(from, end), true);
  assert.ok(Math.hypot(end.x - dest.x, end.z - dest.z) <= 60);
  f.World.gp.pose = { ...command.destination }; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'open-vendor');
});

test('town sells only unprotected non-elixir pet loot and waits for a full sale acknowledgement', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  for (const item of [f.pet.inventory[0], f.pet.inventory[2], f.pet.inventory[3], ...f.World.items(), { refObjId: 999 }])
    assert.equal(f.Town.sellable(item), false);
  assert.equal(f.Town.sellable(f.pet.inventory[1]), true);
  f.pet.inventory[1].quantity = 3;
  // The server refuses selling straight from the pet: the item is moved to the bag first, then sold from there.
  f.Town.tick(); const move = f.commands.at(-1);
  assert.equal(move.kind, 'cos-transfer'); assert.equal(move.source, f.pet.inventory[1].slot);
  gp.inventory.push({ ...f.pet.inventory[1], slot: move.destination }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== move.source);
  f.advance(1000); f.Town.tick(); const sale = f.commands.at(-1);
  assert.equal(sale.kind, 'shop-sell'); assert.equal(sale.slot, move.destination); assert.equal(sale.quantity, 3);
  f.advance(16000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'settle'); assert.match(f.Town.message, /not confirmed/);
  f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'npc-close');
  assert.equal(f.commands.filter(c => c.kind === 'cos-transfer').length, 1);
  assert.equal(f.commands.filter(c => c.kind === 'shop-sell').length, 1);
});

test('town keeps sealed equipment and unknown rarity while allowing plus and blue gear', () => {
  const f = townFixture(), normal = { refObjId: 1100, typeFlags: 44 | (6 << 7), name: 'Sword', plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } };
  f.Town.cfg().storeSox = false;
  assert.equal(f.Town.sellable(normal), true);
  for (const item of [{ ...normal, plus: 12 }, { ...normal, magic: ['123'] }, { ...normal, plus: undefined, magic: undefined }, { ...normal, tooltip: { fields: { rarity: 1 } } }]) assert.equal(f.Town.sellable(item), true);
  for (const item of [
    ...[1, 2, 3].map(itemClass => ({ ...normal, tooltip: { fields: { rarity: 2, itemClass } } })),
    { ...normal, tooltip: undefined }, { ...normal, tooltip: { fields: {} } },
    { ...normal, codename: 'ITEM_CH_SWORD_01_A_RARE' },
  ]) {
    assert.equal(f.Town.sellable(item), false, JSON.stringify(item));
    assert.equal(f.Town.eligible(item), false);
  }
});

test('the town trip wears carried armour with better real stats and stores the replaced piece', () => {
  const f = townFixture(), gp = f.World.gp;
  f.pet.inventory = [];
  f.Settings.profile.items.autoEquip = true;
  gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
  const fields = (pdHi, mdHi) => ({ canRepair: 1, canSell: 1, reqLevelType1: 1, requiredLevel: 30,
    varianceFloatMin1c8: 10, varianceFloatMax1cc: pdHi, varianceFloatPerPlus1d0: 0,
    varianceFloatMin1f4: 8, varianceFloatMax1f8: mdHi, varianceFloatPerPlus1fc: 0 });
  const rolls = String((31n << 15n) | (31n << 20n)); // perfect defence rolls (stat indexes 3 and 4)
  const piece = (slot, ref, pd, md) => ({ slot, refObjId: ref, typeFlags: 44 | (2 << 7), quantity: 1, plus: 0, magic: [], variance: rolls, tooltip: { fields: fields(pd, md) } });
  gp.inventory.push(piece(2, 800, 20, 16), piece(16, 801, 30, 24), piece(17, 802, 12, 10));
  f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  const stored = [];
  for (let n = 0; n < 12 && f.Town.trip?.phase === 'store'; n++) {
    f.advance(1000); f.Town.store();
    const c = f.commands.at(-1);
    if (c?.kind === 'inventory-move' && c.source === 16) {
      const candidate = gp.inventory.find(i => i.slot === 16), worn = gp.inventory.find(i => i.slot === 2);
      candidate.slot = 2; worn.slot = 16; // the game swaps the two slots
    } else if (c?.kind === 'storage-move' && f.Town.trip?.pending?.kind === 'store') {
      const i = gp.inventory.find(x => x.slot === c.move.source);
      stored.push(i.refObjId); gp.storage.items.push({ ...i, slot: c.move.destination });
      gp.inventory = gp.inventory.filter(x => x.slot !== c.move.source);
    }
    f.advance(600); f.Town.store();
  }
  assert.equal(f.commands.filter(c => c.kind === 'inventory-move').length, 1, 'only the clearly better piece is worn');
  assert.equal(gp.inventory.find(i => i.slot === 2)?.refObjId, 801, 'the better piece is worn');
  assert.deepEqual(stored, [800], 'the replaced piece is deposited');
  assert.ok(gp.inventory.some(i => i.refObjId === 802), 'the worse piece stays in the bag');
  assert.equal(f.Equip.replaced({ ...gp.storage.items[0] }), true, 'the replaced piece is marked never-sell');
  assert.equal(f.Town.sellable({ ...gp.storage.items[0], tooltip: { fields: { canSell: 1 } } }), false, 'not even with bag selling on');
  assert.equal(f.Town.trip.phase, 'close-storage');
  const off = townFixture(); off.Settings.profile.items.autoEquip = false; off.pet.inventory = [];
  off.World.gp.inventory.push(piece(16, 801, 30, 24));
  off.Town.begin(); off.Town.enter('store'); off.World.gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; off.World.gp.target = 60;
  off.Town.store();
  assert.equal(off.commands.some(c => c.kind === 'inventory-move'), false, 'off by default nothing is worn');
});

test('no equip move is sent while a warehouse deposit is still unconfirmed', () => {
  const f = townFixture(), gp = f.World.gp;
  f.pet.inventory = [];
  f.Settings.profile.items.autoEquip = true;
  gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
  const fields = (pdHi, mdHi) => ({ canRepair: 1, canSell: 1, reqLevelType1: 1, requiredLevel: 30,
    varianceFloatMin1c8: 10, varianceFloatMax1cc: pdHi, varianceFloatPerPlus1d0: 0,
    varianceFloatMin1f4: 8, varianceFloatMax1f8: mdHi, varianceFloatPerPlus1fc: 0 });
  const rolls = String((31n << 15n) | (31n << 20n));
  const piece = (slot, ref, pd, md, family = 2) => ({ slot, refObjId: ref, typeFlags: 44 | (family << 7), quantity: 1, plus: 0, magic: [], variance: rolls, tooltip: { fields: fields(pd, md) } });
  gp.inventory.push(piece(2, 800, 20, 16), piece(16, 801, 30, 24), piece(17, 803, 40, 30),
    piece(3, 810, 20, 16, 9), piece(18, 811, 30, 24, 9));
  f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  const moves = () => f.commands.filter(c => c.kind === 'inventory-move').length;
  const apply = c => { const a = gp.inventory.find(i => i.slot === c.source), b = gp.inventory.find(i => i.slot === c.destination); a.slot = c.destination; b.slot = c.source; };
  f.Town.store(); assert.equal(moves(), 1, 'the best piece is worn first');
  apply(f.commands.find(c => c.kind === 'inventory-move'));
  f.advance(1000); f.Town.store(); assert.equal(f.Town.trip.pending, null, 'the swap is confirmed');
  // The second family would swap now, but a busy game inventory admits no new move.
  gp.inventoryPending = true; f.advance(600); f.Town.store();
  assert.equal(moves(), 1, 'a busy game inventory blocks the next swap');
  gp.inventoryPending = false; f.advance(1000); f.Town.store();
  assert.equal(moves(), 2, 'the second family swaps once the inventory settles');
  apply(f.commands.filter(c => c.kind === 'inventory-move')[1]);
  f.advance(1000); f.Town.store(); assert.equal(f.Town.trip.pending, null, 'the second swap is confirmed');
  // A warehouse deposit still in flight owns the trip: a further swap candidate waits for it.
  f.Town.trip.pending = { kind: 'store', source: 99, destination: 5, ref: 800, quantity: 1, at: f.Town.trip.started };
  gp.inventory.push(piece(19, 812, 60, 50, 9));
  f.advance(600); f.Town.store();
  assert.equal(moves(), 2, 'the unconfirmed deposit blocks the next swap');
  assert.equal(f.Town.trip.pending?.kind, 'store', 'the deposit pending is untouched');
});

test('a same-item swap with a better roll is confirmed by the slot key, never by the item number', () => {
  const f = townFixture(), gp = f.World.gp;
  f.pet.inventory = [];
  f.Settings.profile.items.autoEquip = true;
  gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
  const fields = { canRepair: 1, reqLevelType1: 1, requiredLevel: 30,
    varianceFloatMin1c8: 10, varianceFloatMax1cc: 30, varianceFloatPerPlus1d0: 0,
    varianceFloatMin1f4: 8, varianceFloatMax1f8: 24, varianceFloatPerPlus1fc: 0 };
  // Same base item in the slot and the bag: only the roll differs, so refObjId alone cannot tell them apart.
  const piece = (slot, rolls) => ({ slot, refObjId: 800, typeFlags: 44 | (2 << 7), quantity: 1, plus: 0, magic: [], variance: String(rolls), tooltip: { fields } });
  const worn = piece(2, 0n), better = piece(16, (31n << 15n) | (31n << 20n));
  gp.inventory.push(worn, better);
  f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  f.Town.store();
  assert.equal(f.commands.at(-1).kind, 'inventory-move');
  const moves = () => f.commands.filter(c => c.kind === 'inventory-move').length;
  f.advance(100); f.Town.store();
  assert.equal(f.Town.trip.pending?.kind, 'equip', 'within the 500 ms trust window nothing is confirmed');
  assert.equal(moves(), 1, 'and nothing is sent again');
  f.advance(1000); f.Town.store();
  assert.equal(f.Town.trip.pending?.kind, 'equip', 'the game has not acted: the worn slot still holds the old key');
  assert.equal(moves(), 1, 'no repeat move that could swap the pieces back');
  better.slot = 2; worn.slot = 16; // the game performs the swap
  f.advance(1000); f.Town.store();
  assert.equal(f.Town.trip.pending, null, 'confirmed now that the slot holds the new key');
  assert.equal(f.Town.trip.equippedOut.length, 1, 'exactly one replaced piece');
  assert.equal(f.Town.trip.equippedOut[0], f.BuffGear.key(worn), 'the low-rolled piece is the replaced one');
  for (let n = 0; n < 6 && f.Town.trip?.phase === 'store'; n++) {
    f.advance(1000); f.Town.store();
    const c = f.commands.at(-1);
    if (c?.kind === 'storage-move' && f.Town.trip?.pending?.kind === 'store') {
      const i = gp.inventory.find(x => x.slot === c.move.source);
      gp.storage.items.push({ ...i, slot: c.move.destination });
      gp.inventory = gp.inventory.filter(x => x.slot !== c.move.source);
    }
    f.advance(600); f.Town.store();
  }
  assert.equal(moves(), 1, 'exactly one move for the whole swap');
  assert.equal(gp.inventory.find(i => i.slot === 2)?.variance, better.variance, 'the better roll stays worn');
  assert.equal(gp.storage.items.length, 1, 'the low-rolled copy is stored');
});

test('weapon swaps follow the worn weapon\'s dominant attack and respect the chosen weapons', () => {
  const weaponFields = (paHi, maHi) => ({ canRepair: 1, reqLevelType1: 1, requiredLevel: 30,
    varianceIntMin240: 10, varianceIntMax244: paHi, varianceIntMin248: 12, varianceIntMax24c: paHi + 4, varianceFloatPerPlus250: 0,
    varianceIntMin254: 5, varianceIntMax258: maHi, varianceIntMin25c: 5, varianceIntMax260: maHi + 2, varianceFloatPerPlus264: 0 });
  const rolls = String((31n << 20n) | (31n << 25n)); // perfect attack rolls (stat indexes 4 and 5)
  const weapon = (slot, ref, pa, ma) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, plus: 0, magic: [], variance: rolls, tooltip: { fields: weaponFields(pa, ma) } });
  const drive = fixtureIn => {
    const f = fixtureIn, gp = f.World.gp;
    f.pet.inventory = [];
    f.Settings.profile.items.autoEquip = true;
    gp.progression = { ...(gp.progression || {}), level: 30, experience: '100' };
    f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
    for (let n = 0; n < 6 && f.Town.trip?.phase === 'store'; n++) {
      f.advance(1000); f.Town.store();
      const c = f.commands.at(-1);
      if (c?.kind === 'inventory-move') {
        const candidate = gp.inventory.find(i => i.slot === c.source), worn = gp.inventory.find(i => i.slot === c.destination);
        candidate.slot = c.destination; worn.slot = c.source;
      }
      f.advance(600); f.Town.store();
    }
    return f;
  };
  // A physical worn weapon: a magical blade with far better MA but worse PA never swaps in.
  let f = townFixture();
  const gp0 = f.World.gp;
  gp0.inventory = gp0.inventory.filter(i => i.slot !== 6);
  gp0.inventory.push(weapon(6, 900, 20, 8), weapon(16, 901, 12, 40));
  f = drive(f);
  assert.equal(f.commands.some(c => c.kind === 'inventory-move'), false, 'a physical build keeps the physical weapon');
  // A strictly better physical blade does swap in — while the worn one is not the chosen primary weapon.
  f = drive(townFixture());
  const gp1 = f.World.gp;
  gp1.inventory = gp1.inventory.filter(i => i.slot !== 6);
  const worn1 = weapon(6, 900, 20, 8); gp1.inventory.push(worn1, weapon(16, 902, 30, 10));
  f = drive(f);
  assert.deepEqual(f.commands.filter(c => c.kind === 'inventory-move').map(c => c.source), [16], 'the better physical weapon is worn');
  assert.equal(f.World.gp.inventory.find(i => i.slot === 6)?.refObjId, 902);
  // The chosen primary weapon is protected: nothing swaps.
  f = drive(townFixture());
  const gp2 = f.World.gp;
  gp2.inventory = gp2.inventory.filter(i => i.slot !== 6);
  const worn2 = weapon(6, 900, 20, 8);
  gp2.inventory.push(worn2, weapon(16, 902, 30, 10));
  f.Settings.profile.items.gear.primaryWeapon = f.BuffGear.key(worn2);
  f = drive(f);
  assert.equal(f.commands.some(c => c.kind === 'inventory-move'), false, 'the chosen primary weapon is never replaced');
});

test('town deposits Star, Moon and Sun gear from the character bag and the pet, and nothing else', () => {
  const f = townFixture(), gp = f.World.gp;
  const gear = (slot, ref, tooltip) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Gear', tooltip });
  gp.inventory.push(gear(20, 2001, { fields: { rarity: 2, itemClass: 2 } }), gear(21, 2002, { fields: { rarity: 0 } }), gear(22, 2003, { fields: { rarity: 1 } }));
  f.pet.inventory = [gear(0, 2004, { fields: { rarity: 2, itemClass: 3 } }), gear(1, 2005, { fields: { rarity: 0 } })];
  f.Town.begin(); f.Town.enter('store');
  gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  const stored = [];
  for (let n = 0; n < 12 && f.Town.trip?.phase === 'store'; n++) {
    f.advance(1000); f.Town.store(); const c = f.commands.at(-1);
    if (c.kind === 'cos-transfer') { const i = f.pet.inventory.find(i => i.slot === c.source); gp.inventory.push({ ...i, slot: c.destination }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== c.source); }
    else if (c.kind === 'storage-move' && f.Town.trip?.pending) { const i = gp.inventory.find(i => i.slot === c.move.source); stored.push(i.refObjId); gp.storage.items.push({ ...i, slot: c.move.destination }); gp.inventory = gp.inventory.filter(i => i.slot !== c.move.source); }
    f.advance(600); f.Town.store();
  }
  assert.deepEqual(stored.sort(), [2001, 2004]);
  assert.equal(f.Town.trip.phase, 'close-storage');
  assert.ok(gp.inventory.some(i => i.refObjId === 2002) && gp.inventory.some(i => i.refObjId === 2003));
  assert.ok(f.pet.inventory.some(i => i.refObjId === 2005));
});
test('SoX deposit can be switched off, leaving gear where it is', () => {
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().storeSox = false;
  gp.inventory.push({ slot: 20, refObjId: 2001, typeFlags: 44 | (6 << 7), quantity: 1, tooltip: { fields: { rarity: 2, itemClass: 1 } } });
  f.Town.begin(); f.Town.enter('store'); gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; gp.target = 60;
  f.Town.store(); assert.notEqual(f.commands.at(-1).kind, 'storage-move');
  assert.equal(f.Town.eligible(gp.inventory.at(-1)), false);
});
test('town sells ordinary pet equipment while leaving valuable equipment in the pet bag', () => {
  const f = townFixture(), gp = f.World.gp;
  const normal = { slot: 5, refObjId: 1100, typeFlags: 44 | (6 << 7), quantity: 1, plus: 12, magic: ['123'], tooltip: { fields: { rarity: 0 } } };
  const rare = { ...normal, slot: 6, refObjId: 1101, tooltip: { fields: { rarity: 2, itemClass: 3 } } };
  f.pet.status = 20; f.pet.inventory = [rare, normal];
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick(); const move = f.commands.at(-1);
  assert.equal(move.kind, 'cos-transfer'); assert.equal(move.source, 5);
  gp.inventory.push({ ...normal, slot: move.destination }); f.pet.inventory = [rare];
  f.advance(1000); f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'shop-sell'); assert.equal(f.commands.at(-1).slot, move.destination);
  gp.inventory = gp.inventory.filter(i => i.slot !== move.destination);
  f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair'); assert.equal(f.pet.inventory[0].refObjId, 1101);
  assert.equal(f.commands.filter(c => c.kind === 'cos-transfer').length, 1);
});

test('town never sells items the game marks unsellable, and skips a refused sale instead of ending the trip', () => {
  const f = townFixture(), gp = f.World.gp;
  const ware = (slot, ref, fields) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, plus: 0, magic: [], tooltip: { fields: { rarity: 0, ...fields } } });
  const quest = ware(4, 1099, { canSell: 0 }), refused = ware(5, 1100, { canSell: 1 }), other = ware(6, 1101, { canSell: 1 });
  f.Town.cfg().storeSox = false;
  assert.equal(f.Town.sellable(quest), false, 'CanSell 0 is never offered');
  f.ItemRules.set([quest.refObjId], { act: 'sell' }); assert.equal(f.Town.sellable(quest), false, 'not even with a Sell rule');
  f.pet.status = 20; f.pet.inventory = [quest, refused, other];
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'cos-transfer'); assert.equal(f.commands.at(-1).source, 5);
  gp.error = 'Inventory rejected: 2'; f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip?.phase, 'sell', 'a refused pet-to-bag move does not end the trip');
  assert.equal(f.commands.at(-1).kind, 'cos-transfer'); assert.equal(f.commands.at(-1).source, 6, 'the next item moves instead');
  gp.error = null;
  gp.inventory.push({ ...other, slot: f.commands.at(-1).destination }); f.pet.inventory = [quest, refused];
  f.advance(1000); f.Town.tick(); const sale = f.commands.at(-1);
  assert.equal(sale.kind, 'shop-sell');
  gp.inventory = gp.inventory.filter(i => i.slot !== sale.slot);
  f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair');
  assert.equal(f.commands.filter(c => c.kind === 'cos-transfer').map(c => c.source).join(','), '5,6', 'the refused item is not offered again');
});

test('the surplus of restocked potions above the refill amount is sold, down to the target', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.cfg().sellExcess = true;
  f.pet.inventory = [];
  gp.inventory.push({ slot: 16, refObjId: 15, typeFlags: 4332, quantity: 80 });
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick();
  assert.equal(f.commands.at(-1).kind, 'shop-sell', 'the surplus stack is sold from the character bag');
  assert.equal(f.commands.at(-1).slot, 16);
  assert.equal(f.commands.at(-1).quantity, 31, '81 picked-up MP potions above a target of 50 sell exactly 31');
  gp.inventory.find(i => i.slot === 16).quantity -= 31;
  f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair', 'at the target the trip moves on');
  assert.equal(gp.inventory.filter(i => i.refObjId === 15).reduce((n, i) => n + i.quantity, 0), 50);
});

test('a refused surplus sale is skipped without ending the trip, and sellExcess off leaves picked-up potions alone', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.cfg().sellExcess = true;
  f.pet.inventory = [];
  gp.inventory = gp.inventory.filter(i => i.slot !== 15);
  gp.inventory.push({ slot: 16, refObjId: 15, typeFlags: 4332, quantity: 80 }, { slot: 17, refObjId: 15, typeFlags: 4332, quantity: 10 });
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick(); assert.equal(f.commands.at(-1).slot, 16); assert.equal(f.commands.at(-1).quantity, 40);
  gp.error = 'Inventory rejected: 2'; f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip?.phase, 'sell', 'a refused surplus sale does not end the trip');
  gp.error = null; f.advance(1000); f.Town.tick();
  assert.equal(f.commands.filter(c => c.kind === 'shop-sell').length, 2, 'the refused stack is not offered again');
  assert.equal(f.commands.at(-1).slot, 17); assert.equal(f.commands.at(-1).quantity, 10, 'another stack still sells its surplus');
  gp.inventory = gp.inventory.filter(i => i.slot !== 17); f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair', 'with only the refused stack left the trip moves on');
  assert.equal(gp.inventory.find(i => i.slot === 16).quantity, 80, 'the refused stack is kept whole');
  const off = townFixture(); off.Town.cfg().sellExcess = false; off.pet.inventory = [];
  off.World.gp.inventory.push({ slot: 16, refObjId: 15, typeFlags: 4332, quantity: 80 });
  off.Town.begin(); off.Town.enter('sell'); off.World.gp.target = 62; off.World.gp.shop = { npc: 62 };
  off.Town.tick();
  assert.equal(off.commands.some(c => c.kind === 'shop-sell'), false, 'off by default nothing is sold');
  assert.equal(off.Town.trip.phase, 'repair');
});

function stalledSale() {
  const f = townFixture(), gp = f.World.gp;
  const ware = (slot, ref) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } });
  f.Town.cfg().storeSox = false;
  f.pet.status = 20; f.pet.inventory = [ware(5, 1100), ware(6, 1101)];
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'cos-transfer'); assert.equal(f.commands.at(-1).source, 5);
  gp.inventoryPending = true; f.advance(16000); f.Town.tick();
  return { f, gp, ware };
}
const sales = f => f.commands.filter(c => c.kind === 'cos-transfer');
test('a stalled sale is not sent again: the trip waits for the game, closes the shop and sells from what is left', () => {
  const { f, gp, ware } = stalledSale();
  assert.equal(f.Town.trip?.phase, 'settle'); assert.equal(f.Hunt.running, true);
  assert.match(f.Town.message, /timed out.*Nothing is sent again.*repair merchant over/);
  f.advance(30000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'settle'); assert.equal(sales(f).length, 1, 'nothing is sent while the game is busy');
  gp.inventoryPending = false; f.pet.inventory = [ware(6, 1101)]; f.Town.tick();
  assert.equal(f.commands.at(-1).kind, 'npc-close');
  f.Town.tick(); assert.equal(f.commands.filter(c => c.kind === 'npc-close').length, 1, 'the close is sent once');
  gp.target = null; gp.shop = null; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-smith');
  f.Town.walk = () => true; f.Town.tick(); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'open-smith'); assert.equal(f.commands.at(-1).kind, 'select');
  gp.target = 62; gp.targetCapabilities = 9; f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'shop-open');
  gp.shop = { npc: 62 }; gp.shopCompletionRevision++; f.Town.tick(); f.Town.tick();
  assert.deepEqual(sales(f).map(c => c.source), [5, 6], 'the item the stalled move took is not offered again');
  const move = sales(f).at(-1);
  gp.inventory.push({ ...ware(6, 1101), slot: move.destination }); f.pet.inventory = [];
  f.advance(1000); f.Town.tick(); const sale = f.commands.at(-1);
  assert.equal(sale.kind, 'shop-sell'); assert.equal(sale.slot, move.destination);
  gp.inventory = gp.inventory.filter(i => i.slot !== move.destination); f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair');
});
test('a second stalled transaction in the same trip stops the town cycle', () => {
  const { f, gp } = stalledSale();
  gp.inventoryPending = false; gp.target = null; gp.shop = null; f.Town.tick();
  f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 }; f.Town.tick();
  assert.equal(sales(f).at(-1).source, 5);
  gp.inventoryPending = true; f.advance(16000); f.Town.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  assert.match(f.Town.message, /Inventory transaction timed out\. No repeat command sent/);
  assert.equal(sales(f).length, 2);
});
test('a game that never finishes the stalled transaction is reloaded once, with hunting kept for the reconnect', () => {
  const { f, gp } = stalledSale(); let reloads = 0;
  f.Reconnect.doReload = () => { reloads++; };
  f.World.charName = f.Town.trip.character = 'Tester'; f.Reconnect.snapshot();
  assert.equal(f.Town.trip.phase, 'settle');
  f.advance(59000); f.Town.tick(); assert.equal(reloads, 0);
  f.advance(2000); f.Town.tick();
  assert.equal(reloads, 1); assert.equal(f.Town.trip, null);
  assert.equal(JSON.parse(f.storage.get('sro-lean-reload')).pending.hunting, true);
  assert.equal(gp.inventoryPending, true);
  assert.equal(sales(f).length, 1);
  f.Town.begin(); f.Town.enter('settle'); f.Town.trip.resume = 'walk-smith';
  f.advance(61000); f.Town.tick();
  assert.equal(reloads, 1, 'a game that never answers is not reloaded in a loop');
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /again after a reload/);
});
test('a stalled warehouse deposit puts the item first in line when the warehouse is opened again', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('store');
  gp.storage = { npc: 60, phase: 'open', capacity: 5, items: [] }; gp.target = 60;
  f.Town.store(); const move = f.commands.at(-1); assert.equal(move.kind, 'cos-transfer');
  const item = f.pet.inventory.find(i => i.slot === move.source);
  f.pet.inventory = f.pet.inventory.filter(i => i !== item); gp.inventory.push({ ...item, slot: move.destination });
  f.advance(1000); f.Town.store();
  const deposits = () => f.commands.filter(c => c.kind === 'storage-move');
  assert.equal(deposits().length, 1); assert.equal(deposits()[0].move.source, move.destination);
  gp.inventoryPending = true; f.advance(16000); f.Town.store();
  assert.equal(f.Town.trip.phase, 'settle');
  gp.inventoryPending = false; f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'npc-close');
  gp.storage = null; gp.target = null; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-storage');
  f.Town.walk = () => true; f.Town.tick(); f.Town.tick();
  gp.target = 60; gp.targetCapabilities = 4; f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'storage-open');
  gp.storage = { npc: 60, phase: 'open', capacity: 5, items: [] }; f.Town.tick(); f.Town.tick();
  assert.equal(deposits().length, 2); assert.equal(deposits()[1].move.source, move.destination, 'the bag item is deposited, not left in the bag');
});
test('a stalled transaction outside a shop or the warehouse still stops the trip', () => {
  const f = townFixture();
  f.Town.begin(); f.Town.enter('pet-revive'); f.Town.trip.pending = { at: f.Town.trip.at };
  f.World.gp.inventoryPending = true; f.advance(16000);
  f.Town.pendingDone(() => false);
  assert.equal(f.Town.trip, null); assert.match(f.Town.message, /timed out\. No repeat command sent/);
});

test('town sells unprotected character bag items only when the bag switch is on', () => {
  const ware = { slot: 30, refObjId: 1100, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Sword', plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } };
  const run = on => {
    const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = on; f.Items.data.set(1100, { name: 'Sword', code: 'ITEM_CH_SWORD_01_A' }); f.Town.cfg().storeSox = false;
    f.pet.inventory = []; gp.inventory.push({ ...ware });
    f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
    return f;
  };
  const off = run(false); off.Town.tick();
  assert.equal(off.commands.some(c => c.kind === 'shop-sell'), false); assert.equal(off.Town.trip.phase, 'repair');
  const f = run(true), gp = f.World.gp, potions = f.World.items().filter(i => f.Town.needed(i)).length;
  f.Town.tick(); const sale = f.commands.at(-1); assert.equal(sale.kind, 'shop-sell'); assert.equal(sale.slot, 30); assert.equal(sale.quantity, 1);
  f.advance(1000); f.Town.tick(); assert.equal(f.commands.filter(c => c.kind === 'shop-sell').length, 1);
  gp.inventory = gp.inventory.filter(i => i.slot !== 30); f.advance(1000); f.Town.tick();
  assert.equal(f.Town.trip.phase, 'repair'); assert.equal(f.commands.filter(c => c.kind === 'shop-sell').length, 1);
  assert.equal(f.World.items().filter(i => f.Town.needed(i)).length, potions);
  const keep = run(true); keep.Town.cfg().keep = 'sword'; keep.Town.tick();
  assert.equal(keep.commands.some(c => c.kind === 'shop-sell'), false);
});

test('with bag selling on, a full bag sells at the repair merchant before potions are bought', () => {
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = true; f.Town.cfg().petFull = false; f.Town.cfg().storage = null;
  const equip = gp.equipmentSlotCount || 13, held = f.World.items().length;
  gp.inventorySlotCount = equip + held + 4;
  for (let n = 0; n < 4; n++) gp.inventory.push({ slot: equip + held + n, refObjId: 3000 + n, typeFlags: 108, quantity: 1, name: 'Junk ' + n });
  assert.equal(f.World.freeBagSlots(), 0);
  f.Town.begin(); f.Town.arrived();
  assert.equal(f.Town.trip.phase, 'walk-smith');
  for (const [from, to] of [['close-smith', 'walk-vendor'], ['close-vendor', 'reverse']]) assert.equal(f.Town.closeNext(from), to);
  const off = townFixture(); off.Town.cfg().sellBag = false;
  off.Town.begin(); assert.equal(off.Town.closeNext('close-storage'), 'walk-smith'); assert.equal(off.Town.closeNext('close-smith'), 'walk-vendor'); assert.equal(off.Town.closeNext('close-vendor'), 'reverse', 'the reverse is used at the potion merchant');
  assert.equal(off.Town.trip.sellFirst, false);
});

test('bag selling sells only ordinary race gear: never pet summons, avatars, job suits, mall items or unknown gear', () => {
  // Item types from 1.150 itemdata, all of which the merchant buys (CanSell 1).
  const kinds = [
    { refObjId: 1200, typeFlags: 12 | (2 << 5) | (1 << 7) | (2 << 11), code: 'ITEM_COS_P_RABBIT_SCROLL', name: 'Rabbit summon scroll' },
    { refObjId: 1201, typeFlags: 44 | (13 << 7), code: 'ITEM_MALL_AVATAR_M_HAT', name: 'Avatar hat', tooltip: { fields: { rarity: 0 } } },
    { refObjId: 1202, typeFlags: 44 | (7 << 7), code: 'ITEM_CH_M_TRADE_01', name: 'Trader suit', tooltip: { fields: { rarity: 0 } } },
    { refObjId: 1203, typeFlags: 108 | (13 << 7) | (14 << 11), code: 'ITEM_MALL_PREMIUM_GOLDTIME', name: 'Premium' },
    { refObjId: 1204, typeFlags: 108 | (11 << 7) | (3 << 11), code: 'ITEM_ETC_ARCHEMY_MAGICTABLET_STR_01', name: 'Tablet' },
    { refObjId: 1205, typeFlags: 44 | (6 << 7), code: 'ITEM_FORT_FORTRESS_SWORD', name: 'Fortress sword', tooltip: { fields: { rarity: 0 } } },
    { refObjId: 1206, typeFlags: 44 | (6 << 7), code: '', name: 'Uncatalogued blade', tooltip: { fields: { rarity: 0 } } },
  ];
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = true; f.Town.cfg().storeSox = false; f.pet.inventory = [];
  kinds.forEach((k, n) => { if (k.code) f.Items.data.set(k.refObjId, { name: k.name, code: k.code }); gp.inventory.push({ slot: 40 + n, quantity: 1, magic: [], ...k, code: undefined }); });
  for (const item of f.World.items().filter(i => i.slot >= 40)) assert.equal(f.Town.sellableBag(item), false, item.name);
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 }; f.Town.tick();
  assert.equal(f.commands.some(c => c.kind === 'shop-sell'), false); assert.equal(f.Town.trip.phase, 'repair');
  // An explicit Sell rule still sells a non-gear item from the bag; plain race gear needs none.
  f.ItemRules.set([1204], { act: 'sell' }); assert.equal(f.Town.sellableBag(f.World.items().find(i => i.refObjId === 1204)), true);
  f.Items.data.set(1300, { name: 'Bow', code: 'ITEM_CH_BOW_02_B' });
  assert.equal(f.Town.sellableBag({ slot: 60, refObjId: 1300, typeFlags: 44 | (6 << 7), quantity: 1, magic: [], tooltip: { fields: { rarity: 0 } } }), true);
});

test('with bag selling on and a full bag, the trip sells before the warehouse so pet loot has a bag slot to pass through', () => {
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = true; f.Town.cfg().petFull = false;
  const equip = gp.equipmentSlotCount || 13, held = f.World.items().length;
  gp.inventorySlotCount = equip + held + 2;
  for (let n = 0; n < 2; n++) gp.inventory.push({ slot: equip + held + n, refObjId: 3100 + n, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Spare ' + n, magic: [], tooltip: { fields: { rarity: 0 } } });
  assert.equal(f.World.freeBagSlots(), 0); assert.ok(f.pet.inventory.some(i => f.Town.eligible(i)), 'the pet holds warehouse loot');
  f.Town.begin(); f.Town.arrived();
  assert.equal(f.Town.trip.phase, 'walk-smith');
  assert.deepEqual([...f.Town.trip.order], ['smith', 'storage', 'vendor']);
  for (const [from, to] of [['close-smith', 'walk-storage'], ['close-storage', 'walk-vendor'], ['close-vendor', 'reverse']]) assert.equal(f.Town.closeNext(from), to);
  // With room in the bag the warehouse still comes first.
  const g = townFixture(); g.Town.cfg().sellBag = true; g.Town.cfg().petFull = false; g.Town.begin(); g.Town.arrived();
  assert.equal(g.Town.trip.phase, 'walk-storage'); assert.equal(g.Town.closeNext('close-storage'), 'walk-smith'); assert.equal(g.Town.closeNext('close-smith'), 'walk-vendor');
});

test('with bag selling on, the bag sells before pet loot, so a full bag frees a slot for the pet loot', () => {
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = true; f.Town.cfg().storeSox = false;
  f.Items.data.set(1100, { name: 'Sword', code: 'ITEM_CH_SWORD_01_A' });
  const equip = gp.equipmentSlotCount || 13, held = f.World.items().length, spare = equip + held;
  gp.inventorySlotCount = spare + 1;
  gp.inventory.push({ slot: spare, refObjId: 1100, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Sword', plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } });
  assert.equal(f.World.freeBagSlots(), 0); assert.ok(f.pet.inventory.some(i => f.Town.sellable(i)), 'the pet holds loot to sell');
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.tick();
  const first = f.commands.at(-1);
  assert.equal(first.kind, 'shop-sell', 'the bag item sells first'); assert.equal(first.slot, spare);
  gp.inventory = gp.inventory.filter(i => i.slot !== spare); f.advance(1000); f.Town.tick();
  const move = f.commands.at(-1);
  assert.equal(move.kind, 'cos-transfer', 'then pet loot moves to the bag'); assert.equal(move.toCos, false); assert.equal(move.destination, spare, 'through the slot the sale freed');
  const loot = f.pet.inventory.find(i => i.slot === move.source);
  gp.inventory.push({ ...loot, slot: spare }); f.pet.inventory = f.pet.inventory.filter(i => i.slot !== move.source); f.advance(1000); f.Town.tick();
  const sale = f.commands.at(-1);
  assert.equal(sale.kind, 'shop-sell', 'and sells from there'); assert.equal(sale.slot, spare);
  const off = townFixture(), og = off.World.gp; off.Town.cfg().sellBag = false; off.Items.data.set(1100, { name: 'Sword', code: 'ITEM_CH_SWORD_01_A' });
  og.inventory.push({ slot: 40, refObjId: 1100, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Sword', plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } });
  off.Town.begin(); off.Town.enter('sell'); og.target = 62; og.shop = { npc: 62 }; off.Town.tick();
  assert.equal(off.commands.at(-1).kind, 'cos-transfer', 'with bag selling off only pet loot sells, as before');
});

test('a nearly full bag that nothing in town empties: warned on arrival, pet still sold, then a stop that says why', () => {
  const gear = (slot, ref) => ({ slot, refObjId: ref, typeFlags: 44 | (6 << 7), quantity: 1, name: 'Blade ' + ref, plus: 0, magic: [], tooltip: { fields: { rarity: 0 } } });
  const kept = (slot, ref) => ({ slot, refObjId: ref, typeFlags: 108, quantity: 1, name: 'Kept ' + ref });
  const fill = (f, make) => { const gp = f.World.gp; for (let s = 13; f.World.freeBagSlots() > 1; s++) if (!gp.inventory.some(i => i.slot === s)) gp.inventory.push(make(s, 3000 + s)); };
  const trip = (f) => {
    const gp = f.World.gp; f.pet.status = 6; f.pet.inventory = Array.from({ length: 6 }, (_, n) => gear(n, 1100 + n));
    f.Town.begin(); f.Town.arrived(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 };
    let seen = f.commands.length;
    for (let n = 0; n < 40 && f.Town.trip?.phase === 'sell'; n++) {
      f.Town.tick();
      for (; seen < f.commands.length; seen++) {
        const c = f.commands[seen];
        if (c.kind === 'cos-transfer') { const i = f.pet.inventory.find(i => i.slot === c.source); gp.inventory.push({ ...i, slot: c.destination }); f.pet.inventory = f.pet.inventory.filter(x => x !== i); }
        if (c.kind === 'shop-sell') gp.inventory = gp.inventory.filter(i => i.slot !== c.slot);
      }
      f.advance(1000);
    }
    assert.equal(f.Town.trip?.phase, 'repair', 'the pet loot sells and the trip carries on'); assert.equal(f.pet.inventory.length, 0);
    gp.inventory.find(i => i.slot === 6).durability = 10; gp.inventory.find(i => i.slot === 15).quantity = 50;
    f.Town.leave();
  };
  // Bag selling off, a bag of the player's own things: the beko report.
  const f = townFixture(); f.Town.cfg().sellBag = false; f.Town.cfg().storeSox = false; fill(f, kept);
  trip(f);
  assert.ok(f.notices.some(m => /nothing in it is sold or stored/.test(m)), 'warned on arrival');
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  assert.match(f.Town.message, /Bag still full after town \(1 free slot; it needs 2\)/);
  assert.match(f.Town.message, /Selling pet loot does not free bag space/);
  assert.match(f.Town.message, /turn on "Sell ordinary gear from the character bag too"/);
  // Bag selling on, the same bag: only Sell or Store rules would empty it.
  const g = townFixture(); g.Town.cfg().sellBag = true; g.Town.cfg().storeSox = false; g.Items.filesLoaded = true; fill(g, kept);
  trip(g);
  assert.ok(g.notices.some(m => /nothing in it is sold or stored/.test(m)));
  assert.match(g.Town.message, /only ordinary Chinese \/ European gear sells from the bag/);
  // Bag selling on, a bag of plain gear: no warning, the bag sells and the trip walks back.
  const h = townFixture(); h.Town.cfg().sellBag = true; h.Town.cfg().storeSox = false; h.Items.filesLoaded = true;
  fill(h, (s, r) => { h.Items.data.set(r, { name: 'Sword', code: 'ITEM_CH_SWORD_01_A' }); return gear(s, r); });
  trip(h);
  assert.equal(h.notices.some(m => /nothing in it is sold or stored/.test(m)), false, 'no warning when the bag sells');
  assert.doesNotMatch(h.Town.message, /stopped/);
  // A bag item the warehouse takes also counts, and so does a catalogue that has not loaded yet.
  const k = townFixture(); k.Town.cfg().sellBag = false; fill(k, kept); k.ItemRules.set([3020], { act: 'store' });
  assert.equal(k.Town.bagClearable(), true);
  const u = townFixture(); u.Town.cfg().sellBag = true; fill(u, kept); u.Items.filesLoaded = false;
  assert.equal(u.Town.bagClearable(), true, 'unknown codenames never warn');
});

test('pet summon scrolls and flutes are never sold, from the pet or the bag, even with a Sell rule', () => {
  const summons = [
    { refObjId: 9000, typeFlags: 12 | (2 << 5) | (1 << 7) | (2 << 11), quantity: 1, name: 'Rabbit summon scroll' },
    { refObjId: 9001, typeFlags: 12 | (2 << 5) | (1 << 7) | (1 << 11), quantity: 1, name: 'Pet flute' },
  ];
  const f = townFixture(), gp = f.World.gp; f.Town.cfg().sellBag = true;
  f.pet.inventory = summons.map((s, n) => ({ slot: n, ...s }));
  summons.forEach((s, n) => { gp.inventory.push({ slot: 40 + n, ...s }); f.Items.data.set(s.refObjId, { name: s.name, code: 'ITEM_COS_P_RABBIT_SCROLL' }); });
  f.Town.begin(); f.Town.enter('sell'); gp.target = 62; gp.shop = { npc: 62 }; f.Town.tick();
  assert.equal(f.commands.some(c => /sell/.test(c.kind)), false, 'nothing offered to the merchant');
  assert.equal(f.Town.trip.phase, 'repair'); assert.equal(f.pet.inventory.length, 2);
  f.ItemRules.set([9000, 9001], { act: 'sell' });
  for (const s of summons) { assert.equal(f.Town.sellable(s), false, s.name); assert.equal(f.Town.sellableBag({ slot: 40, ...s }), false, s.name); }
});

test('Sell Star gear too sells Star instead of depositing it, and leaves Moon and Sun', () => {
  const f = townFixture(); f.Town.cfg().sellBag = true; f.Town.cfg().storeSox = true; f.Town.cfg().keep = '';
  f.Items.data.set(1400, { name: 'Star blade', code: 'ITEM_CH_SWORD_11_A_RARE' });
  const sox = { slot: 60, refObjId: 1400, name: 'Star blade', typeFlags: 44 | (6 << 7), quantity: 1, magic: [], codename: 'ITEM_CH_SWORD_11_A_RARE', tooltip: { fields: { rarity: 2, itemClass: 1 } } };
  assert.deepEqual([f.Town.depositItem(sox), f.Town.sellable(sox), f.Town.sellableBag(sox)], [true, false, false], 'default: SoX is deposited');
  f.Town.cfg().sellStar = true;
  assert.deepEqual([f.Town.depositItem(sox), f.Town.sellable(sox), f.Town.sellableBag(sox)], [false, true, true], 'switch on: SoX is sold');
  const moon = { ...sox, slot: 61, refObjId: 1401, name: 'Moon blade', codename: 'ITEM_CH_SWORD_11_B_RARE', tooltip: { fields: { rarity: 2, itemClass: 2 } } };
  assert.deepEqual([f.Town.depositItem(moon), f.Town.sellable(moon)], [true, false], 'Moon is still deposited');
  f.Town.cfg().keep = 'star blade';
  assert.equal(f.Town.sellable(sox), false, 'Keep names still protect it');
});

test('town refuses selling at the wrong merchant or after the pet is replaced', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('sell');
  f.World.gp.target = 61; f.World.gp.shop = { npc: 61 };
  f.Town.tick(); assert.equal(f.Town.trip, null); assert.equal(f.commands.some(c => c.kind === 'cos-transfer'), false);
  const g = townFixture(); g.Town.begin(); g.Town.enter('sell');
  g.World.gp.target = 62; g.World.gp.shop = { npc: 62 }; g.Town.tick();
  g.Town.trip.salePetGid = 999; g.advance(1000); g.Town.tick();
  assert.equal(g.Town.trip, null); assert.match(g.Town.message, /pet changed/);
});

test('town buys X-Large HP and MP even when the saved potion selections are small', () => {
  const f = townFixture(), r = f.Restock.cfg(), gp = f.World.gp;
  r.hp.on = true; r.hp.refObjId = 101; r.hp.low = 5; r.hp.target = 30; r.mp.refObjId = 102;
  f.Restock.cfg().hp.target = 50;
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [101,8,102,15].map((refObjId, slot) => ({ refObjId, slot, tab: 0, maxStack: 100, price: '10', previews: [{ refObjId, typeFlags: slot < 2 ? 2284 : 4332 }] })) };
  f.Town.buy(); assert.equal(f.commands.at(-1).slot, 1); assert.equal(f.commands.at(-1).quantity, 50);
  gp.inventory.push({ slot: 16, refObjId: 8, typeFlags: 2284, quantity: 50 });
  f.advance(1000); f.Town.buy(); assert.equal(f.commands.at(-1).slot, 3); assert.equal(f.commands.at(-1).quantity, 49);
  gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.advance(1000); f.Town.buy(); assert.equal(f.Town.trip.phase, 'close-vendor');
  assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 2);
  assert.equal(f.commands.some(c => c.kind === 'shop-buy' && [0,2].includes(c.slot)), false);
});

test('shared refill defaults are 100 HP and 300 MP and purchases only the missing potions', () => {
  const defaults = fixture().Town.supplies();
  assert.deepEqual(Array.from(defaults, s => s.target), [100, 300]);
  const f = townFixture(), gp = f.World.gp;
  f.Restock.cfg().hp.on = true; Object.assign(f.Restock.cfg().hp, { target: 100 }); f.Restock.cfg().mp.target = 300;
  gp.inventory.push({ slot: 16, refObjId: 8, typeFlags: 2284, quantity: 72 });
  gp.inventory.find(i => i.refObjId === 15).quantity = 275;
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [8,15].map((refObjId, slot) => ({ refObjId, slot, tab: 0, maxStack: 50, price: '10', previews: [{ refObjId, typeFlags: slot ? 4332 : 2284 }] })) };
  f.Town.buy(); assert.equal(f.commands.at(-1).quantity, 28); assert.equal(f.commands.at(-1).slot, 0);
  gp.inventory.find(i => i.refObjId === 8).quantity = 100;
  f.advance(1000); f.Town.buy(); assert.equal(f.commands.at(-1).quantity, 25); assert.equal(f.commands.at(-1).slot, 1);
  gp.inventory.find(i => i.refObjId === 15).quantity = 300;
  f.advance(1000); f.Town.buy(); assert.equal(f.Town.trip.phase, 'close-vendor');
});

test('shared 1000 MP target applies to low supplies, full bags and revival trips', () => {
  for (const reason of ['low', 'full', 'pet', 'revival']) {
    const f = townFixture(), r = f.Restock.cfg(); r.mp.target = 1000; f.Town.cfg().petFull = reason === 'pet';
    if (reason === 'full') {
      f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 250;
      f.World.freeBagSlots = () => 1;
      assert.equal(f.Town.reason(), 'character bag nearly full');
    } else if (reason === 'low') assert.equal(f.Town.reason(), 'potions running low');
    else if (reason === 'pet') assert.equal(f.Town.reason(), 'pickup pet nearly full');
    f.Town.begin(reason === 'revival');
    assert.equal(f.Town.trip.supplies[0].target, 1000);
    assert.equal(f.Restock.supplies()[0].target, 1000);
    // A target is a total: top up 975 to 1000, rather than buy 1000 more.
    f.World.freeBagSlots = () => 25;
    f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 975;
    f.Town.enter('buy'); f.World.gp.target = 61;
    f.World.gp.shop = { npc: 61, offers: [{ refObjId: 15, slot: 0, tab: 0, maxStack: 50, price: '10', previews: [{ refObjId: 15, typeFlags: 4332 }] }] };
    f.Town.buy(); assert.equal(f.commands.at(-1).kind, 'shop-buy'); assert.equal(f.commands.at(-1).quantity, 25);
  }
});

test('legacy town profiles migrate active refill targets once and preserve walking-only targets', () => {
  for (const enabled of [false, true]) {
    const f = fixture();
    f.storage.set('sroAsistan:v7:profile:default', JSON.stringify({ potion: { restock: {
      hp: { target: 400 }, mp: { target: 1000 }, town: { enabled, stacks: { hp: 2, mp: 6 } }
    } } }));
    f.Settings.importOriginal();
    assert.equal(f.Restock.cfg().mp.target, enabled ? 300 : 1000);
    assert.equal(f.Restock.cfg().hp.target, enabled ? 100 : 400);
    assert.equal('stacks' in f.Town.cfg(), false);
    f.Restock.cfg().mp.target = 1000;
    f.storage.set('sroAsistan:v7:profile:default', JSON.stringify(f.Settings.profile));
    f.Settings.importOriginal(); assert.equal(f.Restock.cfg().mp.target, 1000);
  }
});

test('town rejects invalid potion counts and low-stock thresholds at the refill target', () => {
  for (const value of [0, 1.5, 10001, NaN]) {
    const f = townFixture(); f.Restock.cfg().mp.target = value;
    f.Town.begin(); assert.equal(f.Town.trip, null); assert.match(f.Town.message, /low-stock/);
  }
  const f = townFixture(); f.Restock.cfg().mp.low = 50;
  f.Town.begin(); assert.equal(f.Town.trip, null); assert.match(f.Town.message, /low-stock/);
});

test('town falls back to the merchant own MP potion instead of stopping when X-Large is unavailable', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Restock.cfg().mp.refObjId = 102; f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [{ refObjId: 102, tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: 102, typeFlags: 4332 }] }] };
  f.Town.buy(); f.advance(1000); f.Town.buy(); assert.ok(f.Town.trip, f.Town.message);
  assert.equal(f.commands.some(c => c.kind === 'shop-buy' && c.slot === 0), true);
  f.Town.tier = {};
});

test('town purchase requires exact quantity gain and enough gold, without duplicate buys', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [{ refObjId: 15, tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: 15, typeFlags: 4332 }] }] };
  f.Town.buy(); assert.equal(f.commands.at(-1).quantity, 49);
  gp.inventory.find(i => i.refObjId === 15).quantity++; f.advance(1000); f.Town.buy();
  assert.ok(f.Town.trip.pending); assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
  f.advance(15000); f.Town.buy(); assert.equal(f.Town.trip.phase, 'settle');
  f.Town.tick(); assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1, 'an unconfirmed purchase is never sent again');
  const g = townFixture(); g.Town.begin(); g.Town.enter('buy'); g.World.gp.target = 61; g.World.gp.shop = gp.shop; g.World.gp.progression.gold = '1';
  g.Town.buy(); assert.equal(g.commands.some(c => c.kind === 'shop-buy'), false); assert.match(g.Town.message, /gold/);
});
test('town buys what the gold covers and moves on instead of failing in the potion shop', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61; gp.progression.gold = '200';
  gp.shop = { npc: 61, offers: [{ refObjId: 15, tab: 0, slot: 0, maxStack: 100, price: '10', previews: [{ refObjId: 15, typeFlags: 4332 }] }] };
  f.Town.buy(); assert.equal(f.commands.at(-1).quantity, 20);
  gp.inventory.find(i => i.refObjId === 15).quantity += 20; gp.progression.gold = '5'; f.advance(1000); f.Town.buy();
  gp.progression.gold = '5'; f.advance(1000); f.Town.buy();
  assert.ok(f.Town.trip, 'trip continues'); assert.equal(f.commands.filter(c => c.kind === 'shop-buy').length, 1);
  assert.ok(f.Town.trip.buySkipped.includes(15));
});
test('a supply skipped in the shop does not fail the final checks and strand the character at the smith', () => {
  const f = townFixture(), gp = f.World.gp;
  gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory.find(i => i.slot === 6).durability = 10;
  gp.inventory = gp.inventory.filter(i => i.slot !== 14); gp.pose.x = 100;
  f.Town.begin(); f.Town.enter('leave');
  const short = f.Town.trip.supplies[0]; gp.inventory.find(i => i.refObjId === short.refObjId).quantity = 1;
  assert.equal(f.Town.supplyShort(f.Town.trip), true, 'a short supply the shop could have filled still blocks');
  f.Town.trip.buySkipped = [short.refObjId];
  assert.equal(f.Town.supplyShort(f.Town.trip), false, 'a skipped supply does not');
});
test('town repairs require restored durability and reverse return requires all final checks', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('repair'); gp.target = 62; gp.shop = { npc: 62 };
  f.Town.repair(); f.advance(1000); f.Town.repair(); assert.equal(f.Town.trip.phase, 'repair');
  assert.equal(f.commands.filter(c => c.kind === 'shop-repair').length, 1);
  f.advance(15000); f.Town.repair(); assert.equal(f.Town.trip, null);
  const g = townFixture(); g.Town.begin(); g.Town.enter('reverse');
  g.Town.tick(); assert.equal(g.commands.some(c => c.kind === 'item-use'), false); assert.equal(g.Hunt.running, false);
});
test('town repairs only count what the smith will repair, at the server maximum', () => {
  const f = townFixture(), gp = f.World.gp, weapon = gp.inventory.find(i => i.slot === 6);
  const refs = [{ paramId: 65, optionName: 'MATTR_NOT_REPARABLE' }, { paramId: 234, optionName: 'MATTR_REPAIR' }, { paramId: 80, optionName: 'MATTR_DUR' }];
  const opt = (id, amount) => String(BigInt(amount) << 32n | BigInt(id));
  weapon.durability = 10;
  const nrep = { slot: 2, refObjId: 902, typeFlags: 44 | (1 << 7), durability: 3, variance: '0', magic: [opt(65, 400)], magicReferences: refs, tooltip: weapon.tooltip };
  const lastRepair = { ...nrep, slot: 3, magic: [opt(234, 1)] }, accessory = { ...nrep, slot: 9, typeFlags: 44 | (5 << 7), magic: [] };
  gp.inventory.push(nrep, lastRepair, accessory);
  assert.equal(f.Town.damaged().length, 0, 'not repairable, one repair left and an accessory are all skipped by the smith');
  assert.equal(f.Town.wear().pct, 100, 'so their wear never starts a trip: only the full weapon counts');
  lastRepair.magic = [opt(234, 3)]; assert.equal(f.Town.damaged().map(d => d.slot).join(), '3', 'with repairs left it is repaired');
  // base 50, +58%: the server computes trunc(0.58 * 50) = 28, exact integers 29.
  const worn = { slot: 4, refObjId: 903, typeFlags: 44 | (1 << 7), durability: 78, variance: '0', magic: [opt(80, 58)], magicReferences: refs, tooltip: { fields: { canRepair: 1, varianceIntMin1c0: 50, varianceIntMax1c4: 50 } } };
  assert.equal(f.Town.maximum(worn), 78, 'the maximum the server restores');
});
test('town service keeps emergency potions active and prevents scroll actions in the same tick', () => {
  const f = townFixture(); f.Town.begin(); f.World.gp.inventory.push({ slot: 20, refObjId: 101, typeFlags: 2284, quantity: 5 });
  f.World.gp.vitals = [{ gid: 1, hp: 10, mp: 100, maxHp: 100, maxMp: 100 }];
  f.Controller.tick(); assert.equal(f.commands.at(-1).kind, 'item-use'); assert.equal(f.commands.at(-1).slot, 20);
  assert.equal(f.Town.trip.phase, 'recall'); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
});
test('town scroll refill uses gold offers, rejects packages and requires a spare return scroll', () => {
  const f = townFixture(), gp = f.World.gp;
  gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory = gp.inventory.filter(i => i.slot !== 13);
  // A missing return scroll is detected before leaving a shop, rather than returning unprepared.
  gp.inventory.push({ slot: 13, refObjId: 200, typeFlags: 0x09ec, quantity: 1 });
  f.Town.begin(); f.Town.enter('buy'); gp.inventory = gp.inventory.filter(i => i.slot !== 13); gp.target = 61;
  const offer = { refObjId: 200, tab: 0, slot: 3, maxStack: 50, price: '50', currency: 1, previews: [{ refObjId: 200, typeFlags: 0x09ec }] };
  gp.shop = { npc: 61, offers: [offer] }; f.Town.buy(); assert.equal(f.commands.at(-1).quantity, 2); assert.equal(f.commands.at(-1).slot, 3);
  gp.inventory.push({ slot: 13, refObjId: 200, typeFlags: 0x09ec, quantity: 2 }); f.advance(600); f.Town.buy(); assert.equal(f.Town.trip.phase, 'close-vendor');
  const g = townFixture(); g.Town.begin(); g.Town.enter('buy'); g.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 13); g.World.gp.target = 61;
  g.World.gp.shop = { npc: 61, offers: [{ ...offer, contents: [{ refObjId: 200, quantity: 10 }] }] };
  g.Town.buy(); assert.equal(g.commands.some(c => c.kind === 'shop-buy'), false); assert.equal(g.Hunt.running, false);
});
test('F8 requests native cancellation for an active town scroll cast', () => {
  const f = townFixture(); f.Town.tick(); f.World.gp.returnScroll = { name: 'Return', startedAtMs: 100000, durationMs: 20000 };
  f.toggleBot(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  assert.equal(f.commands.filter(c => c.kind === 'return-cancel').length, 1);
});
test('town setup records reachable approach points and validates the merchant catalogue', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Hunt.stop(); f.UI.draw = () => {}; gp.pose.x = 100;
  gp.target = 61; gp.targetCapabilities = 1;
  const old = f.Town.cfg().vendor; f.Town.save('vendor'); assert.equal(f.Town.cfg().vendor, old);
  gp.shop = { npc: 61, offers: [{ refObjId: 103, previews: [{ refObjId: 103, typeFlags: 4332 }] }] };
  f.Town.save('vendor'); assert.equal(f.Town.cfg().vendor.x, 100); assert.equal(f.Town.cfg().vendor.npc.x, 170);
  assert.equal(f.Restock.cfg().mp.refObjId, 103); assert.equal(f.Town.npc('vendor').gid, 61);
  gp.target = 60; gp.targetCapabilities = 4; gp.pose.x = 1000;
  const warehouse = f.Town.cfg().storage; f.Town.save('storage'); assert.equal(f.Town.cfg().storage, warehouse);
});
test('unexpected world reset cancels service and independent party work continues during town travel', () => {
  const f = townFixture(); f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  let calls = 0; f.Party.tick = () => calls++;
  const g = townFixture(); g.UI.mount = g.UI.draw = g.UI.update = g.Ticker.start = () => {}; g.boot();
  g.Town.begin(); g.Town.enter('walk-storage'); g.bus.emit('reset'); assert.equal(g.Town.trip, null); assert.equal(g.Hunt.running, false);
  f.Town.tick(); f.bus.emit('reset'); assert.ok(f.Town.trip); assert.equal(f.Hunt.running, true);
  f.Controller.tick(); assert.equal(calls, 1);
});
test('full pet latches town departure during combat and pending pickup without starting another fight', () => {
  for (const busy of ['cast', 'inventory']) {
    const f = townFixture(); f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
    let fights = 0; f.Hunt.tick = () => fights++;
    let casting = busy === 'cast'; f.World.isCasting = () => casting;
    f.World.gp.inventoryPending = busy === 'inventory';
    f.Controller.tick();
    assert.ok(f.Town.trip, 'Full pet must own the controller while ' + busy + ' settles');
    assert.equal(fights, 0); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
    f.Controller.tick(); assert.equal(fights, 0);
    casting = false; f.World.gp.inventoryPending = false; f.advance(600); f.Controller.tick();
    assert.equal(f.Town.trip.phase, 'recall-wait'); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  }
});
test('reserved town departure times out instead of returning to combat or repeating scrolls', () => {
  const f = townFixture(); f.World.gp.inventoryPending = true; f.Controller.tick();
  assert.ok(f.Town.trip); f.advance(31000); f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  assert.match(f.Town.message, /did not settle/); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
});
test('town readiness explains disabled automation and missing prerequisites before the pet fills', () => {
  const f = townFixture(); f.Town.cfg().enabled = false; assert.match(f.Town.status(), /chime is an alert/);
  f.Town.cfg().enabled = true; const smith = f.Town.cfg().smith; f.Town.cfg().smith = null; assert.match(f.Town.status(), /not ready:.*repair merchant/);
  f.Town.cfg().smith = smith; f.Town.cfg().gate = null; assert.match(f.Town.status(), /ready:/, 'no world statue is needed (issue #114)');
});
test('town recognizes the repair service bit', () => {
  const f = townFixture(), gp = f.World.gp; f.Hunt.stop(); f.UI.draw = () => {}; gp.pose.x = 200;
  gp.target = 62; gp.targetCapabilities = 9; f.Town.cfg().smith = null;
  f.Town.save('smith'); assert.ok(f.Town.cfg().smith, 'Shop + repair merchant must be accepted');
  f.Hunt.start(); f.Town.begin(); f.Town.enter('open-smith'); gp.target = 62; gp.targetCapabilities = 9;
  f.Town.tick(); assert.equal(f.commands.at(-1).kind, 'shop-open');
  gp.shop = { npc: 62 }; gp.shopCompletionRevision++; f.Town.tick(); assert.equal(f.Town.trip.phase, 'sell');
});
test('town rejects special-trade-only merchants as smiths and names only missing services', () => {
  const f = townFixture(), gp = f.World.gp; f.Hunt.stop(); f.UI.draw = () => {}; gp.pose.x = 200;
  gp.target = 62; gp.targetCapabilities = 0x801; f.Town.cfg().smith = null; f.Town.cfg().gate = null;
  f.Town.save('smith'); assert.equal(f.Town.cfg().smith, null);
  assert.equal(f.Town.validate(), 'Save missing town services: repair merchant.');
});
test('a town trip walks only to the services that have something to do', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.arrived();
  assert.deepEqual([...f.Town.trip.order], ['storage', 'smith', 'vendor'], 'loot to store, a worn weapon to mend, potions to buy (last: the reverse is used there)');
  f.Town.trip = null;
  f.pet.inventory = [];
  gp.inventory.find(i => i.slot === 15).quantity = 60; // MP potions at their target
  gp.inventory.find(i => i.slot === 6).durability = 10; // the weapon at its maximum
  f.Town.begin(); f.Town.arrived();
  assert.deepEqual([...f.Town.trip.order], [], 'nothing to store, buy or mend');
  assert.equal(f.Town.trip.phase, 'reverse', 'straight to the way back');
  assert.ok(f.Town.needs('vendor') === false && f.Town.needs('smith') === false && f.Town.needs('storage') === false);
  f.Town.trip = null;
  gp.inventory.find(i => i.slot === 13).quantity = 1; // one return scroll left
  f.Town.begin(); f.Town.arrived();
  assert.deepEqual([...f.Town.trip.order], ['vendor'], 'a return scroll to buy is work for the potion merchant');
});
test('town recall accepts landing variation around the saved arrival area', () => {
  const f = townFixture(); f.Town.tick(); f.Town.phase('entering-world');
  f.World.gp.pose = { regionId: 1, x: 350, y: 40, z: 180 }; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-storage', 'A nearby landing must start town services');
});
test('town recognizes a native world reset and waits for the fresh local player before services', () => {
  const f = townFixture(); f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot(); f.Town.tick();
  f.World.applyEvent({ kind: 'reset', epoch: 2 }); f.World.gp.pose.x = 350;
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  f.World.applyEvent({ kind: 'spawn', entity: { gid: 1, kind: 'player', regionId: 1, x: 350, y: 0, z: 100, appearanceState: [0], movementMode: 0 } });
  // After boot the pickup pet is not known yet: nothing to store, so the repair merchant comes first.
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'walk-smith');
});
test('town arrival still needs travel confirmation, settled state and the configured area', () => {
  const f = townFixture(); f.Town.cfg().arrivalRadius = 100; f.Town.tick(); f.World.gp.pose.x = 100;
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'recall-wait'); assert.match(f.Town.message, /accept the scroll request/);
  f.Town.phase('entering-world'); f.World.gp.pose.x = 350; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'recall-wait'); assert.match(f.Town.message, /25 m.*10 m/);
  f.World.gp.pose.x = 100; f.World.gp.returnScroll = {}; f.Town.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  f.World.gp.returnScroll = null; f.Town.tick(); assert.equal(f.Town.trip.phase, 'walk-storage');
});
test('reverse arrival cannot reuse the earlier recall transition', () => {
  const f = townFixture(); f.Town.tick(); f.Town.phase('entering-world'); f.Town.enter('reverse-wait');
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'reverse-wait');
  f.Town.phase('entering-world'); f.Town.tick(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, true);
});



test('alternating potion use cannot starve the return scroll', () => {
  const f = townFixture();
  // Model potion dispatch at every eligible 400 ms controller tick.
  let time = 100000;
  f.Potion.tick = () => { f.Potion.lastUse = time; };
  f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall');
  for (let i = 0; i < 10 && !f.commands.some(c => c.kind === 'item-use'); i++) {
    f.advance(100); time += 100; f.Controller.tick();
  }
  assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 13).length, 1);
  assert.equal(f.Town.trip.phase, 'recall-wait');
});

test('full character bag recalls before requiring space in town', () => {
  const f = townFixture(); f.pet.inventory = [];
  f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.World.gp.inventorySlotCount = 16;
  f.Settings.profile.hunt.stopInvFull = true;
  f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  assert.equal(f.commands.some(c => c.kind === 'item-use'), true);
  f.Town.phase('entering-world'); f.World.gp.pose.x = 100;
  f.advance(1000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /Returned to town; free/);
});

test('a pet full of protected items never sends the bot to town, and never strands it there', () => {
  const f = townFixture(); f.pet.inventory = [f.pet.inventory[2]]; f.pet.status = 1;
  assert.equal(f.Town.petClearable(f.Loot.pet()), false);
  assert.notEqual(f.Town.reason(), 'pickup pet nearly full');
  // A trip for another reason arrives without stopping the hunt because the pet cannot be emptied.
  f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  f.Town.phase('entering-world'); f.World.gp.pose.x = 100;
  f.advance(1000); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.doesNotMatch(f.Town.message, /pet is full/);
});

test('town revival overrides stop default and preserves reverse intent through bootstrap', () => {
  const f = townFixture();
  f.Town.cfg().deathReturn = 'death';
  f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  f.Settings.profileKey = 'profile:TestHero';
  f.World.local().appearanceState[0] = 2;
  f.Controller.tick(); f.advance(5100); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'rebirth' && c.choice === 1).length, 1);
  f.bus.emit('phase', 'entering-world'); f.bus.emit('reset'); f.bus.emit('character', 'TestHero');
  assert.equal(f.Controller.resumeAfterRevive, true);
  f.World.local().appearanceState[0] = 0; f.World.gp.pose.x = 100;
  f.World.gp.inventoryPending = true; f.Controller.tick(); assert.equal(f.Town.trip, null);
  f.World.gp.inventoryPending = false; f.Controller.tick();
  assert.equal(f.Town.trip.phase, 'walk-storage'); assert.equal(f.Town.trip.origin.x, 700);
  assert.equal(f.Hunt.deathAt, 0); assert.equal(f.WalkBack.active, null);
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  f.pet.inventory = [];
  f.Town.enter('reverse');
  f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.World.gp.inventory.find(i => i.slot === 6).durability = 10;
  f.advance(1000); f.Controller.tick();
  const reverse = f.commands.find(c => c.kind === 'item-use');
  assert.equal(reverse.slot, 14); assert.equal(reverse.reverseChoice, 3);
  f.bus.emit('phase', 'entering-world'); f.bus.emit('reset'); f.World.gp.pose.x = 700;
  f.advance(1000); f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, true);
  f.advance(1000); f.Controller.tick(); assert.equal(f.Town.trip, null);
});

test('after a death the bot reverses to the last return-scroll point unless it chose the death spot and died inside the hunting area', () => {
  const f = townFixture(), H = f.Hunt.cfg();
  assert.equal(f.botProfile({}).potion.restock.town.deathReturn, 'recall', 'the default keeps the bot able to start hunting after the reverse');
  assert.equal(f.botProfile({ potion: { restock: { town: { deathReturn: 'nonsense' } } } }).potion.restock.town.deathReturn, 'recall');
  const choose = (setting, deathAt) => {
    const g = townFixture(); g.Town.cfg().deathReturn = setting; g.Town.deathPoint = deathAt(g.Hunt.cfg().center);
    g.Town.lastScrollPoint = { ...g.Hunt.cfg().center }; g.Town.begin(true); return g.Town.trip ? g.Town.trip.reverseChoice : null;
  };
  const inside = c => ({ ...c, x: c.x + 10 }), outside = c => ({ ...c, x: c.x + 5000 });
  assert.equal(choose('recall', inside), 2); assert.equal(choose('death', inside), 3, 'chosen and inside the hunting area');
  assert.equal(choose('death', outside), 2, 'a death spot outside the hunting area cannot restart hunting, so the scroll point is used');
  assert.equal(choose('death', () => null), 2, 'no known death spot');
});
test('death during departure recovers instead of silently stopping hunting', () => {
  const f = townFixture(); f.Controller.tick();
  f.World.local().appearanceState[0] = 2; f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, true);
  f.advance(5100); f.Controller.tick();
  assert.equal(f.commands.some(c => c.kind === 'rebirth'), true);
  f.World.local().appearanceState[0] = 0; f.World.gp.pose.x = 100;
  f.Controller.tick(); assert.equal(f.Town.trip.phase, 'walk-storage');
  f.stopAll(); f.Controller.tick(); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
});

test('disabling town revival preserves explicit stop on death', () => {
  const f = townFixture(); f.Town.cfg().revive = false;
  f.World.local().appearanceState[0] = 2; f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.equal(f.commands.some(c => c.kind === 'rebirth'), false);
});



test('near-hunt party revival resumes without waiting for town arrival', () => {
  const f = townFixture(); f.pet.inventory = [];
  f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.World.local().appearanceState[0] = 2; f.Controller.tick();
  f.World.local().appearanceState[0] = 0; f.Controller.tick();
  assert.equal(f.Hunt.deathAt, 0); assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, true);
});



test('departure retries a rate-limited stop without needing the bot toggled', () => {
  for (const trigger of ['potions', 'pet']) {
    const f = townFixture();
    if (trigger === 'potions') f.pet.inventory = [];
    else f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
    let fighting = true;
    f.World.isCasting = () => fighting;
    // A hunt move was just dispatched before the inventory update triggers town.
    f.Cmd.move(f.World.pose());
    const post = f.Hook.post;
    f.Hook.post = msg => {
      post(msg);
      if (msg.command.command.kind === 'move') fighting = false;
    };
    f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall');
    for (let n = 0; n < 20; n++) { f.advance(100); f.Controller.tick(); }
    assert.equal(f.Town.trip.phase, 'recall-wait', 'Must recover automatically for ' + trigger);
    assert.equal(f.Hunt.running, true);
    assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 13).length, 1);
  }
});

test('enabled town departure takes ownership from a dormant walking-restock trip', () => {
  const f = townFixture();
  f.Restock.trip = { phase: 'vendor', manualAt: f.Manual.lastAt };
  f.Controller.tick();
  assert.equal(f.Restock.trip, null);
  assert.equal(f.Town.trip.phase, 'recall-wait');
  assert.equal(f.commands.filter(c => c.kind === 'item-use' && c.slot === 13).length, 1);
});


test('departure retries an unobserved stop at bounded intervals then recalls once', () => {
  const f = townFixture(); let fighting = true, stops = 0;
  f.World.isCasting = () => fighting;
  const post = f.Hook.post;
  f.Hook.post = msg => {
    post(msg);
    if (msg.command.command.kind === 'move' && ++stops === 2) fighting = false;
  };
  f.Controller.tick();
  for (let n = 0; n < 14; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(stops, 1); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  f.advance(100); f.Controller.tick(); assert.equal(stops, 2);
  f.advance(100); f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall-wait');
  for (let n = 0; n < 30; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(stops, 2); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
});

test('a blocked movement queue settles automatically but F8 still cancels departure', () => {
  for (const cancel of [false, true]) {
    const f = townFixture(); f.World.gp.pendingMoves = 25;
    f.Controller.tick(); assert.equal(f.Town.trip.phase, 'recall');
    assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
    if (cancel) f.stopAll();
    f.World.gp.pendingMoves = 0;
    f.advance(600); f.Controller.tick(); f.advance(100); f.Controller.tick();
    if (cancel) { assert.equal(f.Town.trip, null); assert.equal(f.commands.some(c => c.kind === 'item-use'), false); }
    else assert.equal(f.Town.trip.phase, 'recall-wait');
  }
});



test('unaccepted return scroll retries after fresh settled gameplay instead of needing a toggle', () => {
  const f = townFixture(); f.Controller.tick();
  assert.equal(f.Town.trip.phase, 'recall-wait');
  // Native worker rejects before sending when its inventory lane became busy.
  f.World.applyGameplay({ ...f.World.gp, inventoryPending: true, error: 'Inventory is busy' });
  f.advance(6000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  f.World.applyGameplay({ ...f.World.gp, inventoryPending: false });
  f.Controller.tick();
  for (let i = 0; i < 15; i++) { f.advance(100); f.Controller.tick(); }
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 2);
  assert.equal(f.Hunt.running, true);
});


test('scroll acknowledgement prevents retries for active casts, spent stacks and world transitions', () => {
  for (const acceptedBy of ['cast', 'quantity', 'transition', 'last-stack']) {
    const f = townFixture();
    if (acceptedBy === 'last-stack') f.World.gp.inventory.find(i => i.slot === 13).quantity = 1;
    f.Controller.tick();
    const gp = { ...f.World.gp, inventory: f.World.gp.inventory.map(i => ({ ...i })) };
    if (acceptedBy === 'cast') gp.returnScroll = { startedAtMs: 100000, durationMs: 30000 };
    if (acceptedBy === 'quantity') gp.inventory.find(i => i.slot === 13).quantity--;
    if (acceptedBy === 'last-stack') gp.inventory = gp.inventory.filter(i => i.slot !== 13);
    if (acceptedBy === 'transition') f.Town.phase('entering-world');
    f.World.applyGameplay(gp); f.advance(6000); f.Controller.tick();
    assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1, acceptedBy);
    assert.equal(f.Town.trip.scrollRequest.accepted, true, acceptedBy);
  }
});

test('unknown, stale or busy inventory never authorizes a repeated scroll', () => {
  for (const state of ['stale', 'pending', 'missing-pending', 'missing-inventory', 'casting']) {
    const f = townFixture(); f.Controller.tick();
    const gp = { ...f.World.gp };
    if (state === 'pending') gp.inventoryPending = true;
    if (state === 'missing-pending') delete gp.inventoryPending;
    if (state === 'missing-inventory') delete gp.inventory;
    if (state === 'casting') f.World.isCasting = () => true;
    if (state !== 'stale') f.World.applyGameplay(gp);
    f.advance(6000); f.Controller.tick();
    assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1, state);
    assert.equal(f.Town.trip.phase, 'recall-wait', state);
  }
});

test('native inventory timeout stops with resynchronization guidance instead of retrying', () => {
  const f = townFixture(); f.Controller.tick();
  f.World.applyGameplay({ ...f.World.gp, inventoryPending: true, error: 'Inventory transaction timed out; reconnect to resynchronize' });
  f.advance(11000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /reconnect to resynchronize/);
});

test('unaccepted scroll retries are bounded and retain rejection diagnostics', () => {
  const f = townFixture(); f.Controller.tick();
  for (let attempt = 0; attempt < 3; attempt++) {
    f.World.applyGameplay({ ...f.World.gp, inventoryPending: false, error: 'Inventory rejected: 93' });
    f.advance(6000); f.Controller.tick();
    for (let n = 0; n < 12; n++) { f.advance(100); f.Controller.tick(); }
  }
  assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 3);
  assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /three attempts.*Inventory rejected/);
  assert.ok(f.Town.history.some(row => row.attempts === 3));
  f.toggleBot();
  assert.ok(f.Town.history.some(row => row.error === 'Inventory rejected: 93'));
});

test('the reverse scroll stands a sitting character up first and is refused while mounted', () => {
  const ready = () => {
    const f = townFixture(); f.Town.begin(); f.Town.enter('reverse');
    f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50; f.World.gp.inventory.find(i => i.slot === 6).durability = 10;
    return f;
  };
  const f = ready(); let sitting = true; f.World.isSitting = () => sitting;
  f.Town.tick(); assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'action-command', id: 1000 });
  sitting = false; f.advance(1000); f.Town.tick();
  assert.deepEqual({ ...f.commands.at(-1) }, { kind: 'item-use', slot: 14, reverseChoice: 2 });
  const g = ready(); g.World.local().mountedOn = 5; g.Town.tick();
  assert.equal(g.commands.some(c => c.kind === 'item-use'), false); assert.match(g.Town.message, /Dismount/);
  const h = ready();
  assert.equal(h.Cmd.itemUseReverse(14, 7), false, 'only the two native points');
  assert.equal(h.Cmd.itemUseReverse(13, 2), false, 'only a reverse scroll');
});
test('reverse return also retries unaccepted requests without duplicating accepted scrolls', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('reverse');
  const gp = f.World.gp;
  gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  gp.inventory.find(i => i.slot === 6).durability = 10;
  f.Town.tick(); assert.equal(f.Town.trip.phase, 'reverse-wait');
  f.World.applyGameplay({ ...gp }); f.advance(6000); f.Town.tick();
  f.advance(100); f.Town.tick();
  assert.equal(f.commands.filter(c => c.reverseChoice === 2).length, 2);
  f.World.applyGameplay({ ...f.World.gp, returnScroll: { durationMs: 30000 } });
  f.advance(6000); f.Town.tick();
  assert.equal(f.commands.filter(c => c.reverseChoice === 2).length, 2);
});

test('F8 cancels an unaccepted scroll retry and status names gating states', () => {
  const f = townFixture(); f.Controller.tick(); f.stopAll();
  f.World.applyGameplay({ ...f.World.gp }); f.advance(6000); f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.commands.filter(c => c.kind === 'item-use').length, 1);
  assert.ok(f.Town.history.some(row => row.event === 'stop' && row.phase === 'recall-wait'));
  f.Town.message = ''; assert.match(f.Town.status(), /bot is stopped/);
  f.Hunt.start(); f.WalkBack.active = {}; assert.match(f.Town.status(), /walk-back is active/);
  f.WalkBack.active = null; f.Manual.lastAt = 100000 + 6000; assert.match(f.Town.status(), /manual control/);
});



test('diagnostic sampling cannot prevent manual stop on an inconsistent snapshot', () => {
  const f = townFixture(); f.Controller.tick();
  f.Town.reason = () => { throw Error('incomplete snapshot'); };
  assert.doesNotThrow(() => f.stopAll());
  assert.equal(f.Hunt.running, false); assert.equal(f.Town.trip, null);
});



test('death reverse landing within the hunt area resumes actual combat away from exact center', () => {
  const f = townFixture(); f.Town.lastScrollPoint = null;
  f.World.gp.pose.x = 100; f.Town.begin(true); f.Town.enter('reverse-wait');
  f.Town.phase('entering-world'); f.World.gp.pose.x = 950;
  f.pet.inventory = []; f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50;
  f.World.ents.set(30, { gid: 30, kind: 'monster', name: 'Mob', regionId: 1, x: 960, z: 100, attackFlags: 16, appearanceState: [0] });
  f.World.gp.target = 30;
  f.Controller.tick(); assert.equal(f.Town.trip, null, f.Town.message);
  f.advance(1000); f.Controller.tick();
  assert.ok(f.commands.some(c => c.kind === 'attack' && c.gid === 30), 'Hunting must issue an attack after returning');
});

test('potions cannot postpone confirmed reverse arrival and hunting handoff', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('reverse-wait');
  f.Town.phase('entering-world'); f.World.gp.pose.x = 700;
  f.Potion.tick = () => { f.Potion.lastUse = 100000; };
  f.Controller.tick(); assert.equal(f.Town.trip, null, f.Town.message);
});


test('death return accepts the current hunt area even with an older remembered scroll point', () => {
  const f = townFixture(); f.Town.lastScrollPoint = { ...f.World.pose(), x: 1500 };
  f.World.gp.pose.x = 100; f.Town.begin(true); f.Town.enter('reverse-wait');
  f.Town.phase('entering-world'); f.World.gp.pose.x = 950;
  f.Town.tick(); assert.equal(f.Town.trip, null);
  assert.equal(f.Town.lastScrollPoint.x, 1500, 'death return must not overwrite the remembered recall point');
});

test('death arrival still requires settled travel inside the expected destination area', () => {
  for (const blocked of ['no-transition', 'pending', 'scroll', 'no-player', 'outside', 'other-world', 'ordinary-trip']) {
    const f = townFixture(); f.World.gp.pose.x = 100;
    f.Town.begin(blocked !== 'ordinary-trip'); f.Town.enter('reverse-wait');
    if (blocked !== 'no-transition') f.Town.phase('entering-world');
    f.World.gp.pose.x = blocked === 'outside' ? 1500 : 950;
    if (blocked === 'pending') f.World.gp.inventoryPending = true;
    if (blocked === 'scroll') f.World.gp.returnScroll = { durationMs: 30000 };
    if (blocked === 'no-player') f.World.ents.delete(1);
    if (blocked === 'other-world') f.World.gp.pose.regionId = 0x8001;
    f.Town.tick(); assert.ok(f.Town.trip, blocked);
    assert.equal(f.Town.trip.phase, 'reverse-wait', blocked);
  }
});

test('stopping death return before arrival never resumes hunting', () => {
  const f = townFixture(); f.World.gp.pose.x = 100;
  f.Town.begin(true); f.Town.enter('reverse-wait'); f.Town.phase('entering-world');
  f.stopAll(); f.World.gp.pose.x = 950; f.advance(1000); f.Controller.tick();
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false);
  assert.equal(f.commands.some(c => c.kind === 'attack'), false);
});
function alchemyFixture(powder = false) {
  const f = fixture();
  f.World.gp.alchemy = { visible: true, pending: false, mode: 'reinforce', flags: 0, error: null, slot: null };
  f.World.gp.inventory = [
    { slot: 13, refObjId: 100, typeFlags: 44 | (6 << 7), plus: 0, durability: 100, variance: '123', magic: [], quantity: 1, name: 'Test weapon', tooltip: { fields: { itemClass: 25 } } },
    { slot: 14, refObjId: 3679, typeFlags: 0x0d6c, quantity: 10 },
    { slot: 15, refObjId: 3691, typeFlags: 0x156c, quantity: 10 },
  ];
  Object.assign(f.Settings.profile.alchemy, { target: 3, limit: 20, powder });
  f.Alchemy.select(13);
  f.Alchemy.init();
  function result(flags, plus = 1, extra = {}) {
    const gp = f.World.gp, pending = f.Alchemy.pending;
    const inventory = gp.inventory.map(i => i.slot === 13 ? { ...i, plus } :
      i.slot === 14 || powder && i.slot === 15 ? { ...i, quantity: i.quantity - 1 } : i).filter(i => flags === 0x40 ? i.slot !== 13 : true);
    f.World.applyGameplay({ ...gp, inventory, inventoryPending: false,
      alchemy: { ...gp.alchemy, pending: false, flags, slot: 13, error: null, ...extra } });
    assert.ok(pending);
    f.Controller.tick();
  }
  return { ...f, result };
}

test('alchemy plays the sound only when a confirmed success reaches the target +', () => {
  const f = alchemyFixture(); const played = [];
  f.Sound.play = kind => { played.push(kind); return true; };
  f.Settings.profile.alchemy.sound = true; f.Settings.profile.alchemy.target = 2;
  f.Alchemy.start(); f.Controller.tick();
  f.result(0x10, 1); assert.deepEqual(played, [], 'a success below the target is silent');
  f.advance(2000); f.Controller.tick(); f.result(0x10, 2);
  assert.deepEqual(played, ['alchemy'], 'the target + plays once');
  const failed = alchemyFixture(); const silent = [];
  failed.Sound.play = kind => { silent.push(kind); return true; };
  failed.Settings.profile.alchemy.sound = true;
  failed.Alchemy.start(); failed.Controller.tick(); failed.result(0x20, 0);
  assert.deepEqual(silent, [], 'a failure is silent');
  const off = alchemyFixture(); const quiet = [];
  off.Sound.play = kind => { quiet.push(kind); return true; };
  off.Settings.profile.alchemy.target = 1;
  off.Alchemy.start(); off.Controller.tick(); off.result(0x10, 1);
  assert.deepEqual(quiet, [], 'the switch is off by default');
  assert.equal(off.Settings.profile.alchemy.sound, false);
});

test('the alchemy sound accepts a custom file like the SoX chime and restarts instead of stacking it', () => {
  const f = fixture(), starts = [], stops = [];
  assert.ok(f.Sound.customKinds.includes('alchemy'));
  f.Sound.ctx = { destination: {}, createBufferSource: () => ({ connect() {}, disconnect() {}, start() { starts.push(this); }, stop() { stops.push(this); } }),
    createGain: () => ({ gain: {}, connect() {}, disconnect() {} }) };
  f.Sound.playBuffer({}, 'alchemy'); f.Sound.playBuffer({}, 'alchemy');
  assert.equal(starts.length, 2); assert.equal(stops.length, 1);
});

test('the alchemy chime is audible and distinct from the other alerts', () => {
  const f = fixture(), notes = [];
  f.Sound.ctx = { state: 'running', currentTime: 0, destination: {},
    createOscillator: () => ({ frequency: {}, connect() {}, disconnect() {}, start() { notes.push(this.frequency.value); }, stop() {} }),
    createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }) };
  assert.equal(f.Sound.play('alchemy'), true); assert.equal(notes.length, 5);
  assert.equal(f.Sound.play('good'), false); assert.equal(notes.length, 5);
});

test('alchemy takes up to 9999 enhancement attempts', () => {
  let f = alchemyFixture(); f.Settings.profile.alchemy.limit = 9999; f.Alchemy.start();
  assert.ok(f.Alchemy.run, f.Alchemy.message); assert.equal(f.Alchemy.run.cfg.limit, 9999);
  f = alchemyFixture(); f.Settings.profile.alchemy.limit = 10000; f.Alchemy.start();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /attempts from 1 to 9999/);
});
test('alchemy closes its native window on stop without cancelling a sent reinforcement', () => {
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick();
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy, pending: true, slot: 13 } });
  f.Alchemy.stop();
  assert.equal(f.commands.at(-1).kind, 'alchemy-close');
  assert.ok(f.Alchemy.pending); assert.equal(f.Alchemy.run, null);
  f.Alchemy.stop(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-close').length, 1);
  f.result(0x10, 1); assert.equal(f.Alchemy.pending, null);
  f.advance(2000); f.Controller.tick();
  assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
});

test('alchemy closes after reaching its target and orders close after an unfinished open', () => {
  const f = alchemyFixture(); f.Settings.profile.alchemy.target = 1;
  f.Alchemy.start(); f.Controller.tick(); f.result(0x10, 1);
  assert.equal(f.commands.at(-1).kind, 'alchemy-close');
  const opening = alchemyFixture(); opening.World.gp.alchemy.visible = false;
  opening.Alchemy.start(); opening.Controller.tick(); opening.Alchemy.stop();
  assert.deepEqual(Array.from(opening.commands, c => c.kind), ['alchemy-open', 'alchemy-close']);
  opening.World.applyGameplay({ ...opening.World.gp, alchemy: { ...opening.World.gp.alchemy, visible: false } });
  opening.Controller.tick(); assert.equal(opening.commands.length, 2);
});

test('alchemy cleanup leaves unrelated native processes and a new world untouched', () => {
  const idle = alchemyFixture(); idle.Alchemy.stop(); assert.equal(idle.commands.length, 0);
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick();
  f.World.gp.alchemy.mode = 'compound'; f.Alchemy.stop();
  assert.equal(f.commands.some(c => c.kind === 'alchemy-close'), false);
  const r = alchemyFixture(); r.Alchemy.start(); r.Controller.tick(); r.bus.emit('reset');
  assert.equal(r.commands.some(c => c.kind === 'alchemy-close'), false);
});

test('alchemy sends native reinforcement slots and confirms success and failure before continuing', () => {
  const f = alchemyFixture(true); f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands[0])), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14, 15] });
  for (let n = 0; n < 10; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(f.commands.length, 1); assert.equal(f.Alchemy.result.elixirs, 0);
  f.result(0x10, 1); assert.equal(f.Alchemy.result.successes, 1); assert.equal(f.Alchemy.result.powders, 1);
  f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.advance(1000); f.Controller.tick(); assert.equal(f.commands.length, 2);
  f.result(0x21, 0); assert.equal(f.Alchemy.result.failures, 1); assert.equal(f.Alchemy.item().plus, 0);
  assert.equal(f.Alchemy.result.elixirs, 2); assert.equal(f.Alchemy.result.powders, 2);
});

function stoneFixture(change = {}) {
  const f = alchemyFixture();
  const refs = [{ paramId: 77, optionName: 'MATTR_LUCK' }, { paramId: 78, optionName: 'MATTR_SOLID' }, { paramId: 79, optionName: 'MATTR_ATHANASIA' }];
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, magicReferences: refs } : i);
  f.World.gp.inventory.push({ slot: 16, refObjId: 6879, typeFlags: 0x3dec, quantity: 3 }, { slot: 17, refObjId: 6867, typeFlags: 0x3dec, quantity: 3 },
    { slot: 18, refObjId: 6855, typeFlags: 0x3dec, quantity: 3 });
  Object.assign(f.Settings.profile.alchemy.stones, { luck: 2, steady: 0, immortal: 0, astral: 0 }, change);
  { const a = f.Settings.profile.alchemy; for (const k of Object.keys(a.use)) { a.use[k] = (a.stones[k] || 0) > 0; a.stones[k] = Math.max(1, a.stones[k] || 0); } }
  Object.assign(f.Settings.profile.alchemy.from, { powder: 0, luck: 0, steady: 0, immortal: 0, astral: 0 });
  f.Alchemy.select(13);
  const have = { 77: 0, 78: 0, 79: 0 };
  // The game fuses one stone: the bag loses it and the weapon's option count rises.
  f.fused = (slot, param, count) => {
    const gp = f.World.gp; have[param] = count;
    const inventory = gp.inventory.map(i => i.slot === slot ? { ...i, quantity: i.quantity - 1 } : i.slot === 13 ? { ...i, magic: Object.entries(have).filter(([, c]) => c).map(([id, c]) => String((BigInt(c) << 32n) | BigInt(id))) } : i);
    f.World.applyGameplay({ ...gp, inventory, inventoryPending: false, alchemy: { ...gp.alchemy, pending: false, flags: 0x10, slot: 13, error: null } });
    f.Controller.tick();
  };
  return f;
}
test('alchemy fuses the wanted stones one at a time, of the weapon degree, and confirms each by the stone leaving the bag', () => {
  const f = stoneFixture(); assert.equal(f.Alchemy.attributeCount(f.Alchemy.item(), 'MATTR_LUCK'), 0);
  f.Alchemy.start(true); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'magic', slots: [13, 16] });
  for (let n = 0; n < 8; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(f.commands.length, 1, 'nothing more is sent before the result');
  f.fused(16, 77, 1); assert.match(f.Alchemy.message, /Luck is now 1 of 6/); assert.equal(f.Alchemy.item().plus, 0);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 2, 'the second stone follows');
  f.fused(16, 77, 2); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /wanted stone counts/); assert.equal(f.commands.filter(c => c.mode === 'reinforce').length, 0, 'fusing only: no elixir is used');
  assert.equal(f.Alchemy.result.stonesUsed.luck, 2); assert.equal(f.commands.at(-1).kind, 'alchemy-close');
});
test('alchemy fuses stones before the elixirs, in order, and stops when a stone is missing', () => {
  const f = stoneFixture({ luck: 1, steady: 1 }); f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'magic', slots: [13, 16] }, 'luck first');
  f.fused(16, 77, 1); f.advance(1500); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'magic', slots: [13, 17] }, 'then steady');
  f.fused(17, 78, 1); f.advance(1500); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14] }, 'then the elixirs');
  const g = stoneFixture({ luck: 1, steady: 1 }); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 17);
  g.Alchemy.start(); g.Controller.tick(); g.fused(16, 77, 1); g.advance(1500); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /No Steady stone of degree 9 in the bag/);
  assert.equal(g.commands.filter(c => c.mode === 'reinforce').length, 0);
});
function astralFixture(change, astralStones = 2) {
  const f = stoneFixture(change);
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, magicReferences: [...i.magicReferences, { paramId: 80, optionName: 'MATTR_ASTRAL' }] } : i);
  f.World.gp.inventory.push({ slot: 19, refObjId: 6891, typeFlags: 0x3dec, quantity: astralStones });
  return f;
}
const stoneSlots = f => f.commands.filter(c => c.mode === 'magic').map(c => c.slots[1]);
test('an Astral charge waits for an Immortal one: Immortal is fused first, even when it is not ticked', () => {
  const f = astralFixture({ luck: 0, astral: 1 });
  f.Alchemy.start(true); f.Controller.tick();
  assert.deepEqual(stoneSlots(f), [18], 'Immortal first');
  assert.match(f.Alchemy.message, /Immortal stone \(the next Astral charge needs it\)/);
  f.fused(18, 79, 1); f.advance(1500); f.Controller.tick();
  assert.deepEqual(stoneSlots(f), [18, 19], 'then Astral');
  f.fused(19, 80, 1); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /wanted stone counts/);
  assert.deepEqual(JSON.parse(JSON.stringify(f.Alchemy.result.stonesUsed)), { luck: 0, steady: 0, immortal: 1, astral: 1 });
});
test('Immortal goes before Astral below its own plus, and its missing stone is named', () => {
  const f = astralFixture({ luck: 0, immortal: 1, astral: 2 }); f.Settings.profile.alchemy.from.immortal = 5;
  f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual(stoneSlots(f), [18], 'Astral is due at +0, Immortal from +5: Immortal still goes first');
  f.fused(18, 79, 1); f.advance(1500); f.Controller.tick(); assert.deepEqual(stoneSlots(f), [18, 19]);
  f.fused(19, 80, 1); f.advance(1500); f.Controller.tick();
  assert.deepEqual(stoneSlots(f), [18, 19, 18], 'a second Astral needs a second Immortal');
  const g = astralFixture({ luck: 0, astral: 1 }); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 18);
  g.Alchemy.start(true); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /No Immortal stone of degree 9 in the bag; each Astral charge needs an Immortal charge first/);
  assert.deepEqual(stoneSlots(g), [], 'no Astral is tried without an Immortal charge');
});
function attributeFixture(targets = { NATTR_PA: 19 }, limit = 100) {
  const f = alchemyFixture(); const a = f.Settings.profile.alchemy;
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, variance: '0' } : i);
  f.World.gp.inventory.push({ slot: 16, refObjId: 6903, typeFlags: 0x15ec, quantity: 5 }, { slot: 17, refObjId: 6915, typeFlags: 0x15ec, quantity: 5 });
  a.attr.targets = { ...targets }; a.attr.limit = limit; f.Alchemy.select(13);
  // The game fuses one stone: the bag loses it and the item's percentages change (variance is five bits per attribute).
  f.fuse = (slot, values, error = null) => {
    const gp = f.World.gp, variance = String(Object.entries(values).reduce((n, [index, v]) => n | BigInt(v) << BigInt(index * 5), 0n));
    const inventory = gp.inventory.map(i => i.slot === slot ? { ...i, quantity: i.quantity - 1 } : i.slot === 13 ? { ...i, variance } : i);
    f.World.applyGameplay({ ...gp, inventory, inventoryPending: false, alchemy: { ...gp.alchemy, pending: false, mode: 'attribute', flags: error === null ? 0x10 : 0, slot: 13, error } });
    f.Controller.tick();
  };
  return f;
}
const sent = f => JSON.parse(JSON.stringify(f.commands.at(-1)));
test('attribute stones: fuses the wanted attribute until its percentage is reached, then stops', () => {
  const f = attributeFixture();
  assert.equal(f.Alchemy.attrValue(f.Alchemy.item(), 4), 0);
  f.Alchemy.startAttributes(); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'attribute', slots: [13, 16] }, 'the Phy. attack power stone of the item degree');
  for (let n = 0; n < 8; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(f.commands.length, 1, 'nothing more is sent before the result');
  f.fuse(16, { 4: 7 }); assert.match(f.Alchemy.message, /Phy\. attack power is now 22%/);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 2, 'still below 61%, so another follows');
  f.fuse(16, { 4: 3 }); f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 3, 'a lower roll is rolled again');
  f.fuse(16, { 4: 19 }); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /wanted percentage is reached/); assert.equal(f.commands.at(-1).kind, 'alchemy-close');
  assert.equal(f.Alchemy.result.attrFused, 3);
});
test('attribute stones: a failed fusion is used up and the loop goes on', () => {
  const f = attributeFixture(); f.Alchemy.startAttributes(); f.Controller.tick();
  f.fuse(16, {}, 0x23); assert.match(f.Alchemy.message, /fusion failed/); assert.equal(f.Alchemy.result.stoneFailures, 1);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 2);
});
test('attribute stones: several attributes are worked down the list and a changed other stat is logged', () => {
  const f = attributeFixture({ NATTR_PASTR: 7, NATTR_PA: 13 });
  f.Alchemy.startAttributes(); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'attribute', slots: [13, 17] }, 'Phy. reinforce comes before Phy. attack power');
  f.fuse(17, { 1: 7, 4: 25 }); assert.match(f.Alchemy.log.at(-1).text, /Phy\. reinforce: 0% → 22% \(also changed: Phy\. attack power 0% → 80%\)/);
  f.advance(1500); f.Controller.tick(); assert.equal(f.Alchemy.run, null, 'the other stat already reached its target');
});
test('attribute stones: a stat without stones is passed over, the next one is done, and the end names what ran out', () => {
  const f = attributeFixture({ NATTR_PASTR: 7, NATTR_PA: 13 });
  f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 17);
  f.Alchemy.startAttributes(); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'attribute', slots: [13, 16] }, 'no Phy. reinforce stone: Phy. attack power is fused');
  assert.match(f.Alchemy.log.at(-1).text, /No Phy\. reinforce stone of degree 9 in the bag; going on with Phy\. attack power/);
  f.fuse(16, { 4: 13 }); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /^No Phy\. reinforce stone of degree 9 in the bag\./);
  assert.equal(f.commands.filter(c => c.mode === 'attribute').length, 1);
});
test('attribute stones: when the stones of one stat run out on the way, the next stat is done', () => {
  const f = attributeFixture({ NATTR_PASTR: 13, NATTR_PA: 13 });
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 17 ? { ...i, quantity: 1 } : i);
  f.Alchemy.startAttributes(); f.Controller.tick(); assert.deepEqual(sent(f).slots, [13, 17]);
  f.fuse(17, { 1: 7 }); f.advance(1500); f.Controller.tick();
  assert.deepEqual(sent(f).slots, [13, 16], 'Phy. reinforce is out of stones at 22%: Phy. attack power next');
  f.fuse(16, { 1: 7, 4: 13 }); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /No Phy\. reinforce stone/);
  const g = attributeFixture({ NATTR_PASTR: 13, NATTR_PA: 13 }); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 16 && i.slot !== 17);
  g.Alchemy.startAttributes(); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /No Phy\. reinforce or Phy\. attack power stone of degree 9 in the bag/);
});
test('attribute stones: need a target, a matching stone and respect the stone limit', () => {
  const none = attributeFixture({}); none.Alchemy.startAttributes(); assert.equal(none.Alchemy.run, null); assert.match(none.Alchemy.message, /at least one attribute/);
  const missing = attributeFixture(); missing.World.gp.inventory = missing.World.gp.inventory.filter(i => i.slot !== 16);
  missing.Alchemy.startAttributes(); missing.Controller.tick(); assert.equal(missing.Alchemy.run, null); assert.match(missing.Alchemy.message, /No Phy\. attack power stone of degree 9/);
  const capped = attributeFixture({ NATTR_PA: 25 }, 1); capped.Alchemy.startAttributes(); capped.Controller.tick(); capped.fuse(16, { 4: 7 }); capped.advance(1500); capped.Controller.tick();
  assert.equal(capped.Alchemy.run, null); assert.match(capped.Alchemy.message, /Stopped after 1 attribute stones/);
  assert.equal(capped.commands.filter(c => c.mode === 'attribute').length, 1);
});
test('attribute stones: the tab lists the item stats and gives a rough stone count', () => {
  const f = attributeFixture();
  assert.deepEqual([...f.Alchemy.attributes('accessory').map(a => a.name)], ['NATTR_PAR', 'NATTR_MAR']);
  assert.equal([...f.Alchemy.attributes('weapon').map(a => a.name)].includes('NATTR_DUR'), false, 'durability has no stone');
  assert.ok(f.Alchemy.attrExpected(7) < f.Alchemy.attrExpected(19) && f.Alchemy.attrExpected(19) < f.Alchemy.attrExpected(31));
  assert.equal(f.Alchemy.attrPercent(31), 100); assert.equal(f.Alchemy.attrPercent(7), 22);
});
test('the stone fusion limit is optional: off by default, and a set limit stops the run', () => {
  const f = stoneFixture(); f.Alchemy.start(true); assert.equal(f.Alchemy.run.cfg.stoneLimit, 0);
  f.Alchemy.run.stoneAttempts = 500; f.advance(1500); f.Controller.tick();
  assert.ok(!/limit/.test(f.Alchemy.message), 'no limit means no stop at any count');
  const g = stoneFixture(); g.Alchemy.cfg().stoneLimit = 3; g.Alchemy.start(true); g.Alchemy.run.stoneAttempts = 3; g.advance(1500); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /Stopped after 3 stone fusions \(your limit\)/);
});
// Blue stones and the alchemy queue. The weapon at slot 13 is degree 9; D9 Str and Int stones are 6687 and 6699
// (item type 3,3,11,1). Magic option params 70 and 76 are the D9 Str and Int rows.
function blueFixture({ maxMagic = 4, stones = 5 } = {}) {
  const f = alchemyFixture();
  const refs = [{ paramId: 70, optionName: 'MATTR_STR' }, { paramId: 76, optionName: 'MATTR_INT' }, { paramId: 77, optionName: 'MATTR_LUCK' }];
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, magicReferences: refs, tooltip: { fields: { itemClass: 25, maxMagicOptions51c: maxMagic } } } : i);
  f.World.gp.inventory.push({ slot: 20, refObjId: 6687, typeFlags: 0x0dec, quantity: stones }, { slot: 21, refObjId: 6699, typeFlags: 0x0dec, quantity: stones });
  f.Alchemy.select(13);
  const have = {};
  // The game fuses one blue stone: the bag loses it and the item's option takes the rolled value.
  f.blue = (slot, param, value, error = null) => {
    const gp = f.World.gp; if (error === null || error === 0x23) { if (value !== undefined) have[param] = value; }
    const used = error === null || error === 0x23;
    const inventory = gp.inventory.map(i => used && i.slot === slot ? { ...i, quantity: i.quantity - 1 } : i.slot === 13 ? { ...i, magic: Object.entries(have).filter(([, v]) => v).map(([id, v]) => String((BigInt(v) << 32n) | BigInt(id))) } : i);
    f.World.applyGameplay({ ...gp, inventory, inventoryPending: false, alchemy: { ...gp.alchemy, pending: false, flags: error === null ? 0x10 : 0, slot: 13, error } });
    f.Controller.tick();
  };
  return f;
}
test('blue stones: the data has every blue with its D9 stone, values and items', () => {
  const f = blueFixture(), A = f.Alchemy;
  assert.equal(A.blueStone('MATTR_STR', 9).slot, 20, 'the D9 Str stone');
  assert.deepEqual([...A.blueValues('MATTR_STR', 9)], [1, 2, 3, 4, 5, 6]);
  const weapon = A.item();
  assert.ok(A.blues(weapon).includes('MATTR_STR') && A.blues(weapon).includes('MATTR_HR'));
  assert.equal(A.blues(weapon).includes('MATTR_HP'), false, 'HP does not go on weapons');
  const helm = { ...weapon, typeFlags: 44 | (1 << 7) | (1 << 11) }, boots = { ...weapon, typeFlags: 44 | (1 << 7) | (6 << 11) };
  assert.equal(A.kind(helm), 'armor'); assert.ok(A.blues(helm).includes('MATTR_HP'), 'HP goes on a helm');
  assert.equal(A.blues(boots).includes('MATTR_HP'), false, 'but not on boots');
  A.cfg().blue.targets.MATTR_STR = 99; assert.equal(A.blueTarget('MATTR_STR', A.cfg(), 9), 6, 'a goal above what the degree rolls is pulled down');
});
test('blue stones: fuses the D9 stone until the blue reaches its value, rolling it again when it comes out low', () => {
  const f = blueFixture(); f.Settings.profile.alchemy.blue.targets.MATTR_STR = 4;
  f.Alchemy.startBlues(); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'magic', slots: [13, 20] });
  for (let n = 0; n < 8; n++) { f.advance(100); f.Controller.tick(); }
  assert.equal(f.commands.length, 1, 'nothing more is sent before the result');
  f.blue(20, 70, 2); assert.match(f.Alchemy.message, /Str is now 2/);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 2, 'below 4, so it is rolled again');
  f.blue(20, 70, undefined, 0x23); assert.match(f.Alchemy.message, /fusion failed/);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.length, 3, 'a failed fusion goes on');
  f.blue(20, 70, 5); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /Every wanted blue is reached/);
  assert.equal(f.Alchemy.result.blueFused, 3); assert.equal(f.Alchemy.result.stoneFailures, 1);
  assert.ok(f.Alchemy.log.some(l => /Str: 0 → 2/.test(l.text)));
});
test('blue stones: a new blue without a free slot is passed over, and a 0x22 refusal passes it over too', () => {
  const full = blueFixture({ maxMagic: 0 }); full.Settings.profile.alchemy.blue.targets.MATTR_STR = 1;
  full.Alchemy.startBlues(); full.Controller.tick();
  assert.equal(full.commands.filter(c => c.kind === 'alchemy-start').length, 0, 'nothing is sent');
  assert.match(full.Alchemy.message, /No free magic slot for Str/);
  const f = blueFixture(); f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, tooltip: { fields: { itemClass: 25 } } } : i);
  Object.assign(f.Settings.profile.alchemy.blue.targets, { MATTR_STR: 1, MATTR_INT: 1 });
  f.Alchemy.startBlues(); f.Controller.tick(); assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'magic', slots: [13, 20] }, 'the slot count is unknown, so it is tried');
  f.blue(20, 70, undefined, 0x22); assert.ok(f.Alchemy.run, 'not a stop');
  f.advance(1500); f.Controller.tick(); assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'magic', slots: [13, 21] }, 'Int is done instead');
  f.blue(21, 76, 3); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /Every wanted blue is reached/);
  const other = blueFixture(); other.Settings.profile.alchemy.blue.targets.MATTR_STR = 1; other.Alchemy.startBlues(); other.Controller.tick();
  other.blue(20, 70, undefined, 0x21); assert.equal(other.Alchemy.run, null, 'other refusals still stop'); assert.match(other.Alchemy.message, /refused by the game \(code 33/);
});
test('blue stones: running out stops with the stones named, and a blue stone limit stops the run', () => {
  const f = blueFixture({ stones: 1 }); f.Settings.profile.alchemy.blue.targets.MATTR_STR = 6;
  f.Alchemy.startBlues(); f.Controller.tick(); f.blue(20, 70, 2); f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /No Str stone of degree 9 in the bag/);
  const g = blueFixture(); g.Settings.profile.alchemy.blue = { targets: { MATTR_STR: 6 }, limit: 2 };
  g.Alchemy.startBlues(); g.Controller.tick(); g.blue(20, 70, 1); g.advance(1500); g.Controller.tick(); g.blue(20, 70, 1); g.advance(1500); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /Stopped after 2 blue stones/);
});
// Two weapons in the queue: the first wants +1, the second wants Str. Elixirs at 14, powder at 15, Str stones at 20.
function queueFixture() {
  const f = blueFixture();
  f.World.gp.inventory.push({ slot: 22, refObjId: 101, typeFlags: 44 | (6 << 7), plus: 0, durability: 100, variance: '0', magic: [], quantity: 1, name: 'Second weapon',
    magicReferences: [{ paramId: 70, optionName: 'MATTR_STR' }], tooltip: { fields: { itemClass: 25, maxMagicOptions51c: 4 } } });
  const A = f.Alchemy, cfg = f.Settings.profile.alchemy;
  cfg.target = 0; A.addRow(13); A.addRow(22);
  cfg.queue[0].goals.target = 1; cfg.queue[1].goals.blue.targets.MATTR_STR = 1;
  // The second weapon's Str stone: the bag loses it and the weapon gets Str 3.
  f.blue22 = () => {
    const gp = f.World.gp;
    const inventory = gp.inventory.map(i => i.slot === 20 ? { ...i, quantity: i.quantity - 1 } : i.slot === 22 ? { ...i, magic: [String((3n << 32n) | 70n)] } : i);
    f.World.applyGameplay({ ...gp, inventory, inventoryPending: false, alchemy: { ...gp.alchemy, pending: false, flags: 0x10, slot: 22, error: null } });
    f.Controller.tick();
  };
  return f;
}
test('alchemy queue: items are done in order, Plus then White then Blue, and the queue closes the window at the end', () => {
  const f = queueFixture(), A = f.Alchemy, cfg = f.Settings.profile.alchemy;
  assert.deepEqual([...cfg.queue.map(r => r.slot)], [13, 22]);
  assert.equal(cfg.queue[0].goals === cfg.queue[1].goals, false, 'each row has its own goals');
  A.startQueue(); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14] }, 'the first item is enhanced first');
  assert.equal(A.rowStatus.get(cfg.queue[0]), 'Running: Plus');
  f.result(0x10, 1);
  assert.equal(A.run, null); assert.ok(A.queue, 'the queue goes on');
  assert.equal(A.rowStatus.get(cfg.queue[0]), 'Plus done');
  f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1, 'the delay runs first');
  f.advance(1500); f.Controller.tick(); assert.equal(A.rowStatus.get(cfg.queue[0]), 'Done', 'nothing else to do on it');
  f.advance(1500); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'magic', slots: [22, 20] }, 'then the second item\'s blue');
  f.blue22(); f.advance(1500); f.Controller.tick(); f.advance(1500); f.Controller.tick();
  assert.equal(A.queue, null); assert.match(A.message, /Queue finished: 2 done\./);
  assert.equal(f.commands.at(-1).kind, 'alchemy-close');
  assert.equal(A.result.elixirs, 1); assert.equal(A.result.blueFused, 1, 'the results add up over the queue');
});
test('alchemy queue: an item out of materials is skipped, or the queue stops when asked', () => {
  const f = queueFixture(); f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 14);
  f.Alchemy.startQueue(); f.Controller.tick();
  assert.match(f.Alchemy.rowStatus.get(f.Settings.profile.alchemy.queue[0]), /Skipped: No selected weapon elixirs/);
  f.advance(1500); f.Controller.tick();
  assert.deepEqual(sent(f), { kind: 'alchemy-start', mode: 'magic', slots: [22, 20] }, 'the next item is done');
  const g = queueFixture(); g.World.gp.inventory = g.World.gp.inventory.filter(i => i.slot !== 14); g.Settings.profile.alchemy.onMissing = 'stop';
  g.Alchemy.startQueue(); g.Controller.tick();
  assert.equal(g.Alchemy.queue, null); assert.match(g.Alchemy.message, /Test weapon: No selected weapon elixirs/);
  assert.equal(g.commands.filter(c => c.kind === 'alchemy-start').length, 0);
});
test('alchemy queue: an item no longer in its bag slot is passed over', () => {
  const f = queueFixture(); f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 13 ? { ...i, slot: 30 } : i);
  f.Alchemy.startQueue(); f.Controller.tick();
  assert.match(f.Alchemy.rowStatus.get(f.Settings.profile.alchemy.queue[0]), /Skipped: Not in bag slot 13/);
});
test('alchemy queue: manual control, editing the running item\'s goals and a reset stop the whole queue', () => {
  const f = queueFixture(); f.Alchemy.startQueue(); f.Controller.tick(); f.result(0x10, 1);
  f.Manual.lastAt = 999999; f.advance(1500); f.Controller.tick();
  assert.equal(f.Alchemy.queue, null, 'stopped between two steps'); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
  const g = queueFixture(); g.Alchemy.startQueue(); g.Controller.tick(); g.result(0x10, 1); g.advance(1500); g.Controller.tick();
  g.advance(1500); g.Controller.tick(); assert.equal(g.commands.at(-1).mode, 'magic');
  g.Settings.profile.alchemy.queue[1].goals.blue.targets.MATTR_STR = 6; g.advance(100); g.Controller.tick();
  assert.equal(g.Alchemy.queue, null); assert.match(g.Alchemy.message, /settings, character or manual control changed/);
  const h = queueFixture(); h.Alchemy.startQueue(); h.Controller.tick(); h.bus.emit('reset');
  assert.equal(h.Alchemy.queue, null); assert.equal(h.Alchemy.active(), false);
  assert.equal(h.Alchemy.rowStatus.get(h.Settings.profile.alchemy.queue[0]), 'Stopped');
});
test('alchemy queue: rows are added once, kept in order and locked while it runs; other features see it as busy', () => {
  const f = queueFixture(), A = f.Alchemy, rows = () => [...f.Settings.profile.alchemy.queue.map(r => r.slot)];
  A.addRow(13); assert.deepEqual(rows(), [13, 22], 'an item is added once');
  A.addRow(14); assert.deepEqual(rows(), [13, 22], 'only gear');
  A.moveRow(1, -1); assert.deepEqual(rows(), [22, 13]); assert.equal(A.editRow, 0);
  A.startQueue(); A.removeRow(0); A.moveRow(0, 1); assert.deepEqual(rows(), [22, 13], 'locked while it runs');
  assert.equal(A.active(), true); A.run = null; assert.equal(A.active(), true, 'between steps too');
  A.stop(); A.removeRow(0); assert.deepEqual(rows(), [13]);
});
test('queued alchemy items are kept in the bag like the selected one', () => {
  const f = queueFixture(), A = f.Alchemy, second = f.World.items().find(i => i.slot === 22);
  A.selected = null;
  assert.equal(A.protects(second), true, 'a queued item');
  assert.equal(A.protects({ ...second, refObjId: 999 }), false, 'another item in that slot is not');
  assert.equal(A.protects(f.World.items().find(i => i.slot === 14)), false, 'elixirs are not');
  A.select(13); A.removeRow(0); assert.equal(A.protects(f.World.items().find(i => i.slot === 13)), true, 'the selected item still is');
});
// Buying for the queue at the alchemy merchant. queueFixture: the first weapon needs weapon elixirs (10 in the bag),
// the second wants Str (5 Str stones in the bag). The merchant stands next to the character and sells both.
const BUY_ELIXIR = { refObjId: 3679, name: 'Elixir (weapon)', tab: 0, slot: 1, price: '1000000', maxStack: 50 };
const BUY_STR = { refObjId: 6687, name: 'Str stone', tab: 2, slot: 0, price: '2000000', maxStack: 20 };
function buyFixture({ offers = [BUY_ELIXIR, BUY_STR], gold = '200000000', answer = true } = {}) {
  const f = queueFixture(), gp = () => f.World.gp, b = f.Settings.profile.alchemy.buy;
  b.on = true; b.spend = 20000000;
  const pose = f.World.pose(), npc = { gid: 500, kind: 'npc', name: 'OpenSRO Alchemy - Jangan', refObjId: 9999, regionId: pose.regionId, x: pose.x + 20, y: pose.y, z: pose.z };
  f.World.ents.set(npc.gid, npc);
  gp().progression.gold = gold; gp().alchemy.visible = false;
  const stats = { buys: [] };
  // One game step: let the bot act, then answer what it sent.
  f.step = (ms = 600) => {
    f.advance(ms); f.Controller.tick();
    const g = gp();
    for (const cmd of f.commands.splice(0)) {
      if (cmd.kind === 'select') g.target = cmd.gid;
      else if (cmd.kind === 'shop-open') { stats.opens = (stats.opens || 0) + 1; g.shopCompletionRevision++; g.shop = { npc: cmd.gid, offers }; }
      else if (cmd.kind === 'npc-close') { g.shop = null; g.target = 0; }
      else if (cmd.kind === 'alchemy-close') g.alchemy = { ...g.alchemy, visible: false };
      else if (cmd.kind === 'alchemy-open') g.alchemy = { ...g.alchemy, visible: true };
      else if (cmd.kind === 'shop-buy') {
        stats.buys.push({ tab: cmd.tab, slot: cmd.slot, quantity: cmd.quantity });
        if (!answer) continue;
        const offer = offers.find(o => o.tab === cmd.tab && o.slot === cmd.slot);
        g.progression.gold = String(BigInt(g.progression.gold) - BigInt(offer.price) * BigInt(cmd.quantity));
        const row = g.inventory.find(i => i.refObjId === offer.refObjId);
        if (row) row.quantity += cmd.quantity;
        else g.inventory.push({ slot: 40 + g.inventory.length, refObjId: offer.refObjId, typeFlags: offer.typeFlags ?? 0x0dec, quantity: cmd.quantity });
      } else f.sentLater = (f.sentLater || []).concat(cmd);
    }
  };
  f.stats = stats;
  return f;
}
test('alchemy buying: the shopping list follows the queued goals, at each item degree, up to the amounts set', () => {
  const f = buyFixture(), list = f.AlchemyBuy.shortfall(f.Settings.profile.alchemy.queue);
  assert.deepEqual(JSON.parse(JSON.stringify(list.map(n => [n.label, n.missing, n.refs]))), [['weapon elixir', 40, [3675, 3679]], ['Str stone (degree 9)', 15, [6687]]]);
  const g = f.Settings.profile.alchemy.queue[0].goals; g.powder = true; g.use.astral = true;
  const labels = f.AlchemyBuy.shortfall(f.Settings.profile.alchemy.queue).map(n => n.label);
  assert.ok(labels.includes('lucky powder (degree 9)') && labels.includes('Astral stone (degree 9)'));
  assert.ok(labels.includes('Immortal stone (degree 9)'), 'Astral charges need Immortal ones');
  f.Settings.profile.alchemy.buy.stock.blue = 0;
  assert.equal(f.AlchemyBuy.shortfall(f.Settings.profile.alchemy.queue).some(n => /Str/.test(n.label)), false, 'an amount of 0 buys none');
});
test('alchemy buying: the queue first buys within the gold limit, closes the shop, then starts', () => {
  const f = buyFixture();
  f.Alchemy.startQueue();
  for (let i = 0; i < 30 && f.AlchemyBuy.run; i++) f.step();
  assert.deepEqual(JSON.parse(JSON.stringify(f.stats.buys)), [{ tab: 0, slot: 1, quantity: 20 }], '20 million buys 20 elixirs, nothing is left for Str');
  assert.equal(f.World.gp.shop, null, 'the shop is closed');
  assert.ok(f.Alchemy.log.some(l => /^Done buying\. Bought 20 weapon elixir for 20.000.000 gold\. Not bought: weapon elixir \(gold limit\), Str stone \(degree 9\) \(gold limit\)/.test(l.text)));
  assert.ok(f.Alchemy.queue, 'the queue goes on');
  for (let i = 0; i < 10 && !f.commands.some(c => c.mode === 'reinforce') && !(f.sentLater || []).some(c => c.mode === 'reinforce'); i++) f.step();
  assert.ok((f.sentLater || []).concat(f.commands).some(c => c.kind === 'alchemy-start' && c.mode === 'reinforce'), 'then the first item is enhanced');
});
test('alchemy buying: the gold to keep is never spent, and what the merchant does not sell is named', () => {
  const f = buyFixture({ offers: [BUY_STR], gold: '16000000' });
  f.Alchemy.startQueue();
  for (let i = 0; i < 30 && f.AlchemyBuy.run; i++) f.step();
  assert.deepEqual(JSON.parse(JSON.stringify(f.stats.buys)), [{ tab: 2, slot: 0, quantity: 7 }], '15 million above the million to keep buys 7 at 2 million');
  assert.equal(f.World.gp.progression.gold, '2000000', 'the million to keep is never touched');
  assert.ok(f.Alchemy.log.some(l => /Not bought: weapon elixir \(not sold here\)/.test(l.text)));
  const poor = buyFixture({ gold: '1000000' }); poor.Alchemy.startQueue();
  assert.equal(poor.AlchemyBuy.run, null); assert.ok(poor.Alchemy.log.some(l => /Not buying: Not enough gold/.test(l.text)));
});
test('a queued item never needs its elixir picked by hand', () => {
  // Discord: "you always have to pick the elixir by hand in a queue". A row copied the elixir picked last (the B
  // grade); with only A elixirs in the bag it stopped on "no elixirs" until someone chose one.
  const f = queueFixture(), cfg = f.Settings.profile.alchemy;
  f.World.gp.inventory = f.World.gp.inventory.map(i => i.slot === 14 ? { ...i, refObjId: 3675 } : i);
  assert.equal(cfg.queue[0].goals.elixir, 0, 'a new row starts on any elixir of its kind');
  cfg.queue[0].goals.elixir = 3679;
  f.Alchemy.startQueue(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14] }, 'the A elixir in the bag is used');
  // With both grades in the bag, the picked one still goes first.
  const g = queueFixture(); g.World.gp.inventory.push({ slot: 30, refObjId: 3675, typeFlags: 0x0d6c, quantity: 5 });
  g.Settings.profile.alchemy.queue[0].goals.elixir = 3679;
  g.Alchemy.startQueue(); g.Controller.tick(); assert.equal(g.commands.at(-1).slots[1], 14, 'the picked B elixir');
  g.Settings.profile.alchemy.queue.length = 0; g.Alchemy.stop();
});
test('a shield in the queue uses and buys shield elixirs, even when the last goals named a weapon elixir', () => {
  // Live: a shield row copied the weapon elixir picked earlier, so no shield elixir was bought or used.
  const SHIELD_ELIXIR = { refObjId: 3680, name: 'Elixir (shield)', tab: 0, slot: 2, price: '1000000', maxStack: 50, typeFlags: 0x0d6c };
  const f = buyFixture({ offers: [BUY_ELIXIR, SHIELD_ELIXIR] }), cfg = f.Settings.profile.alchemy;
  f.World.gp.inventory.push({ slot: 25, refObjId: 102, typeFlags: 44 | (4 << 7) | (1 << 11), plus: 0, durability: 100, variance: '0', magic: [], quantity: 1, name: 'Test shield', tooltip: { fields: { itemClass: 25 } } });
  cfg.queue.length = 0; cfg.elixir = 3679; f.Alchemy.addRow(25);
  assert.equal(f.Alchemy.kind(f.World.items().find(i => i.slot === 25)), 'shield');
  assert.equal(cfg.queue[0].goals.elixir, 0, 'a weapon elixir is not kept on a shield');
  cfg.queue[0].goals.elixir = 3679; cfg.queue[0].goals.target = 1;
  const list = f.AlchemyBuy.shortfall(cfg.queue);
  assert.deepEqual(JSON.parse(JSON.stringify(list.map(n => [n.label, n.refs]))), [['shield elixir', [3676, 3680]]], 'an old saved weapon elixir still buys shield ones');
  f.Alchemy.startQueue();
  for (let i = 0; i < 30 && f.AlchemyBuy.run; i++) f.step();
  assert.deepEqual(JSON.parse(JSON.stringify(f.stats.buys.map(b => b.slot))), [2], 'the shield elixir offer');
  for (let i = 0; i < 10 && !(f.sentLater || []).some(c => c.mode === 'reinforce'); i++) f.step();
  const sent = (f.sentLater || []).find(c => c.mode === 'reinforce');
  assert.ok(sent, 'the shield is enhanced'); assert.equal(f.World.items().find(i => i.slot === sent.slots[1]).refObjId, 3680);
});
test('alchemy buying: stones that keep running out are bought again until the queue gold limit', () => {
  // Live 1.2.283: a 20 million limit per visit bought 10 Int stones; when they ran out the item was skipped after one
  // more visit, so the other blues were never bought. Now every run-out buys again while a visit still buys something.
  const f = buyFixture({ offers: [BUY_STR] }), cfg = f.Settings.profile.alchemy;
  f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 20 && i.slot !== 14);
  cfg.queue[0].goals.target = 0; cfg.queue[1].goals.blue.targets.MATTR_STR = 6;
  cfg.buy.stock.blue = 1; cfg.buy.spend = 6000000;
  // Every Str fusion fails: the stone is used up and the bag runs out again.
  const answer = () => {
    const sent = (f.sentLater || []).splice(0).filter(c => c.kind === 'alchemy-start');
    for (const c of sent) {
      const g = f.World.gp, inventory = g.inventory.map(i => i.slot === c.slots[1] ? { ...i, quantity: i.quantity - 1 } : i).filter(i => i.quantity > 0);
      f.World.applyGameplay({ ...g, inventory, inventoryPending: false, alchemy: { ...g.alchemy, pending: false, flags: 0, slot: c.slots[0], error: 0x23 } });
    }
  };
  f.Alchemy.startQueue();
  for (let i = 0; i < 200 && f.Alchemy.queue; i++) { f.step(1000); answer(); }
  assert.equal(f.stats.buys.length, 3, '6 million buys three Str stones, one per visit');
  assert.ok(f.Alchemy.log.some(l => /The gold limit of this queue \(6\.000\.000\) is used up/.test(l.text)));
  assert.match(f.Alchemy.rowStatus.get(cfg.queue[1]), /Skipped: No Str stone/);
  assert.equal(f.World.gp.progression.gold, String(200000000 - 6000000), 'never more than the queue limit');
});
test('alchemy buying: the merchant is remembered once seen and walked to from further away', () => {
  const f = buyFixture(); f.Alchemy.startQueue(); f.step();
  const saved = f.Settings.profile.alchemy.buy.merchant;
  assert.equal(saved.refObjId, 9999);
  f.Alchemy.stop(); for (let i = 0; i < 10 && f.AlchemyBuy.run; i++) f.step();
  const npc = f.World.ents.get(500); f.World.ents.delete(500);
  let walked = null; f.WalkBack.startTo = (dest, opts) => { walked = dest; f.World.ents.set(500, npc); f.World.gp.pose = { ...f.World.gp.pose }; opts.onDone?.(); return false; };
  f.World.gp.pose = { ...f.World.pose(), x: f.World.pose().x + 1000 };
  f.Alchemy.startQueue(); assert.ok(f.AlchemyBuy.run, 'the saved spot is enough to start');
  for (let i = 0; i < 5 && !walked; i++) f.step();
  assert.equal(walked?.refObjId, 9999, 'it walks to the saved merchant');
  assert.equal(f.botProfile({ alchemy: { buy: { merchant: { refObjId: 'x' } } } }).alchemy.buy.merchant, null, 'a broken saved spot is dropped');
});
test('alchemy buying: an unconfirmed purchase is never repeated, and far from the merchant nothing is bought', () => {
  const f = buyFixture({ answer: false });
  f.Alchemy.startQueue();
  for (let i = 0; i < 40 && f.AlchemyBuy.run; i++) f.step();
  assert.equal(f.stats.buys.length, 1, 'sent once');
  assert.ok(f.Alchemy.log.some(l => /was not confirmed; nothing was repeated/.test(l.text)));
  const far = buyFixture(); far.World.ents.delete(500);
  far.Alchemy.startQueue();
  assert.equal(far.AlchemyBuy.run, null); assert.ok(far.Alchemy.log.some(l => /Not buying: The alchemy merchant is not known here/.test(l.text)));
  const off = buyFixture(); off.Settings.profile.alchemy.buy.on = false; off.Alchemy.startQueue(); assert.equal(off.AlchemyBuy.run, null);
});
test('alchemy buying: an item that runs out buys once more, then is skipped; Stop ends the visit', () => {
  const f = buyFixture({ offers: [BUY_STR] }); f.World.gp.inventory = f.World.gp.inventory.filter(i => i.slot !== 14);
  f.Settings.profile.alchemy.buy.stock.blue = 5;
  f.Alchemy.startQueue();
  for (let i = 0; i < 60 && f.Alchemy.rowStatus.get(f.Settings.profile.alchemy.queue[0]) !== undefined && !/Skipped/.test(f.Alchemy.rowStatus.get(f.Settings.profile.alchemy.queue[0])); i++) f.step(1000);
  assert.match(f.Alchemy.rowStatus.get(f.Settings.profile.alchemy.queue[0]), /Skipped: No selected weapon elixirs/);
  assert.equal(f.stats.opens, 2, 'one visit at the start, one more when the item ran out, then no more');
  assert.equal(f.stats.buys.length, 0, 'the merchant sells no elixir and Str is stocked');
  assert.ok(f.Alchemy.log.some(l => /Not bought: weapon elixir \(not sold here\)/.test(l.text)));
  const g = buyFixture(); g.Alchemy.startQueue(); g.step(); assert.ok(g.AlchemyBuy.run);
  g.Alchemy.stop(); for (let i = 0; i < 10 && g.AlchemyBuy.run; i++) g.step();
  assert.equal(g.AlchemyBuy.run, null); assert.equal(g.Alchemy.active(), false);
});
test('gold amounts are shown with dots and typed with dots, commas or the short forms', () => {
  const f = fixture();
  assert.equal(f.goldText(100000000000), '100.000.000.000'); assert.equal(f.goldText(999), '999'); assert.equal(f.goldText(0), '0');
  for (const [text, value] of [['100.000.000', 100000000], ['100,000,000', 100000000], ['1 000 000', 1000000], ['20m', 20000000], ['20kk', 20000000],
    ['1.5b', 1500000000], ['2,5m', 2500000], ['500k', 500000], ['42', 42]]) assert.equal(f.parseGold(text), value, text);
  for (const text of ['', 'abc', '-5', '5x', 'm']) assert.equal(f.parseGold(text), null, text);
});
test('alchemy settings: old saves load with an empty queue, and saved rows get every goal', () => {
  const f = fixture();
  const old = f.botProfile({ alchemy: { target: 5, limit: 30 } }).alchemy;
  assert.deepEqual([...old.queue], []); assert.equal(old.target, 5); assert.equal(old.delay, 1000); assert.equal(old.onMissing, 'next');
  const saved = f.botProfile({ alchemy: { delay: 50, onMissing: 'x', queue: [{ refObjId: 100, slot: 13, goals: { target: 7, blue: { targets: { MATTR_INT: 3 } } } }, { slot: 'x' }, null] } }).alchemy;
  assert.equal(saved.queue.length, 1, 'broken rows are dropped'); assert.equal(saved.delay, 500); assert.equal(saved.onMissing, 'next');
  const goals = saved.queue[0].goals;
  assert.equal(goals.target, 7); assert.equal(goals.blue.targets.MATTR_INT, 3); assert.equal(goals.blue.limit, 100);
  assert.equal(goals.limit, 20); assert.ok(goals.use && goals.attr && goals.from, 'missing goals take the defaults');
  assert.equal('queue' in goals, false);
});
test('the alchemy tab draws the queue, the three goal tabs and the bag', () => {
  const nodes = [];
  const document = { createElement(tag) {
    const events = {}, node = { tag, children: [], className: '', value: '', dataset: {}, style: {}, isConnected: true,
      classList: { add() {} }, setAttribute() {}, append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      addEventListener(name, fn) { events[name] = fn; }, click() { events.click?.(); }, querySelectorAll() { return []; } };
    nodes.push(node); return node;
  } };
  const f = fixture(document); f.UI.draw = () => {}; f.UI.is = page => page === 'Alchemy'; f.Icons.paint = () => {}; f.UI.soundPicker = () => document.createElement('div');
  f.World.gp.alchemy = { visible: true, pending: false, mode: 'reinforce', flags: 0, error: null, slot: null };
  f.World.gp.inventory = [{ slot: 13, refObjId: 100, typeFlags: 44 | (6 << 7), plus: 2, durability: 100, variance: '0', magic: [], quantity: 1, name: 'Test weapon',
    magicReferences: [], tooltip: { fields: { itemClass: 25, maxMagicOptions51c: 3 } } }, { slot: 20, refObjId: 6687, typeFlags: 0x0dec, quantity: 4 }];
  const text = n => n.textContent ?? '';
  for (const tab of ['plus', 'white', 'blue']) {
    nodes.length = 0; f.UI.pane = document.createElement('div'); f.Alchemy.goalsTab = tab; f.Alchemy.draw();
    assert.ok(nodes.some(n => text(n) === 'Alchemy queue') && nodes.some(n => text(n) === 'Start queue'), tab);
  }
  f.Alchemy.addRow(13); nodes.length = 0; f.UI.pane = document.createElement('div'); f.Alchemy.goalsTab = 'blue'; f.Alchemy.draw();
  assert.ok(nodes.some(n => text(n) === 'Test weapon +2 → +3'), 'the queue line, with the plus goal new rows start with');
  assert.ok(nodes.some(n => /^Str \(now –, 4 in bag\)$/.test(text(n))), 'the Str goal row');
  assert.ok(nodes.some(n => /Magic slots: 0 of 3 used/.test(text(n))));
  assert.ok(nodes.some(n => /For degree 9: .*blue stones 4/.test(text(n))), 'the bag line');
});
require('./lean.obstacle.test.cjs')({ fixture, combatFixture, navProduct, test });

test('with Accept resurrection on, a living party member in view makes the bot wait 20 s before reviving itself', () => {
  const f = fixture(), P = f.Settings.profile.party;
  P.acceptRes = true; f.World.gp.social = { localName: 'Me', members: [{ id: 2, name: 'Healer', status: 10 }] };
  assert.equal(f.Party.reviveDelay(), 5000, 'nobody in view');
  f.World.ents.set(60, { gid: 60, kind: 'player', name: 'Healer', appearanceState: [0] });
  assert.equal(f.Party.helperNearby(), true, 'alive and in view'); assert.equal(f.Party.reviveDelay(), 20000);
  f.World.social = null; f.World.gp.social.members[0].status = 0; f.World.ents.get(60).appearanceState = [2];
  assert.equal(f.Party.helperNearby(), false, 'a dead helper cannot resurrect'); assert.equal(f.Party.reviveDelay(), 20000, 'seen a moment ago still counts');
  f.advance(16000); assert.equal(f.Party.reviveDelay(), 5000, 'not seen for a while');
  f.World.gp.social.members[0].status = 10; f.World.ents.get(60).appearanceState = [0]; f.World.ents.delete(60); assert.equal(f.Party.reviveDelay(), 5000);
  P.acceptRes = false; f.World.ents.set(60, { gid: 60, kind: 'player', name: 'Healer', appearanceState: [0] }); assert.equal(f.Party.reviveDelay(), 5000, 'the setting is off');
});
test('dying says in the log whether the bot waits for a party resurrection', () => {
  let t = deathFixture('revive'); t.die();
  assert.ok(t.f.Log.lines.some(l => /Died: waiting 20 s for a party member to resurrect before reviving\./.test(l.text)));
  t = deathFixture('revive'); t.f.World.ents.delete(77); t.die();
  assert.ok(t.f.Log.lines.some(l => /Died: no party member in view, reviving in 5 s\./.test(l.text)));
  t = deathFixture('revive'); t.f.Settings.profile.party.acceptRes = false; t.die();
  assert.ok(t.f.Log.lines.some(l => /Died: reviving in 5 s \(Accept resurrection from party members is off\)\./.test(l.text)));
});
test('alchemy works on every gear kind with that kind\'s elixir, and refuses to use another kind\'s', () => {
  const kinds = { weapon: [6, 3675], shield: [4, 3676], armor: [1, 3677], accessory: [5, 3678] };
  for (const [kind, [t3, elixir]] of Object.entries(kinds)) {
    const f = alchemyFixture(); f.World.gp.inventory = [
      { slot: 13, refObjId: 100, typeFlags: 44 | (t3 << 7), plus: 0, durability: 100, variance: '1', magic: [], quantity: 1, name: 'Test', tooltip: { fields: { itemClass: 25 } } },
      { slot: 14, refObjId: elixir, typeFlags: 0x0d6c, quantity: 5 }, { slot: 15, refObjId: 3679 === elixir ? 3680 : 3679, typeFlags: 0x0d6c, quantity: 5 }];
    f.Alchemy.select(13); assert.equal(f.Alchemy.kind(f.Alchemy.item()), kind);
    f.Alchemy.start(); f.Controller.tick();
    assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14] }, kind + ' uses its own elixir');
  }
  const g = alchemyFixture(); g.World.gp.inventory = [{ slot: 13, refObjId: 100, typeFlags: 44 | (1 << 7), plus: 0, durability: 100, variance: '1', magic: [], quantity: 1, tooltip: { fields: { itemClass: 25 } } },
    { slot: 14, refObjId: 3679, typeFlags: 0x0d6c, quantity: 5 }];
  g.Alchemy.select(13); g.Alchemy.start(); assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /No selected armor elixirs in the bag/);
  assert.equal(g.Alchemy.kind({ slot: 20, typeFlags: 44 | (6 << 7) | 1, plus: 0 }), 'weapon'); assert.equal(g.Alchemy.kind({ slot: 20, typeFlags: 0x0d6c, plus: 0 }), '', 'not gear');
});
test('lucky powder and the stones are used only from the plus you set', () => {
  const f = alchemyFixture(true); f.Settings.profile.alchemy.from.powder = 2; f.Settings.profile.alchemy.target = 5;
  f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual([...f.commands.at(-1).slots], [13, 14], 'no powder at +0');
  f.result(0x10, 1); f.advance(1500); f.Controller.tick(); assert.deepEqual([...f.commands.at(-1).slots], [13, 14], 'none at +1');
  f.result(0x10, 2); f.advance(1500); f.Controller.tick(); assert.deepEqual([...f.commands.at(-1).slots], [13, 14, 15], 'powder from +2');
  const g = stoneFixture({ luck: 1, steady: 1, immortal: 1 }); Object.assign(g.Settings.profile.alchemy.from, { luck: 0, steady: 5, immortal: 5 });
  const item = g.Alchemy.item(), cfg = g.Settings.profile.alchemy;
  assert.equal(g.Alchemy.nextStone(item, cfg, 0).kind, 'luck'); assert.equal(g.Alchemy.nextStone(item, cfg, 4).kind, 'luck');
  cfg.use.luck = false; assert.equal(g.Alchemy.nextStone(item, cfg, 4), null, 'steady and immortal wait for +5');
  assert.equal(g.Alchemy.nextStone(item, cfg, 5).kind, 'steady'); assert.equal(g.Alchemy.nextStone(item, cfg, Infinity).kind, 'steady');
});
test('the alchemy odds follow the server rules: powder and Luck add while below 100, clamped, and the expectation is exact', () => {
  const A = alchemyFixture().Alchemy;
  assert.equal(A.chanceAt(0, 3675, 0, false), 25); assert.equal(A.chanceAt(0, 3675, 3683, false), 75, 'powder adds its chance');
  assert.equal(A.chanceAt(0, 3675, 0, true), 30, 'Luck adds 5'); assert.equal(A.chanceAt(0, 3679, 3695, true), 100, 'already at 100: Luck is skipped, the cap holds');
  assert.equal(A.chanceAt(20, 3675, 0, false), 5 < 10 ? 10 : 5, 'never below 10'); assert.equal(A.chanceAt(11, 3679, 0, false), A.chanceAt(30, 3679, 0, false), '+11 holds above');
  assert.equal(A.expected(0, 1, () => 25).attempts, 4); assert.equal(A.expected(0, 1, () => 25).clean, .25);
  assert.equal(A.expected(0, 2, () => 50).attempts, 6); assert.equal(A.expected(1, 2, () => 50).attempts, 4);
  const f = alchemyFixture(); f.Settings.profile.alchemy.target = 5; const o = f.Alchemy.odds(f.Alchemy.item(), f.Settings.profile.alchemy);
  assert.equal(o.now, 50, 'weapon elixir B at +0'); assert.ok(o.plan.attempts > 5 && o.plan.clean > 0 && o.plan.clean < 1);
});
test('alchemy keeps statistics and a log of every attempt and fusion', () => {
  const f = alchemyFixture(); f.Alchemy.log.length = 0; f.Settings.profile.alchemy.target = 6;
  f.Alchemy.start(); f.Controller.tick(); f.result(0x10, 1); f.advance(1500); f.Controller.tick(); f.result(0x20, 0);
  const text = f.Alchemy.log.map(l => l.text).join('\n');
  assert.match(text, /Started: Test weapon \+0 to \+6/); assert.match(text, /Success: \+0 → \+1/); assert.match(text, /Failed at \+1: now \+0/);
  assert.equal(f.Alchemy.result.highest, 1); assert.equal(f.Alchemy.result.successes, 1); assert.equal(f.Alchemy.result.failures, 1);
});
test('the helper stones are fused automatically while enhancing, once their switch is on and the plus is reached', () => {
  const f = stoneFixture({ luck: 0 }); const a = f.Settings.profile.alchemy; a.target = 8; Object.assign(a.from, { luck: 0, steady: 2, immortal: 5, astral: 4 });
  a.use.steady = true; a.use.immortal = true; a.stones.steady = 1; a.stones.immortal = 1;
  f.Alchemy.start(); f.Controller.tick();
  assert.equal(f.commands.at(-1).mode, 'reinforce', 'below +2 nothing is fused first');
  const item = f.Alchemy.item();
  assert.equal(f.Alchemy.nextStone({ ...item, plus: 2 }, a, 2).kind, 'steady'); assert.equal(f.Alchemy.nextStone({ ...item, plus: 5 }, a, 5).kind, 'steady');
  assert.deepEqual([...f.Alchemy.wanted(a)], ['steady', 'immortal']);
  a.use.steady = false; assert.equal(f.Alchemy.nextStone({ ...item, plus: 5 }, a, 5).kind, 'immortal'); a.use.immortal = false; assert.equal(f.Alchemy.nextStone({ ...item, plus: 9 }, a, 9), null, 'nothing ticked, nothing fused');
});
test('an old profile with stone counts keeps those helpers switched on', () => {
  const f = fixture(), old = JSON.parse(JSON.stringify(f.Settings.profile)); delete old.alchemy.use; old.alchemy.stones = { luck: 3, steady: 0, immortal: 2 };
  const p = f.botProfile(old);
  assert.equal(p.alchemy.use.luck, true); assert.equal(p.alchemy.stones.luck, 3); assert.equal(p.alchemy.use.steady, false); assert.equal(p.alchemy.stones.steady, 1); assert.equal(p.alchemy.use.immortal, true); assert.equal(p.alchemy.stones.immortal, 2);
});
test('a failed stone fusion uses the stone up and the run carries on; a refusal explains itself and stops', () => {
  const f = stoneFixture(); f.Alchemy.start(true); f.Controller.tick();
  // 0xb651 answers a failed fusion with error 0x23 and flags 0x80 on slot 0, after the stone left the bag.
  const gp = f.World.gp;
  f.World.applyGameplay({ ...gp, inventory: gp.inventory.map(i => i.slot === 16 ? { ...i, quantity: i.quantity - 1 } : i), inventoryPending: false,
    alchemy: { ...gp.alchemy, pending: false, flags: 0x80, slot: 0, error: 0x23 } });
  f.Controller.tick();
  assert.ok(f.Alchemy.run, 'a failed fusion is not a stop'); assert.equal(f.Alchemy.pending, null);
  assert.match(f.Alchemy.message, /Luck fusion failed and the stone was used up \(still 0\)/); assert.equal(f.Alchemy.result.stoneFailures, 1);
  f.advance(1500); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 2, 'the next stone is sent');
  const g = stoneFixture(); g.Alchemy.start(true); g.Controller.tick();
  g.World.applyGameplay({ ...g.World.gp, alchemy: { ...g.World.gp.alchemy, pending: false, flags: 0, slot: 0, error: 0x21 } }); g.Controller.tick();
  assert.equal(g.Alchemy.run, null); assert.match(g.Alchemy.message, /code 33: the stone is not of the weapon's degree/);
  const h = stoneFixture(); h.Alchemy.start(true); h.Controller.tick();
  h.World.applyGameplay({ ...h.World.gp, alchemy: { ...h.World.gp.alchemy, pending: false, flags: 0, slot: 0, error: 16 } }); h.Controller.tick();
  assert.match(h.Alchemy.message, /code 16: the game does not accept this stone here/);
});
test('alchemy stone setup needs a known degree and readable attributes, a wanted count and settled state', () => {
  let f = stoneFixture({ luck: 0 }); f.Alchemy.start(true); assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /at least one stone type/);
  f = stoneFixture(); f.World.gp.inventory[0].magic = [String((1n << 32n) | 999n)]; f.Alchemy.select(13); f.Alchemy.start(true);
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /attributes are not loaded/); assert.equal(f.commands.length, 0);
  f = stoneFixture(); delete f.World.gp.inventory[0].tooltip; f.Alchemy.select(13); f.Alchemy.start(true); assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /degree is unknown/);
  f = stoneFixture({ luck: 6 }); f.World.gp.inventory[0].magic = [String((6n << 32n) | 77n)]; f.Alchemy.select(13); f.Alchemy.start(true); f.Controller.tick();
  assert.equal(f.commands.length, 0, 'already at the wanted count: nothing to fuse'); assert.equal(f.Alchemy.run, null);
  f = stoneFixture({ luck: 9 }); assert.equal(f.Alchemy.wanted().length, 1); f.Alchemy.start(true); f.Controller.tick(); assert.equal(f.commands.length, 1, 'counts above 6 are capped, not rejected');
});
test('alchemy stops at target or attempt limit instead of spending further materials', () => {
  for (const target of [true, false]) {
    const f = alchemyFixture(); Object.assign(f.Settings.profile.alchemy, target ? { target: 1 } : { target: 5, limit: 1 });
    f.Alchemy.start(); f.Controller.tick(); f.result(target ? 0x10 : 0x20, target ? 1 : 0);
    assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, target ? /Target reached/ : /Attempt limit/);
    f.advance(30000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
  }
});

test('alchemy requires bag weapons, valid limits, settled state and compatible materials', () => {
  for (const change of [f => { f.World.gp.inventory[0].typeFlags = 44 | (4 << 7); },
    f => { f.World.gp.inventory[0].slot = 6; }, f => { f.World.gp.inventoryPending = true; },
    f => { f.World.gp.alchemy.pending = true; }, f => { f.World.gp.alchemy = undefined; },
    f => { f.World.gp.inventory[1].refObjId = 3678; }, f => { f.Settings.profile.alchemy.target = 0; },
    f => { f.Settings.profile.alchemy.limit = 1.5; },
    f => { f.Settings.profile.alchemy.powder = true; f.World.gp.inventory[2].refObjId = 3683; },
    f => { f.Settings.profile.alchemy.powder = true; delete f.World.gp.inventory[0].tooltip; },
    f => { f.World.gp.stall = { phase: 'owner', mode: 0 }; }, f => { f.Hunt.running = true; }]) {
    const f = alchemyFixture(); change(f); f.Alchemy.start();
    assert.equal(f.Alchemy.run, null); assert.equal(f.commands.length, 0);
  }  // A picked elixir that is not in the bag is only a preference: another of the same kind is used.
  const f = alchemyFixture(); f.Settings.profile.alchemy.elixir = 3675; f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.commands.at(-1))), { kind: 'alchemy-start', mode: 'reinforce', slots: [13, 14] });
});

test('alchemy does not accept stale flags or material consumption alone as a result', () => {
  const f = alchemyFixture(); f.World.gp.alchemy.flags = 0x10; f.World.gp.alchemy.slot = 13;
  f.Alchemy.start(); f.Controller.tick();
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy } });
  f.advance(1000); f.Controller.tick(); assert.ok(f.Alchemy.pending); assert.equal(f.commands.length, 1);
  const items = f.World.gp.inventory.map(i => i.slot === 14 ? { ...i, quantity: 9 } : i);
  f.World.applyGameplay({ ...f.World.gp, inventory: items, alchemy: { ...f.World.gp.alchemy, flags: 0 } });
  f.Controller.tick(); assert.ok(f.Alchemy.pending); assert.equal(f.Alchemy.result.elixirs, 0);
  f.advance(16000); f.Controller.tick(); assert.equal(f.Alchemy.run, null); assert.ok(f.Alchemy.pending);
  assert.match(f.Alchemy.message, /unconfirmed/);
  f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1, 'nothing is sent again');
  assert.equal(f.commands.at(-1).kind, 'alchemy-close');
  // Once quiet, the bag settles it (the elixir went) and a new start needs no reload.
  assert.equal(f.Alchemy.pending, null); assert.match(f.Alchemy.message, /not confirmed, but its elixir was used: check the item/);
  f.Alchemy.select(13); f.Alchemy.start(); assert.ok(f.Alchemy.run, 'Start works again');
});
test('an attempt left unconfirmed by a stop or an odd result never blocks the next start', () => {
  // Stopped while out, and the answer never came: nothing was used, so it is cleared after a few quiet seconds.
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick(); f.Alchemy.stop();
  f.Alchemy.start(); assert.equal(f.Alchemy.run, null, 'right after the stop it still waits'); assert.match(f.Alchemy.message, /still waiting for its result/);
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy, pending: true } });
  f.advance(6000); f.Controller.tick(); assert.ok(f.Alchemy.pending, 'not while the game still has the request out');
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy, pending: false } });
  f.Controller.tick(); assert.equal(f.Alchemy.pending, null); assert.match(f.Alchemy.message, /was not carried out: nothing was used/);
  f.Alchemy.select(13); f.Alchemy.start(); assert.ok(f.Alchemy.run);
  // A result the bot does not accept (a plus that jumped two levels) stops the run; the bag then settles it.
  const g = alchemyFixture(); g.Alchemy.start(); g.Controller.tick(); g.result(0x10, 2);
  assert.equal(g.Alchemy.run, null); assert.ok(g.Alchemy.pending); assert.match(g.Alchemy.message, /Unexpected enhancement level/);
  g.advance(6000); g.Controller.tick(); assert.equal(g.Alchemy.pending, null);
  assert.equal(g.commands.filter(c => c.kind === 'alchemy-start').length, 1, 'nothing was sent again');
  // The queue starts too.
  const q = queueFixture(); q.Alchemy.start(); q.Controller.tick(); q.Alchemy.stop(); q.advance(6000); q.Controller.tick();
  q.Alchemy.startQueue(); assert.ok(q.Alchemy.queue);
});

test('alchemy waits for pending inventory to settle even after a matching result', () => {
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick();
  const gp = f.World.gp;
  f.World.applyGameplay({ ...gp, inventoryPending: true,
    inventory: gp.inventory.map(i => i.slot === 13 ? { ...i, plus: 1 } : i.slot === 14 ? { ...i, quantity: 9 } : i),
    alchemy: { ...gp.alchemy, pending: false, flags: 0x10, slot: 13 } });
  f.Controller.tick(); assert.ok(f.Alchemy.pending);
  f.World.applyGameplay({ ...f.World.gp, inventoryPending: false }); f.Controller.tick();
  assert.equal(f.Alchemy.pending, null); assert.equal(f.Alchemy.result.successes, 1);
});

test('alchemy observes native rejection and confirmed destruction without retrying', () => {
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick();
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy, pending: false, error: 9, flags: 0, slot: 0 } });
  f.Controller.tick(); assert.equal(f.Alchemy.run, null); assert.equal(f.Alchemy.pending, null); assert.match(f.Alchemy.message, /refused/);
  const d = alchemyFixture(); d.Alchemy.start(); d.Controller.tick(); d.result(0x40);
  assert.equal(d.Alchemy.run, null); assert.equal(d.Alchemy.selected, null); assert.equal(d.Alchemy.pending, null);
  assert.match(d.Alchemy.message, /destroyed/); assert.equal(d.Alchemy.result.elixirs, 1);
});

test('alchemy freezes the selected item and stops on movement, replacement or edits', () => {
  for (const change of [f => { f.World.gp.inventory[0].slot = 16; },
    f => { f.World.gp.inventory[0].variance = '456'; }, f => { f.World.gp.inventory[0].refObjId = 200; },
    f => { f.World.gp.inventory[0].magic = ['1']; }, f => { f.Settings.profile.alchemy.limit++; },
    f => { f.Manual.lastAt = 100001; }, f => { f.World.charName = 'changed'; }]) {
    const f = alchemyFixture(); f.Alchemy.start(); change(f); f.Controller.tick();
    assert.equal(f.Alchemy.run, null); assert.equal(f.commands.length, 0);
  }
});

test('alchemy stop and F8 never repeat a sent attempt, including a late result', () => {
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick(); f.toggleBot();
  assert.equal(f.Hunt.running, false); assert.equal(f.Alchemy.run, null); assert.ok(f.Alchemy.pending);
  f.toggleBot(); assert.equal(f.Hunt.running, false);
  f.result(0x10, 1); assert.equal(f.Alchemy.pending, null); assert.equal(f.Alchemy.run, null);
  f.advance(2000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
});

test('alchemy stops on native manual commands, death and world reset', () => {
  const f = alchemyFixture(); f.Alchemy.start();
  for (const observer of f.Hook.observers) observer({ kind: 'gameplay', command: { kind: 'inventory-move' } });
  assert.equal(f.Alchemy.run, null); assert.match(f.Alchemy.message, /manual/);
  const d = alchemyFixture(); d.Alchemy.start(); d.World.isDead = () => true; d.Controller.tick(); assert.equal(d.Alchemy.run, null);
  const r = alchemyFixture(); r.Alchemy.start(); r.Controller.tick(); r.bus.emit('reset');
  assert.equal(r.Alchemy.run, null); assert.equal(r.Alchemy.pending, null); assert.equal(r.Alchemy.selected, null);
});

test('alchemy waits for a visible window once and times out without spending', () => {
  const f = alchemyFixture(); f.World.gp.alchemy.visible = false; f.Alchemy.start(); f.Controller.tick();
  assert.equal(f.commands[0].kind, 'alchemy-open');
  f.advance(1000); f.Controller.tick(); assert.equal(f.commands.length, 1);
  f.World.applyGameplay({ ...f.World.gp, alchemy: { ...f.World.gp.alchemy, visible: true } }); f.Controller.tick();
  assert.equal(f.commands.at(-1).kind, 'alchemy-start');
  const t = alchemyFixture(); t.World.gp.alchemy.visible = false; t.Alchemy.start(); t.Controller.tick();
  t.advance(6000); t.Controller.tick(); assert.equal(t.Alchemy.run, null); assert.deepEqual(Array.from(t.commands, c => c.kind), ['alchemy-open', 'alchemy-close']);
});

test('alchemy blocks hunting and travel and stops when supplies run out', () => {
  const f = alchemyFixture(); f.Alchemy.start(); f.Hunt.start(); f.WalkBack.start();
  assert.equal(f.Hunt.running, false); assert.equal(f.WalkBack.active, null);
  f.World.gp.inventory[1].quantity = 0; f.Controller.tick(); assert.equal(f.Alchemy.run, null); assert.equal(f.commands.length, 0);
  const t = alchemyFixture(); t.Alchemy.start(); t.Controller.tick();
  assert.equal(t.Controller.mode, 'alchemy'); assert.equal(t.commands.some(c => c.kind === 'item-use'), false);
});

test('alchemy uses no powder when disabled and rolls over exhausted elixir stacks', () => {
  const f = alchemyFixture(); f.World.gp.inventory[1].quantity = 1;
  f.World.gp.inventory.push({ slot: 16, refObjId: 3679, typeFlags: 0x0d6c, quantity: 5 });
  f.Alchemy.start(); f.Controller.tick();
  assert.deepEqual(Array.from(f.commands[0].slots), [13, 14]);
  f.result(0x10, 1); assert.equal(f.Alchemy.result.powders, 0);
  f.advance(1000); f.Controller.tick(); assert.deepEqual(Array.from(f.commands.at(-1).slots), [13, 16]);
});

test('alchemy rejects mismatched results and unexpected plus changes without another attempt', () => {
  for (const change of [a => { a.slot = 14; }, a => { a.mode = 'magic'; }, a => { a.flags = 0x70; }]) {
    const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick();
    const gp = f.World.gp, a = { ...gp.alchemy, slot: 13, flags: 0x10 }; change(a);
    f.World.applyGameplay({ ...gp, alchemy: a,
      inventory: gp.inventory.map(i => i.slot === 13 ? { ...i, plus: 1 } : i.slot === 14 ? { ...i, quantity: 9 } : i) });
    f.advance(16000); f.Controller.tick(); assert.equal(f.Alchemy.run, null); assert.ok(f.Alchemy.pending); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
  }
  const f = alchemyFixture(); f.Alchemy.start(); f.Controller.tick(); f.result(0x10, 5);
  assert.equal(f.Alchemy.run, null); assert.ok(f.Alchemy.pending); assert.match(f.Alchemy.message, /Unexpected enhancement/);
});

test('alchemy dispatch failure spends no attempt and manual refusal stops a pending run', () => {
  const f = alchemyFixture(), raw = f.Cmd.raw;
  f.Cmd.raw = () => false; f.Alchemy.start(); f.Controller.tick(); assert.equal(f.Alchemy.result.attempts, 0); assert.equal(f.Alchemy.pending, null);
  f.Cmd.raw = raw; f.Controller.tick(); assert.equal(f.Alchemy.result.attempts, 1);
  f.bus.emit('game-error', 'Alchemy operation unavailable'); assert.equal(f.Alchemy.run, null); assert.ok(f.Alchemy.pending);
  f.result(0x10, 1); assert.equal(f.Alchemy.pending, null); f.advance(1000); f.Controller.tick(); assert.equal(f.commands.filter(c => c.kind === 'alchemy-start').length, 1);
});

test('diagnostics distinguish native alchemy windows and pending movement without exporting arbitrary modes', () => {
  const f = alchemyFixture(); f.World.gp.pendingMoves = 2; f.World.gp.returnScroll = {};
  let s = f.Diagnostics.snapshot();
  assert.equal(s.alchemyWindowVisible, true); assert.equal(s.nativeAlchemyPending, false);
  assert.equal(s.nativeAlchemyMode, 'reinforce'); assert.equal(s.movementPending, true); assert.equal(s.returnScrollActive, true);
  f.World.gp.alchemy = { visible: false, pending: true, mode: 'private injected text' };
  s = f.Diagnostics.snapshot(); assert.equal(s.nativeAlchemyMode, null);
  assert.equal(s.nativeAlchemyPending, true); assert.equal(s.alchemyWindowVisible, false);
  assert.equal(JSON.stringify(s).includes('private injected text'), false);
});

test('diagnostics identify party acceptance gates without changing party commands', () => {
  const f = fixture(), m = partyApplication(f);
  f.World.gp.social.members = Array.from({ length: 5 }, (_, n) => ({ id: 10 + n }));
  assert.match(f.Diagnostics.party(), /ready for acceptance/);
  m.own = null; assert.match(f.Diagnostics.party(), /ready for acceptance/);
  m.own = { type: 1 }; f.World.gp.social.leader = 99; assert.match(f.Diagnostics.party(), /not the leader/);
  f.World.gp.social.leader = 10; f.World.gp.social.options = 0; assert.match(f.Diagnostics.party(), /party full/);
  f.World.gp.social.options = 1; m.request.expires = 99999; assert.match(f.Diagnostics.party(), /expired/);
  m.request.expires = 110000; f.Controller.tick(); assert.match(f.Diagnostics.party(), /acceptance sent/);
  const count = f.commands.length; f.Diagnostics.report(); assert.equal(f.commands.length, count);
});

test('diagnostics show real pet transaction and potion waits plus town refill progress', () => {
  const f = fixture(); pickupPet(f); f.Hunt.running = true;
  f.World.gp.inventoryPending = true; assert.match(f.Diagnostics.pet(), /inventory transaction/);
  f.World.gp.inventoryPending = false; f.Potion.lastUse = 100000; assert.match(f.Diagnostics.pet(), /potion use/);
  f.advance(500); assert.match(f.Diagnostics.pet(), /eligible drops/);
  const t = townFixture(); t.Restock.cfg().mp.target = 1000; t.Town.begin(); t.Town.enter('buy');
  t.World.gp.inventory.find(i => i.refObjId === 15).quantity = 650;
  assert.equal(t.Diagnostics.main(), 'Refilling MP: 650 / 1000');
  t.Town.trip = null; t.World.gp.inventory = t.World.gp.inventory.filter(i => i.refObjId !== 201);
  assert.doesNotMatch(t.Diagnostics.town(), /blocked/, 'a missing reverse scroll only means walking back');
  t.World.gp.inventory = t.World.gp.inventory.filter(i => i.refObjId !== 200);
  assert.match(t.Diagnostics.town(), /return scroll missing/);
});

test('diagnostic reports omit names, raw errors, chat, locations and sensitive settings', () => {
  const f = fixture(); partyApplication(f); pickupPet(f);
  const secret = 'PRIVATE_USER_SECRET';
  f.World.charName = secret; f.World.gp.chat = [secret]; f.World.gp.error = secret;
  f.World.gp.partyMatching.request.member.name = secret;
  f.Settings.profile.party.title = secret; f.Settings.profile.hunt.pickup.include = secret;
  f.Town.cfg().keep = secret; f.Town.cfg().vendor = { name: secret, x: 123456789 };
  f.Loot.active = { name: secret, gid: 912345, petGid: 50 };
  f.Diagnostics.start(); f.Diagnostics.start();
  f.bus.emit('game-error', 'Inventory busy: ' + secret);
  f.bus.emit('log', { level: 'warn', text: secret });
  const text = f.Diagnostics.report(), report = JSON.parse(text);
  assert.equal(text.includes(secret), false); assert.equal(text.includes('123456789'), false); assert.equal(text.includes('912345'), false);
  assert.equal(report.current.settings.mpTarget, 300);
  assert.deepEqual(report.recentErrors.map(e => e.code), ['inventory-busy', 'unclassified-error']);
  assert.equal(report.app, 'nixxane bot');
});

test('diagnostic history is bounded, retained across stops and tolerates incomplete state', () => {
  const f = fixture();
  for (let n = 0; n < 50; n++) { f.Settings.profile.potion.restock.mp.target = n; f.advance(1000); f.Diagnostics.sample(); f.Diagnostics.error('error ' + n); }
  assert.equal(f.Diagnostics.history.length, 30); assert.equal(f.Diagnostics.errors.length, 12);
  f.stopAll(); assert.equal(f.Diagnostics.history.length, 30);
  f.World.gp = null; assert.doesNotThrow(() => JSON.parse(f.Diagnostics.report()));
  f.World.simOffset = null; assert.doesNotThrow(() => f.Diagnostics.sample());
});
test('the report says why the bot stopped by itself, also when a revival trip failed before hunting restarted', () => {
  const f = fixture(); f.Settings.profile.hunt.center = { regionId: 1, x: 100, y: 0, z: 100 };
  const reasons = () => JSON.parse(f.Diagnostics.report()).recentStops.map(s => s.reason);
  f.Hunt.start(); f.Hunt.stop('inventory full');
  assert.deepEqual(reasons(), ['inventory full']);
  f.Town.fail('Scroll arrival timed out.');
  const stops = JSON.parse(f.Diagnostics.report()).recentStops;
  assert.deepEqual(stops.map(s => s.reason), ['inventory full', 'Scroll arrival timed out.']);
  assert.equal(stops[1].source, 'town'); assert.equal(typeof stops[1].secondsAgo, 'number');
  f.Hunt.start(); f.Town.fail('Not enough gold for potion refill.');
  assert.deepEqual(reasons().slice(2), ['Town cycle stopped: Not enough gold for potion refill.'], 'a running bot is noted once, by its stop');
  for (let n = 0; n < 12; n++) f.Diagnostics.noteStop('stop', 'reason ' + n);
  assert.equal(reasons().length, 8);
  assert.equal(typeof JSON.parse(f.Diagnostics.report()).playerStopped, 'boolean');
});
test('F6 minimises and restores the panel like the ×, and the game never sees the key', () => {
  const f = fixture(), keydown = [], minimised = [];
  f.win.addEventListener = (type, fn) => { if (type === 'keydown') keydown.push(fn); };
  f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  f.UI.root = { host: { hidden: false } }; f.UI.body = { hidden: false };
  f.UI.minimise = function (on) { minimised.push(on); this.minimised = on; };
  const press = (code, extra = {}) => {
    const e = { isTrusted: true, repeat: false, isComposing: false, shiftKey: false, ctrlKey: false, metaKey: false, code,
      composedPath: () => [{ tagName: 'CANVAS' }], preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
    for (const fn of keydown) fn(e);
    return e;
  };
  const first = press('F6');
  assert.deepEqual(minimised, [true]); assert.equal(first.prevented, true); assert.equal(first.stopped, true, 'the game never sees F6');
  press('F6'); assert.deepEqual(minimised, [true, false], 'a second F6 brings the panel back');
  press('F6', { repeat: true }); press('F6', { composedPath: () => [{ tagName: 'INPUT' }] });
  assert.deepEqual(minimised, [true, false], 'a held key or typing in a field does nothing');
  f.UI.root.host.hidden = true; press('F6');
  assert.equal(f.UI.root.host.hidden, false, 'a panel hidden with Shift+F7 comes back');
  assert.deepEqual(minimised, [true, false, false]);
  assert.equal(f.Hunt.running, false); assert.equal(f.commands.length, 0, 'F6 never starts or stops the bot');
});
function autoStartFixture(f = fixture()) { f.Settings.profile.hunt.autoStart = true; return f; }
const manualMove = f => f.Hook.observers.forEach(fn => fn({ kind: 'gameplay', command: { kind: 'move' } }));
test('auto-start is off by default; on, it starts hunting at the spot once the game settles, once per entry', () => {
  let f = fixture(); f.Controller.tick(); f.advance(6000); f.Controller.tick();
  assert.equal(f.Settings.profile.hunt.autoStart, false); assert.equal(f.Hunt.running, false, 'off by default');
  f = autoStartFixture(); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'waits for the game to settle'); assert.match(f.Diagnostics.main(), /^Auto-start: starting in \d s\.$/);
  f.advance(5000); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.match(f.AutoStart.message, /hunting started at the hunting spot/);
  f.stopAll(); f.advance(10000); f.Controller.tick(); assert.equal(f.Hunt.running, false, 'a stop holds for this entry');
  f.bus.emit('phase', 'entering-world', 'world', false); f.advance(10000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'a teleport is not a new entry');
  f.World.phase = 'character'; f.bus.emit('phase', 'character', 'world', true); f.Controller.tick(); f.World.phase = 'world';
  f.Controller.tick(); assert.equal(f.Hunt.running, false);
  f.advance(5000); f.Controller.tick(); assert.equal(f.Hunt.running, true, 'entering the game again starts it again');
});
test('auto-start waits out manual control and gives way to the player and to a reconnect', () => {
  let f = autoStartFixture(); f.Controller.tick(); f.advance(4000); manualMove(f);
  f.advance(1500); f.Controller.tick(); assert.equal(f.Hunt.running, false); assert.match(f.AutoStart.message, /manual-control pause/);
  f.advance(6000); f.Controller.tick(); assert.equal(f.Hunt.running, true, 'starts once the manual pause is over');
  f = autoStartFixture(); f.Controller.tick(); f.userStop(); f.advance(10000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.match(f.AutoStart.message, /cancelled/);
  f = autoStartFixture(); f.Controller.tick(); f.toggleBot(); assert.equal(f.Hunt.running, true);
  f.Controller.tick(); assert.equal(f.AutoStart.entry, null, 'started by the player: nothing left to do');
  const r = reconnectFixture(); autoStartFixture(r.f); r.f.Hunt.stop(); r.lose(); r.back();
  for (let i = 0; i < 6; i++) { r.f.advance(4000); r.f.Controller.tick(); }
  assert.equal(r.f.Hunt.running, false, 'the player had stopped the bot; the reconnect owns this entry and does not start it');
  assert.match(r.f.AutoStart.message, /reconnect/);
});
function heroAutoStart() {
  const f = autoStartFixture(), center = f.Hunt.cfg().center;
  f.World.charName = 'Hero'; f.Settings.useCharacter('Hero'); Object.assign(f.Settings.profile.hunt, { autoStart: true, center });
  const enter = () => { f.World.phase = 'character'; f.bus.emit('phase', 'character', 'world', true); f.World.phase = 'world'; f.Controller.tick(); f.advance(5000); f.Controller.tick(); };
  return { f, enter };
}
test('auto-start follows the last Start or Stop the player chose, kept per character across reloads', () => {
  let { f, enter } = heroAutoStart(); f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.equal(f.Hunt.running, true, 'no choice saved yet: it starts as before');
  f.toggleBot(); assert.equal(f.Hunt.running, false);
  assert.equal(JSON.parse(f.storage.get('sroBotLean:v1:run:Hero')).on, false);
  enter(); assert.equal(f.Hunt.running, false, 'the player stopped it: it stays stopped');
  assert.match(f.AutoStart.message, /you stopped the bot last time/);
  f.toggleBot(); assert.equal(f.Hunt.running, true); f.stopAll();
  enter(); assert.equal(f.Hunt.running, true, 'stopped by the bot itself, last chosen Start: it starts again');
  f.userStop(); f.World.charName = 'Other'; f.RunIntent.set(true); f.World.charName = 'Hero';
  enter(); assert.equal(f.Hunt.running, false, 'the choice belongs to the character');
});
test('a stop the bot makes by itself does not cancel an auto-start that is waiting', () => {
  const { f } = heroAutoStart(); f.Controller.tick(); f.advance(2000);
  f.stopAll(); f.bus.emit('phase', 'entering-world', 'world', false); f.Controller.tick();
  assert.ok(f.AutoStart.pending(), 'still waiting for the game to settle');
  f.advance(4000); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.match(f.AutoStart.message, /hunting started/);
});
test('a connection lost while an auto-start waits is resumed after the reconnect', () => {
  const r = reconnectFixture(); autoStartFixture(r.f); r.f.Hunt.stop(); r.f.AutoStart.entry = { at: 0 };
  r.lose(); assert.equal(r.f.Reconnect.intent.hunting, true);
});
test('a stop by the player during a reconnect, or before a reload, is not undone when the character is back', () => {
  const r = reconnectFixture(); r.f.Reconnect.snapAt = 0; r.f.Reconnect.snapshot();
  const snap = () => JSON.parse(r.f.storage.get('sro-lean-reload')).snap;
  assert.equal(snap().hunting, true);
  r.lose(); assert.equal(r.f.Reconnect.intent.hunting, true);
  r.f.userStop(); assert.equal(r.f.Reconnect.intent.hunting, false); assert.equal(snap().hunting, false);
  r.back(); for (let i = 0; i < 6; i++) { r.f.advance(4000); r.f.Controller.tick(); }
  assert.equal(r.f.Hunt.running, false); assert.equal(r.f.Reconnect.active(), false);
});
test('the Start / stop button shows whether the bot is running', () => {
  const f = fixture(), led = f.UI.runLed = { dataset: {}, parentNode: { title: '' } };
  f.UI.updateRunLed(); assert.equal(led.dataset.state, 'stop'); assert.match(led.parentNode.title, /stopped/);
  f.Hunt.start(); f.UI.updateRunLed(); assert.equal(led.dataset.state, 'ok'); assert.match(led.parentNode.title, /running: Hunting/);
  f.World.isDead = () => true; f.UI.updateRunLed(); assert.equal(led.dataset.state, 'ok', 'dead while started: still started');
  f.World.isDead = () => false; f.WalkBack.active = true; f.UI.updateRunLed(); assert.equal(led.dataset.state, 'busy');
  f.WalkBack.active = false; f.Hunt.stop(); f.UI.updateRunLed(); assert.equal(led.dataset.state, 'stop');
});
test('auto-start in the town of the saved services does the town services, then reverses to the hunting spot', () => {
  const f = townFixture(); autoStartFixture(f); f.Hunt.stop();
  f.Town.detect = () => ({ key: 'KT' }); f.Settings.profile.hunt.center = { regionId: 1, x: 1500, y: 0, z: 100 };
  f.World.gp.pose.x = 60; f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.ok(f.Town.trip, f.Town.message); assert.equal(f.Town.trip.revival, true, 'a revival-style trip: no return scroll in town');
  assert.equal(f.Town.trip.phase, 'walk-storage'); assert.equal(f.Hunt.running, true);
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false, 'no return scroll is used');
  assert.match(f.AutoStart.message, /in town\. Doing town services, then back to the hunting spot/);
});
test('auto-start away from the spot outside town walks back; dead it revives first; without a spot it says so', () => {
  let f = autoStartFixture(); f.World.gp.pose.x = 1800; f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.ok(f.WalkBack.active); assert.match(f.AutoStart.message, /walking to the hunting spot/);
  f = autoStartFixture(); f.World.isDead = () => true; f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.match(f.AutoStart.message, /On death is set to Stop/);
  f = autoStartFixture(); f.World.isDead = () => true; f.Hunt.cfg().onDeath = 'revive'; f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.match(f.AutoStart.message, /revives and returns first/);
  f = autoStartFixture(); f.Settings.profile.hunt.center = null; f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.ok(f.notices.some(n => /no hunting spot is saved/.test(n)));
  f = autoStartFixture(); f.World.gp.inventoryPending = true; f.Controller.tick(); f.advance(8000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.match(f.AutoStart.message, /waiting for the character to load/);
  f.World.gp.inventoryPending = false; f.Controller.tick(); assert.equal(f.Hunt.running, true);
  f = fixture(); f.storage.set('sroBotLean:v1:profile:Hero', JSON.stringify({ hunt: { autoStart: true, center: { regionId: 1, x: 100, y: 0, z: 100 } } }));
  f.World.charName = 'Hero'; f.Controller.tick(); f.advance(5000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'the default profile is not read as the character\'s choice');
  assert.match(f.AutoStart.message, /waiting for the character settings/);
  f.Settings.useCharacter('Hero'); f.Controller.tick(); assert.equal(f.Hunt.running, true, 'the character\'s own setting decides');
  f = fixture(); f.World.charName = 'Hero'; f.Controller.tick(); f.advance(121000); f.Controller.tick();
  assert.equal(f.AutoStart.entry, null, 'a profile that never loads still gives up');
  assert.match(f.AutoStart.message, /gave up/);
});
function retryFixture(on = true) {
  const f = fixture(); f.Settings.profile.hunt.retry = on; f.Hunt.start(); f.Controller.tick();
  const stop = reason => { f.Hunt.stop(reason); f.Controller.tick(); };
  return { f, stop };
}
test('the bot starts again 2 minutes after it stopped by itself, only when asked to', () => {
  let { f, stop } = retryFixture(false);
  assert.equal(f.DEFAULT_PROFILE.hunt.retry, false, 'off by default');
  stop('Town cycle stopped: Inventory transaction timed out.'); f.advance(130000); f.Controller.tick();
  assert.equal(f.Hunt.running, false);
  ({ f, stop } = retryFixture());
  stop('Town cycle stopped: Inventory transaction timed out.');
  assert.match(f.Diagnostics.main(), /stopped by itself \(Town cycle stopped: Inventory transaction timed out\.\); starting again in 120 s/);
  f.advance(119000); f.Controller.tick(); assert.equal(f.Hunt.running, false);
  f.advance(2000); f.Controller.tick(); assert.equal(f.Hunt.running, true, 'does what Return & hunt does');
  assert.match(f.Retry.message, /^Started again/);
});
test('a stop the player chose, or the player stopping the bot, is never undone by the retry', () => {
  for (const reason of ['out of HP potions', 'inventory full', 'character died', 'stuck: no progress after 3 recoveries', 'Town cycle stopped: Manual control interrupted the trip.',
    'Town cycle stopped: Character died during town service.', 'Town cycle stopped: No saved hunting point to return to; set the hunting area first.']) {
    const { f, stop } = retryFixture(); stop(reason); f.advance(130000); f.Controller.tick();
    assert.equal(f.Hunt.running, false, reason); assert.match(f.Retry.message, /final/, reason);
  }
  const { f } = retryFixture(); f.World.charName = 'Hero'; f.userStop(); f.Controller.tick(); f.advance(130000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'the player pressed Stop');
});
test('the retry waits for the player to stop moving, and gives up on the same reason twice or a fourth stop in an hour', () => {
  let { f, stop } = retryFixture();
  stop('Walk back stopped: no progress towards the hunting spot.');
  f.advance(100000); manualMove(f); f.advance(100000); f.Controller.tick(); assert.equal(f.Hunt.running, false, 'the player moved 100 s in');
  f.advance(21000); f.Controller.tick(); assert.equal(f.Hunt.running, true, '2 minutes after the last manual move');
  stop('Walk back stopped: no progress towards the hunting spot.'); f.advance(130000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'the same reason again within 30 minutes');
  assert.ok(f.notices.some(n => /stopped again for the same reason/.test(n)));
  ({ f, stop } = retryFixture());
  for (const n of [1, 2, 3]) { stop('Town cycle stopped: reason ' + 'ABC'[n - 1] + '.'); f.advance(121000); f.Controller.tick(); assert.equal(f.Hunt.running, true, 'try ' + n); }
  stop('Town cycle stopped: reason D.'); f.advance(130000); f.Controller.tick();
  assert.equal(f.Hunt.running, false); assert.match(f.Retry.message, /4 times in an hour/);
});
test('a pending retry is dropped by Stop all, a character change or leaving the world', () => {
  for (const how of ['stop', 'character', 'left']) {
    const { f, stop } = retryFixture(); stop('Town cycle stopped: Inventory transaction timed out.'); assert.ok(f.Retry.stop, how);
    if (how === 'stop') { f.World.charName = 'Hero'; f.userStop(); }
    if (how === 'character') f.bus.emit('character', 'Other');
    if (how === 'left') { f.bus.emit('phase', 'character', 'world', true); f.World.phase = 'world'; }
    f.Controller.tick(); f.advance(130000); f.Controller.tick();
    assert.equal(f.Hunt.running, false, how); assert.equal(f.Retry.stop, null, how);
  }
});
test('a stop on a world change is retried, unless the player had just acted in the game', () => {
  const change = f => { f.bus.emit('phase', 'entering-world', 'world', false); f.stopAll(); f.Controller.tick(); };
  let { f } = retryFixture(); change(f);
  assert.equal(f.Retry.stop.reason, 'world change'); f.advance(121000); f.Controller.tick(); assert.equal(f.Hunt.running, true);
  ({ f } = retryFixture()); f.advance(60000);
  f.Hook.observers.forEach(fn => fn({ kind: 'gameplay', command: { kind: 'item-use', slot: 13 } })); f.advance(5000); change(f);
  f.advance(130000); f.Controller.tick();
  assert.equal(f.Hunt.running, false, 'a scroll read by hand: the player moved on'); assert.match(f.Retry.message, /your own action/);
});
test('the retry also follows a walk back that failed after a town trip', () => {
  const f = fixture(); f.Settings.profile.hunt.retry = true; f.World.gp.pose.x = 1800;
  f.WalkBack.start(true); assert.ok(f.WalkBack.active); f.Controller.tick();
  f.WalkBack.cancel('Walk back stopped: path blocked or travel timed out.'); f.Controller.tick();
  assert.match(f.Retry.message, /path blocked or travel timed out\.\); starting again in/);
});
test('a walk that starts on a blocked tile or against a wall steps out to open ground first, never through the wall', () => {
  const wall = { x: 0, y: 0, z: 0, yaw: 0, mesh: { vertices: [200,0,0,200,0,1920], edges: [0,1,0,65535,3,0] } };
  let f = fixture(); f.Navigation.capture({ kind: 'gameplay', command: { kind: 'navigation', bundle: navProduct([wall]) } });
  const owner = {}, goal = { regionId: 1, x: 100, y: 0, z: 100 };
  f.World.gp.pose = { regionId: 1, x: 199, y: 0, z: 100 };
  assert.equal(f.Navigation.pointStatus(f.World.pose()), 'blocked', 'right against the wall');
  assert.equal(f.Navigation.plan(f.World.pose(), goal).length, 0, 'no route from there');
  let step = f.Navigation.next(owner, goal);
  assert.equal(step.stepOut, true); assert.ok(step.point.x < 200, 'steps away from the wall, not through it');
  assert.equal(f.Navigation.pointStatus(step.point), 'open');
  f.World.gp.pose = { ...step.point }; step = f.Navigation.next(owner, goal);
  assert.ok(step.point && !step.stepOut, 'from open ground the normal route takes over');
  f.World.gp.pose = { regionId: 1, x: 201, y: 0, z: 100 };
  assert.ok(f.Navigation.next({}, { ...goal, x: 400 }).point.x > 200, 'the other side steps out on its own side');
  const blocked = new Uint8Array(9216); blocked[5 * 96 + 5] = 1;
  f = fixture(); f.Navigation.install(navProduct([], blocked)); f.World.gp.pose = { regionId: 1, x: 110, y: 0, z: 110 };
  assert.equal(f.Navigation.pointStatus(f.World.pose()), 'blocked', 'standing on a blocked tile');
  step = f.Navigation.next({}, { regionId: 1, x: 500, y: 0, z: 110 });
  assert.equal(step.stepOut, true); assert.equal(f.Navigation.pointStatus(step.point), 'open');
  f.World.gp.pose = { regionId: 1, x: 300, y: 0, z: 300 }; assert.equal(f.Navigation.stepOut(f.World.pose()), null, 'open ground needs no step out');
});
test('auto-start in town on a blocked spot steps out, walks to the warehouse with real routing and opens it', () => {
  const f = townFixture(); autoStartFixture(f); f.Hunt.stop();
  const blocked = new Uint8Array(9216); blocked[5 * 96 + 1] = 1;
  f.Navigation.install(navProduct([], blocked));
  f.Town.detect = () => ({ key: 'KT' }); f.Settings.profile.hunt.center = { regionId: 1, x: 1500, y: 0, z: 100 };
  f.World.gp.pose = { regionId: 1, x: 30, y: 0, z: 110 };
  assert.equal(f.Navigation.pointStatus(f.World.pose()), 'blocked');
  const moves = [];
  for (let n = 0; n < 40 && f.Town.trip?.phase !== 'open-storage'; n++) {
    const sent = f.commands.length; f.advance(1000); f.Controller.tick();
    for (const c of f.commands.slice(sent)) if (c.kind === 'move') { moves.push({ ...c.destination }); f.World.gp.pose = { ...c.destination }; }
  }
  assert.equal(f.Town.trip?.phase, 'open-storage', f.Town.message);
  const steps = moves.filter(m => Math.hypot(m.x - 30, m.z - 110) > 1);
  assert.ok(steps.length >= 2); assert.equal(f.Navigation.pointStatus(steps[0]), 'open', 'the first step leaves the blocked tile');
  assert.ok(Math.hypot(steps[0].x - 30, steps[0].z - 110) <= 40, 'a short step out, not a long blind walk');
  assert.equal(f.commands.some(c => c.kind === 'item-use'), false);
});
test('a town walk that is stuck goes to the town start first, then on to the service, without looping', () => {
  const f = townFixture(); f.Town.begin(); f.Town.enter('walk-storage');
  let stuck = 1; f.Navigation.watch = () => (stuck-- > 0 ? 'giveup' : '');
  f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-arrival'); assert.match(f.Town.message, /no way to the warehouse from here; going to the town start first/);
  f.World.gp.pose.x = 100; f.Town.tick(); assert.equal(f.Town.trip.phase, 'walk-storage', 'at the town start it heads for the service again');
  f.World.gp.pose.x = 40; stuck = 1; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-storage', 'stuck again: another spot beside the merchant, no second detour');
  f.Town.trip.tried.storage.length = 7; delete f.Town.trip.stand.storage; stuck = 1; f.Town.tick();
  assert.equal(f.Town.trip.phase, 'walk-smith', 'every spot tried: the old fallback');
  const g = townFixture(); g.Town.begin(); g.Town.enter('walk-vendor');
  let plans = 0; g.Navigation.next = () => { plans++; return { error: 'No walkable route found.' }; };
  for (let i = 0; i < 6; i++) { g.advance(100); g.Town.tick(); }
  assert.equal(plans, 3, 'one try via the town start, then the usual timed retries');
  assert.equal(g.Town.trip.phase, 'walk-vendor'); assert.match(g.Town.message, /waiting; retrying collision route/);
  assert.equal(g.Log.lines.filter(l => /going to the town start first/.test(l.text)).length, 1);
});
test('a town NPC that shows up late is waited for: the trip retries instead of stopping the bot', () => {
  const f = townFixture(), gp = f.World.gp, npc = f.World.ents.get(60);
  f.Town.begin(); f.Town.enter('open-storage'); gp.pose = { regionId: 1, x: 130, y: 0, z: 100 };
  gp.targetCapabilities = 4;
  f.World.ents.delete(60);
  f.advance(16000); f.Town.tick();
  assert.equal(f.Town.trip?.phase, 'service-wait', f.Town.message); assert.equal(f.Hunt.running, true, 'the bot keeps running');
  assert.match(f.Town.message, /warehouse/); assert.match(f.Town.message, /try 2 of 3/);
  f.advance(30000); f.Town.tick(); assert.equal(f.Town.trip.phase, 'service-wait', 'waits the whole minute');
  f.World.ents.set(60, npc);
  f.advance(31000); f.Town.tick(); assert.equal(f.Town.trip.phase, 'walk-storage', 'walks back to the service first');
  for (let n = 0; n < 10 && f.Town.trip?.phase !== 'store'; n++) {
    const sent = f.commands.length; f.advance(1000); f.Town.tick();
    if (f.Town.trip.phase === 'open-storage') gp.target = 60;
    if (f.commands.slice(sent).some(c => c.kind === 'storage-open')) gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] };
  }
  assert.equal(f.Town.trip?.phase, 'store', f.Town.message);
});
test('a town NPC that never opens stops the trip after three tries, and each service counts its own', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.begin(); f.Town.enter('open-storage'); gp.pose = { regionId: 1, x: 130, y: 0, z: 100 };
  f.World.ents.delete(60);
  for (let n = 0; n < 150; n++) { f.advance(1000); f.Town.tick(); }
  assert.ok(f.Town.trip, 'still trying after two and a half minutes'); assert.equal(f.Hunt.running, true);
  for (let n = 0; n < 30 && f.Town.trip; n++) { f.advance(1000); f.Town.tick(); }
  assert.equal(f.Town.trip, null); assert.equal(f.Hunt.running, false); assert.match(f.Town.message, /Could not open storage/);
  const g = townFixture(), trips = g.Town;
  trips.begin(); trips.enter('open-storage'); trips.openFailed('storage', 'x'); trips.enter('open-storage'); trips.openFailed('storage', 'x');
  trips.enter('open-vendor'); trips.openFailed('vendor', 'x');
  assert.equal(trips.trip?.phase, 'service-wait', 'a failed warehouse does not use up the merchant tries');
});
test('a town open that got no answer closes the window, sends nothing else, and survives a changed selection', () => {
  const f = townFixture(), gp = f.World.gp, count = kind => f.commands.filter(c => c.kind === kind).length;
  f.Town.begin(); f.Town.enter('open-storage'); gp.pose = { regionId: 1, x: 130, y: 0, z: 100 }; gp.target = 60; gp.targetCapabilities = 4;
  f.advance(1000); f.Town.tick(); assert.equal(count('storage-open'), 1);
  f.advance(16000); f.Town.tick(); assert.equal(f.Town.trip.phase, 'service-wait');
  f.advance(1000); f.Town.tick(); assert.equal(count('npc-close'), 1);
  f.advance(1000); f.Town.tick(); assert.equal(count('npc-close'), 1, 'closes are spaced out');
  gp.target = 0; f.advance(5000); f.Town.tick(); assert.equal(count('npc-close'), 1, 'nothing left to close');
  gp.storage = { npc: 60, phase: 'open', capacity: 30, items: [] }; f.advance(1000); f.Town.tick();
  assert.equal(count('npc-close'), 2, 'an answer that arrives late is closed too'); assert.equal(count('storage-open'), 1);
  const g = townFixture(), gg = g.World.gp;
  g.Town.begin(); g.Town.enter('open-storage'); gg.pose = { regionId: 1, x: 130, y: 0, z: 100 }; gg.target = 60; gg.targetCapabilities = 4;
  g.advance(1000); g.Town.tick(); gg.target = 61; g.advance(1000); g.Town.tick();
  assert.equal(g.Town.trip?.phase, 'service-wait', g.Town.message); assert.equal(g.Hunt.running, true);
});


function buffGearFixture() {
  const f = fixture(), gp = f.World.gp;
  const weapon = (slot, ref, sub = 1) => ({slot, refObjId:ref, typeFlags:(sub<<11)|(6<<7)|44, plus:0, variance:'1', durability:100});
  const shield = (slot, ref) => ({slot,refObjId:ref,typeFlags:(1<<11)|(4<<7)|44,plus:0});
  gp.inventory = [weapon(6,100,8),shield(7,101),weapon(13,200,15),shield(14,201),weapon(15,300,14)];
  gp.skills=[20,30];
  f.World.catalog.set(20,{id:20,group:20,name:'Cleric buff',targetRequired:false,actionMs:1000,durationMs:60000});
  f.World.catalog.set(30,{id:30,group:30,name:'Bard buff',targetRequired:false,actionMs:1000,durationMs:60000});
  const key = slot => f.BuffGear.key(gp.inventory.find(i=>i.slot===slot));
  f.Settings.profile.macro.buffSets=[{id:1,name:'Cleric',weapon:key(13),shield:key(14)},{id:2,name:'Bard',weapon:key(15),shield:null}];
  f.Settings.profile.macro.buffSwap=true;
  f.Settings.profile.macro.buffs=[{id:20,group:20,gearSet:1,enabled:true,mode:'hunt'},{id:30,group:30,gearSet:2,enabled:true,mode:'hunt'}];
  f.Hunt.running=true; f.Settings.profile.hunt.pickup.enabled=false;
  f.BuffGear.init();
  f.confirmMove=()=>{
    const p=f.BuffGear.run.pending, from=gp.inventory.find(i=>i.slot===p.source), to=gp.inventory.find(i=>i.slot===p.destination);
    from.slot=p.destination; if(to)to.slot=p.source;
    gp.inventoryPending=false; f.advance(300);
  };
  f.confirmBuff=id=>{
    gp.buffSlots ||= []; gp.buffSlots.push({state:'active',effect:{gid:1,skill:id,remainingMs:60000,receivedAtMs:f.World.simNow()}});
  };
  f.drive=(max=100)=>{
    for(let n=0;n<max;n++){
      f.BuffGear.tick();
      if(f.BuffGear.run?.pending)f.confirmMove();
      if(f.BuffGear.run?.cast){ f.confirmBuff(f.BuffGear.run.cast.id); f.advance(2000); }
      f.advance(300);
      if(!f.BuffGear.run)return;
    }
    throw Error('Buff gear did not finish');
  };
  return f;
}

test('buff gear runs cleric and bard sets and restores arbitrary combat weapon and shield',()=>{
  const f=buffGearFixture(), home=JSON.stringify(f.BuffGear.setup());
  assert.equal(f.BuffGear.tick(),true); f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);
  assert.deepEqual(f.commands.filter(c=>c.kind==='skill').map(c=>c.skillId),[20,30]);
  assert.ok(f.commands.some(c=>c.kind==='inventory-move'&&c.source===7));
  assert.equal(f.BuffGear.recovery,null); assert.equal(f.Hunt.running,true);
  const count=f.commands.length; f.BuffGear.tick(); assert.equal(f.commands.length,count);
});

test('dying with a buff weapon on puts the combat weapon back after revival and keeps hunting', () => {
  const f = buffGearFixture(), home = JSON.stringify(f.BuffGear.setup());
  assert.equal(f.BuffGear.tick(), true);
  for (let n = 0; n < 20 && JSON.stringify(f.BuffGear.setup()) === home; n++) { f.BuffGear.tick(); if (f.BuffGear.run?.pending) f.confirmMove(); f.advance(300); }
  assert.notEqual(JSON.stringify(f.BuffGear.setup()), home, 'a buff weapon is on');
  f.World.isDead = () => true; f.BuffGear.tick();
  assert.equal(f.BuffGear.run, null); assert.ok(f.BuffGear.recovery); assert.equal(f.Hunt.running, true, 'dying does not stop hunting');
  f.World.isDead = () => false; f.BuffGear.resume();
  assert.ok(f.BuffGear.run?.restoring, 'restoring starts on its own');
  f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()), home); assert.equal(f.BuffGear.recovery, null);
});
test('the automatic gear restore waits out travel without repeating its warning', () => {
  const f = buffGearFixture();
  f.BuffGear.recovery = f.BuffGear.setup(); f.BuffGear.autoRestore = true;
  f.Town.trip = { phase: 'sell' };
  f.BuffGear.resume(); f.BuffGear.resume(); f.BuffGear.resume();
  assert.equal(f.notices.length, 0, 'the automatic restore stays silent while a town trip runs');
  assert.equal(f.BuffGear.run, null, 'and it does not start the restore either');
  f.BuffGear.restore();
  assert.ok(f.notices.some(n => /Stop hunting and travel/.test(n)), 'a manual restore during the trip still explains itself');
  f.Town.trip = null; f.BuffGear.resume();
  assert.ok(f.BuffGear.run?.restoring, 'the automatic restore starts once travel is over');
});
test('hunting restarts at the walk-back end even while combat gear waits to restore itself', () => {
  const f = buffGearFixture();
  f.Hunt.running = false;
  f.BuffGear.recovery = f.BuffGear.setup(); f.BuffGear.autoRestore = true;
  f.Hunt.start();
  assert.equal(f.Hunt.running, true, 'a pending automatic restore does not block the start');
  f.BuffGear.resume();
  assert.ok(f.BuffGear.run?.restoring, 'the restore runs alongside hunting');
  f.drive();
  assert.equal(f.BuffGear.recovery, null, 'the combat gear is back');
  f.Hunt.running = false; f.BuffGear.run = null; f.BuffGear.recovery = f.BuffGear.setup(); f.BuffGear.autoRestore = false;
  f.Hunt.start();
  assert.equal(f.Hunt.running, false, 'a gear review the player must do still blocks hunting');
  assert.ok(f.notices.some(n => /Restore or review combat gear/.test(n)));
});
test('the pet status notes have a fixed height and are never hidden, so the panel below does not shift', () => {
  const fs = require('fs'), css = fs.readFileSync(__dirname + '/lean-skin.css', 'utf8'), ui = fs.readFileSync(__dirname + '/lean-ui.js', 'utf8');
  assert.match(css, /\.pet-note\{height:[\d.]+em;[^}]*overflow-y:auto/);
  assert.match(ui, /petNote = el\('p', '', 'muted pet-note'\)/); assert.match(ui, /petPotionNote = el\('p', PetPotion\.message, 'muted pet-note'\)/);
  assert.doesNotMatch(ui, /petNote\.hidden/);
});
test('the wait status box keeps one height for short and long text, so the panel below does not shift', () => {
  const fs = require('fs'), css = fs.readFileSync(__dirname + '/lean-skin.css', 'utf8'), ui = fs.readFileSync(__dirname + '/lean-ui.js', 'utf8');
  assert.match(css, /(^|\n)\.waiting\{[^}]*height:\d+lh;[^}]*overflow-y:auto/);
  assert.doesNotMatch(css, /\.waiting\{[^}]*min-height/, 'a minimum height still lets long text grow the box');
  assert.match(ui, /waitNote\.title = /, 'the full text stays readable in the tooltip');
});
test('the window fits the screen: the pane gives way instead of a guessed max-height cutting the bottom off', () => {
  const fs = require('fs'), css = fs.readFileSync(__dirname + '/lean-skin.css', 'utf8'), ui = fs.readFileSync(__dirname + '/lean-ui.js', 'utf8');
  assert.match(css, /:host\{[^}]*max-height:calc\(100vh - \d+px\)/, 'the host itself never grows past the viewport');
  assert.doesNotMatch(css, /clamp\(2\d\dpx,calc\(100vh/, 'no viewport-derived guess for the pane height anywhere');
  assert.match(css, /(^|\n)\.pane\{[^}]*flex:1 1 auto;[^}]*min-height:\d+px/, 'the scrolling pane is the part that shrinks');
  assert.match(css, /\.panel:not\(\.dialog\)\{[^}]*flex-direction:column/, 'the panel lays out as one column that can be capped');
  assert.match(css, /\.panel:not\(\.dialog\)>\.body\{[^}]*flex-direction:column/, 'the main body is the flexible column; dialog bodies are not');
  assert.match(ui, /fitPanel\(\)\s*\{/, 'the cap is computed from the real window position');
  assert.match(ui, /restorePanel\(\)[\s\S]{0,600}fitPanel/, 'and recomputed when the window is restored or moved');
});
test('buff gear says why a due buff is not being swapped in, instead of staying silent', () => {
  const f = buffGearFixture(), gp = f.World.gp;
  gp.inventory = gp.inventory.filter(i => i.slot !== 15);
  assert.equal(f.BuffGear.tick(), false); assert.match(f.BuffGear.status(), /Cannot find the saved set "Bard"/);
  gp.inventory.push({ slot: 15, refObjId: 300, typeFlags: (14 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 }, { slot: 16, refObjId: 300, typeFlags: (14 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 });
  f.BuffGear.tick(); assert.match(f.BuffGear.status(), /Cannot find the saved set "Bard".*identical/s, 'two identical copies cannot be told apart');
  gp.inventory = gp.inventory.filter(i => i.slot !== 16); f.BuffGear.tick(); assert.equal(f.BuffGear.waiting, '', 'the reason clears once it can start'); f.BuffGear.run = null;
  f.Settings.profile.macro.buffSets = [];
  assert.match(f.BuffGear.status(), /no buff set is saved yet/);
  const g = buffGearFixture(); g.Settings.profile.macro.buffs.forEach(b => b.gearSet = 0);
  assert.match(g.BuffGear.status(), /no buff skill is assigned/);
});
test('buff gear status lists each assigned buff, and a cast that was only unconfirmed is tried again', () => {
  const f = buffGearFixture(); f.confirmBuff(20);
  assert.match(f.BuffGear.status(), /Cleric buff: active, \d+ s left/); assert.match(f.BuffGear.status(), /Bard buff: due now/);
  const group = f.Settings.profile.macro.buffs[1].group;
  f.BuffGear.skipped.set(group, { signature: f.BuffGear.signature(), until: f.World.simNow() + 120000, why: 'the cast was not confirmed, trying again in two minutes' });
  assert.match(f.BuffGear.status(), /Bard buff: skipped because the cast was not confirmed/);
  assert.equal(f.BuffGear.due(f.Settings.profile.macro.buffs[1]), 0);
  f.BuffGear.skipped.set(group, { signature: f.BuffGear.signature(), until: 0, why: 'x' });
  assert.ok(f.BuffGear.due(f.Settings.profile.macro.buffs[1]) > 0, 'the skip has expired'); assert.equal(f.BuffGear.skipped.has(group), false);
});
// Skill-driven swapping: the game's own weaponKinds say which weapon a buff needs; no saved set is involved.
function autoGearFixture(){
  const f=buffGearFixture(), gp=f.World.gp;
  f.World.catalog.set(20,{...f.World.catalog.get(20),admit:{weaponKinds:[15,255]}});
  f.World.catalog.set(30,{...f.World.catalog.get(30),admit:{weaponKinds:[14,255]}});
  f.Settings.profile.macro.buffSets=[]; f.Settings.profile.macro.buffAuto=true;
  f.Settings.profile.macro.buffs=[{id:20,group:20,gearSet:0,enabled:true,mode:'hunt'},{id:30,group:30,gearSet:0,enabled:true,mode:'hunt'}];
  return f;
}
test('buff gear wears the weapon each buff needs and restores the combat weapon and shield',()=>{
  const f=autoGearFixture(), gp=f.World.gp, home=JSON.stringify(f.BuffGear.setup());
  assert.equal(f.BuffGear.owns(f.Settings.profile.macro.buffs[0]),true);
  assert.equal(f.BuffGear.tick(),true);
  const casts=[]; const cast=f.Combat.cast.bind(f.Combat); f.Combat.cast=(id,...a)=>{casts.push([id,gp.inventory.find(i=>i.slot===6).refObjId,gp.inventory.find(i=>i.slot===7)?.refObjId]);return cast(id,...a);};
  f.drive();
  assert.deepEqual(casts.map(c=>c[0]),[20,30]);
  assert.deepEqual(casts[0].slice(1),[200,101],'one-handed staff keeps the shield on');
  assert.deepEqual(casts[1].slice(1),[300,undefined],'the harp is worn without the shield');
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);
  assert.equal(f.BuffGear.recovery,null);
});
test('buff gear wears a bag shield (and a one-handed weapon) for a shield buff, then restores the two-handed weapon',()=>{
  const f=autoGearFixture(), gp=f.World.gp, home=JSON.stringify({}) ;
  gp.inventory=gp.inventory.filter(i=>i.slot!==7&&i.slot!==15);
  f.World.catalog.set(20,{...f.World.catalog.get(20),admit:{weaponKinds:[255],reqi:[{shield:true}]}});
  f.Settings.profile.macro.buffs=[f.Settings.profile.macro.buffs[0]];
  const before=JSON.stringify(f.BuffGear.setup());
  assert.equal(f.BuffGear.owns(f.Settings.profile.macro.buffs[0]),true);
  assert.equal(f.BuffGear.tick(),true);
  const casts=[]; const cast=f.Combat.cast.bind(f.Combat); f.Combat.cast=(id,...a)=>{casts.push([id,gp.inventory.find(i=>i.slot===6).refObjId,gp.inventory.find(i=>i.slot===7)?.refObjId]);return cast(id,...a);};
  f.drive();
  assert.deepEqual(casts.map(c=>c[0]),[20]);
  assert.deepEqual(casts[0].slice(1),[200,201]);
  assert.equal(JSON.stringify(f.BuffGear.setup()),before);
});
test('buff gear leaves buffs the worn weapon already satisfies to the normal buff loop',()=>{
  const f=autoGearFixture(), gp=f.World.gp;
  gp.inventory.find(i=>i.slot===6).typeFlags=(15<<11)|(6<<7)|44;
  assert.equal(f.BuffGear.owns(f.Settings.profile.macro.buffs[0]),false);
  assert.equal(f.BuffGear.owns(f.Settings.profile.macro.buffs[1]),true);
  f.Settings.profile.macro.buffAuto=false; assert.equal(f.BuffGear.owns(f.Settings.profile.macro.buffs[1]),false);
});
test('buff gear says when no bag weapon fits a buff and sends nothing',()=>{
  const f=autoGearFixture(), gp=f.World.gp;
  gp.inventory=gp.inventory.filter(i=>i.slot!==15);
  f.Settings.profile.macro.buffs=[f.Settings.profile.macro.buffs[1]];
  const count=f.commands.length;
  assert.equal(f.BuffGear.tick(),false); assert.equal(f.commands.length,count);
  assert.match(f.BuffGear.waiting,/needs a harp, and none you can use is in your bag/);
  assert.match(f.BuffGear.status(),/needs a harp/);
});
test('buff gear takes any copy of identical weapons and skips ones above the character level or broken',()=>{
  const f=autoGearFixture(), gp=f.World.gp;
  gp.inventory.push({...gp.inventory.find(i=>i.slot===15),slot:16});
  f.Settings.profile.macro.buffs=[f.Settings.profile.macro.buffs[1]];
  assert.equal(f.BuffGear.tick(),true,'identical copies do not block the swap');
  f.BuffGear.run=null;
  gp.inventory.find(i=>i.slot===15).durability=0;
  assert.equal(f.BuffGear.pick([14]).slot,16,'a broken weapon is not picked');
  gp.progression={level:10}; for(const i of gp.inventory.filter(i=>i.slot>=13))i.tooltip={fields:{reqLevelType1:1,requiredLevel:50}};
  assert.equal(f.BuffGear.pick([14]),null,'a weapon the character cannot wield is not picked');
});
test('buff gear never picks a weapon the game refused to equip again',()=>{
  const f=autoGearFixture(), gp=f.World.gp;
  f.Settings.profile.macro.buffs=[f.Settings.profile.macro.buffs[0]];
  f.BuffGear.tick(); f.BuffGear.tick();
  assert.ok(f.BuffGear.run.pending,'the move is sent and waits for confirmation');
  for(let n=0;n<60;n++){f.advance(300);f.BuffGear.tick();}
  assert.equal(f.BuffGear.run,null); assert.equal(f.Hunt.running,true);
  assert.ok(f.BuffGear.bad.size===1);
  assert.equal(f.BuffGear.pick([15]),null);
});
test('buff gear carries on when the game refuses a picked weapon, and restores gear',()=>{
  const f=autoGearFixture(), gp=f.World.gp, home=JSON.stringify(f.BuffGear.setup());
  f.Settings.profile.macro.buffs=[f.Settings.profile.macro.buffs[0]];
  f.BuffGear.tick(); f.BuffGear.tick();
  assert.ok(f.BuffGear.run.pending);
  for(let n=0;n<40&&!f.BuffGear.bad.size;n++){f.advance(300);f.BuffGear.tick();}
  assert.equal(f.BuffGear.run?.pending??null,null,'a refused move is dropped without waiting fifteen seconds');
  assert.equal(f.BuffGear.recovery,null); assert.equal(f.Hunt.running,true,'hunting is not stopped');
  assert.equal(f.BuffGear.bad.size,1);
  for(let n=0;n<10&&f.BuffGear.run;n++){f.BuffGear.tick();f.advance(1200);}
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);
  assert.match(f.BuffGear.message,/would not equip/);
});
test('the primary weapon is the combat gear: worn while hunting, with the shield when it is one-handed', () => {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s)?.refObjId;
  const key = s => f.BuffGear.key(gp.inventory.find(i => i.slot === s));
  f.Settings.profile.macro.buffs = [];
  assert.equal(f.BuffGear.tick(), false, 'without a primary weapon what is worn stays');
  f.ItemRules.setGear('primaryWeapon', key(13)); f.ItemRules.setGear('shield', key(14));
  assert.equal(f.BuffGear.tick(), true, 'something else is worn'); f.drive();
  assert.deepEqual([at(6), at(7)], [200, 201], 'the one-handed primary with the chosen shield');
  assert.equal(f.Hunt.running, true);
  let n = f.commands.length; f.BuffGear.tick(); assert.equal(f.commands.length, n, 'nothing more to wear');
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 300)));
  assert.equal(f.BuffGear.tick(), true); f.drive();
  assert.deepEqual([at(6), at(7)], [300, undefined], 'a two-handed primary goes on without the shield');
  f.Settings.profile.macro.buffSwap = false; f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 100)));
  assert.equal(f.BuffGear.tick(), true, 'also with buff swapping off'); f.drive();
  assert.equal(at(6), 100);
  f.Hunt.running = false; f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 300)));
  n = f.commands.length; assert.equal(f.BuffGear.tick(), false, 'only while hunting'); assert.equal(f.commands.length, n);
});
test('a primary weapon the game refuses is left alone without stopping hunting', () => {
  const f = buffGearFixture(), gp = f.World.gp;
  f.Settings.profile.macro.buffs = []; gp.inventory = gp.inventory.filter(i => i.slot !== 7);
  const harp = f.BuffGear.key(gp.inventory.find(i => i.slot === 15));
  f.ItemRules.setGear('primaryWeapon', harp);
  f.BuffGear.tick(); f.BuffGear.tick();
  assert.equal(f.BuffGear.run.pending.source, 15, 'the primary is sent to the weapon slot');
  for (let n = 0; n < 60 && f.BuffGear.run; n++) { f.advance(300); f.BuffGear.tick(); }
  assert.equal(f.BuffGear.run, null); assert.equal(f.Hunt.running, true, 'hunting goes on');
  assert.match(f.BuffGear.message, /would not equip .*until you pick it again/);
  assert.equal(f.BuffGear.bad.has(harp), true); assert.equal(f.BuffGear.combat(), null, 'what is worn is the combat gear again');
  const n = f.commands.length; f.advance(1000); f.BuffGear.tick(); assert.equal(f.commands.length, n, 'no retry');
});
test('a bow or crossbow primary wears its own arrows or bolts from the bag, never the other kind', () => {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s)?.refObjId;
  const ammo = (slot, ref, kind, quantity) => ({ slot, refObjId: ref, typeFlags: 108 | (4 << 7) | (kind << 11), quantity });
  f.Settings.profile.macro.buffs = [];
  gp.inventory = gp.inventory.filter(i => ![7, 14, 15].includes(i.slot));
  gp.inventory.push({ slot: 14, refObjId: 400, typeFlags: (12 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 },
    ammo(15, 62, 1, 900), ammo(16, 10376, 2, 40), ammo(17, 10377, 2, 700));
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 400)));
  assert.equal(f.BuffGear.tick(), true); f.drive();
  assert.deepEqual([at(6), at(7)], [400, 10377], 'the crossbow with the biggest bolt stack, not the arrows');
  gp.inventory = gp.inventory.filter(i => i.slot !== 7); f.BuffGear.tick(); f.drive();
  assert.equal(at(7), 10376, 'used up: the next bolts go on');
  gp.inventory = gp.inventory.filter(i => i.slot !== 7); const n = f.commands.length;
  assert.equal(f.BuffGear.tick(), false, 'no bolts left: the crossbow stays as it is'); assert.equal(f.commands.length, n);
  gp.inventory.push({ slot: 18, refObjId: 401, typeFlags: (6 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 }, ammo(7, 10376, 2, 30));
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 401)));
  f.BuffGear.tick(); f.drive();
  assert.deepEqual([at(6), at(7)], [401, 62], 'a bow takes the arrows, and the worn bolts go to the bag');
  assert.ok(gp.inventory.some(i => i.refObjId === 10376 && i.slot >= 13));
});
test('a buff on the secondary cleric rod puts the crossbow and its bolts back after', () => {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s)?.refObjId;
  gp.inventory = gp.inventory.filter(i => ![6, 7, 14, 15].includes(i.slot));
  gp.inventory.push({ slot: 6, refObjId: 400, typeFlags: (12 << 11) | (6 << 7) | 44, plus: 0, variance: '1', durability: 100 },
    { slot: 7, refObjId: 10376, typeFlags: 108 | (4 << 7) | (2 << 11), quantity: 500 });
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.slot === 6)));
  f.ItemRules.setGear('secondaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.slot === 13)));
  f.Settings.profile.macro.buffs = [{ id: 20, group: 20, gearSet: 'secondary', enabled: true, mode: 'hunt' }];
  const casts = [], cast = f.Combat.cast.bind(f.Combat);
  f.Combat.cast = (id, ...a) => { casts.push([id, at(6), at(7)]); return cast(id, ...a); };
  assert.equal(f.BuffGear.tick(), true); f.drive();
  assert.deepEqual(casts, [[20, 200, undefined]], 'the rod is worn without the bolts');
  assert.deepEqual([at(6), at(7)], [400, 10376], 'then the crossbow and its bolts');
});
test('a chosen shield the game refuses is skipped and the shield worn before goes back on', () => {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s)?.refObjId;
  const key = s => f.BuffGear.key(gp.inventory.find(i => i.slot === s)), refusedShield = key(14);
  f.Settings.profile.macro.buffs = [];
  f.ItemRules.setGear('primaryWeapon', key(13)); f.ItemRules.setGear('shield', refusedShield);
  f.BuffGear.tick();
  for (let n = 0; n < 60 && f.BuffGear.run; n++) {
    f.BuffGear.tick();
    const p = f.BuffGear.run?.pending;
    if (p && !(p.destination === 7 && p.from === refusedShield)) f.confirmMove(); else f.advance(300);
  }
  assert.equal(f.BuffGear.run, null); assert.equal(f.Hunt.running, true, 'hunting goes on');
  assert.deepEqual([at(6), at(7)], [200, 101], 'the primary with the shield worn before, not an empty off-hand');
  assert.equal(f.BuffGear.bad.has(refusedShield), true); assert.match(f.BuffGear.message, /would not equip/);
  const n = f.commands.length; f.advance(1000); f.BuffGear.tick(); assert.equal(f.commands.length, n, 'settled: nothing more to wear');
});
test('a buff assigned to the secondary weapon or the shield wears it, then the primary comes back', () => {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s)?.refObjId;
  const key = s => f.BuffGear.key(gp.inventory.find(i => i.slot === s));
  f.ItemRules.setGear('primaryWeapon', key(13)); f.ItemRules.setGear('secondaryWeapon', key(15)); f.ItemRules.setGear('shield', key(14));
  f.Settings.profile.macro.buffs = [{ id: 30, group: 30, gearSet: 'secondary', enabled: true, mode: 'hunt' }];
  const casts = [], cast = f.Combat.cast.bind(f.Combat);
  f.Combat.cast = (id, ...a) => { casts.push([id, at(6), at(7)]); return cast(id, ...a); };
  assert.equal(f.BuffGear.tick(), true); f.drive();
  assert.deepEqual(casts, [[30, 300, undefined]], 'cast with the secondary harp');
  assert.deepEqual([at(6), at(7)], [200, 201], 'then the primary staff and the shield, not what was worn before');
  assert.match(f.BuffGear.status(), /Bard buff: active/);
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 300)));
  f.ItemRules.setGear('secondaryWeapon', f.BuffGear.key(gp.inventory.find(i => i.refObjId === 200)));
  f.drive();
  assert.deepEqual([at(6), at(7)], [300, undefined]);
  f.Settings.profile.macro.buffs = [{ id: 20, group: 20, gearSet: 'shield', enabled: true, mode: 'hunt' }]; casts.length = 0;
  assert.equal(f.BuffGear.tick(), true); f.drive();
  assert.deepEqual(casts, [[20, 200, 201]], 'the shield goes on with the one-handed secondary');
  assert.deepEqual([at(6), at(7)], [300, undefined], 'and comes off with the two-handed primary');
  f.ItemRules.setGear('shield', null); f.Settings.profile.macro.buffs[0].gearSet = 'shield'; f.Combat.buffCastAt.clear(); gp.buffSlots = [];
  assert.equal(f.BuffGear.tick(), false); assert.match(f.BuffGear.waiting, /Choose a shield under Combat/);
});
test('automatic buff swaps try the secondary weapon, then the primary, then the highest plus', () => {
  const f = autoGearFixture(), gp = f.World.gp;
  const harp = gp.inventory.find(i => i.slot === 15), better = { ...harp, slot: 16, plus: 5 }, other = { ...harp, slot: 17, plus: 3 };
  gp.inventory.push(better, other);
  assert.equal(f.BuffGear.pick([14]).slot, 16, 'the highest plus without a choice');
  f.ItemRules.setGear('primaryWeapon', f.BuffGear.key(other)); assert.equal(f.BuffGear.pick([14]).slot, 17, 'the primary');
  f.ItemRules.setGear('secondaryWeapon', f.BuffGear.key(harp)); assert.equal(f.BuffGear.pick([14]).slot, 15, 'the secondary first');
});
// The game's own equip rules (server equipment_pair.go, itemmove.go): a two-handed weapon (daggers too) sends the shield
// to the bag and a shield sends a two-handed weapon there, a worn item taken off goes to the first free bag slot, and
// while a skill cast runs no weapon or shield goes on. Daggers worn, a cleric rod and a shield in the bag.
function thiefFixture() {
  const f = buffGearFixture(), gp = f.World.gp, at = s => gp.inventory.find(i => i.slot === s);
  const item = (slot, ref, sub, family = 6) => ({ slot, refObjId: ref, typeFlags: (sub << 11) | (family << 7) | 44, plus: 0, variance: '1', durability: 100 });
  gp.inventory = [item(6, 130, 13), item(13, 200, 15), item(14, 201, 1, 4)];
  const key = ref => f.BuffGear.key(gp.inventory.find(i => i.refObjId === ref));
  f.World.charName = 'Thief';
  f.Settings.profile.macro.buffSets = [{ id: 1, name: 'Cleric', weapon: key(200), shield: key(201) }];
  f.Settings.profile.macro.buffs = [{ id: 20, group: 20, gearSet: 1, enabled: true, mode: 'hunt' }];
  const twoHanded = i => !!i && (i.typeFlags >>> 7 & 15) === 6 && ![2, 3, 7, 10, 15].includes(i.typeFlags >>> 11 & 31);
  const free = () => { for (let n = 13; n < 30; n++) if (!at(n)) return n; return -1; };
  f.locked = false; f.answered = 0;
  f.server = () => { // answer every move sent since the last call
    const moves = f.commands.filter(c => c.kind === 'inventory-move');
    for (; f.answered < moves.length; f.answered++) {
      let { source, destination } = moves[f.answered];
      const from = at(source), shield = from && (from.typeFlags >>> 7 & 15) === 4;
      if (!from || f.locked && (destination === 6 || destination === 7 && shield)) continue;
      if (source < 13 && destination >= 13) destination = free();
      const to = at(destination);
      from.slot = destination; if (to) to.slot = source;
      if (destination === 7 && twoHanded(at(6))) at(6).slot = free();
      else if (destination === 6 && at(7) && twoHanded(at(6))) at(7).slot = free();
    }
  };
  f.go = (max, until) => {
    for (let n = 0; n < max; n++) {
      f.BuffGear.resume(); f.BuffGear.tick(); f.server();
      if (f.BuffGear.run?.cast) f.confirmBuff(f.BuffGear.run.cast.id);
      f.advance(300);
      if (until()) return true;
    }
    return false;
  };
  f.ref = s => at(s)?.refObjId; f.key = key;
  f.rodOn = () => assert.ok(f.go(40, () => f.ref(6) === 200 && f.ref(7) === 201), 'the rod and shield go on for the buff');
  f.daggersBack = (max, why) => { f.go(max, () => f.ref(6) === 130 && !f.BuffGear.run); assert.deepEqual([f.ref(6), f.ref(7)], [130, undefined], why); };
  return f;
}
test('daggers come back after a rod and shield buff, with and without a primary weapon and a chosen shield', () => {
  for (const chosen of [false, true]) {
    const f = thiefFixture();
    if (chosen) { f.ItemRules.setGear('primaryWeapon', f.key(130)); f.ItemRules.setGear('secondaryWeapon', f.key(200)); f.ItemRules.setGear('shield', f.key(201)); f.Settings.profile.macro.buffs[0].gearSet = 'secondary'; }
    f.rodOn(); f.daggersBack(60, 'chosen: ' + chosen);
    assert.equal(f.Hunt.running, true); assert.equal(f.BuffGear.recovery, null);
    const n = f.commands.length; f.go(20, () => false); assert.equal(f.commands.length, n, 'settled: the shield is not put on with the daggers');
  }
});
test('a swap back refused while the last cast still runs is tried again and never bans the daggers', () => {
  for (const primary of [false, true]) {
    const f = thiefFixture();
    if (primary) f.ItemRules.setGear('primaryWeapon', f.key(130));
    f.rodOn(); f.go(10, () => f.BuffGear.run?.cast); f.locked = true;
    f.go(20, () => false); f.locked = false;
    f.daggersBack(40, 'back once the cast is over');
    assert.equal(f.BuffGear.bad.size, 0); assert.equal(f.Hunt.running, true);
  }
});
test('gear restored after a death in a swap survives a refusal instead of keeping the rod for good', () => {
  const f = thiefFixture();
  f.ItemRules.setGear('primaryWeapon', f.key(130)); f.rodOn();
  f.World.isDead = () => true; f.BuffGear.tick(); f.World.isDead = () => false;
  assert.ok(f.BuffGear.recovery); f.locked = true;
  f.go(60, () => false); // the game takes no weapon for a long while
  assert.equal(f.Hunt.running, true, 'hunting goes on'); assert.equal(f.BuffGear.bad.size, 0, 'the primary is not given up');
  f.locked = false; f.daggersBack(200, 'the daggers are back');
});
test('combat gear refused for a moment is tried again within half a minute when it was worn before', () => {
  const f = thiefFixture();
  f.Settings.profile.macro.buffs = []; f.ItemRules.setGear('primaryWeapon', f.key(130));
  f.BuffGear.fits.add(f.key(130));
  f.World.gp.inventory.find(i => i.refObjId === 130).slot = 20; f.World.gp.inventory.find(i => i.refObjId === 200).slot = 6; f.World.gp.inventory.find(i => i.refObjId === 201).slot = 7;
  f.locked = true; f.go(40, () => false); assert.equal(f.BuffGear.bad.size, 0); assert.equal(f.Hunt.running, true);
  f.locked = false; f.daggersBack(150, 'daggers, and the worn shield is not kept with them');
});
test('a reload, or a profile reset, in the middle of a swap does not make the rod the combat weapon', () => {
  for (const mode of ['reload', 'reset']) {
    const f = thiefFixture(); f.rodOn();
    let g = f;
    if (mode === 'reset') f.BuffGear.reset();
    else {
      g = thiefFixture();
      for (const [k, v] of f.storage) g.storage.set(k, v);
      g.World.gp.inventory.find(i => i.refObjId === 130).slot = f.World.gp.inventory.find(i => i.refObjId === 130).slot === 14 ? 14 : 20;
      g.World.gp.inventory.find(i => i.refObjId === 200).slot = 6; g.World.gp.inventory.find(i => i.refObjId === 201).slot = 7;
    }
    g.Settings.profile.macro.buffs = [];
    assert.equal(g.ItemRules.guarded(g.World.gp.inventory.find(i => i.refObjId === 130)), true, 'the daggers in the bag are kept from selling and storing');
    g.daggersBack(60, mode); assert.equal(g.Hunt.running, true);
    g.go(5, () => false); assert.equal(g.BuffGear.mark(), null, 'the note is gone once the gear is back');
  }
});
test('weapons the player puts on after a lost swap are left alone', () => {
  const f = thiefFixture(); f.rodOn(); f.BuffGear.reset(); f.Settings.profile.macro.buffs = [];
  for (const observer of f.Hook.observers) observer({ kind: 'gameplay', command: { kind: 'inventory-move', source: 15, destination: 6 } });
  const n = f.commands.length; assert.equal(f.BuffGear.mark(), null); f.go(10, () => false); assert.equal(f.commands.length, n);
});
test('a bag filled up during a swap waits for room instead of stopping the hunt', () => {
  const f = thiefFixture(); f.rodOn(); f.go(10, () => f.BuffGear.run?.cast);
  const filler = []; for (let n = 13; n < 30; n++) if (f.ref(n) === undefined) filler.push({ slot: n, refObjId: 900 + n, typeFlags: 0 });
  f.World.gp.inventory.push(...filler);
  f.go(20, () => false); assert.equal(f.Hunt.running, true); assert.equal(f.BuffGear.autoRestore, true); assert.equal(f.ref(6), 200);
  f.World.gp.inventory = f.World.gp.inventory.filter(i => i.refObjId < 900);
  f.daggersBack(150, 'back once there is room');
});
test('an off-hand item that lands in another bag slot than asked still counts as taken off', () => {
  const f = thiefFixture(); f.rodOn(); f.go(40, () => f.BuffGear.run?.pending?.source === 7);
  // rewind is not needed: the game may place it anywhere, so move it once more before the bot looks
  const shield = f.World.gp.inventory.find(i => i.refObjId === 201); shield.slot = 25;
  f.daggersBack(40, 'the swap back goes on'); assert.equal(f.Hunt.running, true);
});
test('a lost connection in a swap restores the gear by itself and does not block hunting', () => {
  const f = thiefFixture(); f.rodOn();
  f.BuffGear.interrupt('Connection failed during buff swaps.');
  assert.equal(f.BuffGear.autoRestore, true); assert.equal(f.BuffGear.recovery.weapon, f.key(130));
  f.Hunt.running = false; f.Hunt.start(); assert.equal(f.Hunt.running, true);
  f.daggersBack(60, 'reconnected');
});
test('after a lost connection hunting can start while the gear is being put back', () => {
  const f = thiefFixture(); f.rodOn(); f.BuffGear.interrupt('Connection failed during buff swaps.'); f.Hunt.running = false;
  f.advance(1000); f.BuffGear.resume(); assert.ok(f.BuffGear.run?.restoring);
  f.Hunt.start(); assert.equal(f.Hunt.running, true, 'Reconnect starts hunting at any moment'); f.daggersBack(60, 'gear back');
});
test('a click, a moved bag item or an open shop during a swap never asks for a gear check', () => {
  for (const mode of ['click', 'bag', 'shop']) {
    const f = thiefFixture(), shop = f.Restock.activeShop; f.rodOn(); f.go(10, () => f.BuffGear.run?.cast); f.go(10, () => !f.BuffGear.run?.cast);
    if (mode === 'click') f.Manual.lastAt = f.World.simNow();
    if (mode === 'bag') for (const o of f.Hook.observers) o({ kind: 'gameplay', command: { kind: 'inventory-move', source: 20, destination: 21 } });
    if (mode === 'shop') f.Restock.activeShop = () => true;
    f.BuffGear.tick(); assert.equal(f.BuffGear.run, null, mode); assert.equal(f.Hunt.running, true, mode); assert.equal(f.BuffGear.autoRestore, true, mode);
    assert.doesNotMatch(f.Diagnostics.main(), /manual equipment review/);
    f.Restock.activeShop = shop; f.advance(f.Hunt.cfg().manualPauseS * 1000 + 1000); f.daggersBack(60, mode);
  }
});
test('combat gear whose arrows ran out is put back without them', () => {
  const f = thiefFixture(), gp = f.World.gp;
  gp.inventory.push({ slot: 7, refObjId: 62, typeFlags: 108 | (4 << 7) | (1 << 11), quantity: 5 }); gp.inventory.find(i => i.slot === 6).typeFlags = (6 << 11) | (6 << 7) | 44;
  f.rodOn(); gp.inventory = gp.inventory.filter(i => i.refObjId !== 62);
  f.daggersBack(60, 'the bow is back'); assert.equal(f.Hunt.running, true);
});
test('a buff weapon that disappears during a swap goes back to the combat gear', () => {
  const f = thiefFixture(), gp = f.World.gp; f.BuffGear.tick();
  gp.inventory = gp.inventory.filter(i => i.refObjId !== 200); f.daggersBack(60, 'daggers stay'); assert.equal(f.Hunt.running, true); assert.equal(f.BuffGear.recovery, null);
});
test('a level up clears what the game refused to equip', () => {
  const f = thiefFixture(); f.BuffGear.bad.add('x'); f.bus.emit('levelup'); assert.equal(f.BuffGear.bad.size, 0);
});
test('a share keeps buffs assigned to the primary or secondary weapon or the shield', () => {
  const f = shareFixture(); f.Settings.profile.macro.buffs = [{ id: 20, group: 20, gearSet: 'secondary', enabled: true }];
  assert.equal(JSON.parse(f.ProfileShare.text(true)).profile.macro.buffs[0].gearSet, 'secondary');
});
test('buff gear failure names the move that was not confirmed',()=>{
  const f=buffGearFixture(); f.BuffGear.tick(); f.BuffGear.tick();
  f.World.gp.inventoryPending=true;
  for(let n=0;n<60;n++){f.advance(300);f.BuffGear.tick();}
  assert.match(f.BuffGear.message,/Equipment move unconfirmed \(.*slot \d+ to \d+\)/);
});
test('buff gear waits for actual inventory confirmation and never casts with stale equipment',()=>{
  const f=buffGearFixture(); f.BuffGear.tick(); f.BuffGear.tick();
  const count=f.commands.length; assert.ok(f.BuffGear.run.pending); f.World.gp.inventoryPending=true;
  for(let n=0;n<20;n++){f.advance(300);f.BuffGear.tick();}
  assert.equal(f.commands.length,count); assert.equal(f.commands.some(c=>c.kind==='skill'),false);
  f.confirmMove(); f.World.gp.inventoryPending=true;
  f.BuffGear.tick();assert.equal(f.commands.length,count);
  f.World.gp.inventoryPending=false;f.drive();assert.equal(f.BuffGear.run,null);
});

test('buff gear unconfirmed move is not repeated, keeps hunting and restores once the game answers again',()=>{
  const f=buffGearFixture();f.BuffGear.tick();f.BuffGear.tick();const count=f.commands.filter(c=>c.kind!=='move').length;
  f.World.gp.inventoryPending=true;f.advance(15001);f.BuffGear.tick();
  assert.equal(f.Hunt.running,true);assert.ok(f.BuffGear.recovery);assert.equal(f.BuffGear.autoRestore,true);assert.equal(f.BuffGear.run,null);
  assert.match(f.BuffGear.message,/unconfirmed/);
  f.advance(60000);f.BuffGear.resume();f.BuffGear.tick();assert.equal(f.commands.filter(c=>c.kind!=='move').length,count,'nothing is sent while the game has not answered');
  f.World.gp.inventoryPending=false;f.BuffGear.resume();assert.ok(f.BuffGear.run?.restoring);f.drive();assert.equal(f.BuffGear.recovery,null);
});

test('buff gear Stop all settles an in-flight swap and restores without casting',()=>{
  const f=buffGearFixture(), home=JSON.stringify(f.BuffGear.setup());
  f.BuffGear.tick();f.BuffGear.tick();f.stopAll();
  assert.ok(f.BuffGear.run.pending);f.confirmMove();f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);assert.equal(f.commands.some(c=>c.kind==='skill'),false);
  assert.equal(f.Hunt.running,false);
});

test('buff gear waits through buff action hold even before casting state arrives',()=>{
  const f=buffGearFixture();f.BuffGear.tick();
  for(let n=0;n<20&&!f.BuffGear.run.cast;n++) {f.BuffGear.tick();if(f.BuffGear.run.pending)f.confirmMove();f.advance(250);}
  assert.ok(f.BuffGear.run.cast);const count=f.commands.length;
  f.confirmBuff(20);f.advance(500);f.BuffGear.tick();assert.equal(f.commands.length,count);
  f.World.isCasting=()=>true;f.advance(2000);f.BuffGear.tick();assert.equal(f.commands.length,count);
  f.World.isCasting=()=>false;f.drive();assert.equal(f.BuffGear.run,null);
});

test('buff gear missing or ambiguous sets and full bags never move equipment',()=>{
  for(const mode of ['missing','ambiguous','full']){
    const f=buffGearFixture();
    if(mode==='missing')f.World.gp.inventory=f.World.gp.inventory.filter(i=>i.refObjId!==200);
    if(mode==='ambiguous')f.World.gp.inventory.push({...f.World.gp.inventory[2],slot:16});
    if(mode==='full')f.World.freeBagSlots=()=>0;
    assert.equal(f.BuffGear.tick(),false);assert.equal(f.commands.length,0);
  }
});

test('buff gear manual movement stops the swap and the combat gear goes back on after the manual pause',()=>{
  const f=buffGearFixture();f.BuffGear.tick();f.BuffGear.tick();const count=f.commands.filter(c=>c.kind!=='move').length;
  f.confirmMove();f.advance(1000);f.Manual.lastAt=f.World.simNow();f.BuffGear.tick();assert.ok(f.BuffGear.recovery);assert.equal(f.Hunt.running,true);
  f.BuffGear.resume();assert.equal(f.BuffGear.run,null,'not during the manual pause');
  assert.equal(f.commands.filter(c=>c.kind!=='move').length,count);
});

test('buff gear manual inventory command is not overwritten by automatic restoration',()=>{
  const f=buffGearFixture();f.BuffGear.tick();
  for(const observer of f.Hook.observers)observer({kind:'gameplay',command:{kind:'inventory-move',source:13,destination:6}});
  assert.equal(f.BuffGear.run,null);assert.ok(f.BuffGear.recovery);assert.equal(f.Hunt.running,false);
});

test('buff gear death and disconnect reset never dispatch gear commands',()=>{
  for(const mode of ['dead','offline']){
    const f=buffGearFixture();f.BuffGear.tick();f.BuffGear.tick();const count=f.commands.length;
    if(mode==='dead')f.World.isDead=()=>true;else f.World.phase='login';
    f.BuffGear.tick();assert.equal(f.BuffGear.run,null);assert.equal(f.commands.length,count);assert.ok(f.BuffGear.recovery);assert.equal(f.Hunt.running,true,'hunting carries on; gear is restored after revival');assert.equal(f.BuffGear.autoRestore,true);
  }
});

test('buff gear disabled mid-cycle restores original equipment before resuming',()=>{
  const f=buffGearFixture(), home=JSON.stringify(f.BuffGear.setup());
  f.BuffGear.tick();f.BuffGear.tick();f.confirmMove();f.Settings.profile.macro.buffSwap=false;
  f.drive();assert.equal(JSON.stringify(f.BuffGear.setup()),home);assert.equal(f.commands.some(c=>c.kind==='skill'),false);
});

test('buff gear controller retains party and potion services but excludes combat travel and alchemy',()=>{
  const f=buffGearFixture();let parties=0,potions=0,fights=0,towns=0;
  f.Party.tick=()=>parties++;f.Potion.tick=()=>potions++;f.Hunt.tick=()=>fights++;f.Town.tick=()=>{towns++;return false;};
  f.Controller.tick();assert.ok(f.BuffGear.run);const townCount=towns;
  f.Controller.tick();assert.equal(fights,0);assert.equal(parties,2);assert.equal(potions,2);assert.equal(towns,townCount);
  f.WalkBack.start();assert.equal(f.WalkBack.active,null);assert.match(f.Alchemy.blocked(),/combat gear/);
});

test('buff gear start gates respect other services, casting, inventory, manual pause and mount',()=>{
  for(const mode of ['town','walk','res','shop','casting','inventory','manual','mount','off']){
    const f=buffGearFixture();
    if(mode==='town')f.Town.trip={};if(mode==='walk')f.WalkBack.active={};if(mode==='res')f.Resurrect.trip={};
    if(mode==='shop')f.Restock.activeShop=()=>true;if(mode==='casting')f.World.isCasting=()=>true;
    if(mode==='inventory')f.World.gp.inventoryPending=true;if(mode==='manual')f.Manual.lastAt=100000;
    if(mode==='mount')f.World.local=()=>({mountedOn:5});if(mode==='off')f.Settings.profile.macro.buffSwap=false;
    assert.equal(f.BuffGear.tick(),false,mode);assert.equal(f.commands.length,0,mode);
  }
});

test('assigned buffs never cast on combat gear when swapping is off; ordinary buffs still work',()=>{
  const f=buffGearFixture();f.Settings.profile.macro.buffSwap=false;
  assert.equal(f.Combat.buffs(true),false);assert.equal(f.commands.length,0);
  f.Settings.profile.macro.buffs[0].gearSet=0;
  assert.equal(f.Combat.buffs(true),true);assert.equal(f.commands.at(-1).skillId,20);
});

test('self-castable target buffs (Holy Spell, Body Blessing) are listed and cast on yourself',()=>{
  const f=buffGearFixture();f.Settings.profile.macro.buffs=[];
  f.World.gp.skills=[40,41];
  f.World.catalog.set(40,{id:40,group:40,name:'Holy Spell',targetRequired:true,targets:1|16|32,actionMs:1000,durationMs:60000});
  f.World.catalog.set(41,{id:41,group:41,name:'Heal',targetRequired:true,targets:16|32,actionMs:1000});
  assert.equal(f.UI.learnedSkills(true).map(s=>s.id).join(),'40');
  f.Settings.profile.macro.buffs=[{id:40,group:40,enabled:true,mode:'hunt'}];
  assert.equal(f.Combat.buffs(true),true);
  assert.equal(f.commands.at(-1).skillId,40);assert.equal(f.commands.at(-1).targetGid ?? f.commands.at(-1).gid ?? f.World.localGid(),f.World.localGid());
});

test('buff gear unconfirmed cast returns home and suppresses repeated failed swaps',()=>{
  const f=buffGearFixture(),home=JSON.stringify(f.BuffGear.setup());f.BuffGear.tick();
  for(let n=0;n<20&&!f.BuffGear.run.cast;n++){f.BuffGear.tick();if(f.BuffGear.run.pending)f.confirmMove();f.advance(300);}
  assert.ok(f.BuffGear.run.cast);f.advance(11000);f.BuffGear.tick();f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);assert.equal(f.BuffGear.skipped.has(20),true);
  assert.equal(f.commands.filter(c=>c.kind==='skill'&&c.skillId===20).length,1);
});

test('buff gear notices effects lost on weapon removal and prevents recast loops',()=>{
  const f=buffGearFixture();f.BuffGear.tick();
  for(let n=0;n<100&&f.BuffGear.run;n++){
    f.BuffGear.tick();
    if(f.BuffGear.run?.pending){f.confirmMove();f.World.gp.buffSlots=[];}
    if(f.BuffGear.run?.cast){f.confirmBuff(f.BuffGear.run.cast.id);f.advance(2000);}
    f.advance(300);
  }
  assert.equal(f.BuffGear.run,null);assert.equal(f.BuffGear.skipped.has(20),true);assert.equal(f.BuffGear.skipped.has(30),true);
  f.advance(100000);const count=f.commands.length;assert.equal(f.BuffGear.tick(),false);assert.equal(f.commands.length,count);
});

test('buff gear restores original bow ammunition as well as shield and empty off-hand setups',()=>{
  for(const mode of ['ammo','empty']){
    const f=buffGearFixture();
    if(mode==='ammo')f.World.gp.inventory.find(i=>i.slot===7).typeFlags=0x66c;
    else f.World.gp.inventory=f.World.gp.inventory.filter(i=>i.slot!==7);
    const home=JSON.stringify(f.BuffGear.setup());f.BuffGear.tick();f.drive();
    assert.equal(JSON.stringify(f.BuffGear.setup()),home);
  }
});


test('buff gear explicit recovery restores home after a settled failed cycle',()=>{
  const f=buffGearFixture(),home=JSON.stringify(f.BuffGear.setup());
  f.BuffGear.tick();f.BuffGear.tick();f.confirmMove();f.BuffGear.fail('Interrupted');
  assert.ok(f.BuffGear.recovery);f.BuffGear.restore();assert.ok(f.BuffGear.run);f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()),home);assert.equal(f.BuffGear.recovery,null);assert.equal(f.Hunt.running,false);
});

test('buff gear reports an unanswered restoration and tries it again by itself',()=>{
  const f=buffGearFixture();f.BuffGear.tick();f.BuffGear.tick();f.confirmMove();
  f.Settings.profile.macro.buffSwap=false;f.BuffGear.tick();f.World.gp.inventory=f.World.gp.inventory.filter(i=>i.refObjId!==101);
  f.World.gp.inventoryPending=true;f.advance(15001);f.BuffGear.tick();assert.equal(f.Hunt.running,true);assert.equal(f.BuffGear.autoRestore,true);assert.match(f.BuffGear.message,/unconfirmed/);
});

test('buff gear resets recovery on character or profile change without touching new gear',()=>{
  for(const mode of ['character','profile']){
    const f=buffGearFixture();f.BuffGear.tick();const count=f.commands.length;
    if(mode==='character')f.World.charName='Other';else f.Settings.profile={...f.Settings.profile};
    f.BuffGear.tick();assert.equal(f.BuffGear.run,null);assert.equal(f.BuffGear.recovery,null);assert.equal(f.commands.length,count);
  }
});


function sessionFixture() {
  const f=fixture();f.Stats.init();
  f.World.gp.progression={...f.World.gp.progression,level:1,experience:'100',gold:'1000'};
  f.Stats.levels={1:{expRequired:'118'},2:{expRequired:'470'},3:{expRequired:'1058'}};
  f.Hunt.running=true;f.Stats.huntStart();return f;
}

test('session stats accumulate hunting time across pauses without including stopped gains',()=>{
  const f=sessionFixture();f.advance(60000);f.Stats.sample();
  assert.equal(f.Stats.session.ms,60000);
  f.Hunt.stop();f.advance(120000);f.World.gp.progression.experience='10000';f.World.gp.progression.gold='20000';f.Stats.sample();
  assert.equal(f.Stats.session.ms,60000);assert.equal(f.Stats.session.xp,0n);assert.equal(f.Stats.session.gold,0n);
  f.Hunt.start();f.advance(30000);f.World.gp.progression.experience='10050';f.Stats.sample();
  assert.equal(f.Stats.session.ms,90000);assert.equal(f.Stats.session.xp,50n);
});

test('session XP gains handle single and multiple level rollovers without counting losses',()=>{
  const f=sessionFixture();
  for(const [level,experience] of [[1,'110'],[2,'20'],[4,'10']]){
    f.World.applyGameplay({...f.World.gp,progression:{...f.World.gp.progression,level,experience}});
  }
  assert.equal(f.Stats.session.xp,1556n);
  f.World.applyGameplay({...f.World.gp,progression:{...f.World.gp.progression,experience:'5'}});
  assert.equal(f.Stats.session.xp,1556n);
  f.World.applyGameplay({...f.World.gp,progression:{...f.World.gp.progression,experience:'15'}});
  assert.equal(f.Stats.session.xp,1566n);
});

test('session stats use exact BigInt XP and signed net gold including supply spending',()=>{
  const f=sessionFixture();f.Stats.reset();
  f.World.gp.progression.gold='9007199254740993000';f.World.gp.progression.experience='9007199254740993000';f.Stats.baseline=null;f.Stats.sample();
  f.World.applyGameplay({...f.World.gp,progression:{...f.World.gp.progression,gold:'9007199254740993900',experience:'9007199254740993123'}});
  f.World.applyGameplay({...f.World.gp,progression:{...f.World.gp.progression,gold:'9007199254740992500'}});
  assert.equal(f.Stats.session.xp,123n);assert.equal(f.Stats.session.gold,-500n);assert.equal(f.Stats.display().gold,'-500');
  assert.equal(f.commands.length,0);
});

test('session XP rate waits thirty seconds and uses active time only',()=>{
  const f=sessionFixture();f.World.gp.progression.experience='200';f.advance(29000);f.Stats.sample();
  assert.equal(f.Stats.display().rate,'—');f.advance(1000);f.Stats.sample();assert.equal(f.Stats.display().rate,'12,000');
  f.Hunt.stop();f.advance(3600000);f.Stats.sample();assert.equal(f.Stats.display().rate,'12,000');assert.equal(f.Stats.display().time,'00:00:30');
});

test('session kills require local or owned pet fatal results and deduplicate multi-hit updates',()=>{
  const f=sessionFixture();
  for(const gid of [10,11,12,13])f.World.ents.set(gid,{gid,kind:'monster'});
  f.World.ents.set(50,{gid:50,kind:'cos',ownerGid:1});f.World.ents.set(51,{gid:51,kind:'cos',ownerGid:2});
  const c={caster:1,target:10,fatal:true,results:[{target:10,impacts:[{fatal:true},{fatal:true}]},{target:11,impacts:[{fatal:true}]}]};
  f.bus.emit('cast',c);f.bus.emit('cast',c);assert.equal(f.Stats.session.kills,2);
  f.bus.emit('cast',{caster:2,target:12,fatal:true});f.bus.emit('cast',{caster:51,target:12,fatal:true});
  f.bus.emit('cast',{caster:1,target:1,fatal:true});assert.equal(f.Stats.session.kills,2);
  f.bus.emit('cast',{caster:50,target:12,fatal:true});assert.equal(f.Stats.session.kills,3);
  f.Stats.reset();f.bus.emit('cast',c);assert.equal(f.Stats.session.kills,0);
  f.bus.emit('spawn',{gid:10});f.bus.emit('cast',{caster:1,target:10,fatal:true});assert.equal(f.Stats.session.kills,1);
  f.Hunt.stop();f.bus.emit('cast',{caster:1,target:13,fatal:true});assert.equal(f.Stats.session.kills,1);
});

test('session deaths count once per alive-to-dead transition and not while stopped',()=>{
  const f=sessionFixture();const local=f.World.local();local.appearanceState=[2,0,0];f.bus.emit('death',local);
  f.Stats.sample();f.Stats.sample();assert.equal(f.Stats.session.deaths,1);
  local.appearanceState=[0,0,0];f.Stats.sample();local.appearanceState=[2,0,0];f.Stats.sample();assert.equal(f.Stats.session.deaths,2);
  f.Hunt.stop();local.appearanceState=[0,0,0];f.Stats.sample();local.appearanceState=[2,0,0];f.Stats.sample();assert.equal(f.Stats.session.deaths,2);
});

test('session potions count inventory-confirmed consumption rather than dispatch or unrelated loss',()=>{
  const f=sessionFixture(),item={slot:13,refObjId:101,typeFlags:2284,quantity:10};f.World.gp.inventory=[item];
  assert.equal(f.Potion.use('hp'),true);assert.equal(f.Stats.session.potions,0);
  f.advance(1000);f.Stats.sample();assert.equal(f.Stats.session.potions,0);
  item.quantity=9;f.Stats.sample();assert.equal(f.Stats.session.potions,1);f.Stats.sample();assert.equal(f.Stats.session.potions,1);
  item.quantity=8;f.Stats.sample();assert.equal(f.Stats.session.potions,1);
});


test('session potion confirmation ignores missing inventory snapshots',()=>{
  const f=sessionFixture(),item={slot:13,refObjId:101,quantity:10};f.World.gp.inventory=[item];f.Stats.potion(item);
  f.World.gp.inventory=undefined;f.Stats.sample();assert.equal(f.Stats.session.potions,0);
  f.World.gp.inventory=[{...item,quantity:9}];f.Stats.sample();assert.equal(f.Stats.session.potions,1);
});

test('session potion confirmations allocate only observed decreases and expire stale sends',()=>{
  const f=sessionFixture(),item={slot:13,refObjId:101,quantity:10};f.World.gp.inventory=[item];
  f.Stats.potion(item);f.Stats.potion(item);item.quantity=9;f.Stats.sample();assert.equal(f.Stats.session.potions,1);
  f.advance(15001);item.quantity=8;f.Stats.sample();assert.equal(f.Stats.session.potions,1);
  f.Hunt.stop();f.Stats.potion(item);item.quantity=7;f.Stats.sample();assert.equal(f.Stats.session.potions,1);
});

test('session pickup units require inventory gain and distinguish gold from items',()=>{
  const f=sessionFixture(),drop=f.drop();f.Loot.begin(drop);f.World.ents.delete(drop.gid);f.Loot.tick();assert.equal(f.Stats.session.items,0);
  f.World.gp.inventory=[{slot:13,refObjId:101,quantity:7}];f.Loot.tick();assert.equal(f.Stats.session.items,7);f.Loot.tick();assert.equal(f.Stats.session.items,7);
  f.advance(500);const gold=f.drop(21,748);assert.equal(f.Loot.begin(gold),true);f.World.gp.progression.gold='1050';f.Loot.tick();assert.equal(f.Stats.session.items,7);assert.equal(f.Stats.values.loot,2);
  const p=sessionFixture();pickupPet(p);const elixir=p.drop(20,3436);p.Loot.begin(elixir);
  p.World.gp.cosRecords[0].inventory.push({slot:0,refObjId:101,quantity:3});p.Loot.tick();assert.equal(p.Stats.session.items,3);
});

test('session reset clears totals while preserving the current tracking state and deduplication',()=>{
  const f=sessionFixture();f.advance(60000);f.World.gp.progression.gold='1050';f.Stats.sample();f.Stats.session.items=5;
  f.Stats.reset();assert.equal(f.Stats.session.ms,0);assert.equal(f.Stats.session.gold,0n);assert.equal(f.Stats.session.items,0);assert.equal(f.Stats.active,true);
  f.advance(1000);f.Stats.sample();assert.equal(f.Stats.session.ms,1000);
  f.Hunt.stop();f.Stats.reset();assert.equal(f.Stats.active,false);assert.equal(f.Stats.session.ms,0);
});

test('session stats rebase after disconnect and world reset without counting bootstrap balances',()=>{
  const f=sessionFixture();f.advance(1000);f.World.phase='login';f.bus.emit('phase','login');f.advance(60000);f.Stats.sample();
  f.World.gp.progression={level:70,experience:'10000000',gold:'90000000'};f.World.phase='world';f.bus.emit('phase','world');
  assert.equal(f.Stats.session.gold,0n);assert.equal(f.Stats.session.xp,0n);assert.equal(f.Stats.session.ms,1000);
  f.World.epoch++;f.World.gp.progression.gold='1';f.Stats.sample();assert.equal(f.Stats.session.gold,0n);
});

test('session stats reset on character change and tolerate missing or invalid progression',()=>{
  const f=sessionFixture();f.Stats.session.kills=5;f.Stats.session.xp=300n;f.bus.emit('character','Other');
  assert.equal(f.Stats.session.kills,0);assert.equal(f.Stats.session.xp,0n);
  f.World.gp.progression={};f.Stats.reset();assert.equal(f.Stats.display().xp,'—');assert.equal(f.Stats.display().gold,'—');
  for(const experience of [null,'oops',-1,1.5,Number.MAX_SAFE_INTEGER+2]){
    f.World.gp.progression={level:1,experience,gold:experience};f.Stats.sample();assert.equal(f.Stats.session.xp,0n);assert.equal(f.Stats.session.gold,0n);
  }
});

test('session XP keeps unresolved level transitions bounded and marked partial',()=>{
  const f=sessionFixture();f.Stats.levels=null;f.World.gp.progression={level:2,experience:'20',gold:'1000'};f.Stats.sample();
  assert.equal(f.Stats.session.xp,0n);assert.match(f.Stats.display().xp,/partial/);assert.equal(f.Stats.pendingXP.length,1);
  f.World.gp.progression={level:3,experience:'30',gold:'1000'};f.Stats.sample();assert.equal(f.Stats.pendingXP.length,2);
  f.Stats.reset();assert.equal(f.Stats.pendingXP.length,0);
});

async function updateTests() {
  async function check(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
  const sha = 'a'.repeat(40), base = 'https://raw.githubusercontent.com/nixxane/opensro-bot-lean/' + sha + '/bot.lean.';
  function updater(f, version = '9.9.9') {
    const calls = [];
    f.win.fetch = async (url, options) => {
      calls.push({ url, options });
      return url.includes('api.github.com') ? { ok: true, json: async () => ({ sha }) } :
        { ok: true, text: async () => '// @version      ' + version + '\n' };
    };
    return calls;
  }
  await check('updates compare numeric version components and ignore malformed versions', async () => {
    const f = fixture();
    for (const v of ['9.9.9', '1.3.0', '2.0.0']) assert.equal(f.Updates.newer(v), true);
    for (const v of ['1.2.9', '1.2.36', '1.1.999', 'bad', '1.2.35-beta', '1.2.999999999999999999999']) assert.equal(f.Updates.newer(v), false);
  });
  await check('updates pin metadata and user-initiated installer to the same trusted commit', async () => {
    const f = fixture(), calls = updater(f); f.UI.updateButton = {};
    await f.Updates.check();
    assert.equal(calls.length, 3); assert.equal(calls[1].url, base + 'meta.js');
    assert.equal(calls[2].url, 'https://raw.githubusercontent.com/nixxane/opensro-bot-lean/' + sha + '/notes/9.9.9.md', 'the headline comes from the same commit');
    assert.equal(calls[0].options.credentials, 'omit'); assert.equal(calls[0].options.cache, 'no-store');
    assert.equal(f.UI.updateButton.hidden, false); assert.equal(f.UI.updateButton.textContent, 'Update 9.9.9');
    let opened; f.win.open = (...args) => { opened = args; };
    assert.equal(opened, undefined); f.Updates.open();
    assert.deepEqual(opened, [base + 'user.js', '_blank', 'noopener,noreferrer']);
    assert.equal(f.commands.length, 0); assert.equal(f.Hunt.running, false);
    updater(f, '1.2.34'); await f.Updates.check(); assert.equal(f.Updates.latest, null); assert.equal(f.UI.updateButton.hidden, true);
  });
  await check('an available update shows the headline of its patch notes as one line of plain text', async () => {
    const run = async (notes, ok = true) => {
      const f = fixture(), calls = [];
      f.UI.updateButton = {}; f.UI.updateNote = {};
      f.win.fetch = async url => {
        calls.push(url);
        if (url.includes('api.github.com')) return { ok: true, json: async () => ({ sha }) };
        if (url.endsWith('meta.js')) return { ok: true, text: async () => '// @version      9.9.9' + String.fromCharCode(10) };
        if (notes === null) throw Error('offline');
        return { ok, text: async () => notes };
      };
      await f.Updates.check(); return { f, calls };
    };
    const nl = String.fromCharCode(10);
    let { f, calls } = await run('# Faster looting' + nl + '- item' + nl);
    assert.equal(f.Updates.latest.title, 'Faster looting');
    assert.equal(f.UI.updateNote.hidden, false); assert.equal(f.UI.updateNote.textContent, 'Update 9.9.9 available: Faster looting');
    assert.match(f.UI.updateButton.title, /^9.9.9: Faster looting · Open Tampermonkey/);
    await f.Updates.check(); assert.equal(calls.filter(u => u.includes('/notes/')).length, 1, 'the headline is read once per version');
    const hostile = '# A' + String.fromCharCode(0, 27, 133) + 'B <img src=x onerror=alert(1)> ' + 'x'.repeat(300);
    ({ f } = await run(hostile));
    assert.equal(f.Updates.latest.title.length, 120); assert.ok(f.Updates.latest.title.startsWith('AB <img src=x'), 'control characters dropped, text kept as text');
    ({ f } = await run('# One' + String.fromCharCode(8232) + 'Two')); assert.equal(f.Updates.latest.title, 'One', 'a line separator ends the headline');
    for (const [notes, ok] of [['no title line', true], ['# Gone', false], [null, true]]) {
      ({ f } = await run(notes, ok));
      assert.equal(f.Updates.latest.version, '9.9.9', 'the update is still offered'); assert.equal(f.Updates.latest.title, '');
      assert.equal(f.UI.updateNote.hidden, true); assert.match(f.UI.updateButton.title, /^Open Tampermonkey/);
    }
  });
  await check('offline and invalid update responses never create an install link and release the check lock', async () => {
    for (const response of [null, { ok: false }, { ok: true, json: async () => ({ sha: '../evil' }) }]) {
      const f = fixture(); f.win.fetch = async () => { if (!response) throw Error('offline'); return response; };
      await f.Updates.check(); assert.equal(f.Updates.latest, null); assert.equal(f.Updates.busy, false);
      updater(f); await f.Updates.check(); assert.ok(f.Updates.latest);
      f.win.fetch = async () => { throw Error('offline'); }; await f.Updates.check(); assert.ok(f.Updates.latest);
    }
    const f = fixture(); updater(f, 'javascript:alert(1)'); await f.Updates.check(); assert.equal(f.Updates.latest, null);
  });
  await check('update checks do not overlap and startup schedules one fifteen-minute interval', async () => {
    const f = fixture(); let resolve, calls = 0;
    f.win.fetch = () => { calls++; return new Promise(r => { resolve = r; }); };
    const pending = f.Updates.check(); await f.Updates.check(); assert.equal(calls, 1);
    resolve({ ok: false }); await pending; assert.equal(f.Updates.busy, false);
    let checks = 0; f.Updates.check = async () => { checks++; };
    f.Updates.start(); f.Updates.start(); assert.equal(checks, 1); assert.equal(f.intervals.length, 1);
    assert.equal(f.intervals[0].ms, 900000); f.intervals[0].fn(); assert.equal(checks, 2);
  });
  await check('diagnostics copy only on request and offer selectable fallback when clipboard is blocked', async () => {
    const f = fixture(); let copied = '', fallback = '';
    f.win.navigator = { clipboard: { writeText: async text => { copied = text; } } };
    f.UI.showDiagnostics = text => { fallback = text; };
    assert.equal(copied, ''); await f.Diagnostics.copy(); assert.equal(JSON.parse(copied).app, 'nixxane bot');
    assert.match(f.notices.at(-1), /paste this into your bug report/); assert.equal(fallback, '');
    f.win.navigator.clipboard.writeText = async () => { throw Error('denied'); };
    await f.Diagnostics.copy(); assert.equal(JSON.parse(fallback).app, 'nixxane bot');
    assert.equal(f.commands.length, 0);
  });
  function reporting(f) {
    f.UI.showReport = () => {};
    f.UI.reportStatus = { textContent: '' };
    f.Reports.open();
    return f.Reports;
  }
  await check('report preview freezes redacted diagnostics and sends only on explicit request', async () => {
    const f = fixture(); let calls = [];
    f.World.gp.characterName = 'PRIVATE_NAME';
    f.win.fetch = async (...args) => { calls.push(args); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
    const r = reporting(f), original = r.text();
    assert.equal(calls.length, 0); assert.ok(!original.includes('PRIVATE_NAME'));
    f.World.gp.inventoryPending = true; f.Diagnostics.sample(); assert.equal(r.text(), original);
    r.describe('It stopped after alchemy.');
    const preview = r.text(); await r.send();
    assert.equal(calls.length, 1); const [url, options] = calls[0];
    assert.equal(url, 'https://nixbot.nixxane.workers.dev/report');
    assert.equal(options.body.get('report'), preview); assert.equal(options.body.get('screenshot'), null);
    assert.equal(options.credentials, 'omit'); assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error'); assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(preview).description, 'It stopped after alchemy.');
    assert.equal(r.draft.sent, true); await r.send(); assert.equal(calls.length, 1);
    assert.equal(f.commands.length, 0); assert.equal(f.storage.size, 0);
    r.close(); assert.equal(r.draft, null);
  });
  await check('report uploads do not overlap or retry automatically and retain uncertain drafts', async () => {
    const f = fixture(), r = reporting(f); let reject, calls = 0;
    f.win.fetch = () => { calls++; return new Promise((_, no) => { reject = no; }); };
    const pending = r.send(); const before = r.text();
    await r.send(); r.describe('changed'); r.close(); assert.equal(r.text(), before);
    assert.equal(calls, 1); reject(Error('private error')); await pending;
    assert.equal(r.sending, false); assert.equal(r.draft.sent, false);
    assert.match(f.UI.reportStatus.textContent, /could not be confirmed/);
    assert.ok(!f.UI.reportStatus.textContent.includes('private error')); assert.equal(calls, 1);
    f.win.fetch = async (_, o) => { calls++; assert.equal(o.body.get('report'), before); return {ok:true,status:200,json:async()=>({ok:true})}; };
    await r.send(); assert.equal(calls, 2);
  });
  await check('report rate limits persist across preview closes and expire without automatic sending', async () => {
    for (const header of ['60', null, 'garbage']) {
      const f = fixture(), r = reporting(f); let calls = 0;
      f.win.fetch = async () => { calls++; return {status:429,headers:{get:()=>header}}; };
      await r.send(); assert.equal(r.cooldownUntil, 160000); r.close(); r.open();
      await r.send(); f.advance(59999); await r.send(); assert.equal(calls, 1);
      f.advance(1); assert.equal(calls, 1); await r.send(); assert.equal(calls, 2);
    }
  });
  await check('a report rate-limit wait survives the page reload', async () => {
    const shared = new Map();
    const f = fixture(undefined, shared), r = reporting(f);
    f.win.fetch = async () => ({ status: 429, ok: false, headers: { get: () => '90' } });
    await r.send();
    assert.ok(Number(f.storage.get('sroBotLean:v1:reportCooldown')) > Date.now(), 'the wait is stored as a wall-clock deadline');
    const g = fixture(undefined, shared), r2 = reporting(g);
    assert.ok(r2.cooldownUntil > 0, 'the reloaded page still waits');
    let calls = 0; g.win.fetch = async () => { calls++; return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
    await r2.send();
    assert.equal(calls, 0, 'sending stays blocked by the stored cooldown');
  });
  await check('report timeout aborts once and validation/service failures never trigger retries', async () => {
    const f = fixture(), r = reporting(f); let signal, calls = 0;
    f.win.fetch = (_, options) => { calls++; signal = options.signal; return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('timeout')))); };
    const pending = r.send(); const timeout = f.timers.find(t => t.ms === 20000); assert.ok(timeout); timeout.fn(); await pending;
    assert.equal(signal.aborted, true); assert.equal(calls, 1); assert.equal(r.sending, false);
    assert.match(f.UI.reportStatus.textContent, /could not be confirmed/);
    for (const status of [400, 413, 403, 503, 502]) {
      f.win.fetch = async () => ({status,ok:false}); await r.send();
      assert.equal(r.draft.sent, false); assert.equal(r.sending, false);
    }
    f.win.fetch = async () => ({status:200,ok:true,json:async()=>({ok:false})}); await r.send(); assert.equal(r.draft.sent, false);
    r.draft.base.large = 'x'.repeat(128 * 1024); f.win.fetch = () => { throw Error('must not upload'); };
    await r.send(); assert.match(f.UI.reportStatus.textContent, /too large/);
  });
  await check('screenshots require a click, stop every track, and send only the reviewed attachment', async () => {
    const f = fixture(), r = reporting(f); let selected = 0, stopped = 0, uploads = 0;
    const stream = {getTracks:()=>[{stop:()=>stopped++},{stop:()=>stopped++}]};
    f.win.navigator = { mediaDevices: { getDisplayMedia: async options => { selected++; assert.equal(options.audio,false); return stream; } } };
    r.frame = async () => new Blob(['test screenshot'],{type:'image/jpeg'});
    assert.equal(selected,0); await r.capture(); assert.equal(selected,1); assert.equal(stopped,2);
    assert.ok(r.draft.url.startsWith('blob:')); const image = r.draft.image;
    f.win.fetch = async (_, options) => { uploads++; const file=options.body.get('screenshot'); assert.equal(file.name,'screenshot.jpg'); assert.equal(await file.text(),await image.text()); return {ok:true,status:200,json:async()=>({ok:true})}; };
    assert.equal(uploads,0); await r.send(); assert.equal(uploads,1); assert.equal(r.draft.image,null); assert.equal(r.draft.url,'');
    assert.equal(f.commands.length,0);
  });
  await check('cancelled, failed, and closed screenshot captures cannot upload or leave a stream open', async () => {
    const f = fixture(), r = reporting(f); let stopped = 0, resolve;
    f.win.navigator = {mediaDevices:{getDisplayMedia:()=>new Promise(done=>{resolve=done;})}};
    r.frame = async () => { throw Error('capture broke'); };
    let pending = r.capture(); await r.capture(); r.close();
    resolve({getTracks:()=>[{stop:()=>stopped++}]}); await pending;
    assert.equal(stopped,1); assert.equal(r.draft,null); assert.equal(r.capturing,false);
    r.open(); f.win.navigator.mediaDevices.getDisplayMedia=async()=>({getTracks:()=>[{stop:()=>stopped++}]});
    await r.capture(); assert.equal(stopped,2); assert.equal(r.draft.image,null); assert.equal(r.capturing,false);
    f.win.navigator.mediaDevices.getDisplayMedia=async()=>{throw Error('denied');}; await r.capture();
    assert.match(f.UI.reportStatus.textContent,/Nothing was uploaded/);
    delete f.win.navigator.mediaDevices; await r.capture(); assert.match(f.UI.reportStatus.textContent,/unavailable/);
    r.describe('a'.repeat(2000)); assert.equal(r.draft.description.length,1000);
  });

  await check('session level data resolves delayed rollover totals without storage or uploads', async()=>{
    const f=sessionFixture();f.Stats.levels=null;f.win.location={origin:'https://opensro.online'};
    let resolve,requests=0;f.Icons.request=(path,op)=>{assert.equal(path,'/assets/data/levelData.json');assert.equal(op,'json');requests++;return new Promise(done=>resolve=done);};
    f.Stats.loadLevels();f.World.gp.progression={level:2,experience:'20',gold:'1000'};f.Stats.sample();
    assert.equal(requests,1);assert.equal(f.Stats.pendingXP.length,1);
    resolve({1:{expRequired:'118'}});await f.Stats.loading;
    assert.equal(f.Stats.session.xp,38n);assert.equal(f.Stats.pendingXP.length,0);assert.equal(f.Stats.display().xp,'38');
    assert.equal(f.storage.size,0);assert.equal(f.commands.length,0);
  });

  // ---- Discord session reports (lean-reporter.js) ----
  const SESSION_WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/abcDEFghijKLMNOPQRSTUVWXYZ0123456789';
  const SESSION_TOKEN = 'abcDEFghijKLMNOPQRSTUVWXYZ0123456789';
  function reporterFixture() {
    const f = fixture();
    f.Settings.profile.sessionReport.on = true;
    f.World.charName = 'Tester'; f.World.gp.progression.level = 40;
    assert.equal(f.Reporter.setWebhook(SESSION_WEBHOOK), true);
    return f;
  }
  // The fixture's setTimeout never fires, so tests only wait for promise continuations.
  async function flushReporter(f) { for (let n = 0; n < 50 && f.Reporter.sending; n++) await Promise.resolve(); }

  test('session reports are off by default and their settings survive a profile reload', () => {
    const f = fixture();
    assert.deepEqual(plain(f.Settings.profile.sessionReport), { on: false, minutes: 3 });
    const saved = plain(f.Settings.profile); saved.sessionReport = { on: true, minutes: 7 };
    assert.deepEqual(plain(f.botProfile(JSON.parse(JSON.stringify(saved))).sessionReport), { on: true, minutes: 7 });
  });

  test('session report minutes outside 1 to 60 fall back to the three-minute default', () => {
    const f = fixture();
    for (const minutes of [0, 61, 2.5, 'x', null, undefined]) {
      assert.equal(f.botProfile({ sessionReport: { on: true, minutes } }).sessionReport.minutes, 3, String(minutes));
    }
    const kept = f.botProfile({ sessionReport: { on: true, minutes: 60 } });
    assert.deepEqual(plain(kept.sessionReport), { on: true, minutes: 60 });
  });

  test('the Discord webhook address is validated before it replaces the saved one', () => {
    const f = fixture();
    assert.equal(f.Reporter.webhook(), '');
    assert.equal(f.Reporter.setWebhook(SESSION_WEBHOOK), true);
    assert.equal(f.Reporter.webhook(), SESSION_WEBHOOK);
    for (const bad of ['http://discord.com/api/webhooks/123456789012345678/' + 'a'.repeat(24),
      'https://example.com/api/webhooks/123456789012345678/' + 'a'.repeat(24),
      'https://discord.com/api/webhooks/12345/short', 'not-a-webhook']) assert.equal(f.Reporter.setWebhook(bad), false, bad);
    assert.equal(f.Reporter.webhook(), SESSION_WEBHOOK, 'a rejected address keeps the old one');
    assert.equal(f.Reporter.setWebhook('  ' + SESSION_WEBHOOK + '  '), true);
    assert.equal(f.Reporter.webhook(), SESSION_WEBHOOK, 'it is trimmed');
    assert.equal(f.Reporter.setWebhook('https://canary.discord.com/api/webhooks/123456789012345678/' + 'a'.repeat(24)), true);
    assert.equal(f.Reporter.setWebhook('https://ptb.discordapp.com/api/webhooks/123456789012345678/' + 'a'.repeat(24)), true);
    assert.equal(f.Reporter.setWebhook('https://discord.com/api/v10/webhooks/1234567890123456789/' + 'b'.repeat(24)), true, 'a versioned API path is accepted');
    assert.equal(f.Reporter.setWebhook(''), true); assert.equal(f.Reporter.webhook(), '');
  });

  test('a disabled session report never fetches, even long after an interval', () => {
    const f = fixture(); let calls = 0;
    f.win.fetch = () => { calls++; return Promise.resolve({ ok: true, status: 200 }); };
    f.Reporter.setWebhook(SESSION_WEBHOOK);
    f.Reporter.tick(); f.advance(6 * 3600000); f.Reporter.tick();
    assert.equal(calls, 0, 'off by default');
    f.Settings.profile.sessionReport.on = true; f.Reporter.tick();
    f.Settings.profile.sessionReport.on = false; f.advance(6 * 3600000); f.Reporter.tick();
    assert.equal(calls, 0, 'switched off after being armed');
  });

  test('an enabled session report posts one Discord message after one interval', async () => {
    const f = reporterFixture(), calls = [];
    f.win.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => ({ id: '9', channel_id: '8' }) }; };
    f.Reporter.tick(); assert.equal(calls.length, 0, 'the first tick only arms one interval');
    f.advance(3 * 60000); f.Reporter.tick();
    assert.equal(calls.length, 1, 'exactly one request');
    const { url, options } = calls[0];
    assert.equal(options.method, 'POST'); assert.equal(options.mode, 'cors'); assert.equal(options.credentials, 'omit');
    assert.equal(options.headers['Content-Type'], 'application/json'); assert.ok(options.signal);
    assert.ok(url.startsWith(SESSION_WEBHOOK)); assert.ok(url.endsWith('?wait=true'));
    assert.ok(f.timers.some(t => t.ms === 20000), 'a 20 s abort timer is armed');
    const body = JSON.parse(options.body), embed = body.embeds[0], field = name => embed.fields.find(x => x.name === name);
    assert.equal(body.username, 'nixxane bot'); assert.deepEqual(body.allowed_mentions, { parse: [] });
    assert.equal(body.embeds.length, 1); assert.ok(embed.fields.length > 0 && embed.fields.length <= 25);
    assert.equal(embed.color, 0xf1c40f, 'a stopped bot is yellow'); assert.ok(embed.timestamp);
    for (const name of ['Session', 'Character', 'Hunting time', 'XP gained', 'XP / hour', 'Net gold', 'Confirmed kills', 'Deaths', 'Potions used', 'Items picked up', 'SoX found', 'Star / Moon / Sun']) assert.ok(field(name), name);
    assert.equal(field('Session').value, 'Stopped'); assert.equal(field('Character').value, 'Tester · level 40');
    assert.equal(field('Star / Moon / Sun').value, '0 / 0 / 0');
    for (const item of embed.fields) assert.ok(item.value.length > 0 && item.value.length <= 1024, item.name);
    for (const item of embed.fields) assert.equal(item.inline, true, item.name + ' is inline');
    assert.equal(options.body.includes(SESSION_WEBHOOK), false); assert.equal(options.body.includes(SESSION_TOKEN), false, 'the token stays out of the message');
    await flushReporter(f);
    assert.equal(f.Reporter.sending, false); assert.ok(f.Reporter.lastAt > 0); assert.equal(f.Reporter.lastError, '');
    assert.equal(f.notices.length, 0, 'a periodic success makes no toast');
    f.Hunt.running = true; assert.equal(f.Reporter.state(), 'Hunting');
    f.World.ents.get(1).appearanceState = [2, 0, 0]; assert.equal(f.Reporter.state(), 'Dead');
    f.World.gp = null; assert.equal(f.Reporter.state(), 'Out of game');
  });

  test('a session report keeps its interval and never overlaps itself', async () => {
    const f = reporterFixture(); let calls = 0, release;
    f.win.fetch = () => { calls++; return new Promise(done => { release = done; }); };
    f.Reporter.tick(); assert.equal(calls, 0);
    f.advance(3 * 60000); f.Reporter.tick(); assert.equal(calls, 1);
    f.advance(3 * 60000); f.Reporter.tick(); assert.equal(calls, 1, 'a send is already in flight');
    release({ ok: true, status: 200, json: async () => ({}) }); await flushReporter(f);
    f.Reporter.tick(); assert.equal(calls, 1, 'the next interval has not passed yet');
    f.advance(3 * 60000); f.Reporter.tick(); assert.equal(calls, 2);
  });

  test('a 429 reply waits retry_after and keeps session reports on', async () => {
    const f = reporterFixture(); let calls = 0;
    f.win.fetch = async () => { calls++; return { ok: false, status: 429, json: async () => ({ retry_after: 300 }), headers: { get: () => null } }; };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); assert.equal(calls, 1);
    await flushReporter(f);
    assert.equal(f.Reporter.sending, false); assert.equal(f.Settings.profile.sessionReport.on, true);
    assert.match(f.Reporter.status(), /asked to wait/);
    assert.equal(f.Reporter.holdUntil, f.Reporter.nextAt, 'the rate-limit hold owns the next slot');
    f.Reporter.tick(); assert.equal(calls, 1, 'the hold is not pulled in by the next tick');
    f.advance(4 * 60000); f.Reporter.tick(); assert.equal(calls, 1, 'no retry before the five-minute wait');
    f.advance(60000); f.Reporter.tick(); assert.equal(calls, 2, 'exactly one retry once the wait is over');
  });

  test('a refused webhook turns session reports off but keeps the address for editing', async () => {
    const f = reporterFixture();
    f.win.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick();
    await flushReporter(f);
    assert.equal(f.Settings.profile.sessionReport.on, false);
    assert.equal(f.Reporter.webhook(), SESSION_WEBHOOK, 'the address is kept so it can be corrected');
    assert.ok(f.notices.some(n => /refused the webhook/.test(n)));
    assert.ok(f.Log.lines.some(l => l.code === 'session-report-rejected'));
    assert.equal(JSON.stringify([f.notices, f.Log.lines.map(l => l.text)]).includes(SESSION_WEBHOOK), false);
    assert.equal(f.Reporter.status(), 'Off: Discord refused the webhook.');
  });

  test('a failed session report stays on and reports only a short reason', async () => {
    const f = reporterFixture();
    f.win.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick();
    await flushReporter(f);
    assert.equal(f.Settings.profile.sessionReport.on, true);
    assert.ok(f.Log.lines.some(l => l.code === 'session-report-failed'));
    const status = f.Reporter.status();
    assert.match(status, /No answer from Discord/);
    assert.equal(status.includes(SESSION_WEBHOOK), false); assert.equal(status.includes(SESSION_TOKEN), false);
    assert.equal(status.includes('Failed to fetch'), false, 'the raw error is not shown');
    assert.equal(JSON.stringify(f.Log.lines.map(l => l.text)).includes(SESSION_TOKEN), false);
  });

  test('session report status is a short line in every idle state without the address', () => {
    const f = fixture();
    const off = f.Reporter.status(); assert.equal(off, 'Off.');
    f.win.fetch = async () => ({ ok: true, status: 200 });
    f.Settings.profile.sessionReport.on = true;
    assert.equal(f.Reporter.status(), 'No webhook saved.');
    f.Reporter.setWebhook(SESSION_WEBHOOK);
    const idle = f.Reporter.status(); assert.match(idle, /No report sent yet/); assert.match(idle, /Waiting to send/);
    f.Reporter.tick(); f.advance(60000);
    const scheduled = f.Reporter.status(); assert.match(scheduled, /^No report sent yet\. Next in 2:00\.$/);
    for (const text of [off, idle, scheduled]) assert.equal(text.includes(SESSION_WEBHOOK), false);
    f.Reporter.reset(); assert.equal(f.Reporter.nextAt, 0); assert.equal(f.Reporter.lastError, '');
  });

  test('a full backup is named after the character and says when it has no hunting spot', async () => {
    const names = [];
    const doc = { documentElement: { append() {} }, createElement: () => { const a = { style: {}, setAttribute() {}, addEventListener() {}, click() { names.push(a.download); } }; return a; } };
    const f = fixture(doc);
    const realCreate = URL.createObjectURL, blobs = [];
    URL.createObjectURL = blob => { blobs.push(blob); return 'blob:test'; };
    try {
      f.UI.exportBackup();
      assert.equal(names.at(-1), 'nixxane-bot-settings.json');
      assert.match(f.notices.at(-1), /before login/);
      f.Settings.useCharacter('Hero Two'); f.notices.length = 0;
      f.UI.exportBackup();
      assert.equal(names.at(-1), 'nixxane-bot-settings-Hero_Two.json');
      assert.match(f.notices.at(-1), /without a hunting spot: Hero Two/);
      f.Settings.profile.hunt.center = { regionId: 23664, x: 25, y: 116, z: 1165 }; f.notices.length = 0;
      f.UI.exportBackup();
      assert.deepEqual(f.notices, [], 'a backup with a spot needs no warning');
      assert.deepEqual(JSON.parse(await blobs.at(-1).text()).profile.hunt.center, { regionId: 23664, x: 25, y: 116, z: 1165 });
    } finally { URL.createObjectURL = realCreate; }
  });

  test('a saved webhook never appears in shares, backups, diagnostics, the log or activity', async () => {
    const doc = { documentElement: { append() {} }, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, click() {} }) };
    const f = fixture(doc);
    f.World.charName = 'Tester';
    assert.equal(f.Reporter.setWebhook(SESSION_WEBHOOK), true);
    const backupJson = JSON.stringify({ app: 'sro-bot-lean', version: 'test', profile: f.Settings.profile }, null, 2);
    let exported = '';
    const realCreate = URL.createObjectURL;
    URL.createObjectURL = blob => { exported = blob; return 'blob:test'; };
    try { f.UI.exportBackup(); } finally { URL.createObjectURL = realCreate; }
    assert.ok(exported && typeof exported.text === 'function', 'the export produced a blob');
    const surfaces = {
      'share code': f.ProfileShare.text(true),
      'full backup text': f.ProfileShare.text(false),
      profile: JSON.stringify(f.Settings.profile),
      diagnostics: f.Diagnostics.report(),
      backup: backupJson,
      'exported backup': await exported.text(),
      log: JSON.stringify(f.Log.lines),
      activity: JSON.stringify(f.Activity.visible(false)),
    };
    for (const [name, text] of Object.entries(surfaces)) {
      assert.equal(String(text).includes(SESSION_WEBHOOK), false, name + ' must not carry the address');
      assert.equal(String(text).includes(SESSION_TOKEN), false, name + ' must not carry the token');
    }
  });

  test('a rate-limit hold survives a world reset', async () => {
    const f = reporterFixture(); let calls = 0;
    f.win.fetch = async () => { calls++; return { ok: false, status: 429, json: async () => ({ retry_after: 300 }), headers: { get: () => null } }; };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); await flushReporter(f);
    assert.equal(calls, 1); const hold = f.Reporter.holdUntil;
    assert.ok(hold > 0);
    f.bus.emit('reset');
    assert.equal(f.Reporter.nextAt, 0); assert.equal(f.Reporter.holdUntil, hold, 'a reset keeps the hold');
    f.Reporter.tick();
    f.advance(4 * 60000); f.Reporter.tick(); assert.equal(calls, 1, 'no retry before the hold expires');
    f.advance(60000); f.Reporter.tick(); assert.equal(calls, 2, 'reports resume after the hold');
  });

  test('a rate-limit hold survives a failed manual send', async () => {
    const f = reporterFixture(); let calls = 0, mode = 'limit';
    f.win.fetch = () => {
      calls++;
      if (mode === 'limit') return Promise.resolve({ ok: false, status: 429, json: async () => ({ retry_after: 300 }), headers: { get: () => null } });
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); await flushReporter(f);
    assert.equal(calls, 1); const hold = f.Reporter.holdUntil;
    mode = 'fail';
    assert.equal(await f.Reporter.send(true), false);
    assert.equal(calls, 2, 'the manual test still goes out');
    assert.equal(f.Reporter.lastError, 'No answer from Discord');
    assert.equal(f.Reporter.nextAt, hold, 'the failed manual test cannot schedule inside the hold');
    f.advance(4 * 60000); f.Reporter.tick(); assert.equal(calls, 2, 'no tick retry before the hold');
    f.advance(60000); f.Reporter.tick(); assert.equal(calls, 3, 'the next tick after the hold sends');
  });

  test('a refused report switches session reports off, while a server error keeps retrying', async () => {
    const refused = async (status, expected) => {
      const f = reporterFixture();
      f.win.fetch = async () => ({ ok: false, status });
      f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick();
      await flushReporter(f);
      assert.equal(f.Settings.profile.sessionReport.on, false, String(status));
      assert.equal(f.Reporter.lastError, expected, String(status));
      assert.ok(f.notices.some(n => n.includes(expected)), String(status));
      assert.ok(f.Log.lines.some(l => l.code === 'session-report-rejected' && l.text.includes(expected)), String(status));
      assert.equal(f.Reporter.status(), 'Off: ' + expected + '.');
    };
    await refused(400, 'Discord refused the report');
    await refused(403, 'Discord refused the webhook');
    await refused(404, 'Discord refused the webhook');
    const f = reporterFixture(); let calls = 0;
    f.win.fetch = async () => { calls++; return { ok: false, status: 500 }; };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); await flushReporter(f);
    assert.equal(calls, 1); assert.equal(f.Settings.profile.sessionReport.on, true);
    assert.equal(f.Reporter.lastError, 'Discord answered 500');
    f.advance(3 * 60000); f.Reporter.tick(); assert.equal(calls, 2, 'a 5xx retries on the next interval');
  });

  test('a manual session report needs a webhook and never overlaps a send', async () => {
    const f = fixture(); let calls = 0, release;
    f.win.fetch = () => { calls++; return new Promise(done => { release = done; }); };
    f.Settings.profile.sessionReport.on = true;
    assert.equal(await f.Reporter.send(true), false);
    assert.equal(calls, 0); assert.ok(f.notices.some(n => /Save a Discord webhook address/.test(n)));
    f.Reporter.setWebhook(SESSION_WEBHOOK);
    const pending = f.Reporter.send(true);
    assert.equal(calls, 1);
    assert.equal(await f.Reporter.send(true), false, 'the second test does not start');
    assert.equal(calls, 1); assert.ok(f.notices.some(n => /already being sent/.test(n)));
    release({ ok: true, status: 200 });
    assert.equal(await pending, true);
    assert.ok(f.notices.some(n => /Test report sent to Discord/.test(n)));
  });

  test('session reports keep coming out of game and dead, and say so', async () => {
    const out = reporterFixture(), seen = [];
    out.win.fetch = async (url, options) => { seen.push(JSON.parse(options.body)); return { ok: true, status: 200 }; };
    out.World.gp = null;
    out.Reporter.tick(); out.advance(3 * 60000); out.Reporter.tick(); await flushReporter(out);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].embeds[0].fields.find(x => x.name === 'Session').value, 'Out of game');
    const dead = reporterFixture(), deadSeen = [];
    dead.win.fetch = async (url, options) => { deadSeen.push(JSON.parse(options.body)); return { ok: true, status: 200 }; };
    dead.World.ents.get(1).appearanceState = [2, 0, 0];
    dead.Reporter.tick(); dead.advance(3 * 60000); dead.Reporter.tick(); await flushReporter(dead);
    assert.equal(deadSeen.length, 1);
    assert.equal(deadSeen[0].embeds[0].fields.find(x => x.name === 'Session').value, 'Dead');
  });

  test('a very long character name is capped in the report', async () => {
    const f = reporterFixture(); let body;
    f.World.charName = 'N'.repeat(300);
    f.win.fetch = async (url, options) => { body = JSON.parse(options.body); return { ok: true, status: 200 }; };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); await flushReporter(f);
    assert.equal(body.embeds.length, 1);
    const embed = body.embeds[0], serialised = JSON.stringify(body);
    assert.ok(embed.title.length <= 256, 'title length ' + embed.title.length);
    for (const item of embed.fields) assert.ok(item.value.length <= 1024, item.name);
    assert.ok(serialised.length < 6000, 'serialised message length ' + serialised.length);
  });

  test('a poisoned webhook value in storage is never used', () => {
    const f = fixture(); let calls = 0;
    f.win.fetch = () => { calls++; return Promise.resolve({ ok: true, status: 200 }); };
    f.storage.set('sroBotLean:v1:sessionWebhook', JSON.stringify('https://evil.example/hook'));
    assert.equal(f.Reporter.webhook(), '');
    f.Settings.profile.sessionReport.on = true;
    f.Reporter.tick(); f.advance(6 * 3600000); f.Reporter.tick();
    assert.equal(calls, 0);
    assert.equal(f.Reporter.status(), 'No webhook saved.');
  });

  test('an enabled report with no webhook never posts', () => {
    const f = fixture(); let calls = 0;
    f.win.fetch = () => { calls++; return Promise.resolve({ ok: true, status: 200 }); };
    f.Settings.profile.sessionReport.on = true;
    f.Reporter.tick(); f.advance(6 * 3600000); f.Reporter.tick();
    assert.equal(calls, 0);
  });

  test('a disable and re-enable during a rate-limit hold cannot post early', async () => {
    const f = reporterFixture(); let calls = 0;
    f.win.fetch = async () => { calls++; return { ok: false, status: 429, json: async () => ({ retry_after: 300 }), headers: { get: () => null } }; };
    f.Reporter.tick(); f.advance(3 * 60000); f.Reporter.tick(); await flushReporter(f);
    assert.equal(calls, 1); const hold = f.Reporter.holdUntil;
    f.Settings.profile.sessionReport.on = false;
    f.Reporter.tick();
    assert.equal(f.Reporter.nextAt, 0); assert.equal(f.Reporter.holdUntil, hold, 'a disable keeps the hold');
    f.Settings.profile.sessionReport.on = true; f.Reporter.tick();
    f.advance(4 * 60000); f.Reporter.tick(); assert.equal(calls, 1, 'no post while the hold is active');
    f.advance(60000); f.Reporter.tick(); assert.equal(calls, 2, 'the hold still ends when Discord said');
  });

  // ---- Live dashboard (lean-live.js) ----
  const LIVE_URL = 'https://nix-live.example.workers.dev';
  const LIVE_CODE = 'LiveCode0123456789abcdef';
  function liveFixture() {
    const f = fixture();
    f.Settings.profile.live.on = true;
    f.World.charName = 'Tester'; f.World.gp.progression.level = 40;
    assert.equal(f.Live.setChannel(LIVE_URL, LIVE_CODE), true);
    return f;
  }
  async function flushLive(f) { for (let n = 0; n < 50 && f.Live.sending; n++) await Promise.resolve(); }
  const liveReply = (status, extra = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => ({}), headers: { get: () => null }, ...extra });
  const livePair = (url, code) => '#nixlive=' + Buffer.from(url).toString('base64url') + ':' + code;
  // A window with a fragment and a history that records how the address bar was rewritten.
  function livePage(f, hash) {
    const rewrites = [];
    f.win.location = { hash, pathname: '/play', search: '?x=1' };
    f.win.history = { replaceState: (...args) => { rewrites.push(args); f.win.location.hash = ''; } };
    f.win.atob = atob;
    return rewrites;
  }

  test('the live dashboard is off by default, every 10 seconds, and its settings survive a profile reload', () => {
    const f = fixture();
    assert.deepEqual(plain(f.Settings.profile.live), { on: false, seconds: 10, control: false, reload: false });
    const saved = plain(f.Settings.profile); saved.live = { on: true, seconds: 7, control: true };
    assert.deepEqual(plain(f.botProfile(JSON.parse(JSON.stringify(saved))).live), { on: true, seconds: 7, control: true, reload: false }, 'Start and Stop allowed before does not allow Reload');
    assert.equal(f.botProfile({ live: { control: 'yes' } }).live.control, false, 'only true allows Start and Stop');
    assert.equal(f.botProfile({ live: { reload: 'yes' } }).live.reload, false, 'only true allows Reload');
    assert.equal(f.botProfile({ live: { reload: true } }).live.reload, true);
  });

  test('a Start or Stop from the dashboard acts only when allowed, and Start only while the bot is stopped', () => {
    const f = liveFixture();
    assert.equal(f.Live.command('stop'), false, 'not allowed: ignored');
    f.Hunt.running = true; f.Live.command('stop'); assert.equal(f.Hunt.running, true);
    f.Settings.profile.live.control = true;
    for (const junk of [undefined, '', 'reload', 'RELOAD', 'STOP', { cmd: 'stop' }]) assert.equal(f.Live.command(junk), false, String(junk));
    assert.equal(f.Hunt.running, true);
    assert.equal(f.Live.command('start'), false, 'already running: a late Start never stops it');
    assert.equal(f.Hunt.running, true);
    assert.equal(f.Live.command('stop'), true);
    assert.equal(f.Hunt.running, false);
    assert.equal(f.RunIntent.stopped(), true, 'the same as Stop all: auto-start stays off');
    assert.equal(f.Live.command('start'), true);
    assert.equal(f.Hunt.running, true);
    assert.equal(f.Log.lines.filter(e => /from the live dashboard/.test(e.text)).length, 2, 'both land in the log');
    assert.ok(f.Live.snapshot().log.some(e => /Started from the live dashboard/.test(e.text)), 'and on the dashboard feed');
  });

  test('a Reload from the dashboard needs its own switch, never hits a character in the game, and brings the character back', () => {
    const f = liveFixture(); let reloads = 0;
    f.Reconnect.doReload = () => { reloads++; };
    f.World.charName = 'Tester'; f.Hunt.running = true; f.Reconnect.snapshot();
    f.Settings.profile.live.control = true;
    assert.equal(f.Live.command('reload'), false, 'Start and Stop allowed is not Reload allowed');
    f.Settings.profile.live.reload = true;
    assert.equal(f.Live.snapshot().reload, true, 'the report says the dashboard may reload it');
    assert.equal(f.Live.command('reload'), false, 'in the game: a healthy page is never reloaded'); assert.equal(reloads, 0);
    f.World.inWorld = () => false;
    assert.equal(f.Live.command('reload'), true); assert.equal(reloads, 1);
    assert.ok(f.Log.lines.some(e => e.text === 'Reloading the page from the live dashboard.'));
    const pending = JSON.parse(f.storage.get('sro-lean-reload')).pending;
    assert.deepEqual([pending.character, pending.hunting, pending.why], ['Tester', true, 'dashboard']);
    f.Reconnect.restore();
    assert.ok(f.Log.lines.some(e => e.text === 'Page reloaded from the live dashboard; restoring Tester.'));
    assert.deepEqual([f.Reconnect.intent.character, f.Reconnect.intent.hunting], ['Tester', true]);
    assert.equal(f.Live.command('reload'), false, 'a second Reload while the reloaded page logs back in is ignored'); assert.equal(reloads, 1);
    f.advance(f.Live.RELOAD_GUARD_MS + 1000);
    assert.equal(f.Reconnect.intent?.reloaded, true, 'still not back in the game (the server is still down)');
    assert.equal(f.Live.command('reload'), true, 'a page that never got back in can be reloaded again'); assert.equal(reloads, 2);
  });

  test('a Reload from the dashboard after the automatic reloads gave up, or after a long outage, still brings the character back', () => {
    const f = liveFixture(); let reloads = 0;
    f.Reconnect.doReload = () => { reloads++; };
    f.Settings.profile.live.reload = true; f.World.inWorld = () => false;
    f.storage.set('sro-lean-reload', JSON.stringify({ snap: { character: 'Tester', hunting: true, at: 1 }, reloads: { count: 9, first: 1, last: 2 } }));
    assert.equal(f.Reconnect.reloadPage(), false, 'the automatic reload has given up');
    assert.equal(f.Live.command('reload'), true); assert.equal(reloads, 1);
    const saved = JSON.parse(f.storage.get('sro-lean-reload'));
    assert.equal(saved.reloads.count, 1, 'a new streak, so the next automatic reload neither gives up nor waits twice as long');
    assert.ok(saved.reloads.first > 1);
    f.Reconnect.restore();
    assert.deepEqual([f.Reconnect.intent.character, f.Reconnect.intent.hunting], ['Tester', true], 'from the old snapshot');
  });

  test('a report answered with a command runs it; a 204 or a broken answer runs nothing', async () => {
    const f = liveFixture(); f.Settings.profile.live.control = true; f.Hunt.running = true;
    const replies = [liveReply(204), liveReply(200, { json: async () => { throw Error('not json'); } }), liveReply(200, { json: async () => ({ cmd: 'stop' }) })];
    const bodies = [];
    f.win.fetch = async (url, options) => { bodies.push(JSON.parse(options.body)); return replies.shift(); };
    assert.equal(await f.Live.send(false), true); assert.equal(f.Hunt.running, true);
    assert.equal(await f.Live.send(false), true); assert.equal(f.Hunt.running, true);
    assert.equal(await f.Live.send(false), true); assert.equal(f.Hunt.running, false, 'the third answer carried a Stop');
    assert.deepEqual(bodies.map(b => [b.active, b.control]), [[true, true], [true, true], [true, true]], 'the report says what the dashboard may do');
    f.Settings.profile.live.control = false;
    assert.deepEqual([f.Live.snapshot().active, f.Live.snapshot().control], [false, false]);
  });

  test('live seconds are pulled into 3 to 60 and anything that is not a whole number is the default', () => {
    const f = fixture();
    for (const [given, wanted] of [[2, 3], [0, 3], [-5, 3], [61, 60], [9999, 60], [3, 3], [60, 60], [2.5, 10], ['x', 10], [null, 10], [undefined, 10], ['20', 10]]) {
      assert.equal(f.botProfile({ live: { on: true, seconds: given } }).live.seconds, wanted, String(given));
    }
    assert.equal(f.botProfile({ live: { on: 'yes', seconds: 5 } }).live.on, false, 'only true switches it on');
    f.Settings.profile.live.seconds = 0.5;
    assert.equal(f.Live.intervalMs(), 3000, 'an edited profile still never posts faster than every 3 seconds');
    f.Settings.profile.live.seconds = 'x';
    assert.equal(f.Live.intervalMs(), 10000);
  });

  test('the hub address and code are validated before they replace the saved ones', () => {
    const f = fixture();
    assert.equal(f.Live.channel(), null);
    assert.equal(f.Live.setChannel(LIVE_URL, LIVE_CODE), true);
    assert.deepEqual(plain(f.Live.channel()), { url: LIVE_URL, code: LIVE_CODE });
    for (const bad of ['http://nix-live.example.workers.dev', 'https://nix-live.example.workers.dev/pair/x', 'https://nix-live.example.workers.dev/?a=1',
      'https://user:pw@nix-live.example.workers.dev', 'https://nix-live.example.workers.dev:99999', 'https://', 'https://.', 'https://-bad', 'ftp://x.example',
      'https://exa mple.com', 'javascript:alert(1)', '', 'nix-live.example.workers.dev']) assert.equal(f.Live.setChannel(bad, LIVE_CODE), false, bad);
    for (const bad of ['', 'short', 'has space 0123456789abcdef', 'x'.repeat(65), 'bad/char/0123456789abcd']) assert.equal(f.Live.setChannel(LIVE_URL, bad), false, bad);
    assert.deepEqual(plain(f.Live.channel()), { url: LIVE_URL, code: LIVE_CODE }, 'a rejected value keeps the old one');
    assert.equal(f.Live.setChannel('  https://hub.example.com:8443/  ', ' ' + LIVE_CODE + ' '), true);
    assert.deepEqual(plain(f.Live.channel()), { url: 'https://hub.example.com:8443', code: LIVE_CODE }, 'trimmed, slash dropped, port kept');
    f.Live.clearChannel(); assert.equal(f.Live.channel(), null);
  });

  test('the panel field takes a pair link or a bare address', () => {
    const f = fixture();
    assert.deepEqual(plain(f.Live.parseInput(LIVE_URL + '/pair/' + LIVE_CODE)), { url: LIVE_URL, code: LIVE_CODE });
    assert.deepEqual(plain(f.Live.parseInput(' ' + LIVE_URL + '/pair/' + LIVE_CODE + '/ ')), { url: LIVE_URL, code: LIVE_CODE });
    assert.deepEqual(plain(f.Live.parseInput('https://hub.example.com:8443/pair/' + LIVE_CODE)), { url: 'https://hub.example.com:8443', code: LIVE_CODE });
    assert.deepEqual(plain(f.Live.parseInput(LIVE_URL)), { url: LIVE_URL, code: '' });
    assert.deepEqual(plain(f.Live.parseInput(LIVE_URL + '/')), { url: LIVE_URL, code: '' });
    for (const bad of ['', '  ', 'http://hub.example.com/pair/' + LIVE_CODE, LIVE_URL + '/pair/short', LIVE_URL + '/other/' + LIVE_CODE,
      'https://u:p@hub.example.com/pair/' + LIVE_CODE, 'not a url', LIVE_URL + '/pair/' + LIVE_CODE + '/more']) assert.equal(f.Live.parseInput(bad), null, bad);
  });

  test('a corrupted or hand-edited stored hub is never used and nothing is fetched', () => {
    let calls = 0;
    for (const stored of [{ url: 'http://evil.example', code: LIVE_CODE }, { url: 'https://evil.example/steal', code: LIVE_CODE }, { url: LIVE_URL, code: 'x' },
      { url: LIVE_URL }, 'https://evil.example', 42, null, [LIVE_URL, LIVE_CODE]]) {
      const f = fixture();
      f.win.fetch = () => { calls++; return Promise.resolve(liveReply(204)); };
      f.storage.set('sroBotLean:v1:liveChannel', JSON.stringify(stored));
      f.World.charName = 'Tester';
      f.Settings.profile.live.on = true;
      assert.equal(f.Live.channel(), null, JSON.stringify(stored));
      f.Live.tick(); f.advance(6 * 3600000); f.Live.tick();
      assert.equal(f.Live.status(), 'No hub saved.');
    }
    assert.equal(calls, 0);
  });

  test('a disabled live dashboard never fetches, even long after an interval', () => {
    const f = liveFixture(); let calls = 0;
    f.win.fetch = () => { calls++; return Promise.resolve(liveReply(204)); };
    f.Settings.profile.live.on = false;
    f.Live.tick(); f.advance(6 * 3600000); f.Live.tick();
    f.Settings.profile.live.on = true; delete f.win.fetch;
    f.Live.tick(); f.advance(6 * 3600000); f.Live.tick();
    assert.equal(calls, 0);
    assert.equal(f.Live.status(), 'This browser cannot send reports.');
  });

  test('an enabled live dashboard posts one snapshot after one interval, in the shape the hub reads', async () => {
    const f = liveFixture(); const calls = [];
    f.Stats.levels = { 40: { expRequired: '1000' } }; f.World.gp.progression.experience = '250';
    f.win.fetch = (url, options) => { calls.push({ url, options }); return Promise.resolve(liveReply(204)); };
    f.Live.tick(); assert.equal(calls.length, 0, 'the first tick only arms one interval');
    f.advance(9000); f.Live.tick(); assert.equal(calls.length, 0);
    f.advance(1000); f.Live.tick(); await flushLive(f);
    assert.equal(calls.length, 1);
    const { url, options } = calls[0];
    assert.equal(url, LIVE_URL + '/report');
    assert.equal(options.method, 'POST'); assert.equal(options.mode, 'cors'); assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer'); assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['X-Code'], LIVE_CODE); assert.equal(options.headers['Content-Type'], 'application/json');
    assert.ok(options.signal, 'a request that never answers is cut off');
    const body = JSON.parse(options.body);
    assert.equal(body.name, 'Tester'); assert.equal(body.level, 40); assert.equal(body.xpPct, 25); assert.equal(body.bot, f.Live.snapshot().bot);
    for (const key of ['hp', 'mp', 'inWorld', 'dead', 'running', 'state', 'note', 'pos', 'stats', 'log']) assert.ok(key in body, key);
    assert.equal(f.Live.sending, false); assert.ok(f.Live.lastAt > 0); assert.equal(f.Live.lastError, '');
    assert.match(f.Live.status(), /^Last report 0 s ago\. Next in 0:10\.$/);
  });

  test('a live snapshot never reports more than 100 % when the vitals maximum is stale', () => {
    const f = liveFixture();
    // The game keeps the last maximum: the gauge (1150) passed the stale vitals maximum (1000) after a buff; the stats packet is current.
    f.World.gp.vitals = [{ gid: 1, hp: 1150, mp: 470, maxHp: 1000, maxMp: 400 }];
    f.World.gp.progression.stats = { maxHp: 1300, maxMp: 600 };
    assert.ok(f.World.me().hpPct > 100, 'the bot helper itself reads the stale maximum');
    let snap = f.Live.snapshot();
    assert.equal(snap.hp, 88); assert.equal(snap.mp, 78);
    assert.deepEqual([snap.hpNow, snap.hpMax, snap.mpNow, snap.mpMax], [1150, 1300, 470, 600]);
    // Neither maximum can hold the gauge: it is full, never above.
    f.World.gp.progression.stats = { maxHp: 900, maxMp: 300 };
    snap = f.Live.snapshot();
    assert.equal(snap.hp, 100); assert.equal(snap.mp, 100); assert.equal(snap.hpMax, 1150);
    // A normal row is untouched.
    f.World.gp.vitals = [{ gid: 1, hp: 500, mp: 100, maxHp: 1000, maxMp: 400 }];
    snap = f.Live.snapshot(); assert.equal(snap.hp, 50); assert.equal(snap.mp, 25);
  });

  test('a live feed keeps what the bot did and drops asset noise, panel toasts and its own dashboard notes', () => {
    const f = liveFixture();
    f.Log.lines.length = 0;
    f.Activity.emit({ category: 'assets', code: 'legacy-message', level: 'warn', text: 'Skill icon unavailable: /assets/x.png (not found in the game packs)' });
    f.UI.panelToast('That is not an HTTPS hub address or pair link.', 'warn');
    f.Activity.emit({ category: 'settings', code: 'capture-changed', text: 'Detailed command capture stopped.' });
    f.Activity.emit({ category: 'session', code: 'live-failed', level: 'warn', text: 'Live dashboard report failed: No answer from the hub.' });
    f.Activity.emit({ category: 'engine', code: 'legacy-message', text: 'Something internal.' });
    f.Activity.emit({ category: 'loot', code: 'pickup-confirmed', text: 'Inventory gain observed for pickup 1.' });
    f.Activity.emit({ category: 'session', code: 'session-start', text: 'Session 1 started; bot.' });
    f.Activity.emit({ category: 'reconnect', code: 'legacy-message', text: 'Reconnecting.' });
    f.Activity.emit({ category: 'town', code: 'town-arrival', text: 'Town arrival verified; beginning services.' });
    f.Activity.emit({ category: 'potion', code: 'potion-summary', text: '3 potion consumptions observed.' });
    // A toast that happens to read like a kill must still be dropped: the tag decides, not the wording.
    f.UI.panelToast('Attack target selected.', 'info');
    assert.deepEqual(plain(f.Log.lines.filter(e => e.source === 'toast').map(e => e.text)), ['That is not an HTTPS hub address or pair link.', 'Attack target selected.']);
    f.Activity.userMessage = e => e.code;
    assert.deepEqual(plain(f.Live.snapshot().log.map(e => e.text)), ['pickup-confirmed', 'session-start', 'legacy-message', 'town-arrival', 'potion-summary']);
  });

  test('live session totals are numbers (0) before any hunt and null only when unreadable', () => {
    const f = liveFixture();
    let snap = f.Live.snapshot();
    assert.deepEqual(plain(snap.session), { xp: 0, xpPerHour: 0, gold: 0, kills: 0, deaths: 0, potions: 0, items: 0, seconds: 0, startedAt: null });
    assert.equal(snap.stats.xp, '0'); assert.equal(snap.stats.rate, '0'); assert.equal(snap.stats.gold, '0');
    // Tracked but the game never gave an XP/gold reading: unknown, not zero.
    f.Stats.startedAt = 1700000000000; f.Stats.session.ms = 60000;
    snap = f.Live.snapshot();
    assert.equal(snap.session.xp, null); assert.equal(snap.session.gold, null); assert.equal(snap.session.xpPerHour, null);
    assert.equal(snap.session.startedAt, 1700000000000); assert.equal(snap.stats.xp, '—');
    f.Stats.xpKnown = f.Stats.goldKnown = true; f.Stats.session.xp = 500n; f.Stats.session.gold = -20n;
    snap = f.Live.snapshot();
    assert.equal(snap.session.xp, 500); assert.equal(snap.session.xpPerHour, 30000); assert.equal(snap.session.gold, -20); assert.equal(snap.session.seconds, 60);
    JSON.stringify(snap);
  });

  test('a live snapshot carries the current target and the saved hunting spot when they exist', () => {
    const f = liveFixture();
    let snap = f.Live.snapshot();
    assert.equal(snap.target, null);
    f.Settings.profile.hunt.center = { regionId: 25000, x: 10.4, y: 0, z: -3.6 };
    assert.deepEqual(plain(f.Live.snapshot().hunt), { region: 25000, x: 10, z: -4, radius: f.Settings.profile.hunt.radius });
    f.World.target = () => ({ name: 'Yeti' });
    assert.equal(f.Live.snapshot().target, 'Yeti');
  });

  test('a live snapshot carries the SoX ring and the nearby players', () => {
    const f = liveFixture();
    f.Sound.play = () => true;
    f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
    f.Hunt.start();
    f.Stats.pickup({ ref: 901, name: 'Sword', gold: false, petGid: 0, before: 0 });
    f.World.ents.set(6, { gid: 6, kind: 'player', name: 'Stranger', regionId: 1, x: 130, y: 0, z: 100 });
    const snap = f.Live.snapshot();
    assert.equal(Array.isArray(snap.sox), true);
    assert.deepEqual(plain(snap.sox[0]), { name: 'Sword', tier: 1, at: f.Stats.soxList[0].at });
    assert.equal(typeof snap.nearby, 'object');
    assert.equal(typeof snap.nearby.total, 'number');
    assert.equal(Array.isArray(snap.nearby.players), true);
    assert.ok(snap.nearby.attacker === null || typeof snap.nearby.attacker === 'string');
    assert.deepEqual(plain(snap.nearby.players), [{ name: 'Stranger', m: 3 }]);
  });

  test('a live snapshot uses the bot wording, drops routine targeting, marks repeats and keeps twelve lines', () => {
    const f = liveFixture();
    f.Log.lines.length = 0;
    f.Log.lines.push({ at: 1, level: 'cmd', text: 'hidden command' },
      { at: 2, level: 'info', code: 'target-selected', text: 'Selected target 1.' },
      { at: 3, level: 'warn', code: 'target-selected', text: 'Targeting Yeti, it is attacking you.' },
      { at: 4, lastAt: 9, level: 'info', code: 'pickup-confirmed', text: 'Inventory gain observed for pickup 366883.', repeatCount: 3 });
    for (let i = 0; i < 20; i++) f.Log.lines.push({ at: 10 + i, level: 'info', text: 'line ' + i });
    const lines = f.Live.snapshot().log;
    assert.equal(lines.length, 12); assert.equal(lines.at(-1).text, 'line 19');
    assert.ok(lines.every(e => e.level !== 'cmd'));
    f.Log.lines.length = 0;
    f.Log.lines.push({ at: 2, level: 'info', code: 'target-selected', text: 'Selected target 1.' }, { at: 3, level: 'warn', code: 'target-selected', text: 'Targeting Yeti.' },
      { at: 4, lastAt: 9, level: 'info', code: 'pickup-confirmed', text: 'Inventory gain observed for pickup 366883.', repeatCount: 3 });
    f.Activity.userMessage = e => e.code === 'pickup-confirmed' ? 'Picked up Dagger.' : e.text;
    assert.deepEqual(plain(f.Live.snapshot().log), [{ at: 3, level: 'warn', text: 'Targeting Yeti.' }, { at: 9, level: 'info', text: 'Picked up Dagger. ×3' }]);
    f.Activity.userMessage = () => { throw Error('renamed'); };
    assert.equal(f.Live.snapshot().log[1].text, 'Inventory gain observed for pickup 366883. ×3', 'a broken wording helper does not take the stats down');
    f.World.gp.progression.experience = 250n;
    JSON.stringify(f.Live.snapshot()); // sendable: no BigInt
    f.World.charName = '';
    assert.equal(f.Live.snapshot(), null, 'no character yet');
  });

  test('a live report keeps its interval and never overlaps itself', async () => {
    const f = liveFixture(); let calls = 0, release;
    f.win.fetch = () => { calls++; return new Promise(done => { release = done; }); };
    f.Live.tick(); f.advance(10000); f.Live.tick(); assert.equal(calls, 1);
    f.advance(10000); f.Live.tick(); assert.equal(calls, 1, 'a send is already in flight');
    release(liveReply(204)); await flushLive(f);
    f.Live.tick(); assert.equal(calls, 1, 'the next interval has not passed yet');
    f.advance(10000); f.Live.tick(); assert.equal(calls, 2);
    f.Settings.profile.live.seconds = 3; f.Live.tick();
    f.advance(3000); f.Live.tick(); assert.equal(calls, 2, 'the second send is still in flight');
  });

  test('lowering the live interval takes effect on the next tick', async () => {
    const f = liveFixture(); let calls = 0;
    f.win.fetch = () => { calls++; return Promise.resolve(liveReply(204)); };
    f.Settings.profile.live.seconds = 60;
    f.Live.tick(); f.Settings.profile.live.seconds = 5;
    f.Live.tick(); f.advance(5000); f.Live.tick(); await flushLive(f);
    assert.equal(calls, 1);
  });

  test('a live 429 waits for the hub, survives a world reset and a switch off and on, and keeps the dashboard on', async () => {
    const f = liveFixture(); let calls = 0;
    f.win.fetch = async () => { calls++; return liveReply(429, { headers: { get: name => name === 'Retry-After' ? '300' : null } }); };
    f.Live.tick(); f.advance(10000); f.Live.tick(); await flushLive(f);
    assert.equal(calls, 1); const hold = f.Live.holdUntil;
    assert.ok(hold > 0); assert.equal(f.Settings.profile.live.on, true);
    assert.match(f.Live.status(), /Hub asked to wait 300 s/);
    assert.equal(f.Live.holdUntil, f.Live.nextAt, 'the hold owns the next slot');
    f.bus.emit('reset');
    assert.equal(f.Live.nextAt, 0); assert.equal(f.Live.holdUntil, hold, 'a reset keeps the hold');
    f.Live.tick(); f.advance(100000); f.Live.tick(); assert.equal(calls, 1);
    f.Settings.profile.live.on = false; f.Live.tick();
    assert.equal(f.Live.nextAt, 0); assert.equal(f.Live.holdUntil, hold, 'a switch off keeps the hold');
    f.Settings.profile.live.on = true; f.Live.tick();
    f.advance(150000); f.Live.tick(); assert.equal(calls, 1, 'still held after switching back on');
    f.advance(60000); f.Live.tick(); assert.equal(calls, 2, 'exactly one retry once the wait is over');
  });

  test('a live 429 without a Retry-After header falls back to retry_after in the body, then to a minute, within 1 to 900 s', async () => {
    for (const [body, header, seconds] of [[{ retry_after: 120 }, null, 120], [{}, null, 60], [{ retry_after: 5000 }, null, 900], [{}, '0', 60], [{ retry_after: 0.1 }, null, 1]]) {
      const f = liveFixture();
      f.win.fetch = async () => liveReply(429, { json: async () => body, headers: { get: () => header } });
      f.Live.tick(); f.advance(10000); f.Live.tick(); await flushLive(f);
      assert.match(f.Live.status(), new RegExp('Hub asked to wait ' + seconds + ' s'), JSON.stringify([body, header]));
    }
  });

  test('a hub that refuses the code switches the dashboard off but keeps the values for correction', async () => {
    for (const status of [401, 403, 404]) {
      const f = liveFixture(); let calls = 0;
      f.win.fetch = async () => { calls++; return liveReply(status); };
      f.Live.tick(); f.advance(10000); f.Live.tick(); await flushLive(f);
      assert.equal(calls, 1);
      assert.equal(f.Settings.profile.live.on, false, String(status));
      assert.deepEqual(plain(f.Live.channel()), { url: LIVE_URL, code: LIVE_CODE }, 'kept so it can be corrected');
      assert.ok(f.notices.some(n => /Hub refused the code/.test(n)));
      assert.ok(f.Log.lines.some(l => l.code === 'live-rejected'));
      assert.equal(f.Live.status(), 'Off: Hub refused the code.');
      f.advance(6 * 3600000); f.Live.tick(); assert.equal(calls, 1, 'no more attempts');
    }
    const f = liveFixture();
    f.win.fetch = async () => liveReply(413);
    f.Live.tick(); f.advance(10000); f.Live.tick(); await flushLive(f);
    assert.equal(f.Settings.profile.live.on, false); assert.equal(f.Live.status(), 'Off: Hub refused the report.');
  });

  test('a live server error or no answer keeps the dashboard on and retries only on the next interval', async () => {
    for (const fetcher of [async () => liveReply(500), () => Promise.reject(new TypeError('Failed to fetch')), async () => liveReply(503)]) {
      const f = liveFixture(); let calls = 0;
      f.win.fetch = (...args) => { calls++; return fetcher(...args); };
      f.Live.tick(); f.advance(10000); f.Live.tick(); await flushLive(f);
      assert.equal(calls, 1); assert.equal(f.Settings.profile.live.on, true);
      assert.ok(f.Log.lines.some(l => l.code === 'live-failed'));
      f.advance(5000); f.Live.tick(); assert.equal(calls, 1, 'not retried early');
      f.advance(5000); f.Live.tick(); await flushLive(f); assert.equal(calls, 2, 'retried on the next interval');
      const status = f.Live.status();
      assert.match(status, /Last report failed: (Hub answered 5\d\d|No answer from the hub)/);
      assert.equal(status.includes('Failed to fetch'), false, 'the raw error is not shown');
    }
  });

  test('a manual live report needs a hub and a character, and never overlaps a send', async () => {
    const f = liveFixture(); let calls = 0, release;
    f.win.fetch = () => { calls++; return new Promise(done => { release = done; }); };
    f.Live.clearChannel();
    assert.equal(await f.Live.send(true), false); assert.equal(calls, 0); assert.ok(f.notices.some(n => /hub address and code/.test(n)));
    f.Live.setChannel(LIVE_URL, LIVE_CODE); f.World.charName = '';
    assert.equal(await f.Live.send(true), false); assert.equal(calls, 0); assert.ok(f.notices.some(n => /No character/.test(n)));
    f.World.charName = 'Tester';
    const first = f.Live.send(true); assert.equal(calls, 1);
    assert.equal(await f.Live.send(true), false); assert.equal(calls, 1, 'a second test while one is in flight');
    release(liveReply(204)); assert.equal(await first, true);
    assert.ok(f.notices.some(n => /Test report sent/.test(n)));
  });

  test('live reports keep coming while the bot is stopped, dead or out of the game', async () => {
    const f = liveFixture(); const bodies = [];
    f.win.fetch = async (url, options) => { bodies.push(JSON.parse(options.body)); return liveReply(204); };
    f.Live.tick();
    f.advance(10000); f.Live.tick(); await flushLive(f);
    f.Hunt.running = true; f.advance(10000); f.Live.tick(); await flushLive(f);
    f.World.ents.get(1).appearanceState = [2, 0, 0]; f.advance(10000); f.Live.tick(); await flushLive(f);
    assert.deepEqual(bodies.map(b => [b.running, b.dead]), [[false, false], [true, false], [true, true]]);
  });

  test('the hub address and code never appear in shares, backups, diagnostics, the log, toasts or activity', async () => {
    const doc = { documentElement: { append() {} }, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, click() {} }) };
    const f = fixture(doc);
    f.World.charName = 'Tester'; f.Settings.profile.live.on = true;
    assert.equal(f.Live.setChannel(LIVE_URL, LIVE_CODE), true);
    // Go through every path that writes a line or a toast: failure, refusal, rate limit, pairing.
    const replies = [liveReply(500), liveReply(429), liveReply(404)];
    f.win.fetch = async () => replies.shift() || liveReply(204);
    for (let n = 0; n < 3; n++) { f.advance(1000000); f.Live.holdUntil = 0; f.Live.nextAt = 0; f.Settings.profile.live.on = true; await f.Live.send(true); }
    livePage(f, livePair('https://other.example.com', 'OtherCode0123456789abcdef')); f.Live.begin(); f.Live.cancelPairing();
    const backupJson = JSON.stringify({ app: 'sro-bot-lean', version: 'test', profile: f.Settings.profile }, null, 2);
    let exported = '';
    const realCreate = URL.createObjectURL;
    URL.createObjectURL = blob => { exported = blob; return 'blob:test'; };
    try { f.UI.exportBackup(); } finally { URL.createObjectURL = realCreate; }
    assert.ok(exported && typeof exported.text === 'function', 'the export produced a blob');
    const surfaces = {
      'share code': f.ProfileShare.text(true), 'full backup text': f.ProfileShare.text(false), profile: JSON.stringify(f.Settings.profile),
      diagnostics: f.Diagnostics.report(), backup: backupJson, 'exported backup': await exported.text(),
      log: JSON.stringify(f.Log.lines), activity: JSON.stringify(f.Activity.visible(false)), toasts: JSON.stringify(f.notices),
      status: f.Live.status(),
    };
    const secrets = [LIVE_URL, 'nix-live.example', LIVE_CODE, 'other.example.com', 'OtherCode0123456789abcdef', Buffer.from(LIVE_URL).toString('base64url')];
    for (const [name, text] of Object.entries(surfaces)) for (const secret of secrets) assert.equal(String(text).includes(secret), false, name + ' must not carry ' + secret);
    assert.ok(f.Log.lines.some(l => l.code === 'live-failed'), 'the failure paths did write log lines');
  });

  test('the live module is not exposed on window.SROLean', () => {
    // boot() cannot run in this harness, so the exported object literal is read from the built script.
    const exposed = source.match(/W\.SROLean = \{([^\n]*)/)[1];
    assert.equal(/\bLive\b/.test(exposed), false);
  });

  test('a pairing link asks first: nothing is stored until Pair, and the fragment is cleared', () => {
    const f = fixture(); const hub = 'https://my-hub.example.workers.dev:8443';
    const rewrites = livePage(f, livePair(hub, LIVE_CODE));
    assert.equal(f.Live.begin(), true);
    assert.deepEqual(plain(f.Live.pending), { url: hub, code: LIVE_CODE });
    assert.deepEqual(plain(rewrites), [[null, '', '/play?x=1']], 'the fragment is gone, the rest of the address is kept');
    assert.equal(f.Live.channel(), null); assert.equal(f.Settings.profile.live.on, false);
    assert.equal([...f.storage.keys()].some(k => /liveChannel/.test(k)), false, 'nothing in storage before the click');
    assert.ok(f.notices.some(n => /Pair request/.test(n)));
    f.advance(6 * 3600000); f.Live.tick();
    assert.equal(f.Live.confirmPairing(), true);
    assert.equal(f.Live.pending, null);
    assert.deepEqual(plain(f.Live.channel()), { url: hub, code: LIVE_CODE });
    assert.equal(f.Settings.profile.live.on, true, 'pairing is the player agreeing to send');
    assert.equal(f.Live.confirmPairing(), false, 'a second click has nothing to confirm');
  });

  test('cancelling a pairing link stores nothing', () => {
    const f = fixture();
    const rewrites = livePage(f, livePair('https://my-hub.example.workers.dev', LIVE_CODE));
    f.Live.begin(); f.Live.cancelPairing();
    assert.equal(f.Live.pending, null); assert.equal(f.Live.channel(), null); assert.equal(rewrites.length, 1);
    assert.equal(f.Live.confirmPairing(), false);
    assert.equal(f.Live.channel(), null); assert.equal(f.Settings.profile.live.on, false);
  });

  test('a pairing link for another hub does not change an existing one until Pair', () => {
    const f = liveFixture();
    livePage(f, livePair('https://attacker.example.com', 'AttackerCode0123456789abc'));
    f.Live.begin();
    assert.deepEqual(plain(f.Live.channel()), { url: LIVE_URL, code: LIVE_CODE });
    f.advance(10000); f.Live.tick();
    assert.deepEqual(plain(f.Live.channel()), { url: LIVE_URL, code: LIVE_CODE });
  });

  test('invalid pairing fragments are ignored and still cleared; other fragments are left alone', () => {
    const b64 = text => Buffer.from(text).toString('base64url');
    for (const hash of ['#nixlive=', '#nixlive=!!!:' + LIVE_CODE, '#nixlive=' + b64('http://hub.example.com') + ':' + LIVE_CODE, '#nixlive=' + b64('https://hub.example.com/path') + ':' + LIVE_CODE,
      '#nixlive=' + b64('https://hub.example.com') + ':short', '#nixlive=' + b64('https://hub.example.com'), '#nixlive=' + b64('https://u:p@hub.example.com') + ':' + LIVE_CODE,
      '#nixlive=' + b64('https://hub.example.com') + ':' + LIVE_CODE + ':extra', '#nixlive=' + b64('javascript:alert(1)') + ':' + LIVE_CODE, '#nixlive=A:' + LIVE_CODE]) {
      const f = fixture(); const rewrites = livePage(f, hash);
      assert.equal(f.Live.begin(), false, hash);
      assert.equal(f.Live.pending, null); assert.equal(f.Live.channel(), null);
      assert.equal(rewrites.length, 1, 'cleared: ' + hash);
      assert.equal(f.Live.confirmPairing(), false);
    }
    for (const hash of ['', '#', '#section', '#nixlive', '#other=' + LIVE_CODE]) {
      const f = fixture(); const rewrites = livePage(f, hash);
      assert.equal(f.Live.begin(), false); assert.equal(rewrites.length, 0, 'untouched: ' + hash);
    }
    const f = fixture(); assert.equal(f.Live.begin(), false, 'no location at all');
  });

  test('a world reset does not drop a pending pairing', () => {
    const f = fixture();
    livePage(f, livePair('https://my-hub.example.workers.dev', LIVE_CODE));
    f.Live.begin(); f.bus.emit('reset');
    assert.ok(f.Live.pending);
  });

  test('the background timer ticks the dashboard and falls back to the page interval when its worker fails', () => {
    const f = liveFixture(); let made = null;
    f.win.fetch = async () => liveReply(204);
    f.win.Worker = class { constructor(url, options) { made = this; this.options = options; } terminate() { this.stopped = true; } };
    f.Live.startTimer();
    assert.ok(made, 'a worker was started'); assert.equal(f.Live.worker, made);
    f.Live.startTimer(); assert.equal(f.Live.worker, made, 'only one timer');
    assert.equal(f.Live.nextAt, 0);
    made.onmessage(); assert.ok(f.Live.nextAt > 0, 'a worker tick arms the schedule');
    made.onerror(); assert.equal(made.stopped, true); assert.equal(f.Live.worker, null, 'the page interval carries on alone');
    const none = fixture(); none.Live.startTimer(); assert.equal(none.Live.worker, null, 'no Worker in this browser');
    const broken = fixture(); broken.win.Worker = class { constructor() { throw Error('blocked'); } };
    broken.Live.startTimer(); assert.equal(broken.Live.worker, null);
  });

  test('Settings offers the Cloudflare deploy link; once a hub is paired only a small "Set up another hub" link stays', () => {
    const document = { createElement(tag) {
      return { tag, children: [], className: '', hidden: false, append(...nodes) { this.children.push(...nodes); }, setAttribute() {}, addEventListener() {} };
    } };
    const f = fixture(document);
    const DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/nixxane/opensro-bot-lean/tree/main/live/worker';
    assert.equal(f.Live.channel(), null);
    f.UI.refreshers = [];
    const box = f.UI.liveSetupHelp();
    const link = box.children.find(n => n.tag === 'a'), paragraphs = box.children.filter(n => n.tag === 'p');
    assert.equal(link.textContent, 'Set up free on Cloudflare');
    assert.equal(link.href, DEPLOY, 'the exact deploy address');
    assert.equal(f.Live.DEPLOY_URL, DEPLOY);
    assert.equal(link.target, '_blank', 'opens in a new tab');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.deepEqual(paragraphs.map(n => n.textContent), ['No hub yet?', '1 Deploy. 2 Open your hub, press Create. 3 Press Pair.']);
    assert.deepEqual(paragraphs.map(n => n.hidden), [false, false]);
    assert.equal(f.UI.refreshers.length, 1);
    // Pairing a hub keeps the link, reworded and with the steps hidden, on the next panel refresh; forgetting the hub restores it.
    assert.equal(f.Live.setChannel(LIVE_URL, LIVE_CODE), true);
    f.UI.refreshers[0]();
    assert.equal(link.textContent, 'Set up another hub');
    assert.equal(link.href, DEPLOY);
    assert.deepEqual(paragraphs.map(n => n.hidden), [true, true], 'the "no hub yet" lines go once paired');
    f.Live.clearChannel();
    f.UI.refreshers[0]();
    assert.equal(link.textContent, 'Set up free on Cloudflare');
    assert.deepEqual(paragraphs.map(n => n.hidden), [false, false]);
    // The link is only a link: nothing is saved or sent by it.
    assert.equal(f.Live.channel(), null);
    assert.equal(f.Settings.profile.live.on, false);
  });

  test('the bot posts a real snapshot to the real hub and reads it back through /state', async () => {
    const { spawn } = require('node:child_process'), path = require('node:path'), PORT = 41731;
    const hub = spawn(process.execPath, [path.join(__dirname, 'live', 'hub.js')], { env: { ...process.env, PORT: String(PORT), TUNNEL: 'off' }, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      await new Promise((ready, fail) => { hub.stdout.once('data', ready); hub.once('error', fail); hub.once('exit', () => fail(Error('the hub exited'))); });
      const code = fs.readFileSync(path.join(__dirname, 'live', '.code'), 'utf8').trim();
      const f = fixture(); f.Settings.profile.live.on = true;
      f.World.charName = 'Hubbed'; f.World.gp.progression.level = 40;
      f.Stats.levels = { 40: { expRequired: '1000' } }; f.World.gp.progression.experience = '250';
      assert.equal(f.Live.setChannel('https://hub.example.test', code), true);
      let forwarded = null;
      // The hub speaks plain HTTP on this machine; the bot insists on HTTPS, so only the scheme and host are swapped.
      f.win.fetch = (url, options) => { forwarded = options; return fetch(url.replace('https://hub.example.test', 'http://127.0.0.1:' + PORT), options); };
      assert.equal(await f.Live.send(true), true);
      assert.ok(forwarded.headers['X-Code']);
      const state = await (await fetch('http://127.0.0.1:' + PORT + '/state', { headers: { 'X-Code': code } })).json();
      assert.equal(state.reports.length, 1);
      assert.equal(state.reports[0].name, 'Hubbed'); assert.equal(state.reports[0].level, 40); assert.equal(state.reports[0].xpPct, 25);
      assert.ok(Number.isFinite(state.reports[0].at) && Math.abs(state.now - state.reports[0].at) < 5000, 'the shape the dashboard reads');
      // Start / Stop round trip: the dashboard's Stop all reaches the bot with its next report.
      const command = body => fetch('http://127.0.0.1:' + PORT + '/command', { method: 'POST', headers: { 'X-Code': code }, body: JSON.stringify(body) }).then(r => r.json());
      assert.deepEqual(await command({ cmd: 'stop' }), { sent: 0 }, 'not allowed in this bot yet');
      f.Settings.profile.live.control = true; f.Hunt.running = true;
      assert.equal(await f.Live.send(false), true);
      assert.deepEqual(await command({ cmd: 'stop' }), { sent: 1 });
      assert.equal(await f.Live.send(false), true);
      assert.equal(f.Hunt.running, false, 'the hub answered the report with the Stop');
      assert.equal(await f.Live.send(false), true);
      assert.equal(f.Hunt.running, false, 'a command is handed out once');
      f.Live.setChannel('https://hub.example.test', 'WrongCode0123456789abcd');
      assert.equal(await f.Live.send(false), false);
      assert.equal(f.Settings.profile.live.on, false, 'the real hub answered 401, which switches the dashboard off');
      assert.equal(f.Live.status(), 'Off: Hub refused the code.');
    } finally { hub.kill(); }
  });

  await Promise.all(asyncTests);
  console.log('Total integration tests: ' + passed);
}
require('./lean.session.test.cjs')({ test, fixture, townFixture });
require('./lean.logging.test.cjs')({ test, fixture, townFixture });
updateTests().catch(error => { console.error(error); process.exitCode = 1; });

function reloadFixture() {
  const { f, sent, lose, back } = reconnectFixture(); let reloads = 0, failure = '';
  f.Reconnect.doReload = () => { reloads++; };
  f.Reconnect.jitter = () => 0;
  f.Reconnect.loadFailure = () => failure;
  return { f, sent, lose, back, reloads: () => reloads, fail: text => { failure = text; } };
}
const stored = f => JSON.parse(f.storage.get('sro-lean-reload') || '{}');

test('a game that fails to load is reloaded after a wait, remembering the character and that hunting was on', () => {
  const r = reloadFixture(), f = r.f;
  f.Controller.tick(); assert.equal(stored(f).snap.character, 'Tester'); assert.equal(stored(f).snap.hunting, true);
  r.fail('Renderer failed: Error: Invalid particle graph time'); f.World.phase = 'failed'; f.World.gp = null;
  f.Controller.tick(); f.advance(10000); f.Controller.tick(); assert.equal(r.reloads(), 0, 'gives the game its own time first');
  f.advance(6000); f.Controller.tick(); assert.equal(r.reloads(), 1);
  assert.deepEqual({ ...stored(f).pending, at: 0 }, { character: 'Tester', hunting: true, at: 0 });
});

test('after the reload the character is entered again and hunting resumes', () => {
  const r = reloadFixture(), f = r.f;
  f.storage.set('sro-lean-reload', JSON.stringify({ pending: { character: 'Tester', hunting: true, at: Date.now() }, reloads: { count: 1, first: Date.now(), last: Date.now() } }));
  f.stopAll(); f.World.gp = null; f.World.phase = 'listing-servers'; r.sent.length = 0;
  f.Controller.tick(); assert.equal(f.Reconnect.active(), true); assert.match(f.Reconnect.message, /restore your login/);
  f.advance(4000); f.Controller.tick(); assert.equal(r.sent.length, 0, 'waits while the game restores the login');
  f.World.phase = 'character-select'; f.advance(4000); f.Controller.tick();
  assert.deepEqual(r.sent[0], { kind: 'enter-world', character: 'Tester' }, 'no resume attempt: the page is fresh');
  r.back(); f.advance(100); f.Controller.tick(); f.advance(3500); f.Controller.tick();
  assert.equal(f.Hunt.running, true); assert.equal(f.Reconnect.active(), false); assert.equal(stored(f).pending, null);
  assert.equal(stored(f).reloads, null, 'back in the game: the next reload waits the shortest time again');
});

test('a reload that is not wanted or not allowed never happens', () => {
  const r = reloadFixture(), f = r.f; r.fail('Renderer failed: x'); f.World.phase = 'failed'; f.World.gp = null;
  f.storage.set('sro-lean-reload', JSON.stringify({ reloads: { count: 9, first: Date.now() - 13 * 3600000, last: Date.now() - 60000 } }));
  f.Controller.tick(); f.advance(31 * 60000); f.Controller.tick(); f.advance(60000); f.Controller.tick();
  assert.equal(r.reloads(), 0, 'after 12 hours of reloads it stops'); assert.match(f.Reconnect.message, /over 12 hours without getting back in; not reloading again/);
  const g = reloadFixture(); g.f.storage.set('sro-lean-reload', JSON.stringify({ pending: { character: 'Tester', hunting: true, at: Date.now() - 3600000 } }));
  g.f.stopAll(); g.f.World.gp = null; g.f.World.phase = 'signed-out'; g.f.Controller.tick(); assert.equal(g.f.Reconnect.active(), false, 'a stale reload is not resumed');
  const h = reloadFixture(); h.f.storage.set('sro-lean-reload', JSON.stringify({ pending: { character: 'Tester', hunting: true, at: Date.now() } }));
  h.f.stopAll(); h.f.World.gp = null; h.f.World.phase = 'signed-out'; h.sent.length = 0; h.f.Controller.tick();
  h.f.Hook.observers.forEach(fn => fn({ kind: 'logout' })); assert.equal(h.f.Reconnect.active(), false, 'logging out cancels it');
  h.f.advance(70000); h.f.Controller.tick(); assert.equal(h.sent.length, 0);
});

test('an expired world session skips the futile resume, enters afresh, then reloads the page', () => {
  const r = reloadFixture(), f = r.f; r.sent.length = 0;
  r.lose(); f.World.session = { phase: 'disconnected', error: 'Server could not resume the previous world session', disconnectMessage: 'Your session ended while the connection was gone. Please log in again.' };
  f.advance(3000); f.Controller.tick();
  assert.deepEqual(r.sent[0], { kind: 'enter-world', character: 'Tester' }, 'no resume: it cannot work any more');
  f.advance(10000); f.Controller.tick(); assert.equal(r.reloads(), 0, 'the fresh entry gets its time');
  f.advance(25000); f.Controller.tick(); assert.equal(r.reloads(), 1);
  assert.equal(stored(f).pending.character, 'Tester');
  const g = reloadFixture(); g.lose(); g.f.World.session = { phase: 'disconnected', disconnectMessage: 'Your session ended while the connection was gone.' };
  g.f.storage.set('sro-lean-reload', JSON.stringify({ reloads: { count: 3, first: Date.now(), last: Date.now() } }));
  g.f.advance(3000); g.f.Controller.tick(); g.f.advance(40000); g.f.Controller.tick();
  assert.equal(g.reloads(), 0, 'the fourth reload in a row waits 8 times as long: 4 minutes'); assert.equal(g.f.Reconnect.gaveUp, false);
  g.f.advance(205000); g.f.Controller.tick(); assert.equal(g.reloads(), 1); assert.equal(stored(g.f).reloads.count, 4);
});

test('a reconnect that hangs in a connecting phase with no answer ends in a page reload', () => {
  const r = reloadFixture(), f = r.f;
  r.lose('reconnecting'); f.advance(3000); f.Controller.tick();
  f.World.phase = 'entering-world';
  for (let i = 0; i < 17; i++) { f.advance(10000); f.Controller.tick(); }
  assert.equal(r.reloads(), 0, 'gives the entry three minutes');
  for (let i = 0; i < 3; i++) { f.advance(10000); f.Controller.tick(); }
  assert.equal(r.reloads(), 1, 'still entering after three minutes: reload');
  assert.equal(stored(f).pending.character, 'Tester'); assert.equal(stored(f).pending.hunting, true);
  const g = reloadFixture(); g.lose('reconnecting'); g.f.World.phase = 'connecting';
  for (let i = 0; i < 15; i++) { g.f.advance(10000); g.f.Controller.tick(); }
  g.f.World.phase = 'character-select'; g.f.advance(1000); g.f.Controller.tick();
  g.f.World.phase = 'connecting'; for (let i = 0; i < 15; i++) { g.f.advance(10000); g.f.Controller.tick(); }
  assert.equal(g.reloads(), 0, 'progress to another phase starts the wait afresh');
  const h = reloadFixture(); h.lose('reconnecting'); h.f.World.phase = 'connecting';
  h.f.storage.set('sro-lean-reload', JSON.stringify({ reloads: { count: 2, first: Date.now(), last: Date.now() } }));
  for (let i = 0; i < 60; i++) { h.f.advance(10000); h.f.Controller.tick(); }
  assert.equal(h.reloads(), 0, 'the third reload in a row waits four times as long');
  for (let i = 0; i < 20; i++) { h.f.advance(10000); h.f.Controller.tick(); }
  assert.equal(h.reloads(), 1);
});
test('a hanging reconnect that reaches the 12-hour reload limit keeps the give-up message', () => {
  const r = reloadFixture(), f = r.f; r.lose('reconnecting'); f.World.phase = 'connecting';
  f.storage.set('sro-lean-reload', JSON.stringify({ reloads: { count: 9, first: Date.now() - 13 * 3600000, last: Date.now() - 60000 } }));
  for (let i = 0; i < 200; i++) { f.advance(10000); f.Controller.tick(); }
  assert.equal(r.reloads(), 0); assert.equal(f.Reconnect.gaveUp, true);
  assert.match(f.Reconnect.message, /over 12 hours without getting back in; not reloading again/);
});

test('a plain "Disconnected from the server." that nothing recovers ends in a page reload, and reloads in a row wait longer, never stopping early', () => {
  const r = reloadFixture(), f = r.f; r.sent.length = 0;
  r.lose(); f.World.session = { phase: 'disconnected', disconnectMessage: '' };
  for (let i = 0; i < 40 && r.reloads() === 0; i++) { f.advance(10000); f.Controller.tick(); }
  assert.equal(r.reloads(), 1, 'stuck reconnecting: the page is reloaded to restore the login');
  assert.ok(r.sent.filter(c => c.kind === 'reconnect').length === 1, 'one resume attempt only');
  const g = reloadFixture(); g.lose(); g.f.World.session = { phase: 'disconnected', disconnectMessage: '' };
  g.f.storage.set('sro-lean-reload', JSON.stringify({ reloads: { count: 6, first: Date.now() - 3 * 3600000, last: Date.now() } }));
  for (let i = 0; i < 100; i++) { g.f.advance(10000); g.f.Controller.tick(); }
  assert.equal(g.reloads(), 0, 'the seventh reload in a row waits the longest: 30 minutes'); assert.equal(g.f.Reconnect.gaveUp, false);
  for (let i = 0; i < 200 && g.reloads() === 0; i++) { g.f.advance(10000); g.f.Controller.tick(); }
  assert.equal(g.reloads(), 1, 'a server down for hours is still retried, every 30 minutes');
});
test('reloads in a row wait twice as long each time, up to 30 minutes plus a small random delay, and start over once back in the game', () => {
  const r = reloadFixture(), f = r.f, streak = n => f.storage.set('sro-lean-reload', JSON.stringify(n ? { reloads: { count: n, first: Date.now(), last: Date.now() } } : {}));
  const waits = [];
  for (let n = 0; n < 9; n++) { streak(n); waits.push(f.Reconnect.reloadWait(15000)); }
  assert.deepEqual(waits, [15000, 30000, 60000, 120000, 240000, 480000, 960000, 1800000, 1800000]);
  f.Reconnect.jitter = () => 0.2; assert.equal(f.Reconnect.reloadWait(15000), 2160000, 'the random delay is at most a fifth more'); f.Reconnect.jitter = () => 0;
  streak(0); r.fail('Renderer failed: x'); f.World.phase = 'failed'; f.World.gp = null;
  f.Controller.tick(); f.advance(16000); f.Controller.tick(); assert.equal(r.reloads(), 1); assert.equal(stored(f).reloads.count, 1);
  f.Reconnect.failedAt = 0; f.Controller.tick(); f.advance(20000); f.Controller.tick();
  assert.equal(r.reloads(), 1, 'the second reload in a row waits 30 s'); assert.match(f.Reconnect.message, /reloading the page in 10 s/);
  f.advance(11000); f.Controller.tick(); assert.equal(r.reloads(), 2); assert.equal(stored(f).reloads.count, 2);
  r.fail(''); f.World.phase = 'world'; f.World.gp = { ...fixture().World.gp }; f.advance(6000); f.Controller.tick();
  assert.equal(stored(f).reloads, null, 'back in the game: the count starts over');
  assert.equal(f.Reconnect.waitText(45000), '45 s'); assert.equal(f.Reconnect.waitText(240000), '4 min');
});
test('buff swaps with a full bag still run when no shield has to come off, and say why when one does', () => {
  // Full bag, Bard set: a one-handed weapon swap without any shield change needs no free slot.
  let f = buffGearFixture(), gp = f.World.gp, home = JSON.stringify(f.BuffGear.setup());
  f.Settings.profile.macro.buffs = f.Settings.profile.macro.buffs.filter(b => b.group === 30);
  gp.inventory = gp.inventory.filter(i => i.slot !== 7 && i.slot !== 14); gp.inventorySlotCount = 13 + 2;
  home = JSON.stringify(f.BuffGear.setup()); assert.equal(f.World.freeBagSlots(), 0);
  assert.equal(f.BuffGear.tick(), true, f.BuffGear.waiting); f.drive();
  assert.equal(JSON.stringify(f.BuffGear.setup()), home); assert.equal(f.BuffGear.recovery, null);
  // Full bag with a shield on: it cannot come off, so the swap waits and says so.
  f = buffGearFixture(); f.World.gp.inventorySlotCount = 13 + 3;
  assert.equal(f.BuffGear.tick(), false); assert.match(f.BuffGear.waiting, /free bag slot to take off your shield/);
});

test('town buys the largest potion the merchant sells when X-Large is not offered', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Town.tier = {}; f.Restock.cfg().hp.on = true;
  f.Town.begin(); f.Town.enter('buy'); gp.target = 61;
  gp.shop = { npc: 61, offers: [[101, '5', 2284], [102, '9', 2284], [103, '6', 4332], [104, '7', 4332]].map(([refObjId, price, typeFlags], slot) => ({ refObjId, slot, tab: 0, maxStack: 50, price, previews: [{ refObjId, typeFlags }] })) };
  f.Town.buy(); assert.equal(f.Town.trip?.supplies[0].refObjId, 102, f.Town.message); assert.equal(f.Town.supplies()[0].refObjId, 102);
  f.advance(1000); f.Town.buy(); assert.equal(f.commands.at(-1).kind, 'shop-buy'); assert.equal(f.commands.at(-1).slot, 1);
  f.Town.tier = {};
});
// ---- Auto stall ----
// Drives the stall session the way the game would: each command the bot sends changes World.gp.stall
// like the worker's own reducer does (stall-name → naming, stall-create → owner, stall-add → an offer,
// stall-open → open, stall-close → the state disappears again).
function stallFixture() {
  const f = fixture();
  const town = f.Town.towns[0], spot = town.services.storage;
  f.World.gp.pose = { regionId: spot.regionId, x: spot.x, y: 0, z: spot.z };
  f.Items.data.set(62, { name: 'Lucky Powder', code: 'ITEM_ETC_ARCHEMY_LUCKY_POWDER_08' });
  f.Items.data.set(63, { name: 'Element', code: 'ITEM_ETC_ARCHEMY_ELEMENT_08' });
  f.Stall.init();
  return f;
}
function stallBag(f) {
  f.World.gp.inventory.push({ slot: 13, refObjId: 62, quantity: 20, typeFlags: 0x156c, name: 'Lucky Powder', tooltip: { fields: { canSell: 1 } } });
  f.World.gp.inventory.push({ slot: 14, refObjId: 63, quantity: 4, typeFlags: 0x56c, name: 'Element', tooltip: { fields: { canSell: 1 } } });
}
// Applies the game's answer to the last command; refuse one add bagSlot by simply not answering it.
function stallRespond(f, { ignoreAdd = -1, ignoreOpen = false } = {}) {
  const c = f.commands.at(-1), stall = f.World.gp.stall;
  if (!c || c.__done) return;
  c.__done = true;
  if (c.kind === 'stall-name') f.World.gp.stall = { phase: 'naming', namingSequence: 1, owner: 0, title: '', greeting: '', savedGreeting: '', open: false, mode: 0, networkRegistered: false, offers: [], visitors: [], network: { open: false, rows: [], pages: 0, page: 0, category: 0, buying: null } };
  else if (c.kind === 'stall-create') { stall.phase = 'owner'; stall.owner = f.World.gp.localGid; stall.title = c.title; }
  else if (c.kind === 'stall-add') { if (c.bagSlot !== ignoreAdd) stall.offers.push({ slot: c.slot, bagSlot: c.bagSlot, quantity: c.quantity, price: c.price, item: { refObjId: c.bagSlot === 13 ? 62 : 63, name: c.bagSlot === 13 ? 'Lucky Powder' : 'Element', quantity: c.quantity } }); }
  else if (c.kind === 'stall-open') { if (!ignoreOpen) stall.open = true; }
  else if (c.kind === 'stall-close') f.World.gp.stall = undefined;
}
function stallDrive(f, ticks, options) {
  for (let i = 0; i < ticks && f.Stall.run; i++) { f.advance(400); f.Controller.tick(); stallRespond(f, options); }
}
test('the stall refuses to start outside town, while hunting, with nothing priced or with a stall already open', () => {
  const f = stallFixture(); stallBag(f);
  f.World.gp.pose = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Stall.start(); assert.equal(f.Stall.run, null); assert.ok(f.notices.at(-1).includes('town'));
  const spot = f.Town.towns[0].services.storage;
  f.World.gp.pose = { regionId: spot.regionId, x: spot.x, y: 0, z: spot.z };
  f.Stall.start(); assert.equal(f.Stall.run, null); assert.ok(f.notices.at(-1).includes('priced'));
  f.Settings.profile.stall.prices = { 62: 150 };
  f.Hunt.running = true; f.Stall.start(); assert.equal(f.Stall.run, null); assert.ok(f.notices.at(-1).includes('hunting'));
  f.Hunt.running = false;
  f.World.gp.stall = { phase: 'owner', owner: 99, offers: [], visitors: [] };
  f.Stall.start(); assert.equal(f.Stall.run, null); assert.ok(f.notices.at(-1).includes('stall'));
  f.World.gp.stall = undefined;
  f.Stall.start(); assert.ok(f.Stall.run, 'clean state starts the session');
});
test('the stall names, creates, registers each priced stack at its price and opens for business', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.title = 'Powders';
  f.Settings.profile.stall.prices = { 62: 150, 63: 4000 };
  f.Stall.start();
  stallDrive(f, 40);
  assert.equal(f.Stall.run?.phase, 'selling', 'the session is selling; status: ' + f.Stall.message);
  assert.equal(f.World.gp.stall.open, true);
  assert.deepEqual(f.World.gp.stall.offers.map(o => [o.slot, o.bagSlot, o.quantity, o.price]), [[1, 13, 20, 150], [2, 14, 4, 4000]]);
  assert.deepEqual(f.commands.map(c => c.kind), ['stall-name', 'stall-create', 'stall-add', 'stall-add', 'stall-open']);
  assert.equal(f.Stall.message.includes('2 offers'), true, f.Stall.message);
});
test('the stall presses Enter to answer the game prompt when opening for business is not confirmed', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  const keys = [], press = f.Stall.pressOk;
  f.Stall.pressOk = function () { keys.push(1); return true; };
  f.Stall.start();
  for (let i = 0; i < 30 && f.Stall.run; i++) { f.advance(400); f.Controller.tick(); stallRespond(f, { ignoreOpen: true }); }
  assert.ok(keys.length >= 2, 'Enter pressed while the open step waits; presses: ' + keys.length + ' ' + f.Stall.message);
  f.Stall.pressOk = press;
});
test('a sale counts only when the offer disappears and gold rises; the stall then closes when empty', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  f.World.gp.progression.gold = '100000';
  f.Stall.start(); stallDrive(f, 30);
  assert.equal(f.Stall.run.phase, 'selling');
  // The offer vanishes but no gold arrives: not a confirmed sale.
  f.World.gp.stall.offers = [];
  f.advance(400); f.Controller.tick();
  assert.equal(f.Stall.run.sold, 0, 'no gold gain, no sale claim');
  assert.equal(f.Stall.run.phase, 'close', 'everything gone closes the stall');
  stallDrive(f, 10);
  assert.equal(f.World.gp.stall, undefined);
  assert.equal(f.Stall.run, null);
  assert.ok(f.Stall.message.includes('Sold 0'), f.Stall.message);
});
test('a confirmed sale is reported with its gold value', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  f.World.gp.progression.gold = '100000';
  f.Stall.start(); stallDrive(f, 30);
  f.World.gp.stall.offers = [];
  f.World.gp.progression.gold = '103000'; // 20 × 150
  f.advance(400); f.Controller.tick(); stallRespond(f);
  assert.equal(f.Stall.run.sold, 20);
  assert.equal(f.Stall.run.earned, 3000n);
  assert.ok(f.Stall.message.includes('Sold 20 × Lucky Powder'), f.Stall.message);
  stallDrive(f, 20);
  assert.equal(f.Stall.run, null);
  assert.ok(f.Stall.message.includes('Sold 20 items for 3,000 gold.'), f.Stall.message);
});
test('a sale whose gold arrives after the offer disappears still counts; an offer with no gold within 30 s does not', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150, 63: 4000 };
  f.World.gp.progression.gold = '100000';
  f.Stall.start(); stallDrive(f, 40);
  assert.equal(f.Stall.run.phase, 'selling');
  // The game reports the sold slot first and the gold on a later update.
  f.World.gp.stall.offers = f.World.gp.stall.offers.filter(o => o.bagSlot !== 13);
  f.advance(400); f.Controller.tick();
  assert.equal(f.Stall.run.sold, 0, 'no gold yet');
  f.World.gp.progression.gold = '103000';
  f.advance(400); f.Controller.tick();
  assert.equal(f.Stall.run.sold, 20, 'the gold a tick later confirms the sale');
  assert.equal(f.Stall.run.earned, 3000n);
  // An offer that vanishes and never brings gold is dropped after 30 s, not claimed by later gold.
  f.World.gp.stall.offers = [];
  f.Settings.profile.stall.closeWhenEmpty = false;
  for (let i = 0; i < 80; i++) { f.advance(400); f.Controller.tick(); }
  f.World.gp.progression.gold = '200000';
  f.advance(400); f.Controller.tick();
  assert.equal(f.Stall.run, null, 'a settings change still ends the session');
});
test('a potion or inventory refusal leaves the stall open; a refused offer skips only that item', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150, 63: 4000 };
  f.Stall.start();
  // The game refuses the first offer outright.
  for (let i = 0; i < 40 && f.Stall.run; i++) {
    f.advance(400); f.Controller.tick();
    const c = f.commands.at(-1);
    if (c?.kind === 'stall-add' && c.bagSlot === 13 && !c.__done) { c.__done = true; f.bus.emit('game-error', 'Item cannot be sold'); }
    else stallRespond(f);
  }
  assert.equal(f.Stall.run?.phase, 'selling', 'status: ' + f.Stall.message);
  assert.deepEqual(f.World.gp.stall.offers.map(o => o.bagSlot), [14], 'the other item is still offered');
  f.bus.emit('game-error', 'Inventory full: cannot use the potion');
  f.advance(400); f.Controller.tick();
  assert.equal(f.Stall.run?.phase, 'selling', 'a potion refusal is not the stall refusal');
  f.bus.emit('game-error', 'Stall operation refused');
  assert.equal(f.Stall.run, null, 'a stall refusal still stops it');
});
test('an unconfirmed stall-add is skipped and never resent; the rest of the stall still opens', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150, 63: 4000 };
  f.Stall.start();
  stallDrive(f, 100, { ignoreAdd: 13 });
  assert.equal(f.Stall.run?.phase, 'selling', 'status: ' + f.Stall.message);
  assert.equal(f.commands.filter(c => c.kind === 'stall-add' && c.bagSlot === 13).length, 1, 'the unanswered add is never resent');
  assert.deepEqual(f.World.gp.stall.offers.map(o => o.bagSlot), [14], 'only the answered item is offered');
});
test('stop all closes a stall this page opened', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  f.Stall.start(); stallDrive(f, 30);
  assert.equal(f.Stall.run.phase, 'selling');
  f.stopAll();
  assert.equal(f.Stall.run, null);
  assert.equal(f.commands.at(-1).kind, 'stall-close');
});
test('a world reset drops the stall session without sending anything', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  f.Stall.start(); stallDrive(f, 30);
  const sent = f.commands.length;
  f.bus.emit('reset');
  assert.equal(f.Stall.run, null);
  assert.equal(f.commands.length, sent, 'no close command after the world is gone');
});
test('a price change mid-session stops the stall instead of mixing old offers', () => {
  const f = stallFixture(); stallBag(f);
  f.Settings.profile.stall.prices = { 62: 150 };
  f.Stall.start(); stallDrive(f, 30);
  assert.equal(f.Stall.run.phase, 'selling');
  f.Settings.profile.stall.prices = { 62: 200 };
  f.advance(400); f.Controller.tick(); stallRespond(f);
  assert.equal(f.Stall.run, null);
  assert.equal(f.commands.at(-1).kind, 'stall-close');
});

// ---- Auto quest ----
// The game's answers drive the journal, the markers and the NPC conversation exactly as the server
// does: a talk opens the row menu, a row's confirm asks Yes/No, the journal moves after Yes, and a
// marker names the NPC (gid, region, position) with its state (1 offer, 3 report).
function questFixture({ markers = [], quests = [], completed = [], npc = true } = {}) {
  const f = fixture();
  f.Settings.profile.quest.on = true;
  f.World.gp = { ...f.World.gp, questMarkers: markers, quests, completedQuests: completed, questProgress: [], questPending: 0,
    revision: 1, npcConversation: { phase: 'closed' } };
  if (npc) f.World.ents.set(901, { gid: 901, kind: 'npc', refObjId: 900, name: 'Quest giver', regionId: 1, x: 110, y: 0, z: 100 });
  return f;
}
const qMarker = (refId, valueA, regionId = 1) => ({ refId, flags: 2, valueA, word: regionId, tail6: [110, 0, 0, 0, 100, 0], optional: 901 });
const qRecord = (refId, over = {}) => ({ refId, u08: 1, u09: 1, flags: 0x18, progress: 0, u10: 2,
  contents: [{ tag: 1, kind: 1, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [0] }], targetIds: [], ...over });
// Apply the server's next gameplay push: bumps the revision so settle logic can tell pushes apart.
const qPush = (f, gp) => {
  f.World.gp = { ...f.World.gp, ...gp, revision: (f.World.gp.revision || 0) + 1 };
  f.bus.emit('gameplay', f.World.gp);
};
// The conversation's next reply: each call is one more dialogue revision, like the worker's state.
const qDialog = (f, dialogue, gid = 901) => {
  const previous = f.World.gp.npcConversation || { dialogueRevision: 0 };
  f.World.gp = { ...f.World.gp, npcConversation: { phase: 'ready', gid, dialogueRevision: (previous.dialogueRevision || 0) + 1, dialogue } };
};
const qMenu = f => { f.World.gp = { ...f.World.gp, npcConversation: { phase: 'menu', gid: 901, dialogueRevision: 0 } }; };
const qSent = (f, kind) => f.commands.filter(c => c.kind === kind);

test('a quest bot with nothing to do says why instead of staying silent', () => {
  let f = questFixture();
  f.Quest.observe();
  assert.match(f.Quest.status(), /no quest markers/);
  f = questFixture({ markers: [qMarker(7, 2)] });
  f.Quest.observe();
  assert.match(f.Quest.status(), /none open/);
  f = questFixture({ markers: [qMarker(7, 1, 9)] });
  f.Quest.observe();
  assert.match(f.Quest.status(), /no usable NPC position/);
  f.Settings.profile.quest.on = false;
  f.Quest.observe();
  assert.equal(f.Quest.status(), '', 'off means no status');
});
test('a ready kind-2 quest is rewarded with the quest window command, once', () => {
  const f = questFixture({ quests: [qRecord(512, { contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })] });
  f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 1, 'the reward command is sent');
  assert.equal(qSent(f, 'quest-reward')[0].refId, 512);
  f.advance(500); f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 1, 'it is never resent while the answer is outstanding');
  qPush(f, { quests: [], completedQuests: [512] });
  assert.match(f.Quest.message, /completed/);
  f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 1, 'the completed quest asks for nothing more');
});

test('a refused reward backs off and falls back to the NPC after two tries', () => {
  const done = qRecord(512, { contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] });
  const f = questFixture({ quests: [done] });
  f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 1);
  // The worker holds the single quest transaction, then releases it with no journal change:
  // that release is the server's refusal.
  qPush(f, { questPending: 512 });
  f.advance(1600);
  qPush(f, { questPending: 0, quests: [done] });
  assert.equal(f.Quest.refused.get(512).count, 1, 'the refusal is counted');
  f.advance(5000); f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 1, 'the backoff window holds a second send');
  f.advance(65000); f.Quest.observe();
  assert.equal(qSent(f, 'quest-reward').length, 2, 'after a minute one retry is allowed');
  qPush(f, { questPending: 512 });
  f.advance(1600);
  qPush(f, { questPending: 0, quests: [done] });
  assert.equal(f.Quest.refused.get(512).count, 2);
  // Two refusals: the marker route takes over instead of a third command.
  qPush(f, { questMarkers: [qMarker(512, 3)] });
  f.Quest.observe();
  assert.equal(f.Quest.trip?.intent, 'report', 'the NPC turn-in takes over');
  assert.equal(qSent(f, 'quest-reward').length, 2);
});

test('an offered quest is accepted at its NPC end to end, and the codename is learned', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Quest.observe();
  assert.equal(f.Quest.trip?.intent, 'accept');
  assert.equal(f.Quest.trip.phase, 'select', 'the NPC is within reach, so no walk');
  f.Quest.tick();
  assert.ok(qSent(f, 'select').some(c => c.gid === 901));
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f);
  f.Quest.tick();
  assert.equal(f.Quest.trip.phase, 'talk');
  f.advance(1300); f.Quest.tick();
  assert.ok(qSent(f, 'npc-talk').length, 'the talk opens the menu');
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_TEST_1' }, { choice: 6, symbol: 'SN_CON_QNO_OTHER' }] });
  f.Quest.tick();
  assert.equal(f.Quest.trip.phase, 'choose');
  f.Quest.tick();
  assert.ok(qSent(f, 'npc-choice').some(c => c.choice === 5), 'the unbound quest row is chosen');
  qDialog(f, { kind: 3, prompt: 'SN_TALK_QNO_TEST_1_01', options: [] });
  f.advance(300); f.Quest.tick();
  assert.ok(qSent(f, 'npc-choice').some(c => c.choice === 2), 'Yes confirms the offer');
  qDialog(f, { kind: 1, prompt: 'SN_TALK_QNO_TEST_1_02', options: [] });
  qPush(f, { quests: [qRecord(512)], questMarkers: [] });
  f.Quest.tick();
  assert.equal(f.Settings.profile.quest.learned.QNO_TEST_1, 512, 'the codename binds to the journal refId');
  assert.match(f.Quest.message, /accepted/);
  f.Quest.tick();
  assert.ok(qSent(f, 'npc-close').length, 'the dialogue is closed');
  assert.equal(f.Quest.trip, null);
});

function questData(f, rows) {
  const Q = f.QuestData;
  for (const [refId, level, token, npc] of rows) {
    Q.quests.set(refId, { refId, level, key: 'SN_' + token, token, title: 'Quest ' + refId, npcCode: 'NPC_' + npc });
    Q.npcs.set('NPC_' + npc, { refObjId: 900, regionId: 1, x: 110, y: 0, z: 100 });
  }
  Q.loaded = true;
}
test('a quest ticked on the list is accepted from the game data with no marker, lowest level first', () => {
  const f = questFixture();
  questData(f, [[600, 5, 'QNO_CH_A_1', 'CH_A'], [601, 1, 'QNO_CH_B_1', 'CH_B']]);
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 3 };
  f.Settings.profile.quest.picked = [600, 601];
  f.Quest.observe();
  assert.equal(f.Quest.trip?.refId, 601, 'the level-1 quest comes first; the level-5 one is above the character');
  assert.equal(f.Quest.trip.intent, 'accept');
  assert.equal(f.Quest.token(601), 'QNO_CH_B_1', 'the codename comes from the data, not from learning');
  f.Quest.tick(); f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_CH_A_1' }, { choice: 6, symbol: 'SN_CON_QNO_CH_B_1' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.ok(qSent(f, 'npc-choice').some(c => c.choice === 6), 'its own row is chosen, not the other one');
});
test('a failed quest data load backs off instead of refetching every tick', async () => {
  const f = questFixture();
  let asks = 0;
  f.Assets.json = async () => { asks++; throw Error('Unsupported asset request'); };
  await f.QuestData.ready();
  assert.equal(asks, 3, 'one load asks for the three catalogue files');
  assert.equal(f.QuestData.failed, true); assert.equal(f.QuestData.pending, null);
  for (let i = 0; i < 5; i++) f.QuestData.ready();
  assert.equal(asks, 3, 'the backoff window does not refetch');
  f.advance(600001);
  const again = f.QuestData.ready();
  assert.equal(asks, 6, 'ten minutes later a retry is allowed');
  await again;
  assert.equal(f.QuestData.failed, true, 'a retry that fails again re-arms the backoff');
});
test('the learned potion tier does not cross characters', () => {
  const f = fixture();
  f.UI.mount = f.UI.draw = f.UI.update = f.Ticker.start = () => {}; f.boot();
  f.Town.tier.hp = 10850;
  f.bus.emit('profile');
  assert.equal(JSON.stringify(f.Town.tier), '{}', 'a profile switch clears the learned low-town potion tier');
});
test('picked quests that cannot run say why', () => {
  const f = questFixture();
  questData(f, [[600, 50, 'QNO_CH_A_1', 'CH_A']]);
  f.World.gp.progression = { ...(f.World.gp.progression || {}), level: 3 };
  f.Settings.profile.quest.picked = [600];
  f.Quest.observe();
  assert.equal(f.Quest.trip, null);
  assert.match(f.Quest.status(), /above your level/);
});
test('a journal target list is hunted first', () => {
  const f = questFixture({ quests: [qRecord(512, { targetIds: [77, 78] })] });
  assert.deepEqual([...f.Quest.preferred()].sort(), [77, 78]);
});
test('a turn-in completes through its learned row; a report never guesses between unknown rows', () => {
  const f = questFixture({ quests: [qRecord(512, { u10: 1, contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })] });
  f.Settings.profile.quest.learned = { QNO_TEST_1: 512 };
  qPush(f, { questMarkers: [qMarker(512, 3)] });
  f.Quest.observe();
  assert.equal(f.Quest.trip?.intent, 'report');
  f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  // Two quest rows, neither bound to this quest: no guess is made.
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_OTHER_A' }, { choice: 6, symbol: 'SN_CON_QNO_OTHER_B' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.equal(qSent(f, 'npc-choice').length, 0, 'an unidentified row is never answered');
  assert.match(f.Quest.message, /could not tell which dialogue row/);
  assert.equal(f.Quest.trip, null);
  // With the quest's own row present it is chosen, confirmed, and the journal removal completes it.
  const g = questFixture({ quests: [qRecord(512, { u10: 1, contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })], markers: [qMarker(512, 3)] });
  g.Settings.profile.quest.learned = { QNO_TEST_1: 512 };
  g.Quest.observe(); g.Quest.tick();
  g.World.gp = { ...g.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(g); g.Quest.tick(); g.advance(1300); g.Quest.tick();
  qDialog(g, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_OTHER' }, { choice: 6, symbol: 'SN_TALK_QNO_TEST_1_01' }] });
  g.Quest.tick(); g.Quest.tick();
  assert.ok(qSent(g, 'npc-choice').some(c => c.choice === 6), 'the learned token row is chosen');
  qDialog(g, { kind: 3, prompt: 'SN_TALK_QNO_TEST_1_06', options: [] });
  g.advance(300); g.Quest.tick();
  qDialog(g, { kind: 1, prompt: 'SN_TALK_QNO_TEST_1_07', options: [] });
  qPush(g, { quests: [], questMarkers: [] });
  g.Quest.tick();
  assert.match(g.Quest.message, /completed/);
});

test('a dialogue row bound to another quest is not chosen for an acceptance', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Settings.profile.quest.learned = { QNO_OTHER: 999 };
  f.Quest.observe(); f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_OTHER' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.equal(qSent(f, 'npc-choice').length, 0, 'a row another quest owns is left alone');
  assert.match(f.Quest.message, /could not tell which dialogue row/);
});

test('an informational row is skipped and the next row is tried', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Quest.observe(); f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_TALK_QNO_INFO_04' }, { choice: 6, symbol: 'SN_TALK_QNO_WANT_1_01' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.ok(qSent(f, 'npc-choice').some(c => c.choice === 5), 'the first unbound row is tried');
  // The row answers with a plain line instead of a Yes/No: it was informational.
  qDialog(f, { kind: 1, prompt: 'SN_TALK_QNO_INFO_TXT', options: [] });
  f.Quest.tick();
  assert.equal(f.Quest.trip.phase, 'talk', 'the menu is asked for again');
  f.advance(1300); f.Quest.tick();
  assert.equal(qSent(f, 'npc-talk').length, 2, 'the menu reopens');
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_TALK_QNO_INFO_04' }, { choice: 6, symbol: 'SN_TALK_QNO_WANT_1_01' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.ok(qSent(f, 'npc-choice').at(-1).choice === 6, 'the skipped row is not retried');
});

test('a marker in another region never starts a trip, and a dead character does neither', () => {
  const f = questFixture({ markers: [qMarker(512, 1, 2)] });
  f.Quest.observe();
  assert.equal(f.Quest.trip, null, 'an out-of-region marker is not actionable');
  const g = questFixture({ quests: [qRecord(512, { contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })], markers: [qMarker(512, 3)] });
  g.World.gp = { ...g.World.gp, vitals: [{ gid: 1, hp: 0, maxHp: 100, mp: 100, maxMp: 100 }] };
  g.Quest.observe();
  assert.equal(g.Quest.trip, null, 'a dead character is left alone');
});

test('manual control and a settings change fail the visit cleanly, and stopAll cancels it', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Quest.observe(); f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick();
  f.Manual.lastAt = 123456;
  f.Quest.tick();
  assert.match(f.Quest.message, /manual control/);
  assert.equal(f.Quest.trip, null);
  const g = questFixture({ markers: [qMarker(512, 1)] });
  g.Quest.observe(); g.Quest.tick();
  g.Settings.profile.quest.on = false;
  g.Quest.tick();
  assert.match(g.Quest.message, /settings changed/);
  assert.equal(g.Quest.trip, null);
  const h = questFixture({ markers: [qMarker(512, 1)] });
  h.Quest.observe(); h.stopAll();
  assert.equal(h.Quest.trip, null, 'stopAll cancels a pending visit');
});

test('a game refusal during the dialogue fails the visit with its message', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Quest.observe(); f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  f.bus.emit('game-error', 'Select an available talking NPC');
  assert.match(f.Quest.message, /talking NPC/);
  assert.equal(f.Quest.trip, null);
});

test('kills that advance a quest are learned and hunted first', () => {
  const f = questFixture({ quests: [qRecord(512)] });
  // Only a monster our own hunt engaged counts; a despawn we never touched is noise.
  f.World.hitByUs.set(40, f.World.simNow() ?? 100000);
  f.bus.emit('despawn', { gid: 40, kind: 'monster', refObjId: 555 });
  f.bus.emit('despawn', { gid: 50, kind: 'monster', refObjId: 556 });
  qPush(f, { questProgress: [{ sequence: 1, refId: 512, before: { objectiveValues: [0] }, after: { objectiveValues: [1] } }] });
  assert.equal(f.Settings.profile.quest.targets[512]?.length, 1);
  assert.equal(f.Settings.profile.quest.targets[512][0], 555);
  assert.ok(f.Quest.preferred().has(555), 'the learned type is a preferred hunt target');
  // The hunt picks the quest monster over a nearer unrelated one, but keeps the user's filters.
  f.Hunt.start();
  f.World.ents.set(41, { gid: 41, kind: 'monster', refObjId: 556, name: 'Other', regionId: 1, x: 130, y: 0, z: 100, rarity: 0, level: 5 });
  f.World.ents.set(42, { gid: 42, kind: 'monster', refObjId: 555, name: 'Wanted', regionId: 1, x: 180, y: 0, z: 100, rarity: 0, level: 5 });
  assert.equal(f.Hunt.chooseTarget()?.refObjId, 555, 'the quest monster wins over distance');
  f.Settings.profile.hunt.levelMax = 3;
  f.World.ents.get(41).level = 2;
  assert.equal(f.Hunt.chooseTarget()?.refObjId, 556, 'the level range still filters quest monsters');
});

test('skipped and excluded quests are never taken', () => {
  const f = questFixture({ markers: [qMarker(512, 1), qMarker(513, 1)] });
  f.Settings.profile.quest.skip = [512];
  f.Settings.profile.quest.exclude = 'QNO_NOPE';
  f.Settings.profile.quest.learned = { QNO_NOPE: 513 };
  f.Quest.observe();
  assert.equal(f.Quest.trip, null, 'the skipped quest and the excluded quest both stay untouched');
  const g = questFixture({ quests: [qRecord(512, { contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })] });
  g.Settings.profile.quest.skip = [512];
  g.Quest.observe();
  assert.equal(g.Quest.trip, null);
  assert.equal(qSent(g, 'quest-reward').length, 0);
});

test('the quest feature off sends nothing at all', () => {
  const f = questFixture({ markers: [qMarker(512, 1)], quests: [qRecord(513, { contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })] });
  f.Settings.profile.quest.on = false;
  f.Quest.observe();
  assert.equal(f.Quest.trip, null);
  assert.equal(f.commands.length, 0);
});

test('a failed visit is not retried for ten minutes', () => {
  const f = questFixture({ quests: [qRecord(512, { u10: 1, contents: [{ tag: 1, kind: 0, description: 'SN_CON_Q', objectiveSentinel: false, objectiveValues: [20] }] })], markers: [qMarker(512, 3)] });
  f.Quest.observe();
  assert.ok(f.Quest.trip, 'the first visit starts');
  // Reach the dialogue and fail it: a turn-in with two unbound rows cannot be identified.
  f.Quest.tick();
  f.World.gp = { ...f.World.gp, target: 901, targetPending: false, targetCapabilities: 2 };
  qMenu(f); f.Quest.tick(); f.advance(1300); f.Quest.tick();
  qDialog(f, { kind: 4, prompt: 'SN_TALK_MENU', options: [{ choice: 5, symbol: 'SN_CON_QNO_A' }, { choice: 6, symbol: 'SN_CON_QNO_B' }] });
  f.Quest.tick(); f.Quest.tick();
  assert.equal(f.Quest.trip, null, 'the visit failed');
  // The plan is not re-made every tick: nothing happens for the whole backoff window.
  f.advance(5000);
  for (let i = 0; i < 5; i++) f.Quest.observe();
  assert.equal(f.Quest.trip, null, 'the failed quest waits out its backoff');
  f.advance(600000);
  f.Quest.observe();
  assert.ok(f.Quest.trip, 'after ten minutes the visit is tried again');
});

test('a running town trip keeps the quest waiting', () => {
  const f = questFixture({ markers: [qMarker(512, 1)] });
  f.Town.trip = { phase: 'vendor' };
  f.Quest.observe();
  assert.equal(f.Quest.trip, null, 'town services come first');
  assert.equal(f.commands.length, 0);
  f.Town.trip = null;
  f.Quest.observe();
  assert.ok(f.Quest.trip, 'with town done the visit starts');
});

test('a repeatable quest is offered and accepted again after completion', () => {
  const f = questFixture({ markers: [qMarker(512, 1)], completed: [512] });
  f.Quest.observe();
  assert.equal(f.Quest.trip?.intent, 'accept', 'a completed repeatable quest whose NPC offers again is taken');
});

test('the Abandon button sends the command once and settles on the journal answer', () => {
  const f = questFixture({ quests: [qRecord(512)] });
  f.Quest.abandon(512);
  const sent = f.commands.filter(c => c.kind === 'quest-abandon');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].refId, 512);
  // While the worker holds the transaction a second click sends nothing.
  f.World.gp.questPending = 512;
  f.Quest.abandon(512);
  assert.equal(f.commands.filter(c => c.kind === 'quest-abandon').length, 1);
  f.advance(1600);
  qPush(f, { questPending: 0, quests: [] });
  assert.match(f.Quest.message, /abandoned/);
  f.Quest.abandon(512);
  assert.equal(f.commands.filter(c => c.kind === 'quest-abandon').length, 1, 'an inactive quest is never abandoned');
});


test('Only join and accept parties while the bot is running holds party automation until Start', () => {
  let f = joinMainFixture({ rows: [{ id: 7, name: 'mainchar', members: 1, type: 1, min: 1, max: 90 }] });
  f.Settings.profile.party.onlyWhileRunning = true; f.Hunt.running = false;
  f.Party.tick(); assert.equal(f.commands.length, 0, 'stopped: nothing is sent');
  f.Hunt.running = true; f.advance(5000); f.Party.tick();
  assert.deepEqual(jm(f.commands[0]), { kind: 'party-match-join', id: 7 }, 'running: joins');
  f = fixture(); partyApplication(f); f.Settings.profile.party.onlyWhileRunning = true; f.Hunt.running = false; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 0, 'stopped: applicant left unanswered');
  f.Hunt.running = true; f.Party.tick();
  assert.equal(f.commands.filter(c => c.kind === 'party-match-answer').length, 1, 'running: accepted');
  f = joinMainFixture({ rows: [{ id: 7, name: 'mainchar', members: 1, type: 1, min: 1, max: 90 }] }); f.Hunt.running = false; f.Party.tick();
  assert.equal(f.commands.length, 1, 'default: still joins while stopped');
});

function sellStarRun(f, storageItems, bagCount = 0, x = 150, bagStars = []) {
  f.Hunt.running = false;
  const gp = f.World.gp, sold = [], moved = [];
  gp.pose = { regionId: 1, x, y: 0, z: 100 };
  gp.inventory = Array.from({ length: bagCount }, (_, n) => ({ slot: 13 + n, refObjId: 5000 + n, typeFlags: 4332, quantity: 1, name: 'Filler' }));
  gp.inventory.push(...bagStars);
  gp.storageItems = storageItems;
  let handled = 0;
  f.SellStar.start();
  for (let n = 0; n < 400 && f.SellStar.run; n++) {
    f.SellStar.tick();
    while (handled < f.commands.length) {
      const c = f.commands[handled++];
      if (c.kind === 'move') gp.pose = { ...c.destination };
      else if (c.kind === 'select') { assert.equal(Math.abs(gp.pose.x - f.World.ents.get(c.gid).x) <= 200, true, 'selected from service range'); gp.target = c.gid; gp.targetCapabilities = { 60: 4, 62: 9 }[c.gid]; }
      else if (c.kind === 'storage-open') gp.storage = { npc: c.gid, phase: 'open', capacity: 30, items: gp.storageItems };
      else if (c.kind === 'storage-move') {
        assert.equal(c.move.type, 3);
        const i = gp.storage.items.find(i => i.slot === c.move.source);
        gp.storage.items = gp.storageItems = gp.storage.items.filter(x => x !== i); gp.inventory.push({ ...i, slot: c.move.destination + (f.landShift || 0) * (moved.length + 1) }); moved.push(i.name);
      } else if (c.kind === 'shop-open') { gp.shop = { npc: c.gid, offers: [] }; gp.shopCompletionRevision++; }
      else if (c.kind === 'shop-sell') { const i = gp.inventory.find(i => i.slot === c.slot); sold.push(i.name); gp.inventory = gp.inventory.filter(x => x !== i); }
      else if (c.kind === 'npc-close') { gp.target = 0; gp.shop = null; gp.storage = null; }
    }
    f.advance(600);
  }
  return { sold, moved, gp };
}
const starItem = (slot, name, code = 'ITEM_EU_M_HEAVY_A_RARE') => ({ slot, refObjId: 7000 + slot, typeFlags: 44 | (6 << 7), name, codename: code, quantity: 1, tooltip: { fields: { rarity: 2, itemClass: /_A_/.test(code) ? 1 : /_B_/.test(code) ? 2 : 3 } } });
test('Sell Star takes only Star gear out of the warehouse and sells it', () => {
  const f = townFixture();
  const r = sellStarRun(f, [starItem(0, 'Star one'), starItem(1, 'Moon one', 'ITEM_EU_M_HEAVY_B_RARE'), starItem(2, 'Star two'), starItem(3, 'Sun one', 'ITEM_EU_M_HEAVY_C_RARE'), starItem(4, 'Favorite star')]);
  assert.deepEqual(r.sold, ['Star one', 'Star two'], f.SellStar.message); assert.deepEqual(r.moved, r.sold);
  assert.deepEqual(r.gp.inventory.filter(i => i.slot >= 13).map(i => i.name), [], 'nothing left in the bag');
  assert.equal(f.SellStar.run, null); assert.match(f.SellStar.message, /Sold 2 Star items/);
  assert.equal(f.commands.filter(c => c.kind === 'storage-move' && c.move.type !== 3).length, 0, 'never deposits');
});
test('Sell Star works in batches when the bag is nearly full and refuses to start unsafe', () => {
  const f = townFixture();
  const stars = Array.from({ length: 6 }, (_, n) => starItem(n, 'Star ' + n));
  const r = sellStarRun(f, stars, 14);
  assert.equal(r.sold.length, 6, f.SellStar.message); assert.equal(r.gp.inventory.length, 14, 'the filler is untouched');
  assert.equal(f.commands.filter(c => c.kind === 'storage-open').length > 1, true, 'came back for the next batch');
  const g = townFixture(); g.Hunt.running = true; g.SellStar.start();
  assert.equal(g.SellStar.run, null); assert.match(g.SellStar.message, /Stop hunting/);
  const h = townFixture(); h.Town.cfg().smith = null; h.SellStar.start(); assert.equal(h.SellStar.run, null); assert.match(h.SellStar.message, /Save the warehouse/);
});

test('Sell Star walks to the warehouse and the merchant when they are out of reach', () => {
  const f = townFixture(), c = f.Town.cfg();
  f.World.ents.get(62).x = c.smith.x = 900; c.smith.npc = undefined;
  const r = sellStarRun(f, [starItem(0, 'Star one'), starItem(1, 'Star two')], 0, 500);
  assert.deepEqual(r.sold, ['Star one', 'Star two'], f.SellStar.message);
  assert.equal(f.commands.some(c => c.kind === 'move'), true, 'walked');
});

test('Sell Star also sells Star gear already in the bag, with a full bag and an empty warehouse', () => {
  const f = townFixture();
  const r = sellStarRun(f, [], 0, 150, [starItem(13, 'Left over one'), starItem(14, 'Left over two'), { ...starItem(15, 'Moon left', 'ITEM_EU_M_HEAVY_B_RARE') }]);
  assert.deepEqual(r.sold, ['Left over one', 'Left over two'], f.SellStar.message);
  assert.deepEqual(r.gp.inventory.map(i => i.name), ['Moon left']);
});

test('Sell Star finds a withdrawn item that lands in another bag slot and does not walk when already near the NPC', () => {
  const f = townFixture(); f.landShift = 3;
  const r = sellStarRun(f, [starItem(0, 'Star one'), starItem(1, 'Star two')], 0, 120);
  assert.deepEqual(r.sold, ['Star one', 'Star two'], f.SellStar.message);
  assert.equal(f.commands.some(c => c.kind === 'move'), false, 'near the NPCs: no walking');
});

test("Don't pick up Star gear skips only Star equipment and is off by default", () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  const star = f.drop(41, 44), moon = f.drop(42, 44), sun = f.drop(43, 44), plain = f.drop(44, 44), potion = f.drop(45, 2284);
  star.refObjId = 901; moon.refObjId = 902; sun.refObjId = 903; plain.refObjId = 900;
  f.Items.data.set(900, { name: 'Plain', icon: '', code: 'ITEM_CH_SWORD_01_A' });
  f.Items.data.set(901, { name: 'Star', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  f.Items.data.set(902, { name: 'Moon', icon: '', code: 'ITEM_CH_SWORD_01_B_RARE_HONOR' });
  f.Items.data.set(903, { name: 'Sun', icon: '', code: 'ITEM_CH_SWORD_01_C_LEGEND' });
  f.Items.filesLoaded = true;
  assert.equal(P.skipStar, false); assert.deepEqual([star, moon, sun, plain, potion].map(e => f.Loot.allowed(e)), [true, true, true, true, true]);
  P.skipStar = true;
  assert.deepEqual([star, moon, sun, plain, potion].map(e => f.Loot.allowed(e)), [false, true, true, true, true]);
  assert.equal(f.Loot.filterWhy(star), 'star');
  P.soxOnly = true; assert.deepEqual([star, moon, sun, plain].map(e => f.Loot.allowed(e)), [false, true, true, false], 'with SoX only: Moon and Sun');
});
test('skipStar waits for an equipment drop the catalogue has never seen', () => {
  const f = fixture(), P = f.Settings.profile.hunt.pickup; f.World.charName = 'Tester';
  f.Items.filesMissing = true; P.skipStar = true;
  const unseen = f.drop(41, 44); unseen.refObjId = 901;
  assert.equal(f.Loot.allowed(unseen), false, 'with the files unserved and no wire row, it is not guessed');
  f.Items.data.set(901, { name: 'Star sword', icon: '', code: 'ITEM_CH_SWORD_01_A_RARE' });
  assert.equal(f.Loot.allowed(unseen), false, 'once the wire teaches it and it is Star, still skipped');
  f.Items.data.set(901, { name: 'Plain sword', icon: '', code: 'ITEM_CH_SWORD_01' });
  assert.equal(f.Loot.allowed(unseen), true, 'a seen plain sword is picked up');
});

test('zero-setup leveling walks back after town trips and deaths; with leveling off the reverse stays', () => {
  const f = townFixture(), c = f.Town.cfg();
  c.returnBy = 'reverse';
  // Off: unchanged. The trip reverses and a revival uses the death-location choice.
  f.Town.begin(true);
  assert.equal(f.Town.reverses(), true);
  assert.equal(f.Town.closeNext('close-vendor'), 'reverse');
  assert.equal(f.Town.trip.reverseChoice, 3, 'death location chosen');
  f.Town.fail('reset');
  // On: always walk, even with returnBy reverse and reverse scrolls in the bag.
  f.Settings.profile.leveling.on = true;
  f.commands.length = 0;
  f.World.gp.inventory.find(i => i.refObjId === 15).quantity = 50; f.World.gp.inventory.find(i => i.slot === 6).durability = 10;
  f.Town.begin(true);
  assert.equal(f.Town.walks(), true); assert.equal(f.Town.reverses(), false);
  assert.equal(f.Town.closeNext('close-smith'), 'leave');
  assert.equal(f.commands.some(cmd => cmd.reverseChoice !== undefined), false, 'no reverse command');
  f.Town.leave();
  assert.ok(f.WalkBack.active, 'the way back is a walk');
  assert.equal(f.commands.some(cmd => cmd.reverseChoice !== undefined), false);
});
test('no saved world statue is needed, and zero-setup leveling never tops up reverse scrolls', () => {
  const f = townFixture(), c = f.Town.cfg(), gp = f.World.gp;
  c.returnBy = 'reverse'; c.gate = null;
  assert.equal(f.Town.validate(), '', 'nor does a trip with leveling off (issue #114)');
  f.Settings.profile.leveling.on = true;
  assert.equal(f.Town.validate(), '');
  f.Town.begin(); f.Town.enter('buy'); gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.target = 61;
  gp.inventory = gp.inventory.filter(i => i.slot !== 14);
  gp.shop = { npc: 61, offers: [{ refObjId: 201, tab: 0, slot: 4, maxStack: 50, price: '50', currency: 1, previews: [{ refObjId: 201, typeFlags: 0x19ec }] }] };
  f.Town.buy(); assert.equal(f.commands.some(cmd => cmd.kind === 'shop-buy'), false, 'no reverse scroll is bought');
});
test('the Item mall does not buy reverse scrolls while hunting with leveling on', () => {
  const f = mallFixture();
  f.Settings.profile.mall.hp.on = false; f.Settings.profile.mall.reverse = { on: true, low: 2, target: 5 };
  f.Hunt.start();
  assert.equal(f.MallBuyer.buyers().length, 1, 'off: the reverse buyer is active');
  f.Settings.profile.leveling.on = true;
  assert.equal(f.MallBuyer.buyers().length, 0, 'on: it is skipped');
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 0);
  f.Settings.profile.leveling.on = false;
  f.MallBuyer.tick(); assert.equal(mallBuys(f).length, 1, 'off again: it buys as before');
});
test('toggling leveling during a town trip ends the trip', () => {
  const f = townFixture();
  f.Town.begin(); assert.ok(f.Town.trip);
  f.Settings.profile.leveling.on = true;
  f.Town.tick();
  assert.equal(f.Town.trip, null); assert.match(f.Town.message, /Settings or character changed/);
});

test('a level 5 character takes the level 5 spot just outside 400 m, not the level 2 spot beside the town', () => {
  const f = mallFixture();
  f.Town.cfg().arrival = { regionId: 1, x: 100, y: 0, z: 100 };
  f.Settings.profile.leveling.on = true;
  f.Leveling.spots = [[1, 300, 0, 300, 2, 2, 2, 9], [513, 100, 0, 600, 5, 5, 5, 9]]; // the level 5 one is about 434 m away
  assert.equal(f.Leveling.spot(5).level, 5, 'the level outweighs the distance: the level 5 spot is taken');
  f.Leveling.reset();
  assert.equal(f.Leveling.spot(2).level, 2, 'a level 2 character still takes the nearby spot');
  f.Leveling.reset();
  f.Leveling.spots = [[1, 300, 0, 300, 2, 2, 2, 9], [7681, 100, 0, 600, 5, 5, 5, 9]]; // about 5.7 km: beyond the reach without route data
  assert.equal(f.Leveling.spot(5).level, 2, 'nothing in reach: the old fallback');
});
test('zero-setup leveling puts a learned imbue in the imbue slot once, and a mage also gets Cold, Lightning and Fire', () => {
  const f = levelingSkillFixture(11);
  f.World.rebuildCatalog([...f.World.catalog.values(), { id: 4001, group: 400, level: 1, trainable: true, spCost: 10, masteries: [], prerequisites: [], reqStr: 0, reqInt: 0, targetRequired: false, targets: 1, active: true, nameSymbol: 'SKILL_CH_WIZARD_GIGONGTA_A' }]);
  f.World.applyGameplay({ ...f.World.gp, skills: [...f.World.gp.skills, 4001] });
  f.Settings.profile.macro.imbue = null;
  f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.mastery.ids], [514, 273, 274, 275]);
  assert.equal(f.Settings.profile.macro.imbue?.group, 400, 'the imbue skill is selected');
  f.Settings.profile.macro.imbue = null; f.advance(6000); f.Leveling.skillTick();
  assert.equal(f.Settings.profile.macro.imbue, null, 'taken out by hand: it stays out');
});
test('a character leveling before this update gets the elements once, only if its list is just the weapon mastery', () => {
  let f = levelingSkillFixture();
  f.Leveling.skillTick();
  f.Settings.profile.mastery.ids = [257]; f.Settings.profile.leveling.elements = '';
  f.advance(6000); f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.mastery.ids], [257, 273, 274, 275], 'added once');
  f = levelingSkillFixture(); f.Leveling.skillTick();
  f.Settings.profile.mastery.ids = [259]; f.Settings.profile.leveling.elements = '';
  f.advance(6000); f.Leveling.skillTick();
  assert.deepEqual([...f.Settings.profile.mastery.ids], [259], 'the player\'s own list is left alone');
});

test('zero-setup leveling sells the bag first, so a full bag no longer stops the trip and the pet can be emptied', () => {
  let f = townFixture(); f.World.freeBagSlots = () => 0;
  assert.equal(f.Town.cfg().sellBag, false);
  f.Town.begin(); f.Town.arrived();
  assert.equal(f.Town.trip, null, 'leveling off: unchanged, the full bag stops the trip');
  assert.match(f.Town.message, /free a character bag slot/);
  f = townFixture(); f.World.freeBagSlots = () => 0; f.Settings.profile.leveling.on = true;
  f.Town.begin(); assert.equal(f.Town.trip.sellFirst, true);
  f.Town.arrived();
  assert.ok(f.Town.trip, f.Town.message); assert.equal(f.Town.trip.phase, 'walk-smith', 'the merchant first: it frees the bag for the pet loot');
});

test('a completely full bag with something to store goes to the warehouse instead of stopping the trip (bag selling off)', () => {
  const f = townFixture(); f.World.freeBagSlots = () => 0;
  f.ItemRules.set([1003], { act: 'store' });
  f.World.gp.inventory.push({ slot: 16, refObjId: 1003, typeFlags: 108, quantity: 1, name: 'Other item' });
  f.Town.begin(); f.Town.arrived();
  assert.ok(f.Town.trip, f.Town.message);
  assert.equal(f.Town.trip.phase, 'walk-storage', 'the warehouse first: it makes the room');
  f.Town.cancel();
  const g = townFixture(); g.World.freeBagSlots = () => 0;
  g.Town.begin(); g.Town.arrived();
  assert.equal(g.Town.trip, null, 'nothing to store and nothing to sell: still stops, as before');
  assert.match(g.Town.message, /free a character bag slot/);
});

test('zero-setup leveling: a trip with nothing to do in town goes straight to the walk back, not to a stop that does not exist', () => {
  const f = townFixture(), gp = f.World.gp;
  f.Settings.profile.leveling.on = true; f.pet.inventory = [];
  gp.inventory.find(i => i.refObjId === 15).quantity = 50; gp.inventory.find(i => i.slot === 6).durability = 10;
  f.Town.begin(true); f.Town.arrived();
  assert.deepEqual([...f.Town.trip.order], [], 'every service is skipped');
  assert.equal(f.Town.trip.phase, 'leave', 'no walk-undefined');
  assert.doesNotThrow(() => f.Town.tick());
  assert.equal(f.Hunt.running !== undefined, true);
});

test('a corridor that walked is not checked again on the next trip', async () => {
  const f = fixture(), { from, to } = checkedArea(f, 'again', 15);
  let loads = 0;
  f.RouteCheck.region = async regionId => { loads++; return { regionId, clipper: { surface: p => ({ ...p }), available: () => true, clip: (a, b) => ({ ...b }) } }; };
  assert.ok(await f.Route.checked(from, to));
  const first = loads; assert.ok(first > 0, 'the first trip checks the map');
  assert.ok(await f.Route.checked(from, to));
  assert.equal(loads, first, 'the second trip loads nothing: every edge already walked');
});

test('the gear plan says why a piece is not bought', () => {
  const f = gearFixture(), gp = f.World.gp;
  gp.inventory.find(i => i.slot === 6).plus = 5;
  const notes = []; f.Leveling.plan(notes);
  assert.ok(notes.some(n => /^weapon: kept/.test(n)), notes.join(' | '));
  assert.ok(notes.some(n => /^(helmet|shoulders|chest|legs|gloves|boots): the town sells none/.test(n)), 'a part the town has nothing for at this level');
});
// Jangan Cave giants arrive as party giants (rarity 4 plus the party icon) and read as class 'party'.
test('a party giant is hunted with the default settings, and its own switch turns it off', () => {
  const f = fixture();
  const mob = (gid, rarity, aux) => f.World.ents.set(gid, { gid, kind: 'monster', name: 'Mob' + gid, rarity, rarityAuxIcon: aux, regionId: 1, x: 100 + gid, y: 0, z: 100, level: 5, attackFlags: 16, appearanceState: [0] }).get(gid);
  const giant = mob(60, 4, 1), party = mob(61, 0, 1);
  f.Hunt.running = true; f.Hunt.state = 'search';
  assert.equal(f.Hunt.classAllowed(giant), true, 'party giant on by default');
  assert.equal(f.Hunt.classAllowed(party), false, 'ordinary party monster still off');
  assert.equal(f.Hunt.chooseTarget()?.gid, 60);
  f.Settings.profile.hunt.classes.giantParty = false;
  assert.equal(f.Hunt.classAllowed(giant), false, 'the Giant party switch skips it');
  f.Settings.profile.hunt.classes.party = true;
  assert.equal(f.Hunt.classAllowed(giant), false, 'Party monsters no longer decides for giants');
  assert.equal(f.Hunt.classAllowed(party), true);
  assert.equal(f.botProfile({ hunt: { classes: { giant: true, party: false } } }).hunt.classes.giantParty, true, 'old saves follow Giants');
  assert.equal(f.botProfile({ hunt: { classes: { giant: false } } }).hunt.classes.giantParty, false);
});

test('Devil Spirit skills are castable and kept up while hunting when the switch is on', () => {
  const f = fixture();
  f.World.rebuildCatalog([
    { id: 3001, group: 3001, level: 1, name: 'Destroy the Devil', active: true, targetRequired: false, targets: 1, durationMs: 600000 },
    { id: 3002, group: 3002, level: 1, name: 'Monster Defence Ignore', active: true, targetRequired: true, targets: 1, durationMs: 600000 },
    { id: 3003, group: 3003, level: 1, name: 'Aimed', active: true, targetRequired: true, targets: 16 },
  ]);
  f.World.applyGameplay({ ...f.World.gp, skills: [], spiritSkills: [3001, 3002, 3003] });
  f.Settings.profile.macro.buffs = [];
  f.advance(600000);
  assert.equal(f.World.learned(3001), true, 'a lent skill counts as castable');
  assert.equal(f.Combat.buffs(true), false, 'off by default');
  f.Settings.profile.macro.spirit = true;
  assert.equal(f.Combat.buffs(false), false, 'not while walking back');
  assert.equal(f.Combat.buffs(true), true);
  assert.equal(f.commands.at(-1).skillId, 3001);
  assert.equal(f.Settings.profile.macro.buffs.length, 0, 'the saved buff list is left alone');
  f.World.gp.buffSlots = [{ state: 'active', effect: { gid: 1, skill: 3001, remainingMs: 600000, receivedAtMs: f.World.simNow() } }];
  f.advance(2000);
  assert.equal(f.Combat.buffs(true), true);
  assert.equal(f.commands.at(-1).skillId, 3002, 'a self-castable target skill is aimed at the character');
  assert.equal(f.commands.at(-1).gid, f.World.localGid());
  f.World.gp.buffSlots.push({ state: 'active', effect: { gid: 1, skill: 3002, remainingMs: 600000, receivedAtMs: f.World.simNow() } });
  f.advance(2000); f.commands.length = 0;
  assert.equal(f.Combat.buffs(true), false, 'both up; the enemy-only skill is never a buff');
  f.World.applyGameplay({ ...f.World.gp, spiritSkills: [] });
  assert.equal(f.World.learned(3001), false, 'a lapsed Spirit lends nothing');
  assert.match(f.Spirit.status(), /No Devil Spirit skills/);
});
