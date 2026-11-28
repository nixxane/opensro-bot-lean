# Clean-room spec: four small fills in the bot's own modules

Four short pieces in `lean-walkback.js` and `lean-controller.js` were taken out and replaced by marker
comments `// CLEANROOM-FILL <name>`. Write each one fresh from the description below, in the place of its
marker (remove the marker). Everything else in those files is the bot's own code: leave it as it is.

## `walkback-header` (lean-walkback.js, line 1)
A one-line comment at the top of the file saying what the module is: the walk-back command, which takes the
character back to the saved hunting spot (the hunt centre) by walking, with the game's own movement. Use your
own words. The comment lines below it stay.

## `walkback-route` (lean-walkback.js, inside `WalkBack.start`)
Defines `let route` (an array of positions `{ regionId, x, y, z }`) for the walk from `pose` to `dest` (the
hunt centre), reusing the potion-merchant route the player recorded (`Restock.cfg().route`, an array of
positions, possibly empty) when it ends near the hunting spot:
- Use the recorded route only when it isn't empty and its **last** point is within 500 game units of `dest`
  (`dist2D`, inclusive: exactly 500 counts).
- Then find where to join it: the recorded point closest to `pose`, considering only points within 500 of
  `pose` (inclusive). When several are equally close, the one with the **highest index** wins.
- When such a point exists, the route starts with **copies** (`{ ...point }`) of the recorded points from that
  index to the end, in order. Otherwise (no usable recording, or no point within 500) the route starts empty.
- Finally append a copy of `dest`.
The code after the marker uses `route` (and may push more points onto it).

## `controller-imbue` (lean-controller.js)
Assigns `Combat.imbue = function () { ... }` (a function expression, so `this` is `Combat`). It renews the
imbue (a weapon enchant skill) and returns true when it sent one. The constant `IMBUE_RENEW_MS` (400) right
above the marker stays and is used here. With `M = Settings.profile.macro`:
1. No `M.imbue` → false.
2. `id = this.resolve(M.imbue)`. False when `id` is 0, `this.blocked(id)`, `!Cmd.canCast(id)`, or
   `!this.mpOk(id, World.me())`, checked in that order.
3. False while the imbue still lasts longer than `IMBUE_RENEW_MS` (`World.buffRemaining(id)`).
4. False when less than 1200 ms have passed since the last imbue send (`this.buffCastAt.get('imbue')`, 0 when
   missing), whether or not the buff shows.
5. `this.cast(id, 0)`: when it sends, record `now()` under `'imbue'` in `this.buffCastAt` and return true;
   otherwise false.

## `controller-berserk` (lean-controller.js, the end of `Combat.berserk`)
The line above the marker computes `key`. Finish the function:
- false unless `Settings.profile.macro.berserkClasses` has a truthy entry for `key` (a missing
  `berserkClasses` counts as none) and the berserk gauge (`World.berserkGauge`) is at least 5;
- false when berserk is already on: the local entity's `appearanceState[2] === 1` (`World.local()`, which may
  be missing);
- otherwise return `Cmd.berserk()`'s result.
