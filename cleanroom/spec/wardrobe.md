# Clean-room spec: Wardrobe core

Behaviour for `core-wardrobe.js`: the local "wardrobe". It lets the player preview other equipment,
avatar (fashion) items, pets and mounts **on their own screen only**: it changes what the game is shown
through the display rewriters, never the real inventory or anything sent to the server.

The answer key is `cleanroom/vectors/wardrobe.json` (scenarios in `cleanroom/wardrobe-scenarios.cjs`,
fixtures in `cleanroom/wardrobe-harness.cjs`); `node cleanroom/test/wardrobe.test.cjs` must report no
differences.

Plain script text, English only. Globals other code uses (define these, and nothing that clashes with them):
`WdData`, `Wardrobe`, and the helper functions `wdAvatarName`, `wdFold`, `wdJobMode`, `wdKindName`,
`wdSlotName`, `wdTid4`. Anything else you need, keep private (inside an object or a function, or with a
name of your own that can't clash). At load, register the two display rewriters (see the end).

## Available
Clean-room helpers (`now`, `clamp`, `isNum`, `Log`), `World`, `Display`, `Settings.profile.wardrobe` and
`Settings.saveProfile()`, `UI.toast(text, kind, ms)`, `setTimeout`, `Math.random`, and:
- `Items`: `name(ref)`, `text(key, fallback)`, `iconDdj(ref)`, `slotName(slot)`, `ready()` (a promise).
- `Assets`: `wardrobe()` → `{ items, models }`, `npcModels()` → an array, `texts()` → an object (all promises).
- `LeanWardrobe.load(force)` (the bot's own loader, which calls `WdData.load`).

## Game data facts
**Type flags** (`tf`, an item's type word, read as an unsigned 32-bit number): TID3 = bits 7–10,
TID4 = bits 11–15 (5 bits). Equipment is recognised by `(tf & 126) === 44`. An equipment type word is built
as `(TID4 << 11) | (TID3 << 7) | 32 | 12`, as unsigned. TID3 classes: 1/2/3 Chinese garment/protector/armour,
9/10/11 the European ones (+8), 4 shield (and arrows/bolts), 6 weapon, 7 job suit. Avatar items: TID4 =
avatar slot + 1, with the low bits `1708`. Bit 0 marks a mall copy and is ignored when learning type words.

**Equipment slots** 0–8: head, chest, shoulders, hands, legs, feet, weapon, shield, job suit. The armour TID4
per armour slot 0–5 is 1, 3, 2, 5, 4, 6. **Avatar slots** 0–3: hat, dress, attachment, flag.

**Weapon TID4** by kind: SWORD 2, BLADE 3, SPEAR 4, TBLADE 5, BOW 6, EUSWORD 7, TSWORD 8, AXE 9,
DARKSTAFF 10, TSTAFF 11, CROSSBOW 12, DAGGER 13, HARP 14, STAFF 15, FORT 16. Job suit TID4: TRADER 1,
THIEF 2, HUNTER 3, VOUCHER 5.

**Animation family** of a weapon type word (by TID4): 2, 3 → sword; 4, 5 → spear; 6, 12 → bow;
7 → 1hsword; 8 → 2hsword; 9 → axe; 10, 15 → 1hstaff; 11 → 2hstaff; 13 → dagger; 14 → harp; else none.

**Job mode**: a type word is a worn job suit that sets the game's job mode when `(tf & 2046) === 940` and its
TID4 is 1, 2 or 3 (trader, thief, hunter).

**One-handed weapons** (a shield may go with them): SWORD, BLADE, EUSWORD, DAGGER, DARKSTAFF, STAFF.

## Helpers used elsewhere
- `wdTid4(tf)`: TID4 of `Number(tf)` (unsigned).
- `wdJobMode(tf)`: the job-mode test above (a boolean).
- `wdFold(s)`: `String(s)` lower-cased, an empty string for falsy `s`.
- `wdAvatarName(slot)`: `Hat`, `Dress`, `Attachment`, `Flag`, else `''`.
- `wdSlotName(slot)`: `Items.slotName(slot)` when it gives a non-empty name, else `Head`, `Chest`,
  `Shoulder`, `Hands`, `Legs`, `Feet`, `Weapon`, `Shield`, `Job suit` by slot, else `''`.
- `wdKindName(kind)`: Sword, Blade, Spear, Glaive (TBLADE), Bow, One-handed sword (EUSWORD), Two-handed
  sword (TSWORD), Dual axe (AXE), Dark staff, Two-handed staff (TSTAFF), Crossbow, Dagger, Harp, Staff,
  Fortress weapon (FORT), Shield; an unknown kind is returned as it is (`''` for a missing one).

## Reading item code names
Every catalogue row's code name is parsed into an object `m`:
- **Weapons, shields, armour** match the grammar
  `ITEM_<race>_` + either `<sex>_<class>_<degree>_<part>` (sex `M`/`W`, class `CLOTHES`/`LIGHT`/`HEAVY`,
  two-digit degree, part `HA`/`CA`/`SA`/`BA`/`LA`/`AA`/`FA`) or `<kind>_<degree>` (kind one of SWORD,
  BLADE, SPEAR, TBLADE, BOW, DAGGER, TSWORD, AXE, CROSSBOW, DARKSTAFF, TSTAFF, HARP, STAFF, SHIELD;
  two-digit degree), then `_<grade>` (`A`/`B`/`C`), then optionally `_<suffix>` (DEF, SUPER, RARE, MAGIC,
  LEGEND, MYTH), optionally followed by `_HONOR`, and nothing after. Race is `CH` or `EU`.
  `m` = `{ race, grade, sox, plain }` plus, for weapons/shields, `kind` (a European SWORD is `EUSWORD`) and
  `deg` (number); for armour `sex`, `cls`, `deg` (number), `part`. `sox` (Seal of Star/Moon/Sun) is the grade's
  position A=1, B=2, C=3 when the suffix is RARE, MAGIC, LEGEND or MYTH, else 0. `plain` is true when there's
  no suffix. (Key order: race, grade, sox, plain, then the rest as listed.)
- `ITEM_FORT_FORTRESS_HAMMER_<n>` / `..._AXE_<n>` (at the start): `{ race: '', kind: 'FORT', deg: n or 0,
  sox: 0, plain: true }`.
- Ending in `_TRADE_<TRADER|THIEF|HUNTER>_<n>`: `{ job, deg: n or 0, sox: 0, plain: true }`.
- Ending in `_FRPVP_VOUCHER_<A–E>`: `{ job: 'VOUCHER', deg: 0, sox: 0, plain: true }`.
- Anything else: `{ deg, sox: 0, plain: true }`, with `deg` the first `_<two digits>_` in the code, or 0.

## WdData: the catalogue
Properties: `rows` (`null` until built), `byId` (Map), `bodyByModel` (Map), `modelName` (Map), `pets`,
`mounts` (arrays), `petIds`, `mountIds` (Sets), `forBody` (Map, a cache), `promise`, `failedAt` (−∞),
`error` (`''`), `texts`, `petsReady` (false), `petPromise`, `petFailedAt` (−∞).
- `ready()`: whether `rows` is set.
- `load(force)`: a promise of true/false. Already built → true. A load running → that same promise. A
  failure less than 30 s ago and not forced → false (without trying). Otherwise clear `error`, then fetch
  `Assets.wardrobe()`, `Assets.npcModels()`, `Assets.texts()` and `Items.ready()` together. Without an
  `items` array: an error `'wardrobe catalogue unavailable'`. Build from them (models: the array or empty;
  texts: the object or empty) and resolve true. On any error: remember the time in `failedAt`, the message in
  `error`, log `Log.warn('Wardrobe catalogue could not be loaded: <error>')`, resolve false. Either way
  forget the running promise when done.
- **Building** from `wd` (`items` and `models`), `models` (the npc model list) and `texts`:
  - rows: each `wd.items` entry that is an array with an integer id `[0]`. Equipment slot `[2]` counts when
    it's an integer 0–8, avatar slot `[3]` when an integer 0–3 (else −1 each); skip rows with neither. A row
    is `{ id, code: String([1] or ''), slot, av, bodies: a Set of the comma-separated body keys in [4] (empty
    pieces dropped), glow: 1 if [5] is truthy else 0, ac: [6] or 0 }` (in that key order), plus `m` = the
    parsed code name. Keep catalogue order; `byId` maps id → row.
  - `wd.models` entries (arrays): a code `CHAR_<CH|EU>_<MAN|WOMAN>_...` maps the model id to the body key
    `CH_M`, `CH_W`, `EU_M` or `EU_W` in `bodyByModel`. Entries whose `[2]` is truthy are mounts:
    `{ id, code, name }` with the name from `nameOf(code)`, also put in `modelName`; `mounts` sorted by name
    (`localeCompare`), `mountIds` their ids.
  - pets from the npc model list (see below); if that leaves no pets, set `petFailedAt` to now.
  - clear `forBody`, keep `texts`, and set `rows` last.
- `nameOf(code)`: the family is the code without a trailing `_<digits>`. The first of `texts['SN_' + k]`
  for k = the code, the family, the family + `_01` that exists. Otherwise the family without a leading
  `COS_<letter>_`, lower-cased, with each `_`-separated word capitalised and joined by spaces.
- **Pets** from a model list: entries that are arrays with an integer id and `[2] === 'cos'`. Each one's name
  (`nameOf`) goes into `modelName`. Group by family, in first-seen order, leaving out the families
  `COS_P_PINKPIG` and `COS_P_SPOT_RABBIT` (they look the same as others). Within a family, order by id. A
  family with one model gives `{ id, code, name, size: '' }`; with more, two entries: the first
  `{ id, code, name, size: 'small', fam }` and the last `{ ..., size: 'large', fam }`. The name comes from
  the family's first model. Sort all by name, and for the same name `small`/unsized before `large`.
  `petIds` their ids, `petsReady` = at least one pet.
- `loadPets(force)`: a promise of true/false. False when there are no rows yet or pets are already there.
  A running retry → the same promise. Not forced and less than 30 s since `petFailedAt` → false. Otherwise
  fetch `Assets.npcModels()`; rebuild the pets only from a non-empty array; when there are still none, set
  `petFailedAt` to now; resolve `petsReady`. Errors set `petFailedAt` and resolve false.
- `rowsFor(body)`: `[]` without rows or body; otherwise the rows whose bodies include it, computed once per
  body and then returned as the same array.
- `bodyOf(modelRef)`: the body key, or `''`.
- `classKey(row)`: `''` for a missing row; avatars `'v<av>'`; weapons `'w:<kind>'`; shields `'s:<race>'`;
  armour `'a:<race>:<cls, or the row's ac when no cls>:<slot>'`; job suits `'j:<job>'` (missing parts as
  empty text). Else `''`.
- `formulaTf(row)`: the expected type word, 0 for a missing row. Avatars: `((av + 1) << 11) | 1708`.
  Weapons: from the kind's TID4 with TID3 6, or 0 for an unknown kind. Shields: TID4 2 for European, else 1,
  TID3 4. Armour (slots 0–5): TID4 by slot, TID3 = the class (CLOTHES 1, LIGHT 2, HEAVY 3; without a parsed
  class the row's `ac` clamped to 1–3, 1 when missing) + 8 for European. Job suits: the job's TID4 (1 when
  unknown), TID3 7. All unsigned.

## Wardrobe
Properties: `win` (`null`), `cssDone` (false), `inv`, `baseInv`, `av`, `baseAv` (`null`), `body` (`''`),
`learned` (Map: class key → type word seen on a real item), `warned` (Set), `applyTimer` (0), `leftTimer`
(0), `learnAt` (0), `sig`, `hsig` (`''`), `loadReq` (false), `view` = `{ tab: 'items', slot: 'e6', q: '',
kind: '', cls: '', deg: 0, rar: '', page: 0 }`, `setOpt` = `{ deg: 0, cls: '', sox: 0, weapon: '', shield:
false, plus: 0 }`, `el` (`{}`). Slot ids used by the window: `'e<0–8>'` equipment, `'a<0–3>'` avatar,
`'p3'`/`'p4'`/`'pm'` attack pet / pickup pet / mount.

### Settings
- `cfg()`: `Settings.profile.wardrobe`, repaired in place: `eq` and `av` become `{}` unless they're plain
  objects (not arrays); `pet` becomes `{ atk: 0, pick: 0, mount: 0 }` unless it's an object; `presets`
  `{}` unless a plain object. Returns that same object. Settings fields: `on`, `eq` (slot → `{ ref, plus,
  hide }`), `av` (slot → `{ ref }` or `{ hide: true }`), `pet`, `hideAvatars`, `phantom` (also show items in
  empty slots), `realAnim` (weapons keep the real animation family), `presets`, `undo`.
- `active()`: on, catalogue ready, and a body known.
- `hasOverrides(c = cfg())`: any `eq` or `av` key, any pet set, or `hideAvatars`.
- `outfit()`: a deep copy (via JSON) of `{ eq, av, pet, hideAvatars: boolean }`.
- `useOutfit(o)`: from a deep copy of `o` (JSON; nothing usable → `{}`): `eq` and `av` when they're objects
  (else `{}`), `pet` with each of `atk`/`pick`/`mount` as an integer clamped to 0…4294967295 (non-numbers 0,
  rounding toward zero), `hideAvatars` as a boolean.
- `snapshot()`: store `outfit()` as `cfg().undo`.
- `petKey()`: the three pet ids (0 for missing) joined with commas.

### Which overrides are allowed
- `validEq(slot, ref)`: the catalogue row with id `Number(ref)` when ref is truthy, the row's equipment slot
  is that slot, and its bodies include the current body; else `null`.
- `validAv(slot, ref)`: the same for avatar slots.

### Learning real type words
- `learn()`: only once the catalogue is ready. For every item in `gp.inventory`, then `gp.avatarInventory`
  (each only when an array), then each entity's `equipment` and `avatars` arrays (entities in map order),
  skipping missing items: when the item's `refObjId` is an integer and its `typeFlags` a finite number, and
  its catalogue row has a class key not learned yet, learn `typeFlags` (unsigned, bit 0 cleared) for that key.
  When the formula gives a non-zero type word that differs, warn once per key:
  `Log.warn('Wardrobe: <code> typeFlags <learned>, formula <formula> (using the real value)')`.
- `tfFor(row)`: the learned type word for the row's class key when there is one, else `formulaTf(row)`.
- `avTf(slot)`: the learned word for `'v<slot>'`, else the avatar formula.

### What the game is shown: equipment
`groupOf(tf)`: `'n'` when not equipment; then by TID3: 6 `'w'`, 4 `'s'`, 7 `'j'`, 1/2/3/9/10/11 `'a'`, else `'x'`.
`slotGroup(slot)`: 6 `'w'`, 7 `'s'`, 8 `'j'`, else `'a'`.

`eqPlan(base)`: a Map slot → `{ item }` (replace), `{ item, add: true }` (add to an empty slot) or
`{ hide: true }`. Empty unless `active()`. "The real armour" is the first item in `base` in slots 0–5 that
is equipment with an armour TID3. For each slot 0–8 with an override object `o` in `cfg().eq` (in slot order),
with `real` = the base item in that slot (or `null`):
- `o.hide`: hide the real item, if there is one; except a worn job suit in slot 8 (job mode), which stays,
  because removing it would switch the game out of the job mode.
- otherwise `row = validEq(slot, o.ref)`; a plus override counts only for slots 6 and 7, when `o.plus` is
  present and `Number(o.plus)` is a finite number (so a numeric string counts), as an integer clamped to 0–255. Neither → nothing.
- with a real item: "same class" = `groupOf(real.typeFlags) === slotGroup(slot)`; the real plus is its
  `plus` when an integer 0–255, else 0.
  - no row (plus only): when same class and the plus differs from the real one, replace with a copy of the
    real item with that plus. Else nothing.
  - the row is the real item itself and there's no plus override: nothing.
  - same class: a copy of the real item with `refObjId` = row id, `typeFlags` = `weaponTf(row, real type)`
    for slot 6 or the real type word otherwise, and `plus` = the override or the real plus.
  - not the same class: replace with `standIn(slot, row, plus override or 0, real armour, real)`.
- no real item: when there's a row and `phantom` is on, add `standIn(slot, row, plus or 0, real armour, null)`.

`weaponTf(row, realTf)`: the base is the real type word (unsigned) when given, else a weapon word with
TID4 0 (unarmed). The fake is `tfFor(row)`; when it's 0, the base. Without `realAnim`, the fake. With it, the
fake only when its animation family equals the base's, else the base (so skills keep their animations).

`standIn(slot, row, plus, realArmor, real)`: a new item object for a slot without a real item of that class:
- type word: `tfFor(row)`; for armour slots with a real armour and a non-zero word, rebuild it with the
  word's TID4 and the real armour's TID3 (so the game doesn't see a mixed set); for slot 6, `weaponTf(row,
  <real's type word when the real item is a weapon, else nothing>)`; for slot 8 always a job suit word with
  TID4 0 (normal mode). When still 0: shields TID4 1/TID3 4, else the slot's armour TID4 (1 when none) with TID3 1.
- `{ slot, refObjId: row id, typeFlags, plus (integer 0–255), quantity: 1, durability: 0, variance: the
  real item's variance when truthy else '0', magic: a copy of the real item's magic array or [],
  magicReferences: the same, name: Items.name(id) (or '#<id>' without Items), icon }`, where icon is
  `Items.iconDdj(id)` with a leading `icon/` or `icon\` removed and `/` turned into `\`, or `''`.

`buildInv(base)`: a new array. Without a plan, a copy of `base`. Otherwise walk `base`: items in a planned
slot 0–8 (integer slots) are replaced by the plan's item, or dropped for a hide; other items stay. Then
insert each planned add (in plan order) before the first item with a higher slot number, or at the end.

### What the game is shown: avatars
- `avSlotOf(a)`: the catalogue row's avatar slot when it has one, else `wdTid4(a.typeFlags) − 1` (a missing
  `a` gives −1).
- `buildAv(base)`: a copy of `base` unless active. `hideAvatars` → `[]`. Overrides per slot 0–3 (objects
  only): `hide` → hidden; else a valid avatar row. No overrides → a copy. Otherwise the base avatars (missing
  ones dropped) whose slot isn't overridden, then for each overridden slot with a row (in slot order)
  `{ slot, refObjId: id, typeFlags: avTf(slot), plus: 0 }`.

### The rewriters, and updating in place
The game keeps the arrays it's handed, so later changes are written **into those same arrays**.
- `onGameplay(state)`: nothing (`undefined`) unless the state is an object with an `inventory` array.
  Otherwise build the inventory, remember the state's inventory as `baseInv` and the result as `inv`, and
  return a shallow copy of the state with `inventory` = the result.
- `onEntity(e)`: nothing for a non-object. For `kind: 'local-player'`: once the catalogue is ready, take
  the body from its model (`bodyOf(e.refObjId)`); when it changed, store it and `rebuildInv()`. Then build the
  avatars from `e.avatars` (or `[]`), remember them as `baseAv` and the result as `av`, and return a shallow
  copy with `avatars` = the result. For `kind: 'cos'`: `petLook(e)`. Anything else: nothing.
- `petLook(e)`: nothing unless on and ready. With the pet's TID4 from `e.tidWord` (bits 11–15): the mount we
  ride (`local.mountedOn === e.gid`) with TID4 1 or 2 → the chosen mount if it's a known mount; our own pet
  (`ownerGid` = our gid, our gid truthy) with TID4 3 → the chosen attack pet if it's a known pet; TID4 4 →
  the chosen pickup pet likewise. Nothing when there's no wanted model or it's already that model; otherwise
  a shallow copy with `refObjId` = the wanted model.
- `rebuildInv()`: when both `inv` and `baseInv` exist, rebuild from `baseInv` and replace `inv`'s contents.
- `applyNow()`: `rebuildInv()`, and when `av` and `baseAv` exist, replace `av`'s contents with
  `buildAv(baseAv)`. Errors are caught and logged as `Log.warn('Wardrobe (<what>): <message>')`.
- `applySoon()`: one `applyNow()` 40 ms later (a call while one is pending does nothing extra).

### Actions from the window
- `changed(pet)`: `Settings.saveProfile()`, `applySoon()`, and when `pet` is true and we have a pet or mount
  out (`myCos()`), `UI.toast('The pet and mount look changes with the animal’s next update (movement).',
  'info', 3500)` (with a typographic apostrophe). The window is never open in this build (`isOpen()` returns
  false), so nothing is redrawn.
- `ensureEq(slot)`: the slot's override object, created as `{}` when missing or not an object.
- `tidyEq(slot)`: remove the slot's override when it has no ref, no plus (null/undefined) and no hide.
- `pick(row)` for `view.slot`: equipment: picking the row that's already chosen (and not hidden) removes the
  ref; otherwise set the ref and remove a hide; then tidy. Avatar: picking the same row removes the override,
  else sets `{ ref }`. Then `changed(false)`.
- `setPet(kind, ref)`: toggle (`ref` again → 0, else `ref` or 0); `changed(<whether it changed>)`.
- `resetSlot(id)`: remove an equipment or avatar override, or clear a pet; `changed(<pets changed>)`.
- `toggleHide(id)`: equipment: remove a hide; else for a worn job suit in slot 8,
  `UI.toast('A worn job suit cannot be hidden: the game reads the job mode from this slot.', 'warn', 4000)`;
  else hide, and for the weapon slot with a real weapon item there,
  `UI.toast('With the weapon hidden, skill animations and hit effects may not play.', 'warn', 4000)`; then
  tidy. Avatar: toggle `{ hide: true }`. Then `changed(false)`.
- `resetAll()`: nothing without overrides; otherwise `snapshot()`, clear everything (empty eq/av, no pets,
  hideAvatars off), `changed(<pets changed>)`, `UI.toast('Back to the real look ("Undo" restores the previous
  outfit).', 'info', 3000)`.
- `undo()`: nothing without `undo`; otherwise swap the current outfit and the stored one, `changed(<pets changed>)`.
- `randomize()`: nothing when the body has no rows. Otherwise `snapshot()`, then build a new outfit with
  `Math.random()` in this exact order: for armour slots 0–5, one random row of that slot when there are any;
  a random weapon (slot 6, with a kind that isn't FORT) with a random plus 0–12, and then, when it's
  one-handed and there are shields, with probability 0.7 a random shield with a random plus 0–12, otherwise
  hide the shield slot when a real shield (group `'s'`, not arrows) is worn; for avatar slots 0–3, with
  probability 0.3 for the dress and 0.5 for the others, a random row. "Random" means
  `list[Math.floor(Math.random() × length)]`; the probability checks draw one `Math.random()` each, plus
  `Math.floor(Math.random() × 13)`. Draw only when the list is non-empty, in the order written here.
  Replace `eq` and `av`, `hideAvatars` off, `changed(false)`.
- `bestRow(rows, slot, test)`: the row of that slot passing `test` with the best score: 4 + (2 when plain or
  sealed) + (1 for grade A); ties go to the lower id. `null` when none.
- `applySet()`: from `setOpt`: `{ n: 0, miss: 0 }` without rows, degree or class. Otherwise `snapshot()`;
  a row matches the seal when `sox` is set and equal, or `sox` is 0 and the row is unsealed. For armour slots
  0–5 take `bestRow` of that class and degree; when at least one was found, set each found slot to `{ ref }`
  (counting `n`) and remove the others (counting `miss`). A weapon of the chosen kind and a shield (when
  wanted) come from the highest degree from the set's down to 1 that has a matching row, set as
  `{ ref, plus }` with the plus as an integer 0–255, each counting `n`. `changed(false)`; return `{ n, miss }`.
- `savePreset(name)`: the name trimmed and cut to 32 characters; refuse (false) an empty name or
  `__proto__`, `constructor`, `prototype`. A new name when 40 presets exist: `UI.toast('Up to 40 outfits can
  be stored.', 'warn', 2500)`, false. Otherwise store `outfit()` under it, `Settings.saveProfile()`, true.
- `loadPreset(name)`: only an own, object-valued preset: `snapshot()`, `useOutfit(it)`, `changed(<pets changed>)`.
- `deletePreset(name)`: delete it, `Settings.saveProfile()`.
- `myCos()`: `{ p3, p4, pm }`, all `null` without our gid; else from the entities of kind `'cos'`: the one we
  ride → `pm`; else ours with TID4 3 → `p3`, TID4 4 → `p4`.
- `realEq(slot)`: the real inventory item in that slot, or `null`. `realAv(slot)`: the local entity's avatar
  for that slot, or `null`.
- `isOpen()`: false. `ensureData(force = false)`: `LeanWardrobe.load(force)`.
- `tick()`: before the catalogue is ready: when in the world, on and with overrides, `ensureData()`; nothing
  else. Once ready: when the local model's body is known and changed, store it and `applyNow()`; every
  2 s at most (more than 2000 ms since `learnAt`), set `learnAt` and `learn()`.

## Registration at load
`Display.addGameplay('wardrobe', state => Wardrobe.onGameplay(state))` and
`Display.add('wardrobe', entity => Wardrobe.onEntity(entity))`.
