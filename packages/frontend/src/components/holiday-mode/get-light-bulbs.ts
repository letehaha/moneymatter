const SWAG_WIDTH_PX = 400;
const BULBS_PER_SWAG = 8;
export const SWAG_DEPTH_PX = 14;

export const getSwagCount = ({ width }: { width: number }): number => Math.max(1, Math.round(width / SWAG_WIDTH_PX));

/** Points where bulbs hang. Each swag is a quadratic curve that sags SWAG_DEPTH_PX at its middle. */
export const getLightBulbs = ({ width }: { width: number }): { x: number; y: number }[] => {
  const swagCount = getSwagCount({ width });

  return Array.from({ length: swagCount * BULBS_PER_SWAG }, (_, index) => {
    const position = ((index % BULBS_PER_SWAG) + 0.5) / BULBS_PER_SWAG;
    const swagIndex = Math.floor(index / BULBS_PER_SWAG);

    return {
      x: ((swagIndex + position) * width) / swagCount,
      y: 4 * SWAG_DEPTH_PX * position * (1 - position),
    };
  });
};
