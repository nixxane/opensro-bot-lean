# Clean-room log

## helpers (implementation run)

Date: 2026-11-28. Worktree: `C:\sroserver\opensro-bot-lean-cleanroom`, branch `cleanroom/helpers`.

### Files opened (read in full)
- `cleanroom/spec/helpers.md`
- `cleanroom/README.md`
- `cleanroom/harness.cjs`
- `cleanroom/test/helpers.test.cjs`

### Directory listings (names only, no file contents)
- `ls` of the repo root and of `cleanroom/`, plus `wc -c cleanroom/vectors/helpers.json` (byte count only) and
  `git status --short` (file names only).

### Searches
- `grep -nP '[^\x00-\x7F]'` restricted to the three new files `core-util.js`, `core-geometry.js`,
  `core-attackable.js` (non-ASCII check).
- One search was attempted but **blocked by the permission system before it ran**: a name-clash grep over
  the glob `lean-*.js`. That glob would also have matched the forbidden `lean-wardrobe-core.js`, so it
  should not have been tried; it produced no output. Instead, all private helpers in the new files were moved
  into local scope (no extra globals), so a clash check is not needed.

### Not opened
- `cleanroom/vectors/helpers.json` was not opened (only its size was printed); it was read only by
  the test script.
- No `lean-*.js` module was opened.
- None of the forbidden files (`vendor/bot.js`, `bot.js`, `bot.lean.user.js`, `bot.lean.meta.js`,
  `lean-wardrobe-core.js`, `build-lean.py`, `build-wardrobe.py`, `cleanroom/record-*.cjs`,
  `browser-test-profile/`, other checkouts, NixDeck/NixHeadless caches, git history or diffs) was opened.

### Files written
- `core-util.js`, `core-geometry.js`, `core-attackable.js` (new), and this log.

### Result
`node cleanroom/test/helpers.test.cjs`: `34/34 groups match` (exit 0). It passed the first time; later
edits only moved private helpers into local scope and fixed indentation, and the test was rerun after each.

### Spec / vector contradictions
None found. One wording note: core-attackable says "bit 16 of `e.attackFlags`", but it means the bit with
value 16 (bit 4), since a missing value "counts as 16". The implementation tests `flags & 16` and passes.

## world (implementation run)

Wrote `core-world.js` (new file at the repo root) from `cleanroom/spec/world.md`.

