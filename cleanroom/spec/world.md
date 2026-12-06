# Clean-room spec: World mirror

Behaviour the new `core-world.js` must have. It defines one global, `World`: the bot's copy of what the
game's simulation worker reports, plus the questions the rest of the bot asks about it. The answer key
is `cleanroom/vectors/world.json` (scenarios in `cleanroom/world-scenarios.cjs`, replayed by
`cleanroom/world-harness.cjs`); `node cleanroom/test/world.test.cjs` must report no differences.

Plain script text (no modules), English only. Define **only** the global `const World`; any helper you
need stays inside the object or inside a function. `World` is a plain object literal: other modules
replace its methods and read its properties after load.

## What it may use

From `core-util.js` / `core-geometry.js` (already loaded): `now()`, `isNum`, `clamp`, `bus`
(`bus.emit(name, ...args)`), `dist2D`, `effectiveMaxHp`. From the display layer (defined before World):
`Display.rewriters` and `Display.gameplayRewriters` (arrays), `Display.apply(entity)` and
`Display.applyGameplay(state)` (each returns a copy to show the game). Nothing else.

## Methods are called through `this`

The party module replaces `World.onCast` and the skills module replaces `World.rebuildCatalog` after
load, calling the original with `.call(this, ...)`. So wherever World uses its own methods it must go
through the object (`this.onCast(...)`, `this.rebuildCatalog(...)`, `this.applyEvent(...)`, and the
queries calling each other), never a private copy. `World` must **not** have an `isAttackable` method
(the attackable check looks for one and would defer to it).

## Public state (read by other modules)

| Property | Initial | Meaning |
|---|---|---|
| `session` | `null` | the last session object passed to `applySession`, kept as is (same object) |
| `phase` | `'signed-out'` | the session phase |
| `failure` | `null` | set from outside (the worker hook) when the game simulation stops; World only reads it |
| `epoch` | `0` | world reset counter |
| `ents` | empty `Map` | gid → entity object (the real object from the event, never a copy) |
| `gp` | `null` | the merged gameplay state (below) |
| `catalog` | empty `Map` | skill id → catalog entry |
| `groups` | empty `Map` | skill group → array of catalog entries, sorted by level |
| `charName` | `''` | the character's name |
| `simOffset` | `null` | game simulation clock minus `now()` |
| `berserkGauge` | `0` | the berserk orb count |
| `hpSeen` | empty `Map` | gid → HP from hp events |
| `attackers` | empty `Map` | monster gid → sim time it last hit our character |
| `hitByOthers` | empty `Map` | monster gid → sim time another player (or someone else's pet) hit it |
| `hitByUs` | empty `Map` | gid → sim time our character hit it |

Map **insertion order is observable** (the bot walks `ents` to pick targets): updating an existing key
keeps its position; deleting and re-adding moves it to the end. Each Map keeps its identity for the
life of the page: clear it, never replace it.

"Sim time" below means `simNow()` if it isn't `null`, else `now()`.

## Inputs

### `onSnapshot(snapshot)`
An `ArrayBuffer` (an `instanceof ArrayBuffer` check; typed arrays are ignored) of at least 16 bytes: its
bytes 8–15 are the simulation clock in ms (little-endian float64). Or a non-null object whose `timeMs` is a
number: that is the clock (the game's format since its December 2026 update; added on purpose after the
recording). Any other value is ignored. If the clock is a finite number, `simOffset = clock − now()`.
Otherwise nothing changes.

### `simNow()`
`null` while `simOffset` is `null`, else `now() + simOffset`.

### `applySession(state)`
1. Remember the old phase. `session = state`. `phase = state.phase` if that's truthy, else unchanged.
2. If `state.character` is a non-empty string different from `charName`: set `charName`, then emit
   `'character'` (name).
3. If the phase changed:
   - Track whether the player is in a world session: entering `'world'` starts one.
   - The player **left** the world if a world session was going on, the new phase isn't `'world'`, and it
     isn't one of the passing phases `'entering-world'`, `'reconnecting'`, `'connecting'` (teleports and
     short reconnects go through those and come back). Leaving ends the world session and sets `gp = null`.
     Before any world session, nothing counts as leaving.
   - Any new phase other than `'world'` (passing or not) clears the world: see *Clearing* below.
   - Emit `'phase'` (new phase, old phase, left as a boolean).
   No `'phase'` event and no clearing when the phase didn't change.

### Clearing the world
Empty `ents`, `hpSeen`, `attackers`, `hitByOthers`, `hitByUs` (not the catalog, not `gp`), and mark the
entities as changed for the next batch's `'world'` event (see `applyBatch`).

### `applyBatch(batch)`
Apply each of `batch.events` (missing = none) in order with `this.applyEvent(event)`. Afterwards, if the
entities and/or the gameplay state changed since the last `'world'` event (including changes made outside
a batch, e.g. a clearing by `applySession`), emit `'world'` with a new object `{ ents: <bool>, gp: <bool> }`
saying which, and forget both marks. No `'world'` event when neither changed.

