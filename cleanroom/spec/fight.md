# Clean-room spec: Potion, Combat and Hunt

Behaviour for three new files, one global each:
- `core-potion.js`: `Potion` (drinking potions and cures)
- `core-combat.js`: `Combat` (skills, buffs, imbue, berserk, normal attacks)
- `core-hunt.js`: `Hunt` (starting and stopping, choosing and engaging targets)

The answer key is `cleanroom/vectors/fight.json` (scenarios in `cleanroom/fight-harness.cjs`);
`node cleanroom/test/fight.test.cjs` must report no differences.

Plain script text, English only. Each is a `const` holding a plain, extensible object. Other modules
replace or wrap many of these methods after load (`Potion.tick`, `Combat.fight`, `Combat.buffs`,
`Hunt.engage`, `Hunt.chooseTarget`, `Hunt.start`, `Hunt.stop`, ...) and read or set the data properties
directly, so: always call your own methods through the object (`this.cast(...)`, `this.rotation(...)`,
`this.cfg()`), and keep every property listed here as a plain property.

## Available from earlier in the script
Clean-room helpers (`now`, `clamp`, `splitList`, `dist2D`, `monsterClass`, `rotationKey`, `ItemType`,
`CURABLE_MASK`, `Log`, `bus`), `World`, `Cmd`, `isAttackableMob`, and these modules:
- `Settings.profile`: the character's settings (`.potion`, `.macro`, `.hunt`, described below), read
  fresh on every call. `Settings.saveProfile()`.
- `Stats.potion(item)`, `Stats.count(name)`, `Stats.huntStart()`, `Stats.huntStop()`.
- `UI.toast(text, kind, ms)`, `Sound.play(name)`.
- `Loot.reset()`, `Loot.suspend()`. `Restock.trip` (an object while a town trip runs, else `null`).
- `WalkBack.active` (boolean) and `WalkBack.cancel()`.

"Dead" below always means `World.isDead()`. Times are `now()` (ms) unless they say "game time", which
is `World.simNow()` (the game's simulation clock; `null` before it's known).

---

## Potion

