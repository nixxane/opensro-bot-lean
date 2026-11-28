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

## Per part

1. Spec side: write `spec/<part>.md`, record `vectors/<part>.json` from the current build.
2. Implementation side: write `core-<part>.js` until `node cleanroom/test/<part>.test.cjs` passes.
3. Flip the part in `cleanroom/switches.json` from `"tsk"` to `"new"`, rebuild, run `node lean.test.cjs`.
4. Live A/B before the next part, for parts that touch gameplay.
5. When every part is `"new"`: remove TSK's sections from the build and the credit from the header.

## Status

| Part | TSK section | Spec | New code | Switch |
|---|---|---|---|---|
| util | `const now` … Store | done | `core-util.js` | new |
| geometry | `const SECTOR` … `CURABLE_MASK` | done | `core-geometry.js` | new |
| attackable | `isAttackableMob` | done | `core-attackable.js` | new |
| world | `const TRANSIENT_PHASES` … World (plus the build's delta patches) | done | `core-world.js` | new |
| commands | `const MIN_GAP` … Cmd, Manual (plus the build's edits) | done | `core-commands.js` | new |
| ticker | `const Ticker` | done | `core-ticker.js` | new |
| potion | `const Potion` (plus the build's edit) | done | `core-potion.js` | new |
| combat | `const Combat` (plus the build's edits) | done | `core-combat.js` | new |
| hunt | `const Hunt` (what the build keeps of it, plus its edits) | done | `core-hunt.js` | new |
| hook | `const Hook` … `onSimulationMessage` (plus the build's edits) | done | `core-hook.js` | new |
| display | `const Display` | done | `core-display.js` | new |
| icons | `function assetLoaderMain` (what the build keeps, plus its edits) | done | `core-icons.js` | new |
| wardrobe | the wardrobe core (`build-wardrobe.py`) | done | `core-wardrobe.js` | new |
| skin | `const SKIN` images | kept (game art), now `lean-skin-images.json` | | — |

## Found later

`restock.js` is mostly TSK's Restock section copied as a file (80 of 123 substantive lines identical), and
`lean-walkback.js` (route search, lines 23–38) and `lean-controller.js` (the imbue and berserk overrides) each
hold a short block that follows his code. These are next.