### Files opened or searched
- `cleanroom/spec/world.md` (read in full)
- `cleanroom/README.md`
- `cleanroom/world-harness.cjs`
- `cleanroom/test/world.test.cjs`
- `core-util.js`, `core-geometry.js` (only a grep for top-level `const`/`function`/`let` names and a line count)
- `cleanroom/vectors/world.json` (not read whole: one node one-liner printed the first five steps of the
  scenario "enter world, every query", truncated, and that step's `buffSlots` / `attachedEffects`)
- `core-world.js` (my own file; grep for non-ASCII characters)
- `cleanroom/LOG.md` (tail, before appending this section)

No forbidden file was opened, searched or diffed. `cleanroom/harness.cjs` is loaded by the harness but I did
not open it. `lean-party.js` / `lean-skills.js` were not needed and not opened.

### Test result
`node cleanroom/test/world.test.cjs`: `16/16 scenarios match`, exit 0.
First run was 4/16; the one fix needed is the contradiction below.

### Spec / vector contradictions
- `buffRemaining` step 1: the spec reads as if `remainingMs` and `receivedAtMs` belong to the buff slot, but
  in the recording they are fields of `slot.effect` (e.g. `{state:'active', effect:{gid, skill, remainingMs,
  receivedAtMs}}`). The implementation reads them from the effect, as the recording expects.

## commands and ticker (implementation run)

Wrote `core-commands.js` (MIN_GAP, Cmd, Manual and its observer) and `core-ticker.js` (Ticker) from
`cleanroom/spec/commands.md`.

Files opened or searched (nothing else):
- `cleanroom/spec/commands.md`, `cleanroom/README.md`, `cleanroom/cmd-harness.cjs`, `cleanroom/test/commands.test.cjs`
- `core-world.js` (grep for method names, then read lines 240-430), `core-util.js` (grep for top-level names, read lines 1-16 and 138-155), `core-geometry.js` (grep for top-level names, read lines 80-94)
- `core-commands.js`, `core-ticker.js` (my own output)
- Not opened: `cleanroom/vectors/commands.json`, `cleanroom/spec/helpers.md`, `cleanroom/spec/world.md`, and none of the forbidden files. This log was appended to without reading it.

Test: `node cleanroom/test/commands.test.cjs` -> `24/24 scenarios match` (passed on the first run).

Spec/recording contradictions: none found. Choices the spec left open that the recording accepted:
`dest.y` / `dest.angle` fall back with `??` (so `null` means "use the pose"), and the ticker's
no-response check is armed only when the worker was created.

## potion, combat and hunt (implementation run)

Wrote `core-potion.js` (Potion), `core-combat.js` (Combat) and `core-hunt.js` (Hunt) from
`cleanroom/spec/fight.md`.

Files opened or searched (nothing else):
- `cleanroom/spec/fight.md`, `cleanroom/README.md`, `cleanroom/fight-harness.cjs`, `cleanroom/test/fight.test.cjs`
- `core-util.js`, `core-geometry.js`, `core-attackable.js`, `core-world.js`, `core-commands.js` (read in full)
- `cleanroom/LOG.md` (last 30 lines, before appending this section); `ls cleanroom` for the folder listing
- `core-potion.js`, `core-combat.js`, `core-hunt.js` (my own output; a grep for non-ASCII characters)
- Not opened: `cleanroom/vectors/fight.json` (only the test's failure output was used), `cleanroom/harness.cjs`,
  `cleanroom/world-harness.cjs`, `cleanroom/spec/helpers.md` / `world.md` / `commands.md`, and none of the forbidden files.

Test: `node cleanroom/test/fight.test.cjs` -> `22/22 scenarios match`, exit 0.
First run 0/22 (initial values below), then 20/22, then 22/22.

Spec/recording contradictions or gaps (the recording was followed):
- Initial values: `lastCastGid`, `lastCastState` and `fallbackLogAt` start as `undefined`, not 0 / null
  (the spec lists them without a value).
- `chooseTarget`: "hit us within the last 6000 ms" is strict in the recording (exactly 6000 ms ago is not
  attacking), unlike `underAttack`, where exactly `ms` ago counts.
- `playerCheck`: the radius test is "skip when distance > radius", so a player whose distance can't be
  computed (NaN, e.g. no `regionId`/`z`) counts as in range and is alerted.

## hook and display (implementation run)

Files opened or searched (all paths relative to the worktree root):
- `cleanroom/spec/hook.md` (read)
- `cleanroom/README.md` (read)
- `cleanroom/hook-harness.cjs` (read)
- `cleanroom/test/hook.test.cjs` (read)
- `core-util.js` (grep for the bus/Log definitions, then read lines 98-153)
- `core-geometry.js`, `cleanroom/spec/helpers.md` (line count only, via `wc -l`; contents not read)
- `cleanroom/LOG.md` (`tail -5` before appending)

Not opened: `cleanroom/vectors/hook.json` (only loaded by the test runner), and none of the forbidden files.

Written: `core-hook.js`, `core-display.js`.

Test: `node cleanroom/test/hook.test.cjs` prints `15/15 scenarios match` (exit 0). It passed on the first run.

Spec/recording contradictions: none found. One small note: the harness has a `display-run` op that calls
`Display.run(list, value)`, which the spec doesn't mention. No recorded scenario uses it. `core-display.js`
exposes `run` anyway, because that is how its `apply`/`applyGameplay` share the loop.
Installed-class marker: a non-enumerable `Symbol.for('nix.cleanroom.workerWatched')` property on the subclass.
