const FALL_MS = 240;
const FALL_HEIGHT_PX = 60;
const SAG_SWING = 2.2;
const SWING_DECAY_PER_SECOND = 3.2;
const SWING_RAD_PER_SECOND = 11;

/**
 * Entrance of the light string: it falls from above, catches on its hooks, and the slack swings until it settles.
 * `sagFactor` multiplies the resting sag.
 */
export const getStringDrop = ({ elapsedMs }: { elapsedMs: number }): { offsetY: number; sagFactor: number } => {
  if (elapsedMs < FALL_MS) {
    return { offsetY: -FALL_HEIGHT_PX * (1 - (elapsedMs / FALL_MS) ** 2), sagFactor: 1 };
  }

  const seconds = (elapsedMs - FALL_MS) / 1000;
  const swing = SAG_SWING * Math.exp(-SWING_DECAY_PER_SECOND * seconds) * Math.sin(SWING_RAD_PER_SECOND * seconds);
  return { offsetY: 0, sagFactor: 1 + swing };
};
