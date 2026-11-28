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

## icon loader (implementation run)

Files opened or searched (all paths relative to the worktree root):
- `cleanroom/spec/icons.md` (read)
- `cleanroom/README.md` (read)
- `cleanroom/icons-harness.cjs` (read)
- `cleanroom/icons-scenarios.cjs` (read)
- `cleanroom/test/icons.test.cjs` (read)
- `lean-icons.js` (read, to see the caller)
- `cleanroom/vectors/icons.json`: not read whole; a one-off `node -e` printed only the recorded log and
  replies of the `basics` scenario, after the first test run's failure output pointed there.
  Also `ls -la` on it (size only).
- `cleanroom/LOG.md` (`tail -40` before appending)
- `ls` of the worktree root (file listing only)

Not opened: the OpenSRO asset worker (not needed), and none of the forbidden files.

Written: `core-icons.js`.

Test: `node cleanroom/test/icons.test.cjs` prints `40/40 scenarios match` (exit 0).
First run 11/40, then 40/40 after one change (below).

Spec/recording contradictions or gaps (the recording was followed):
- `caches.has('sro-next-verified-v1')` is asked once per loader lifetime and its answer is reused for
  every later request; the spec reads as if it were checked per lookup.
- "Only assets with both a `path` and a `packPath` are usable" makes the spec's "unless the asset has no
  `packPath`" transport fallback unreachable; the recording agrees (a transport-only asset is reported as
  not found).
- A `blob` request without a `path` gets code `'missing'`, message `'not found in the game packs: undefined'`
  (the path is stringified), not an `'op'` error.

## wardrobe (implementation run)

Files opened or searched (all paths relative to the worktree root):
- `cleanroom/spec/wardrobe.md` (read)
- `cleanroom/README.md` (read)
- `cleanroom/wardrobe-harness.cjs` (read)
- `cleanroom/wardrobe-scenarios.cjs` (read)
- `cleanroom/test/wardrobe.test.cjs` (read)
- `core-util.js` (head, the Log section and a grep of top-level names), `core-display.js` (read),
  `core-world.js` (head and a grep for method names / `local` / `phase`)
- `lean-wardrobe.js` (grep for `wardrobe|Wardrobe|WdData|wd[A-Z]`, to see the caller)
- `cleanroom/LOG.md` (`tail -30` before appending); `git status --short` (file names only)
- `cleanroom/vectors/wardrobe.json`: not opened; only the test's failure output was used.

Not opened: none of the forbidden files (no `lean-wardrobe-core.js`, `vendor/bot.js`, build scripts,
`cleanroom/record-*.cjs`, other checkouts, caches or git history).

Written: `core-wardrobe.js`.

Test: `node cleanroom/test/wardrobe.test.cjs` prints `17/17 scenarios match` (exit 0).
First run 15/17, then 17/17 after two changes (below).

Spec/recording gaps (the recording was followed):
- eqPlan's plus override "present and a finite number": a numeric string counts (`'255'` is used as
  255); the check is on `Number(o.plus)`, not on the value's type.
- `avSlotOf(null)` returns -1 rather than throwing (the spec does not cover a missing avatar).
- Process note: a mistyped shell command created (and then had removed) an empty file
  `%LOCALAPPDATA%\fixq.js`; nothing under Temp, NixDeck or NixHeadless was opened or read. The toast's
  typographic apostrophe (U+2019, required by the spec) is the only non-ASCII character in `core-wardrobe.js`.

## restock (implementation run)

Files opened or searched (all paths relative to the worktree root):
- `cleanroom/spec/restock.md` (read), `cleanroom/README.md` (read)
- `cleanroom/restock-harness.cjs` (read), `cleanroom/test/restock.test.cjs` (read)
- `core-world.js` (grep for method names; lines 245-346: queries, pose, isDead, isSitting, freeBagSlots, items)
- `core-commands.js` (grep for method names; lines 19-200: Cmd and Manual)
- `core-util.js` (grep for top-level names; lines 40-60 and 137-160: toBigInt, Log)
- `core-geometry.js` (grep for `potionCategory|isCure|dist2D`; lines 15-30 and 70-90)
- `cleanroom/` directory listing and `tail -30 cleanroom/LOG.md` before appending
- `cleanroom/vectors/restock.json`: not opened; only the test's failure output was used.

Not opened: none of the forbidden files (no `restock.js`, `vendor/bot.js`, `bot.js`, `bot.lean.*`,
`lean-wardrobe-core.js`, `lean-walkback.js`, `lean-controller.js`, build scripts, `cleanroom/record-*.cjs`,
other checkouts, caches, Temp/scratchpad or git history).

Written: `core-restock.js`.

Test: `node cleanroom/test/restock.test.cjs` prints `14/14 scenarios match` (exit 0). First run 3/14,
then 11/14, then 14/14.

Spec gaps settled by the recording (the recording was followed):
- `begin()`, `fail()` and `walk()` on failure return undefined (not a boolean).
- `tick()` with no trip: after a successful `begin()` the same tick goes on into the trip steps (so the
  first walk step happens at once); it returns true either way. The spec's "true when that failed" reads as
  if a successful begin returned false.
- Arriving at the merchant (end of the way there) goes straight into phase `'open'` in the same tick, so the
  merchant is selected in that tick.
- Trip keys not named in the spec: the open revision is stored as `revision`; the per-trip skip list is
  `skipped`, an array of item ids (not kinds), added on first use in phase `'buy'`.

## small blocks (implementation run)

Files opened or searched (nothing else):
- `cleanroom/spec/small-blocks.md` (read in full).
- `lean-walkback.js`: grep for `CLEANROOM-FILL` with context; read lines 1-40.
- `lean-controller.js`: grep for `CLEANROOM-FILL` with context; read lines 165-204.
- `cleanroom/LOG.md`: `tail -5` before appending this section.
- Build/test output files `cleanroom-build.out` and `cleanroom-test.out` in the worktree root (tail and
  FAIL lines only), deleted afterwards.

Edits: the four markers replaced (walkback-header, walkback-route, controller-imbue, controller-berserk);
nothing else changed in either file. No commit.

Commands and results:
- `python build-lean.py` -> exit 0, "Built bot.lean.user.js: 1,541,893 bytes, 22,636 lines".
- `node --check bot.lean.user.js` -> exit 0.
- `grep -n CLEANROOM-FILL lean-walkback.js lean-controller.js` -> no matches.
- `node lean.test.cjs > cleanroom-test.out` -> exit 0, "Total integration tests: 893", 0 FAIL lines.

Spec notes: none blocking. `Restock.cfg().route` is guarded with `|| []` in case it is missing.
