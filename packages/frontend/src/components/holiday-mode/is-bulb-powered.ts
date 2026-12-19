const SWEEP_MS = 1100;
const FLICKER_MS = 650;
const FLICKER_STEP_MS = 80;
const FLICKER_OFF_CHANCE = 0.5;

/** Stable pseudo-random value in [0, 1) for a pair of numbers. */
const getNoise = ({ a, b }: { a: number; b: number }) => {
  const value = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

/** Switch-on sequence: power sweeps left to right, and each bulb flickers before it stays on. */
export const isBulbPowered = ({
  index,
  count,
  elapsedMs,
}: {
  index: number;
  count: number;
  elapsedMs: number;
}): boolean => {
  const sinceReached = elapsedMs - (index / count) * SWEEP_MS;
  if (sinceReached < 0) return false;
  if (sinceReached >= FLICKER_MS) return true;

  const step = Math.floor(sinceReached / FLICKER_STEP_MS);
  return step === 0 || getNoise({ a: index, b: step }) >= FLICKER_OFF_CHANCE;
};
