# Clean-room spec: command layer and ticker

Behaviour for two new files:
- `core-commands.js`: the spacing table `MIN_GAP`, the command sender `Cmd`, and the manual-play
  detector `Manual`.
- `core-ticker.js`: `Ticker`, a steady background timer.

The answer key is `cleanroom/vectors/commands.json` (scenarios in `cleanroom/cmd-harness.cjs`);
`node cleanroom/test/commands.test.cjs` must report no differences.

Plain script text, English only. Each file defines only the globals named here (`MIN_GAP`, `Cmd`,
`Manual` / `Ticker`), each a `const` holding a plain, extensible object: other modules add their own
methods to `Cmd` (for pet item use) and their own kinds to `MIN_GAP`, after load.

## Available from earlier in the script
`now()`, `clamp`, `Log`, `bus`, `ItemType`, `SECTOR`, `DUNGEON`, `World` (the clean-room mirror),
and `Hook`, the bridge to the game's worker:
- `Hook.post(message)`: hands a message to the game worker; may throw; may be missing (`null`) before
  the worker exists.
- `Hook.guards`: an array of functions the game's own commands are checked against. A guard is
  called with `{ kind: 'gameplay', command }`; a truthy answer means "don't send this".
- `Hook.observers`: an array of functions called with every command the *game itself* sends (the
  bot's own commands don't pass through them).
- `Hook.NativeWorker`: the page's original `Worker` class, or `undefined`.
- `W`: the page window (`W.Worker`, the possibly wrapped one). `Log.command(command, text)` exists by the
  time commands are sent (the logging module adds it).

---

## MIN_GAP: how often each kind of command may go out

The game ignores or refuses commands that come too fast, so each command kind has a minimum gap in
milliseconds since the last one of the same kind was **successfully sent**:

| kind | ms | | kind | ms |
|---|---|---|---|---|
| select | 220 | | item-use | 220 |
| attack | 700 | | action-command | 700 |
| cos-attack | 700 | | berserk | 1500 |
| skill | 120 | | release-target | 600 |
| pickup | 350 | | rebirth | 3000 |
| move | 550 | | | |

A kind not in the table uses 200 ms. The table is read when a command is checked, so kinds added later
by other modules take effect.

## Cmd

Data other modules read: `last` (an object: command kind → `now()` time of its last successful send;
starts empty), `sent` (count of commands sent, starts at 0), `history` (array of the most recent sends,
oldest first, at most 200, each `{ at: <Date.now()>, text }`).

Every method below that sends something returns `true` when it sent, or when the wanted state already
holds (only `select`, see there), and `false` when it didn't. Nothing throws on bad input, except where a
missing argument is dereferenced as noted.

### The general checks
- `ready()`: there is a `Hook.post` and the character is in the world (`World.inWorld()`).
- `spaced(kind)`: whether enough time has passed since that kind was last sent: at least the gap from
  `MIN_GAP` (200 if absent), with "never sent" always counting as enough. Exactly the gap is enough.
- `entity(gid)`: the entity with that gid from `World.ents`, or `undefined` when gid is falsy or unknown.

### `raw(command, label)`: send one gameplay command
Every other method ends here.
1. Not `ready()` → false.
2. Ask each guard in turn with a `{ kind: 'gameplay', command }` wrapper. The first truthy answer stops
   the send (false). A guard that throws is skipped, as if it had said no.
3. Post `{ kind: 'session', command: { kind: 'gameplay', command } }` to the hook (the command object
   itself, not a copy). If posting throws: log the error with `Log.error('Command could not be sent: ' +
   error)` and return false. Nothing is recorded.
4. On success: record the time under `last[command.kind]`, count it in `sent`, add a history entry whose
   text is the label, or the command's kind when the label is empty or missing (dropping the oldest entry
   beyond 200), call `Log.command(command, text)` with the same text, and emit `'command'` on `bus` with
   the command object. Return true.

### Targeting and fighting
- `select(gid)`: target an entity. Refused when there's no gameplay state, the entity is unknown, it's an
  item on the ground, or it's our own character. If it's already the target: true without sending.
  Refused while a target change is still pending (`gp.targetPending`) or within the select gap. Sends
  `{ kind: 'select', gid }`, labelled `Select: <name>` (the gid when the entity has no name).
- `attack(gid)`: a normal attack on a monster. Only for a known, living (`World.isAlive`) monster, and not
  while our character is dead (`World.isDead()`). When our character is riding something (the local
  entity has a truthy `mountedOn`), the command kind is `'cos-attack'` instead of `'attack'`; the spacing
  check uses that kind. Sends `{ kind, gid }`, labelled `Attack: <name or gid>`.
- `release()`: drop the current target. Only when there is a target (`gp.target` truthy), no target
  change is pending, and the release gap allows. Sends `{ kind: 'release-target' }`, label `Release target`.

### Skills
- `canCast(id)`: false for a falsy id, a skill that isn't learned, or while dead. False for a skill whose
  catalog entry says `groundTarget` (aimed at the ground; the bot doesn't do those). Otherwise true when
  the skill's cooldown has run out: `World.cooldownLeft(id)` is zero or less. (Any positive amount, even
  a fraction of a millisecond, means "not yet"; a NaN cooldown means "not yet" too.)