Data: `lastUse` (time of the last potion, 0 at first), `lock` (category number → time until which that
category won't be used again), `warned` (kind → time the "none left" warning was last given).

Kinds and categories: `'hp'` → 1, `'mp'` → 2, `'vigor'` → 3 (heals both), `'cure'` → 4 (status cure).

- `score(item, kind, me)`: how much an item restores, from its tooltip fields
  (`item.tooltip.fields`, all read as numbers, missing or non-numeric = 0): HP = `itemParam1_29c` +
  `me.maxHp × itemParam2_2a0 / 100`; MP = `itemParam3_2a4` + `me.maxMp × itemParam4_2a8 / 100`.
  For `'hp'` the HP part, for `'mp'` the MP part, otherwise both added.
- `candidates(kind)`: bag items (`World.items()`, so equipment slots are excluded) that are of that kind
  and not used up (`quantity` missing counts as 1; zero or below doesn't count). Cures: `ItemType.isCure`.
  The others: `ItemType.potionCategory` equals the kind's category. Unknown kinds find nothing.
- `pick(kind)`: `null` with no candidates. If `Settings.profile.potion.prefer[kind]` is set and a
  candidate has that `refObjId`, that one. Otherwise the candidate with the highest `score` for our
  character (`World.me()`); equal scores keep bag order (first wins).
- `count(kind)`: total quantity over the candidates (missing quantity = 1).
- `use(kind)`: drink one. In order: refused while that category is locked (lock time still ahead).
  Refused while the game's item cooldown for categories 1–3 is running (`World.itemCooldownLeft(cat) > 0`;
  cures don't check this). No item (`pick` is `null`): emit `'potion-empty'` (kind) on `bus`, at most once
  a minute per kind (more than 60 s since the last warning; the first one always), and refuse.
  `Cmd.itemUse(slot)` refused → refuse. Otherwise: `lastUse` = now, lock the category for 900 ms,
  `Stats.potion(item)`, true.
- `tick()`: decide what to drink this tick, with `P = Settings.profile.potion`. Nothing when `P.enabled`
  is off, not in the world, or dead. Nothing within `P.delayMs` of the last potion, or while the bag is
  busy (`gp.inventoryPending`). Nothing when our max HP is unknown (0). With `me = World.me()`,
  "zombie" = the Zombie status bit (bit 5) is set. Then the first that applies, stopping once one is used:
  1. HP potion: `P.hp.on`, not zombie (healing hurts a zombie), and HP % ≤ `P.hp.pct`.
  2. MP potion: `P.mp.on` and MP % ≤ `P.mp.pct`.
  3. Vigor: `P.vigor.on` and either (not zombie and HP % ≤ `P.vigor.hpPct`) or MP % ≤ `P.vigor.mpPct`.
  4. Cure: `P.cure.on`, any curable status bit set (`me.abnormal & CURABLE_MASK`), and not stunned
     (bit 14 clear: a stunned character can't use items).
  Each step only stops the chain when `use` succeeded; a refused HP potion moves on to MP, and so on.

---

## Combat

Data: `lastCastAt` (0), `lastAttackAt` (0), `buffCastAt` (a `Map`: buff group, or the string `'imbue'`,
→ time last cast), `buffSeen` (a `Set` of buff groups the game's buff list has shown at least once),
`stuck` (a `Map` of skills the server refused, see below), `lastCastId` (0), `lastCastGid` (`undefined`),
`lastCastState` (the `World.gp` object current at the last cast; `undefined` at first), `fallback` (`null`),
`fallbackLogAt` (`undefined`).

### Refused skills
A skill the server keeps refusing (out of range, wrong weapon, ...) is paused so the loop moves on.
- `failureKey(id, gid)`: the key for "this skill against this target": the string `"<id>:<gid>"` when gid
  is truthy, otherwise the plain id (a number) for a refusal that isn't tied to a target.
- `stuck` entries are objects `{ n, until }` (plus `miss` while counting silent misses, below).
- `fail(id, gid)`: count one refusal. `gid` defaults to `lastCastGid` when `id` is the last cast skill,
  else 0. The entry's `n` goes up by one, capped at 4; it's paused until now + 5 s × 2^(n−1)
  (5, 10, 20, 40 s). Log `Log.warn('Skill refused, skipping for <seconds> s: <World.skillName(id)>')` with
  the seconds as a plain number (5, 10, ...).
- `blocked(id)`: true while the untied entry for the skill is paused, or the entry for the skill against
  the current target (`gp.target`) is.
- `init()`, called once at load: listen on `bus` for
  - `'notice'`: when the notice's `key` (as text) contains `SKILL` then an optional `_` then `USE_FAIL`,
    a skill was cast, and it was less than 2 s ago: `this.fail(lastCastId)`.
  - `'cast'`: a cast by our own character clears the skill's untied entry and its entries against the
    cast's target and every result target (truthy gids only). Casts by others are ignored.

### Helpers
- `resolve(entry)`: 0 for a missing entry; else `World.bestOfGroup(entry.group, entry.id)` (the best
  learned skill of the group).
- `meta(id)`: the skill's catalog entry, or `null`.
- `mpOk(id, me)`: true when there's no catalog entry, else when the skill's MP cost fits in `me.mp`. Cost
  = `mp` (missing = 0) + `mpPercent` % of `me.maxMp` (missing = 0), the percentage part rounded toward
  zero. Exactly enough MP is fine.
- `busy()`: our character is casting (`World.isCasting()`), or less than the cast gap
  (`Settings.profile.macro.castGapMs`, 250 when missing) has passed since `lastCastAt`, or a target
  change is pending. Returns whatever that test gives (a truthy/falsy value).
- `rejectionReady(id, gid)`: whether a skill that "did nothing" can be blamed on the server. True when
  gid is falsy. Otherwise only when the target is a known entity, the skill has a positive `range`, we're
  within that range (distance ≤ range, from our pose), the target is the selected one, and no target
  change, bag action or queued move is pending (`targetPending`, `inventoryPending`, `pendingMoves` all
  falsy).

### `cast(id, gid, label)`: send one skill
1. **Silent rejection.** The server sometimes drops a skill without a refusal notice. When this is the
   same skill as the last cast, sent to the same gid, between 700 and 1500 ms ago (exclusive), the game
   has sent a newer gameplay state since (`World.gp` isn't `lastCastState`), the skill shows no cooldown
   (`World.cooldownLeft(id) ≤ 0`), we're not casting, and `rejectionReady(id, gid)`: count a miss on the
   entry for that skill against that gid (create `{ n: 0, until: 0, miss: 0 }` when missing). On the
   second miss, reset `miss` to 0, call `this.fail(id)` and refuse (false). On the first, store it and go on.
   This whole test is skipped while the game's simulation clock is unknown (`World.simNow()` is `null`):
   a skill's cooldown cannot be read then, so a missing cooldown is no evidence of a silent rejection.
   Refusal notices still reach `fail()` through the `'notice'` listener.
2. `Cmd.skill(id, gid)` refused → false.
3. Keep `stuck` to at most 256 entries, dropping the oldest. Then `lastCastId` = id, `lastCastAt` = now,
   `lastCastState` = the current `World.gp`, `lastCastGid` = gid. `Stats.count('casts')`. True.

### `buffs(hunting)`: keep self buffs up
`M = Settings.profile.macro`. False when `M.buffs` is empty, while `busy()`, or dead. Otherwise, for each
buff `b` in `M.buffs`, in order (with `me = World.me()`):
- skip when `b.enabled` is off, or `b.mode === 'hunt'` and we aren't hunting;
- `id = resolve(b)`; skip when it's 0, blocked, `Cmd.canCast` says no, or `mpOk` says no;
- skip a skill that needs a target unless its `targets` bit 1 says it may target its caster (blessings);
- `rem = World.buffRemaining(id)`; when `rem ≥ 0` remember `b.group` in `buffSeen`;
- skip while the buff is up for longer than its refresh margin: `rem ≥ 0` and `rem` > `b.refreshS` s
  (3 s when missing);
- the minimum gap since this group's last cast (`buffCastAt`, 0 when never) is 1500 ms, except for a
  buff that is down (`rem < 0`) and whose group the buff list has never shown: then it's the skill's
  `durationMs` (20000 when missing) × 0.85, kept within 4000 … 600000 ms. Skip within the gap;
- `this.cast(id, gid)` with gid = our own gid for a skill that needs a target, else 0. On success record
  the time under `b.group` in `buffCastAt` and return true (one buff per call). On failure try the next.
False when nothing was cast.

### `imbue()`
`M.imbue` (an entry like a rotation entry) missing → false. `id = resolve(M.imbue)`; false when 0,
blocked, can't cast, or not enough MP. False while the imbue lasts more than 400 ms. False when it's down
(`rem < 0`) and less than 1200 ms passed since the last imbue (`buffCastAt` key `'imbue'`). Otherwise
`this.cast(id, 0)`; on success record the time under `'imbue'` and return true. Else false.

### `berserk(cls)`
`mode = Settings.profile.macro.berserk`. False when it's `'off'` or the gauge (`World.berserkGauge`) is
below 5. False when the local entity's `appearanceState[2] === 1` (berserk already on). With mode
`'strong'`, only against `giant`, `party`, `unique`, `titan`, `elite` or `champion` monsters. Otherwise
`Cmd.berserk()`'s answer.

### `rotation(cls)`
The skill list for a monster class: `M.rotations[rotationKey(cls)]`, or an empty list when missing. When
that list is empty and `M.fallbackToNormal` is on, the normal monsters' list instead (or empty).

### Why a normal attack replaced the skills
- `noteFallback(skipped, size)`: `fallback = { at: now, skipped: <a copy of skipped>, size }`. If more
  than 30 s have passed since `fallbackLogAt` (missing = 0), set `fallbackLogAt` = now and log
  `Log.warn('Normal attack used instead of skills: ' + this.fallbackNote(true))`.
- `fallbackNote(any = false)`: `''` without a fallback, or when it's older than 8 s and `any` is false.
  Otherwise, when `size` is 0: `'no skills in the rotation for this monster class'`. Else the skipped
  counts in their insertion order, joined with `', '`, each as `<count> <reason>`, except `lowMp`, which
  has no count: reasons `unlearned` → `not learned`, `blocked` → `paused after a server rejection`,
  `cooldown` → `cooling down`, `mp` → `not enough MP`, `refused` → `not sent`, `lowMp` →
  `MP below the minimum`. With nothing skipped: `'no usable rotation skill'`.

### `fight(target)`: one step of fighting
1. Nothing without a target, while `busy()`, or when the target isn't the selected one (`gp.target`).
2. `M` = macro settings, `me = World.me()`, `cls = monsterClass(target)`. Berserk first: if
   `this.berserk(cls)` sends, that's the step.
3. Count why rotation skills were skipped in a `skipped` object. If `M.minMpPct` is set and our MP % is
   below it: `skipped = { lowMp: 1 }` and no skills. Otherwise go through `this.rotation(cls)` in order:
   `id = resolve(entry)`; the first matching reason skips it and adds 1 to that reason: `unlearned` (id 0),
   `blocked`, `cooldown` (`Cmd.canCast` says no), `mp` (`mpOk` says no). For a usable skill: when
   `M.imbueBeforeAttack` is on and `this.imbue()` sends, that's the step. Then `this.cast(id, target.gid)`;
   sent → that's the step; refused → count `refused` and try the next.
4. Normal attack, only when `M.normalAttack` is on: when more than 2200 ms passed since we
   last hit this target (`World.hitByUs`; compare on the game clock when it is known, otherwise on
   `now()`, which is the clock `World.onCast` stored those hits with; never hit = long ago) and more than
   1600 ms since `lastAttackAt`: imbue first when `M.imbueBeforeAttack` (and stop if it sent); then
   `Cmd.attack(target.gid)`; when that sends, `lastAttackAt` = now and
   `noteFallback(skipped, this.rotation(cls).length)`.
Returns nothing.

---

## Hunt

Data (all plain properties, read and set by other modules): `running` (false), `paused` (false), `state`
(`'idle'`), `targetGid` (0), `targetSince` (0), `targetHpMark` (`null`), `selTries` (0), `lootGid` (0),
`lootSince` (0), `lootBan` and `ban` (`Map`s: gid → time the ban ends), `sitToggleAt` (0), `lastMoveAt`
(0), `deathAt` (0), `revived` (false), `pauseUntil` (0), `pauseReason` (`''`), `playerSeen` (a `Map`:
player gid → time we last alerted about them).

Settings: `cfg()` returns `Settings.profile.hunt` itself (the same object): `center` (a position or
`null`), `radius`, `chase`, `classes` (class → on/off), `include` / `exclude` (comma/semicolon/line
lists of name fragments), `levelMin` / `levelMax` (0 = no limit), `avoidKs`, `avoidKsScope` (`'minor'` or
anything else = all), `avoidKsBelow` (HP %), `priority` (`'attackers'`, `'lowhp'`, or anything else =
nearest), `targetTimeoutS`, `playerAlert` (`enabled`, `radius`, `pause`).

### Starting and stopping
- `start()`: cancel any walk back first (`WalkBack.cancel()`). Not in the world →
  return `UI.toast('Enter the game world first.', 'warn')` (its return value; nothing else happens).
  Without a hunting center, `this.setCenter()`. Then: running on, not paused, `Loot.reset()`, state
  `'start'`, no target, `selTries` 0, no loot target, `revived` false, both ban lists emptied,
  `Stats.huntStart()`, `UI.toast('Hunting started', 'info', 2500)`, `Sound.play('good')`,
  `Log.info('Hunting started.')`, emit `'hunt'` (true).
- `stop(reason)`: nothing when not running. When in the world and alive, `Cmd.move(World.pose())` (stand
  still where we are). Then `Restock.trip = null`, `Loot.suspend()`, running off, state `'idle'`,
  `Stats.huntStop()`; toast `'Hunting stopped: <reason>'` as `'warn'` for 3500 ms, or `'Hunting stopped'`
  as `'info'` without a reason (an empty reason counts as none); `Log.info('Hunting stopped: <reason>')`
  or `Log.info('Hunting stopped.')`; emit `'hunt'` (false).
- `toggle()`: while a walk back is active, return `WalkBack.cancel()` (its value) and do nothing else.
  Otherwise stop when running, start when not.
- `setCenter()`: false without a pose. Otherwise set `Settings.profile.hunt.center` to a new
  `{ regionId, x, y, z }` from the pose, `Settings.saveProfile()`, emit `'center'`, true.
- `knownSkillIds()`: a copy of `gp.skills` (a new array), or an empty one.

### Small checks
- `banned(map, gid)`: false when the gid has no entry (or a falsy one). An entry whose time is already
  past (strictly before now) is deleted, and that's false. Otherwise true; at exactly the end time it's
  still banned.
- `inArea(e)`: true without a center, else distance from the center ≤ `radius`.
- `underAttack(ms = 5000)`: false while game time is unknown. True when any monster that hit us
  (`World.attackers`) did so within the last `ms` of game time (exactly `ms` ago still counts) and is
  known and alive.
- `classAllowed(e)`: whether `classes[monsterClass(e)]` is on (as a boolean).
- `ksAvoids(e, sim = game time or 0)`: whether to leave a monster alone because another player is
  fighting it ("kill stealing"). False when `avoidKs` is off. With scope `'minor'`, monsters other than
  normal and champion are fair game (false), except giant and party monsters when `avoidKsBelow` is a
  positive number: they're avoided only while their HP % is known and at or below that number.
  Then the actual test: another player hit it within the last 8000 ms of game time (less than 8000), and
  we haven't hit it within the last 8000 (more than 8000 ago, never = long ago).

### `chooseTarget()`
`null` without a pose. Otherwise scan every entity in `World.ents`, in map order, and keep the lowest
score (ties: the first one stays). Skip entities that aren't attackable monsters (`isAttackableMob`) or
are banned (`ban`). A monster counts as "attacking us" when it hit us less than 6000 ms of game time ago
(exactly 6000 doesn't count; game time 0 when unknown). With `d` = distance from our pose:
- not attacking us: skip unless its class is allowed; its `level` (missing = 0) is within `levelMin` /
  `levelMax` (each only when set); its name (lower-cased; missing = empty) contains one of the `include`
  fragments (when there are any) and none of the `exclude` fragments (both lists via `splitList`); it's
  in the hunting area (`inArea`) and within `chase` of us; and `ksAvoids(e, sim)` says no.
- attacking us: those filters don't apply; skip only when it's farther than `chase × 1.5`.
Score: the distance. With priority `'attackers'`, monsters attacking us get 100000 subtracted. With
priority `'lowhp'` the score is instead `(World.hpPctOf(e), or 100 when unknown) × 20 + d / 10`, minus
50000 for monsters attacking us. Return the best entity, or `null`.

### `playerCheck()`
False when `playerAlert.enabled` is off. Otherwise look at every entity of kind `'player'` whose name isn't
one of our party members' names (`gp.social.members[].name`; no party = nobody), and that isn't farther
than `playerAlert.radius` from our pose (so a player whose distance can't be computed, NaN, counts). (Our own character counts too when it's in the list; that's how it
behaves today.) For each such player: if more than 60 s passed since we last alerted about them
(`playerSeen`, missing = 0, so nothing is alerted in the first minute after load), record now and emit
`'alert'` (`'player'`, the entity). Return true only when at least one such player was found and
`playerAlert.pause` is on.

### `currentTarget()`
`null` when there's no `targetGid`. If that entity is gone or no longer an attackable monster: clear
`targetGid` and return `null`. Give up on a target we can't hurt: when its HP (`World.hpOf`) differs from
`targetHpMark`, store the new HP as the mark and restart `targetSince` = now; otherwise, when more than
`targetTimeoutS` s passed since `targetSince`: ban it for 60 s, `Log.warn('Target dropped (no damage
dealt): <name or gid>')`, clear `targetGid`, return `null`. Otherwise return the entity.

### `engage(target)`
1. A new target (gid differs from `targetGid`): take it, `targetSince` = now, `targetHpMark` = its HP,
   `selTries` 0.
2. Not selected yet (`gp.target` differs): state `'select'`. While a target change is pending, wait (do
   nothing more). After 3 selects that didn't take: ban it for 60 s, `Log.warn('Target could not be
   selected, dropped: <name or gid>')`, clear `targetGid` and `selTries`, done. Otherwise
   `Cmd.select(gid)`; count a try only when it was sent. Done.
3. Selected: `selTries` 0, state `'fight'`, `Combat.fight(target)`.

### `stateText()`
The state as words: `restock` → `Restocking / returning to hunt`, `idle` → `Idle`, `start` →
`Starting`, `waiting` → `Waiting for game`, `dead` → `Dead`, `manual` → `Manual control`, `player` →
`Player nearby (paused)`, `resting` → `Resting`, `standing` → `Standing up`, `buff` → `Buffing`, `loot`
→ `Looting`, `search` → `Searching`, `return` → `Returning`, `select` → `Selecting`, `fight` → `Fighting`.
Any other state is returned as it is.