### `applyEvent(event)` by `event.kind`
- `'spawn'` / `'state'`: only when `event.entity` exists and has a truthy `gid`. Store the entity object in
  `ents` under its gid (replacing any previous one; mark entities changed). Then, if `Display.rewriters`
  isn't empty, replace `event.entity` with `Display.apply(entity)`. The game gets that copy; World and
  every listener keep the real object. Then:
  - `'spawn'`: emit `'spawn'` (entity), even if the gid was already known.
  - `'state'`: emit `'death'` (entity) when there was a previous entity, the previous one's
    `appearanceState[0]` wasn't 2, and the new one's is 2 (2 = dead). Missing `appearanceState` counts as "not 2".
- `'despawn'`: remove `event.gid` from `ents`, `hpSeen`, `attackers`, `hitByOthers`, `hitByUs`; mark entities
  changed (even if unknown); emit `'despawn'` (the removed entity) only if there was one.
- `'reset'`: `epoch = event.epoch` unless that's `null`/`undefined`, in which case `epoch + 1`. Clear the
  world. Emit `'reset'` (no arguments).
- `'bootstrap'`: if `event.value.character.name` is truthy: `charName` = it, emit `'character'` (name), even
  when it's unchanged.
- `'gameplay'`: if `event.state` is truthy: `this.applyGameplay(event.state, !!event.delta)`. Then, if
  `Display.gameplayRewriters` isn't empty, `event.state = Display.applyGameplay(event.state)`. That's the
  event's own state (the delta as received), not the merged one.
- `'hp-seed'` / `'hp-refresh'`: if `isNum(event.hp)`, `hpSeen` gid → hp.
- `'hp-revive'`: remove the gid from `hpSeen`.
- `'orb-gauge'`: if `isNum(event.value)`: `berserkGauge` = it, emit `'berserk'` (value).
- `'cast-finalize'`: if `event.cast` is truthy, `this.onCast(event.cast)`.
- `'level-up'`: if `event.gid` is truthy and equals `gp.localGid`, emit `'levelup'` (no arguments).
- `'travel'`: emit `'travel'` (`event.travel`).
- anything else: ignored.

### `onCast(cast)`: who is fighting whom
Let `local = gp?.localGid` (may be `undefined`), `t` = sim time, and the cast's targets = `cast.target` (if
truthy) plus each `results[i].target` (for truthy results with a truthy target), without duplicates.
The caster entity is `ents.get(cast.caster)`. Then the first case that applies:
1. `cast.caster === local` (strict, so `undefined === undefined` counts): every target → `hitByUs` = t.
2. The caster is a known monster, `local` is truthy, and our character is among the targets:
   `attackers` caster → t.
3. The caster is a known `'player'` or `'cos'` (pet): every target that is a known `'monster'` →
   `hitByOthers` = t, except that a cos whose `ownerGid === local` (our own pet) is skipped entirely.
Always emit `'cast'` (the cast object) at the end.

### `applyGameplay(state, delta = false)`
The game sends the full gameplay state, or since the November 2026 update mostly **deltas**: only changed
keys, with removed keys present as `undefined`.
1. `prev = gp`. If `delta` and `prev`: `state = { ...prev, ...state }`. (A delta with no previous state is
   used as it is.)
2. The new `gp` is a new object: all of `state`'s keys, with these three taken over from `prev` when the new
   state lacks them:
   - `skillCatalog`: `state.skillCatalog ?? prev?.skillCatalog ?? null`
   - `social`: `state.social ?? prev?.social` (so `null`/`undefined` keeps the old one)
   - `shop`: `state.shop` if the key `'shop'` is in `state` (even `undefined`/`null`), else `prev?.shop`.
   Mark the gameplay state changed.
3. If `state.skillCatalog` is truthy and isn't the same object as `prev?.skillCatalog`:
   `this.rebuildCatalog(state.skillCatalog)`. (After a delta merge `state.skillCatalog` usually *is* the
   previous one, so nothing is rebuilt.)
4. New messages, from the merged `gp`, each list in order. World remembers the highest `sequence` it has
   seen for notices, chat lines and GM replies separately (starting at 0, kept for the life of the page,
   never reset). For every `gp.notices[i]` / `gp.chat.lines[i]` / `gp.gmReplies[i]` whose `sequence` is a
   finite number above the remembered one: remember it, and emit `'notice'` / `'chat'` / `'gm-reply'`
   (the item) only if `prev` existed. The first state after `gp` was `null` updates the counters silently.
5. If `prev` existed, `gp.error` is truthy and differs from `prev.error`: emit `'game-error'` (the error).
6. Emit `'gameplay'` (the new gp, prev).

### `rebuildCatalog(list)`
Clear `catalog` and `groups`. For each entry that exists and has a finite numeric `id`: `catalog` id →
entry, and append it to its group, keyed by `entry.group ?? entry.groupId ?? entry.id` (groups appear in
first-seen order). Then sort each group by `level` (missing = 0), ascending, keeping list order for ties.
Emit `'catalog'` (no arguments).