- `skill(id, gid)`: cast a skill. Needs `canCast(id)` and the skill gap. The command is
  `{ kind: 'skill', skillId: id }`. A skill needs a target when its catalog entry says `targetRequired`,
  or when it has no catalog entry at all. For those: the target is `gid` if given (truthy), else the
  current `gp.target`. No target → false. The target must be a known entity, and it must be alive unless
  the skill's `targets` bits include 128 (skills meant for dead targets, like resurrection). The command
  then gets `gid: <target>` added after `skillId`. Label: `Skill: <World.skillName(id)>`.
  Skills that need no target are sent without a `gid`.

### Moving, picking up, items
- `move(dest)`: walk to a point. Refused for a missing `dest`, while dead, within the move gap, or when the
  game already has more than 24 moves queued: `gp.pendingMoves` is either a list (use its length) or a
  count. The destination is cleaned up first:
  - region: `dest.regionId` converted to a 32-bit integer the way JavaScript's bitwise OR with 0 does
    (so a string of digits works, NaN becomes 0, and values beyond 32 bits wrap around); it must be between
    1 and 65535.
  - x, z: rounded toward zero. Outside dungeons (no `DUNGEON` bit) both must be within the region:
    at least 0 and below `SECTOR`. Anywhere, none of x, y, z may be beyond ±32767 (32767 itself is fine).
    A NaN coordinate passes these checks (comparisons with NaN are false) and is sent as it is.
  - y: `dest.y`, else our current `World.pose()` height, else 0, rounded toward zero.
  - angle: `dest.angle`, else our pose's angle, else 0, converted to a 32-bit integer like the region,
    then clamped to 0…65535.
  Sends `{ kind: 'move', destination: { regionId, x, y, z, angle } }` (in that key order), label `Move`.
- `pickup(gid)`: pick up an item on the ground. Only for a known entity of kind `'ground-item'`, not while
  dead, within the pickup gap. Sends `{ kind: 'pickup', gid }`, label `Pick up: <name or gid>`.
- `itemUse(slot)`: use the bag item in that slot. Refused when no item is in that slot, the bag is busy
  (`gp.inventoryPending`), while dead, within the item-use gap, or when the item needs an extra target
  (`ItemType.useTarget(item.typeFlags)` is non-empty: those go through the pet modules). Sends
  `{ kind: 'item-use', slot }`, label `Use: <item name, or its refObjId when the name is empty>`.

### Other actions
- `action(id)`: a character action (sit, etc.). Checks the gap first, then refuses while dead. Sends
  `{ kind: 'action-command', id }`, label `Action <id>`.
- `berserk()`: needs a full berserk gauge (`World.berserkGauge` at least 5), not dead, and the gap. Sends
  `{ kind: 'berserk' }`, label `Berserk`.
- `rebirth(choice)`: revive after death. Only when the local entity exists and looks dead
  (`appearanceState[0] === 2`) and the gap allows. Sends `{ kind: 'rebirth', choice }` (the choice as
  given, even if missing). Label `Revive (return point)` for choice 1, otherwise `Revive`.

## Manual: noticing when the player plays by hand
`Manual` holds `lastAt` (0 at first) and `kind` (`''` at first). At load, register one observer on
`Hook.observers`. For every game command it sees whose outer kind is `'gameplay'` and that carries an
inner `command`: if the inner kind is one of `ground-move`, `move`, `select`, `attack`, `skill`,
`pickup`, `cos-attack`, set `lastAt` to `now()` and `kind` to that inner kind. Anything else is ignored.
(The hunt yields for a while after a manual command.)

---

## Ticker: a timer that keeps running in a background tab
Browsers slow down page timers in hidden tabs; a timer inside a dedicated worker keeps its pace. `Ticker`
has `worker` (`null` at first) and `timer` (0 at first), and one method, `start(fn, ms)`:
1. Build a tiny worker program, as a `text/javascript` Blob and an object URL: when the worker receives a
   message, it stops any interval it was running and starts one that posts a message back every
   `<that message's data>` ms. Create the worker from that URL with the original worker class when there
   is one (`Hook.NativeWorker`), else `W.Worker`, giving it a `name` option of your choice. Keep it in
   `Ticker.worker`. Post `ms` to it.
2. Every message from the worker marks the worker as working and calls `fn` with that message event.
3. Fall back to an ordinary `setInterval(fn, ms)` (stored in `Ticker.timer`) when:
   - creating the worker throws: the reason is the error's message, or the thrown value as text when
     it has no message;
   - the worker reports an error (`onerror`): the reason is the event's message, or `'error'` when there
     is no event or no message;
   - no message has come back after `max(4000, ms × 8)` ms (a single `setTimeout` check): reason
     `'no response'`. Once the worker has ticked even once, this check does nothing.
   Falling back happens at most once: when `timer` is already set, a later reason is ignored. It stops
   the worker (`terminate()`, ignoring any error), sets `worker` to `null`, starts the interval, and
   writes `Log.warn('Timer worker unavailable (<reason>); switched to the page timer.')`.
