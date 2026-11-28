# Clean-room spec: core helpers

Behaviour the new `core-util.js`, `core-geometry.js` and `core-attackable.js` must have. Written from
observed behaviour and the game's data formats. It describes *what* happens, never how the reference
did it. The answer key is `cleanroom/vectors/helpers.json`; `node cleanroom/test/helpers.test.cjs` must
report no differences.

All three files are plain script text concatenated into one userscript (no modules, no `export`).
Names below are globals of that script; other parts of the bot call them by these exact names.
Strings are English only (the build rejects Turkish letters).

## Environment the files can rely on

- `W`: the page's window object (defined earlier in the script). Storage is `W.localStorage`.
- `performance.now()`, `Date.now()`, `setTimeout`, `clearTimeout`, `console`, `BigInt`.
- `World`: defined later in the script. Read it only inside a function body, at call time.

## Declaration kinds (checked)

- These must be **function declarations** (callable from code that appears earlier in the script):
  `fmtInt fmtBig fmtDuration fmtClock toBigInt splitList deepMerge debounce` (core-util.js) and
  `regionDelta dist2D displayCoords monsterClass rotationKey effectiveMaxHp` (core-geometry.js).
- `Emitter` is a class. Everything else is a `const`: `now clamp isNum sleep bus Log Store` and
  `SECTOR DUNGEON RARITY RARITY_HP ItemType ABNORMAL_NAMES CURABLE_MASK isAttackableMob`.

---

## core-util.js

### Small values
- `now()`: the value of `performance.now()`.
- `clamp(v, lo, hi)`: `lo` if `v < lo`, else `hi` if `v > hi`, else `v` unchanged (no coercion of the
  returned value; with NaN bounds nothing compares true, so `v` comes back as is). The `lo` test wins
  when `lo > hi`.
- `isNum(v)`: true only for a value of type number that is finite. Numeric strings are false.
- `sleep(ms)`: a Promise that resolves with `undefined` after a single `setTimeout` of `ms`.

### Formatting
- `fmtInt(n)`: `'-'` unless `isNum(n)`. Otherwise round to the nearest integer with `Math.round`
  (so -0.5 becomes -0, shown `"-0"`) and format with the **Turkish locale** `'tr-TR'`
  (dot as thousands separator: 1234567.89 → `"1.234.568"`).
- `fmtBig(v)`: convert with `BigInt(v)` and format in `'tr-TR'`. If the conversion throws, return
  `String(v)`, except `null`/`undefined`, which give `'-'`.
- `fmtDuration(ms)`: anything that is not a finite number, or is negative, counts as 0. Whole seconds
  (floored) are shown as `H:MM:SS`: hours not padded and not capped (100 hours → `"100:00:00"`),
  minutes and seconds two digits.
- `fmtClock(ts)`: the local time of `new Date(ts)` as `HH:MM:SS`, each part two digits. An invalid date
  gives `"NaN:NaN:NaN"`.

### Conversion and lists
- `toBigInt(v)`: `BigInt(v)`, with `null`/`undefined` treated as 0. Any conversion error gives `0n`.
- `splitList(text)`: `String(text)` (empty for any falsy value), split on commas, semicolons and line
  feeds, each piece trimmed and lower-cased, empty pieces dropped. Returns an array of strings.

### deepMerge(base, over)
Layers saved settings (`over`) onto defaults (`base`). The default's shape wins:
- `base` is an array: a shallow copy of `over` if `over` is an array, otherwise a shallow copy of `base`.
- `base` is not a non-null object (a primitive, `null` or `undefined`): `over`, unless `over` is
  `undefined`, in which case `base`.
- `base` is an object: a **new** object. First every own key of `base`, in `base`'s order, merged
  recursively with `over[key]` (read as `undefined` when `over` is falsy). Then, if `over` is a non-null
  object, every own key of `over` that `base` does not have, in `over`'s order, copied **by reference**.
  A truthy non-object `over` (a number, a string) still has its properties read for `base`'s keys, so
  `deepMerge({0: 'x'}, 'ab')` gives `{0: 'a'}`.

### debounce(fn, ms)
Returns a function. Each call cancels the pending run and schedules `fn` with the latest arguments
after `ms`, so a burst runs `fn` once, `ms` after the last call, with that call's arguments.

