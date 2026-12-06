# Clean-room spec: worker hook and Display

Behaviour for two new files:
- `core-hook.js`: the `Hook` object and three function declarations: `installWorkerHook()`,
  `attachSimulation(worker, late)`, `onSimulationMessage(event)`. This is how the bot reaches the game: the
  game runs its simulation in a Web Worker, and the bot sits between the page and that worker.
- `core-display.js`: `Display`, the chain of "display rewriters" (functions that change what the game
  is shown, without changing what the bot's own mirror keeps).

The answer key is `cleanroom/vectors/hook.json` (scenarios in `cleanroom/hook-harness.cjs`);
`node cleanroom/test/hook.test.cjs` must report no differences.

Plain script text, English only. Define only the globals named here. `installWorkerHook` is called once
early at load by the boot code; `Hook` must exist before the command layer loads (it pushes onto
`Hook.observers` at load).

## Available
`W` (the page window, with `W.Worker`), `Log`, `bus`, `World` (`onSnapshot`, `applyBatch`, `applySession`
and the `failure` property), `console`.

## Hook (state other modules read)
A plain object with: `sim` (the attached simulation worker, `null` at first), `late` (false), `post`
(`null` until attached, then a function that hands one message straight to the simulation worker),
`nativePost` (`null` until installed: the page's original `Worker.prototype.postMessage`), `NativeWorker`
(`null` until installed: the page's original `Worker` class), `simUrl` (`''`), `assetUrl` (`''`), `observers`
(an empty array), `guards` (an empty array), `probe` (`null`). Exactly these properties.

## `installWorkerHook()`
Returns nothing. Does nothing when `W.Worker` isn't a function, or when it's already been installed on this
`W.Worker` (installing twice must not hook twice: mark the installed class in a way you choose).
Otherwise:
1. Remember the original class in `Hook.NativeWorker` and its prototype's `postMessage` in `Hook.nativePost`.
2. Replace `W.Worker` with a subclass of the original. Its constructor creates the worker normally, then
   looks at the `name` option: `'sro-assets'` → `Hook.assetUrl = String(url)`; `'sro-simulation'` →
   `Hook.simUrl = String(url)` (every time, even when a simulation worker is already attached), then
   `attachSimulation(this, false)`. Any error in this inspection is reported with
   `console.error('[NIX] hook', error)` and doesn't stop the worker from being created.
3. **Late attach.** The page may have created its simulation worker before the bot loaded. Only that worker
   is sent messages of kind `'world-ack'`, `'input'`, `'session'` or `'recycle'`. So replace the original
   prototype's `postMessage` with one that, while nothing is attached yet, checks every message: when it's an
   object of one of those kinds, first put the original prototype method back, then
   `attachSimulation(<that worker>, true)`. In every case the message is then sent with the original method
   (same `this`, same arguments) and its result returned.
4. Listen on `bus` for `'attached'`: when it fires and the prototype's `postMessage` isn't the original,
   put the original back (so an early attach also removes the late-attach check). Note this also undoes a
   wrapper some other script may have installed on the prototype since.

## `attachSimulation(worker, late)`
Only the first call counts; later calls do nothing.
1. `Hook.sim = worker`, `Hook.late = late`. `Hook.post` = a function sending a message with
   `Hook.nativePost` (falling back to `W.Worker.prototype.postMessage` if that's missing), called on this
   worker, returning its result. Note it's the original method saved at install, not whatever is on the
   prototype now.
2. Add `onSimulationMessage` as a `'message'` listener on the worker.
3. **Watch the game's own commands.** Replace the worker's own `postMessage` property with a wrapper around
   the method it had at that moment. For a message that is an object of kind `'session'` carrying a truthy
   `command`:
   - when `Hook.probe` is set (an array): push the message's `command` onto it and swallow the message
     (return `undefined`; guards and observers don't run);
   - otherwise ask each of `Hook.guards` in order with the message's `command`: the first truthy answer
     swallows the message (return `undefined`); a guard that throws is skipped. Then call each of
     `Hook.observers` with the `command`, ignoring errors.
   Everything that isn't swallowed (including all other messages) is passed on to the wrapped method with the
   same `this` and **all** the original arguments (a transfer list too), and its result is returned.
   If replacing the property throws, log `Log.warn('Command observer could not be installed: ' + error)` and
   carry on.
4. `Log.info('The game was already running: attached late (some data arrives on the first change).')` when
   late, else `Log.info('Attached to the game worker.')`.
5. Emit `'attached'` on `bus` with a new object `{ late }`.

## `onSimulationMessage(event)`
`d = event.data`. Ignore anything that isn't a non-null object. Then the first that applies:
- `d.kind === 'snapshot'`, or (`d` has no `kind` and `d.buffer` is an `ArrayBuffer` of exactly 32 bytes):
  `World.onSnapshot(d.snapshot)` when `d.snapshot` is a non-null object, else `World.onSnapshot(d.buffer)`.
  (Changed on purpose after the recording: since the game's December 2026 update its worker posts
  `{ kind: 'snapshot', snapshot: { sequence, timeMs, publishedAtMs, acceptedInputSequence }, clock }` and no
  `buffer`, so the bot never learned the game clock.)
- `d.kind === 'world'` with a truthy `batch`: `World.applyBatch(d.batch)`.
- `d.kind === 'session'` with a truthy `state`: `World.applySession(d.state)`.
- `d.kind === 'failure'`: `World.failure = String(d.message || 'failure')`, then
  `Log.error('The game simulation stopped: ' + World.failure)`, then emit `'failure'` (`World.failure`).
Anything that throws while handling: `Log.error('Could not process data: ' + <the error's message when it
has a truthy one, else the thrown value itself>)`.

## Display
- `rewriters`: an array of `{ name, fn }` entries (exactly these two keys), in the order added.
  `add(name, fn)` appends one.
- `gameplayRewriters` and `addGameplay(name, fn)`: the same, for the gameplay state.
- `apply(entity)` runs the entity rewriters, `applyGameplay(state)` the gameplay ones. Running a list: start
  with `out = value`; call each `fn(out, value)` (the current result and the original value); when it
  returns a non-null object (arrays included), that becomes `out`; anything else leaves `out` as it was. A
  rewriter that throws is skipped, with `Log.warn('Display rewriter error (<name>): <message>')`, using the
  error's message when it has a truthy one, else the thrown value. Return `out` (the same object as the
  input when no rewriter replaced it).
