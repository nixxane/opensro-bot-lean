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