### Emitter (event bus) and `bus`
- `new Emitter()`. `on(event, fn)` subscribes `fn` (the same function twice counts once per event) and
  returns an unsubscribe function, which returns `true` if it removed the subscription and `false` if
  it was already gone.
- `emit(event, ...args)` returns `undefined` and calls every subscriber of `event` with `args`, in
  subscription order. It works on a snapshot taken when the emit starts: a handler added during the
  emit is not called by it, and one removed during it is still called. A handler that throws doesn't
  stop the others; the error is reported with `console.error('[NIX]', event, error)`. Emitting an event
  with no subscribers does nothing.
- `bus` is one shared `Emitter` instance.

### Log
An object with exactly these properties: `lines`, `add`, `info`, `warn`, `error`, `cmd`.
- `lines`: an array of entries `{ at, level, text }`, oldest first. `at` is `Date.now()`, `text` is
  `String(text)`. It keeps the newest **400** entries.
- `add(level, text)`: appends an entry. For level `'error'` it also calls
  `console.warn('[NIX]', text)` with the original `text`. Then it emits `'log'` on `bus` with the entry.
- `info(t)`, `warn(t)`, `error(t)`, `cmd(t)` call `this.add(<level>, t)` with levels
  `'info' 'warn' 'error' 'cmd'`, passing just those two arguments. They must look up `this.add` on each
  call: the logging module replaces `Log.add` (and adds `Log.command`) after load, and these four must
  then go through the replacement.

### Store (per-browser saved data)
An object with exactly `prefix`, `get`, `set`, `remove`, `keys`. Every key is stored in
`W.localStorage` under `prefix + key`, with `prefix` = `'sroBotLean:v1:'`. No method ever throws.
- `get(key, def)`: `def` when nothing is stored, when the stored text is not valid JSON, or when storage
  throws. Otherwise the parsed JSON.
- `set(key, value)`: stores `JSON.stringify(value)` and returns `true` (an `undefined` value is stored
  the way `setItem` stores it, so a later `get` returns `def`). If stringifying or storage throws, it
  logs `Log.warn('Could not save settings: ' + error)` (through `Log.warn`, so a replaced `Log.add`
  sees it) and returns `false`.
- `remove(key)`: removes it and returns `undefined`; errors are ignored.
- `keys()`: the stored keys that start with the prefix, with the prefix removed, in storage index order.
  If storage throws partway, it returns the keys collected so far (an empty array if it fails at once).

---

## core-geometry.js