## Queries

`v(gid)` below is `vitalsOf(gid)`.
- `inWorld()`: true only if `gp` exists, `gp.localGid` is truthy, `phase === 'world'`, and `failure` is falsy.
- `localGid()`: `gp?.localGid`, or 0 when that's falsy.
- `local()`: `ents.get(localGid())`.
- `pose()`: `gp.pose` itself (the same object) if it exists and `isNum(pose.x)`. Otherwise, from the local
  entity, a new `{ regionId, x, y, z, angle }` with `angle = heading ?? 0`. Otherwise `null`.
- `vitalsOf(gid)`: the first entry of `gp.vitals` whose `gid === gid` (the entry object), else `undefined`.
- `me()`: a new object `{ hp, mp, maxHp, maxMp, hpPct, mpPct, abnormal }` for our character, from
  `v = vitalsOf(localGid()) || {}` and `stats = gp?.progression?.stats || {}`:
  `maxHp = v.maxHp || stats.maxHp || 0` (same for MP); `hp = isNum(v.hp) ? v.hp : maxHp` (same for MP);
  `hpPct = maxHp ? hp / maxHp × 100 : 100` (same for MP); `abnormal = (v.abnormal ?? 0) >>> 0`.
- `isDead()`: true if the local entity's `appearanceState[0] === 2`, or our vitals say `hp === 0` with
  `maxHp > 0`. Returns a boolean.
- `isSitting()`: `local()?.movementMode === 4`.
- `isAlive(e)`: a boolean: `e` exists, its `appearanceState[0]` isn't 2, and `hpOf(e.gid) !== 0`.
- `hpOf(gid)`: `v(gid).hp` if that's a finite number, else `hpSeen.get(gid)`.
- `hpPctOf(e)`: `e` must be an object (a missing `e` throws a TypeError). `hp = hpOf(e.gid)`,
  `max = v(e.gid)?.maxHp || effectiveMaxHp(e)`. `null` if hp isn't a finite number or max is falsy, else
  `clamp(hp / max × 100, 0, 100)`.
- `target()`: `ents.get(gp.target)` when `gp?.target` is truthy (`undefined` if not known), else `null`.
- `distTo(e)`: `dist2D(pose(), e)`.
- `freeBagSlots()`: `null` without `gp`. Otherwise `max(0, total − equip − used)`, where
  `total = gp.inventorySlotCount || 0`, `equip = gp.equipmentSlotCount || 13`, and `used` is the number of
  **distinct** `slot` values ≥ equip in `gp.inventory`.
- `items()`: a new array of the `gp.inventory` items (same objects) with `slot ≥ equip`; empty without any.

### Skills
- `skill(id)`: `catalog.get(id)`. `learned(id)`: `!!gp?.skills?.includes(id)`.
  `skillName(id)`: the entry's `name` if truthy, else `'#' + id`.
- `bestOfGroup(group, fallbackId)`: the id of the highest-level learned skill in `groups.get(group)`
  (searching from the end of the sorted list), else `fallbackId` if it's truthy and learned, else 0.
- `cooldownLeft(id)`: 0 if `gp.skillCooldowns` is missing or empty, or `simNow()` is `null`. Otherwise, with
  `group = skill(id)?.cooldownGroup ?? 0`: the largest of 0 and `startedAtMs + durationMs − simNow()` over
  the cooldowns whose `skill === id`, or whose `group === group` when `group` is truthy. Use `Math.max`, so
  a NaN term makes the result NaN.
- `itemCooldownLeft(category)`: the same over `gp.itemCooldowns`, matching `category === category`.
- `isCasting()`: true if any of `gp.casts` is our own cast still waiting for its result: `caster ===
  localGid()`, `cancelledAtMs === undefined`, `resultOnly` falsy, not stale (stale = `simNow()` known,
  `receivedAtMs` finite, and more than 6000 ms ago), and `results` missing or empty. Otherwise false.
- `buffRemaining(skillId)`: ms left on our buff from this skill or its group; −1 when it isn't active.
  `group = skill(skillId)?.group` (may be `undefined`). A skill id "matches" when it equals `skillId`, or
  when `group !== undefined` and that id's catalog entry has the same `group`.
  1. `best = −1`. For each of `gp.buffSlots` that has an `effect`, isn't in state `'departing'`, whose
     `effect.gid === localGid()`, and whose `effect.skill` matches: its remaining time is `Infinity`, or,
     when `effect.remainingMs` and `effect.receivedAtMs` are finite numbers and `simNow()` is known,
     `effect.remainingMs − (simNow() − effect.receivedAtMs)`. `best = max(best, that)`.
  2. If `best` is still below 0 (no slot, or only expired ones): any of `gp.attachedEffects` with
     `gid === localGid()` and a matching `skill` makes it `Infinity`.
  3. Return `best` (so a slot that ran out a fraction of a ms ago can return a small negative number).
