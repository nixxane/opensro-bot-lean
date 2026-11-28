# Clean-room rewrite of the TSK core

The bot's build copies about 3,200 lines out of TSK's assistant (`vendor/bot.js`). This folder replaces
them part by part with code written from a behaviour spec, so that no TSK code remains and his credit
can be removed.

## Two roles, kept apart

| | Spec side | Implementation side |
|---|---|---|
| Reads | `vendor/bot.js`, the build, the generated userscript | `cleanroom/spec/`, `cleanroom/harness.cjs`, `cleanroom/test/`, `cleanroom/vectors/`, the game's own source, the bot's own `lean-*.js` modules |
| Writes | `cleanroom/spec/*.md`, `cleanroom/record-*.cjs`, `cleanroom/vectors/` | `core-*.js` |

The implementation side never opens TSK's code or anything that contains it:
`vendor/bot.js`, `bot.js`, `bot.lean.user.js`, `bot.lean.meta.js`, `lean-wardrobe-core.js`,
`build-lean.py`, `build-wardrobe.py`, `cleanroom/record-*.cjs`, the spec writer's scratch files, `browser-test-profile/`, git history
and diffs from before the clean-room branch, and copies elsewhere (`C:\sroserver\srobot`, the NIX Deck
and headless bot caches, `opensro-headless`). Each implementation run writes the files it read to
`cleanroom/LOG.md`.

## Status: done

Every part TSK's assistant contributed is replaced. The build (`build-lean.py`) reads only the clean-room
`core-*.js` files; `vendor/bot.js`, `build-wardrobe.py`, the generated wardrobe core and `restock.js` are gone,
and the userscript header no longer credits TSK.

| Part | New code | Spec | Answer key |
|---|---|---|---|
| helpers (util, geometry, attackable) | `core-util.js`, `core-geometry.js`, `core-attackable.js` | `spec/helpers.md` | `test/helpers.test.cjs` |
| World mirror | `core-world.js` | `spec/world.md` | `test/world.test.cjs` |
| commands, ticker | `core-commands.js`, `core-ticker.js` | `spec/commands.md` | `test/commands.test.cjs` |
| potion, combat, hunt | `core-potion.js`, `core-combat.js`, `core-hunt.js` | `spec/fight.md` | `test/fight.test.cjs` |
| worker hook, display | `core-hook.js`, `core-display.js` | `spec/hook.md` | `test/hook.test.cjs` |
| icon loader | `core-icons.js` | `spec/icons.md` | `test/icons.test.cjs` |
| wardrobe | `core-wardrobe.js` | `spec/wardrobe.md` | `test/wardrobe.test.cjs` |
| restock | `core-restock.js` | `spec/restock.md` | `test/restock.test.cjs` |
| four short blocks in `lean-walkback.js` and `lean-controller.js` | in place | `spec/small-blocks.md` | `node lean.test.cjs` |

Kept: the window skin's 48 images (`lean-skin-images.json`), which are the game's own interface art.

The answer keys in `vectors/` were recorded from the reference build before the removal (see the git
history); the `record-*.cjs` scripts are kept as the record of how, and refuse to run on the clean build.
Run the tests after changing a core file; a deliberate behaviour change means updating the spec and the
answer key together.
