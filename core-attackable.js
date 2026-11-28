// core-helpers: clean-room implementation (see cleanroom/spec/helpers.md)

// World is defined later in the script, so it is only read when this is called.
const isAttackableMob = (e) => {
  if (typeof World.isAttackable === 'function') return World.isAttackable(e);
  const flags = e?.attackFlags ?? 16; // a missing value counts as attackable
  return !!e
    && e.kind === 'monster'
    && World.isAlive(e)
    && e.appearanceState?.[0] !== 4 // 4 = dead / despawning look
    && (flags & 16) !== 0;
};
