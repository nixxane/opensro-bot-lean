# Clean-room spec: Restock (potion shopping on a recorded route)

Behaviour for `core-restock.js`: one global, `const Restock`, a plain object. The player records a walking
route from a potion merchant to the hunting spot once; when potions run low, the bot walks that route back to
the merchant, buys, and walks out again.

The answer key is `cleanroom/vectors/restock.json` (scenarios in `cleanroom/restock-harness.cjs`);
`node cleanroom/test/restock.test.cjs` must report no differences.

Plain script text, English only. Other modules read and set `Restock.trip` and `Restock.recording`, and call
`cfg`, `count`, `offerKind`, `activeShop`, `supplies`, `beginRecording`, `sample`, `finishRecording`,
`cancelRecording`, `tick`; keep them as plain properties and call your own methods through `this`.

## Available
Clean-room helpers (`now`, `dist2D`, `toBigInt`, `ItemType`, `Log`), `World`, `Cmd`, `Manual` (`lastAt`: the
time of the player's last manual command), `Settings.profile.potion.restock` and `Settings.saveProfile()`,
`UI.toast`, `Alchemy.active()`, and `Hunt` (`running`, `state`, `targetGid`, `lootGid`, `setCenter()`,
`stop(reason)`, `cfg().manualPauseS`), and `Navigation` (`next(trip, dest, true)` → `{ point?, error?,
waiting? }`; `watch(trip, pose, movedAt, dest)` → `'giveup'` or something else).

## State
`recording` (false), `draft` (`null`), `trip` (`null`), `message` (`''`), `unbuyable` (a `Set` of item ids the
recorded merchant turned out not to sell; kept for the session).

Settings (`cfg()` returns `Settings.profile.potion.restock` itself): `enabled`, `vendor` (`{ refObjId, name,
regionId, x, y, z }`), `route` (positions), `offers`, and per supply kind `hp`, `mp`, `vigor`, `cure`, `hgp`
(pet HP potion), `kit` (pet recovery kit): `{ on, refObjId, low, target }`.

## Small parts
- `pose()`: a new `{ regionId, x, y, z }` from `World.pose()`, or that falsy value.
- `count(ref)`: how many of that item are in the bag (`World.items()`; missing quantity = 1).
- `offerKind(offer)`: what a shop offer is good for, or `''`. Its item is the entry of `offer.items` (else
  `offer.previews`, else none) with the offer's `refObjId`. Only offers paid in gold (`currency` missing or 1)
  and, when `contents` is a non-empty list, only a single content that is the same item with quantity 1. By the
  item's potion category (`ItemType.potionCategory`, 0 without an item): 1 `'hp'`, 2 `'mp'`, 3 `'vigor'`,
  9 `'hgp'`, 4 `'kit'`; otherwise `'cure'` for item 58 when it's a cure (`ItemType.isCure`), `'reverse'` for item
  3795.
- `activeShop()`: `gp.shop` when it's open with its merchant selected (`gp.target === shop.npc`) and no target
  change pending; else `null`.
- `tell(text)`: `message = text` and `UI.toast(text, 'info', 5000)`.

## Recording a route
- `beginRecording()`: refuse while alchemy runs: return `UI.toast('Stop alchemy before recording a route.',
  'warn')` (its value). While hunting or on a trip: `tell('Stop hunting first.')`. Unless in the world, with an
  active shop whose merchant is a known entity of kind `'npc'`, a pose, and at least one offer with a kind:
  `tell('Open a potion merchant shop first.')`. Otherwise `draft = { vendor: { refObjId, name, ...pose }, route:
  [pose], offers: <the offers with a kind, as { refObjId, name, kind }> }`, `recording` on, and
  `tell('Close the shop, walk to your hunting spot, then click Finish route. Do not teleport.')`.
- `sample(force = false)`: only while recording. Outside the world or dead: cancel the recording. Without a
  pose: nothing. With `d` = distance from the last route point: when `d` isn't finite, is over 300, or the route
  already has 10000 points: cancel and `tell('Route interrupted; record again by walking without teleporting.')`.
  Add the point when `d ≥ 40`, or when forced and `d > 0`.
- `cancelRecording()`: recording off, no draft.
- `finishRecording()`: `sample(true)` first; stop if that ended the recording. With fewer than 2 points, or the
  last less than 100 from the first: `tell('Walk to your hunting spot first.')`. Otherwise save the draft's
  vendor, route and offers into the settings; for `hp` and `mp`, when the chosen item isn't among the recorded
  offers of that kind, choose the first offer of that kind (or 0); `Hunt.setCenter()`; cancel the recording;
  empty `unbuyable`; `Settings.saveProfile()`; `tell('Route and hunt centre saved. Choose potions and quantities,
  then enable auto buying.')`.

## What to buy
- `supplies()`: for the kinds `hp`, `mp`, `vigor`, `cure`, `hgp`, `kit` in that order: those switched on, whose
  item isn't in `unbuyable`, and (for `hgp` and `kit` only) with a positive item id. Each as
  `{ kind, ...its settings }`; cures always use item 58.
- `validate()`: `'Record a merchant-to-hunt route first.'` without a vendor or with fewer than 2 route points.
  `'Choose potions and set refill quantities above the low-stock thresholds (maximum 10000).'` when there are no
  supplies, or any has no item, a non-integer `low` or `target`, `low` below 0, `target` not above `low`, or
  `target` over 10000. Else `''`.
- `fail(reason)`: end the trip, `message = reason`, `Log.warn('Auto buy: ' + reason)`,
  `Hunt.stop('Potion restock: ' + reason)`.

## A trip
- `begin()`: validate (failing → `fail`). Find the route point nearest our pose (the first of equals). Farther
  than 500 → `fail('Too far from the recorded route. Record a route for this hunting area.')`. The trip's
  route is a copy of the route points up to that one, plus our pose; `trip = { phase: 'vendor', route, index:
  route.length − 2, at: now, movedAt: 0, best: Infinity, progressAt: now, manualAt: Manual.lastAt, vendor: a copy,
  supplies: supplies(), pending: null }` (in that key order). Clear `Hunt.targetGid` and `Hunt.lootGid`.
  `message = 'Walking to potion merchant'` and log it with `Log.info`.
- `walk()`: walk toward `route[index]`; true when the end of the route is reached. No point there → true.
  Distance not finite → `fail('Route is in another region or dungeon.')`. Within 12: step the index (down on the
  way to the merchant, up on the way back), `best = Infinity`, `progressAt` = now; true when there's no next
  point, else false. Otherwise:
  - progress: when there's no `lastPose` or we moved more than 3 from it, store a copy of the pose as `lastPose`
    and `progressAt` = now. More than 20 s without progress → `fail('Movement blocked for 20 seconds. Check the
    recorded path.')`.
  - `move = Navigation.next(trip, dest, true)`: an error that isn't "waiting" → `fail(<that error>)`; waiting →
    false.
  - sitting (`World.isSitting()`): stand up with `Cmd.action(1000)` when more than 2.5 s passed since `movedAt`
    (and then `movedAt` = now); false.
  - `Navigation.watch(trip, pose, movedAt, dest) === 'giveup'` → `fail('Blocked on the way to the merchant; I
    could not walk around the obstacle.')`.
  - `step = Navigation.next(trip, dest, true)` again; when more than 900 ms passed since `movedAt`, send
    `Cmd.move(step.point or dest)` and, when sent, `movedAt` = now. False.
- `tick()`: true when Restock used the tick.
  1. While recording: `Hunt.state = 'manual'`, true.
  2. Without a trip: false unless enabled, in the world, alive, no active shop, no storage window
     (`gp.storage`), no bag action pending, and the player hasn't played by hand recently (`now − Manual.lastAt`
     at least `manualPauseS` s). False unless a supply is at or below its `low` count. Then `begin()`; true when
     that failed.
  3. On a trip: `Hunt.state = 'restock'`. Disabled → `fail('Auto buying disabled during the trip.')`. Dead →
     `fail('Character died during restocking.')`. Not in the world → wait. A manual command since the trip
     started → `fail('Manual control interrupted restocking. Start hunting again when ready.')`. Each of these
     returns true.
  4. Phases `'vendor'` and `'return'`: `walk()`; wait until it's done (true). The end of the way back: no trip,
     clear Hunt's target and loot, `Hunt.state = 'search'`, `message = 'Restocked; hunting resumed.'`, logged.
     The end of the way there: phase `'open'`, `at` = now, `openSent` false.
  5. Phase `'open'`: more than 15 s → `fail('Merchant did not open the shop.')`. The merchant: the nearest to us
     of the npcs with the vendor's `refObjId` within 200 of the recorded vendor spot; none → wait. While a target
     change is pending, wait. Not selected → `Cmd.select(it)`. Once, when no bag action is pending, send
     `Cmd.raw({ kind: 'shop-open', gid }, 'Auto buy: open merchant')`; when sent, remember `openSent` and the
     current `gp.shopCompletionRevision`. The shop counts as opened only when, with no bag action pending,
     `gp.shop.npc` is this merchant and the completion revision has changed since the open was sent (a cached
     listing isn't an answer): then phase `'buy'`, `at` = now.
  6. Phase `'buy'`:
     - no active shop, or a shop or game error → `fail(<shop error, game error, or 'Merchant selection changed.'>)`.
     - a pending purchase: after 12 s → `fail('Purchase was not confirmed; no repeat purchase sent.')`. Wait while
       a bag action is pending or less than 500 ms passed, and until the count reaches `before + quantity`; then
       it's done.
     - wait while a bag action is pending.
     - the next supply (in order) not skipped on this trip whose count is below its target. None: send
       `Cmd.raw({ kind: 'npc-close' }, 'Auto buy: close merchant')`; when sent, phase `'return'`, index 1,
       `best = Infinity`, `progressAt` = now, `movedAt` 0, `message = 'Returning to hunting spot'`.
     - its offer: same item and same kind. Missing for `hgp`, `kit` or `reverse`: skip it for this trip, add it to
       `unbuyable`, and `tell('This merchant does not sell <HGP recovery potions | pet recovery kits | Reverse
       Return Scrolls>; skipped them for this session.')`. Missing otherwise → `fail('Special Universal Pill
       (small) is unavailable at this merchant.')` for cures, else `fail('Selected potion is unavailable at this
       merchant.')`.
     - quantity: the smallest of (target − count), the offer's `purchaseLimit` (else `maxStack`), 65535, and the
       room: the free space in existing stacks of that item (`maxStack − quantity`, missing = 1, never below 0)
       plus free bag slots × `maxStack`. Below 1 → `fail('Inventory full; make room for potions.')`.
     - gold `gp.progression.gold` missing → `fail('Not enough gold for the potion refill.')`. With a positive
       price (as BigInt) whose total exceeds the gold, buy only what the gold covers. Below 1: when some are
       already in the bag, skip it for this trip; else `fail('Not enough gold for the potion refill.')`.
     - send `Cmd.raw({ kind: 'shop-buy', tab, slot, quantity }, 'Auto buy: <offer name> x<quantity>')`; when sent,
       `pending = { ref, before: <count before>, quantity, at: now }`.
  Every trip step returns true.
