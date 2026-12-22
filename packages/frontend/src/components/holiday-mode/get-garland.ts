const NEEDLE_SPACING_PX = 1.3;
const NEEDLE_MIN_LENGTH = 3.5;
const NEEDLE_LENGTH_RANGE = 3.5;
const NEEDLE_MAX_TILT_RAD = 1.15;
const BULB_SPACING_PX = 15;
const BULB_SPACING_JITTER = 0.28;
const BULB_OUTWARD_JITTER_PX = 1.5;

interface GarlandRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

/** Stable pseudo-random value in [-1, 1), so the same size always gives the same drawing. */
const getJitter = ({ seed }: { seed: number }) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
};

const getPerimeter = ({ width, height, rx }: GarlandRect) => 2 * (width + height) - (8 - 2 * Math.PI) * rx;

/**
 * Point on a rounded rectangle and its outward angle, `distance` px clockwise from the top side's start.
 * `distance` must be within the perimeter.
 */
const getEdgePoint = ({ rect, distance }: { rect: GarlandRect; distance: number }) => {
  const { x, y, width, height, rx } = rect;
  const left = x + rx;
  const right = x + width - rx;
  const top = y + rx;
  const bottom = y + height - rx;
  const arcLength = (Math.PI / 2) * rx;
  // Each side ends at its corner's arc.
  const sides = [
    { cornerX: right, cornerY: top, length: right - left },
    { cornerX: right, cornerY: bottom, length: bottom - top },
    { cornerX: left, cornerY: bottom, length: right - left },
    { cornerX: left, cornerY: top, length: bottom - top },
  ];

  let rest = distance;
  let sideIndex = 0;
  while (sideIndex < 3 && rest >= sides[sideIndex]!.length + arcLength) {
    rest -= sides[sideIndex]!.length + arcLength;
    sideIndex++;
  }

  const { cornerX, cornerY, length } = sides[sideIndex]!;
  const sideAngle = ((sideIndex - 1) * Math.PI) / 2;
  const angle = sideAngle + Math.max(0, rest - length) / rx;
  const toCorner = Math.max(0, length - rest);

  return {
    x: cornerX + rx * Math.cos(angle) + toCorner * Math.sin(sideAngle),
    y: cornerY + rx * Math.sin(angle) - toCorner * Math.cos(sideAngle),
    angle,
  };
};

/** Needles splayed outward from the edge, as one SVG path per tone. */
export const getGarlandNeedles = ({ rect, toneCount }: { rect: GarlandRect; toneCount: number }): string[] => {
  const paths = Array.from({ length: toneCount }, () => '');
  const needleCount = Math.floor(getPerimeter(rect) / NEEDLE_SPACING_PX);

  for (let index = 0; index < needleCount; index++) {
    const start = getEdgePoint({ rect, distance: index * NEEDLE_SPACING_PX });
    const angle = start.angle + getJitter({ seed: index + 1 }) * NEEDLE_MAX_TILT_RAD;
    const length = NEEDLE_MIN_LENGTH + ((getJitter({ seed: index + 500 }) + 1) / 2) * NEEDLE_LENGTH_RANGE;
    const endX = start.x + length * Math.cos(angle);
    const endY = start.y + length * Math.sin(angle);

    paths[index % toneCount] += `M${start.x.toFixed(1)} ${start.y.toFixed(1)}L${endX.toFixed(1)} ${endY.toFixed(1)}`;
  }

  return paths;
};

/** Unevenly spaced bulb centers. The count is a multiple of `colorCount`, so a color cycle closes without a seam. */
export const getGarlandBulbs = ({
  rect,
  colorCount,
}: {
  rect: GarlandRect;
  colorCount: number;
}): { x: number; y: number }[] => {
  const perimeter = getPerimeter(rect);
  const count = Math.round(perimeter / BULB_SPACING_PX / colorCount) * colorCount;
  const spacing = perimeter / count;

  return Array.from({ length: count }, (_, index) => {
    const along = (index + 0.5 + getJitter({ seed: index + 40 }) * BULB_SPACING_JITTER) * spacing;
    const outward = 1 + getJitter({ seed: index + 90 }) * BULB_OUTWARD_JITTER_PX;
    const { x, y, angle } = getEdgePoint({ rect, distance: along });
    return { x: x + outward * Math.cos(angle), y: y + outward * Math.sin(angle) };
  });
};