### World coordinates
Positions are `{ regionId, x, z }`. A region is a 1920 × 1920 unit square. Outside dungeons, a
`regionId`'s low 8 bits are the region's X index and `regionId >>> 8` is its Z index. Bit `0x8000`
marks a dungeon: dungeon positions only compare within the same `regionId`.
- `SECTOR = 1920`, `DUNGEON = 0x8000`.
- `regionDelta(a, b)`: the `[dx, dz]` offset from `a` to `b`.
  - If either `regionId` has the dungeon bit: `null` if the two `regionId`s differ (strict `!==`),
    otherwise `[b.x - a.x, b.z - a.z]`.
  - Otherwise `[b.x - a.x + (bX - aX) * 1920, b.z - a.z + (bZ - aZ) * 1920]`, with X = `regionId & 255`
    and Z = `regionId >>> 8` (use JavaScript's 32-bit bitwise operators on `regionId` as given).
- `dist2D(a, b)`: `Infinity` if either is missing or the delta is `null`; otherwise `Math.hypot` of the delta.
- `displayCoords(p)`: the X/Y the game's minimap shows. `null` for a missing `p`. In a dungeon:
  `{ x: trunc(p.x / 10), y: trunc(p.z / 10), dungeon: true }`. Otherwise
  `{ x: (X - 135) * 192 + trunc(p.x / 10), y: (Z - 92) * 192 + trunc(p.z / 10) }` (no `dungeon` key).
  `trunc` rounds toward zero.

### Monster grade
A monster's spawn data has `rarity` (missing = 0) and `rarityAuxIcon` (1 = party monster).
- `RARITY = { 0: 'normal', 1: 'champion', 3: 'unique', 4: 'giant', 5: 'titan', 6: 'elite' }`.
- `RARITY_HP = { normal: 1, champion: 2, unique: 1, giant: 20, titan: 100, elite: 4 }`.
- `monsterClass(e)`: `'normal'` for a missing `e`; `'party'` when `rarityAuxIcon === 1` (strictly the
  number 1); otherwise the `RARITY` name, or `'normal'` for unknown values.
- `rotationKey(cls)`: `'unique'` for `'titan'`; any other value unchanged.
- `effectiveMaxHp(e)`: `undefined` if `e` is missing or `e.maxHp` is not a finite number. Otherwise
  `maxHp × RARITY_HP[grade from rarity alone, unknown = normal] × (10 if rarityAuxIcon === 1 else 1)`.

### Item type words
An item's `typeFlags` (`tf`) packs the game's type IDs: bit 1 (value 2) is a flag,
TID1 = `(tf >> 2) & 7`, TID2 = `(tf >> 5) & 3`, TID3 = `(tf >> 7) & 15`, TID4 = `tf >>> 11`.
Use 32-bit bitwise operators on `tf` as given (odd inputs such as negatives, fractions, `null` and
strings must follow those semantics; the vectors include them). Bit 0 is ignored by all predicates.
`ItemType` is an object with exactly these eight functions:
- `isPotion(tf)`: bit 1 clear, TID1 = 3, TID2 = 3, TID3 = 1.
- `potionCategory(tf)`: TID4 for a potion (1 HP, 2 MP, 3 vigor; 4, 5, 7, 9 are companion potions), else 0.
- `isCure(tf)`: bit 1 clear, TID1 = 3, TID2 = 3, TID3 = 2, and TID4 ≠ 7 (7 is the companion cure).
- `useTarget(tf)`: what else an item-use needs. `''` unless TID1 = 3 and TID2 = 3 (bit 1 not checked).
  Here TID4 is taken as **5 bits**, `(tf >>> 11) & 31`. Then:
  TID3 = 1 and TID4 = 6 → `'revival'` (companion revival scroll);
  TID3 = 13 and TID4 = 12 → `'summoner'`;
  TID3 = 1 with TID4 in {4, 5, 7, 9}, or TID3 = 2 with TID4 = 7 → `'companion'`; otherwise `''`.
- `isReturnScroll(tf)`: bit 1 clear, TID1 = 3, TID2 = 3, TID3 = 3, and TID4 (unmasked) is 1 or 3.
- `isGold(tf)`: TID2 = 3 and TID3 = 5 (TID1 and bit 1 not checked).
- `isEquipment(tf)`: bit 1 clear, TID1 = 3, TID2 = 1.
- `isStackable(tf)`: bit 1 clear, TID1 = 3, TID2 = 3.
All return booleans except `potionCategory` (a number) and `useTarget` (a string).

### Status effects
- `ABNORMAL_NAMES`: bit number → name: 0 Freeze, 1 Frostbite, 2 Shock, 3 Burn, 4 Poison, 5 Zombie,
  6 Sleep, 7 Bind, 8 Slow, 9 Fear, 10 Dull, 11 Bleed, 13 Darkness, 14 Stun, 15 Disease, 16 Confusion,
  17 Decay, 18 Weaken, 19 Impotent, 20 Division, 21 Panic, 22 Combustion, 24 Hidden (keys in that order).
- `CURABLE_MASK`: every bit of a 32-bit unsigned word except bit 5 (Zombie isn't cured, as in the
  game's own auto-potion), i.e. 4294967263.

---

## core-attackable.js

`isAttackableMob(e)`, a `const` arrow function that reads `World` when called:
- If `World.isAttackable` is a function, return `World.isAttackable(e)` as is, without calling anything else.
- Otherwise evaluate, as one `&&` chain that returns the first falsy operand or the last value:
  `e` is truthy (as a boolean), `e.kind === 'monster'`, `World.isAlive(e)` (its raw return value),
  `e.appearanceState?.[0] !== 4` (4 = dead/despawning look), and the bit with value 16 (bit 4) of `e.attackFlags` is set, with
  a missing (`null`/`undefined`) `attackFlags` counting as 16. The last operand is a boolean.
