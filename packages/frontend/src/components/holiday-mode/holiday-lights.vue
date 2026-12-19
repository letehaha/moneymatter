<template>
  <div ref="containerRef" class="pointer-events-none h-80" aria-hidden="true">
    <!-- Dimmed by CSS, not by the drawing code: faint layers blended inside an 8-bit canvas
         lose precision on every bulb and show up as blotches. -->
    <canvas ref="washCanvasRef" class="absolute inset-0 size-full opacity-40" />
    <canvas ref="bulbCanvasRef" class="absolute inset-0 size-full" />
  </div>
</template>

<script setup lang="ts">
import { useElementSize, useMediaQuery, useRafFn } from '@vueuse/core';
import { computed, ref } from 'vue';

import { getLightBulbs, getSwagCount, SWAG_DEPTH_PX } from './get-light-bulbs';
import { getStringDrop } from './get-string-drop';
import { isBulbPowered } from './is-bulb-powered';

const BULB_COLOR_VARS = ['--tile-red', '--tile-yellow', '--tile-green', '--tile-blue'];
const OUTLINE_COLOR = 'rgb(0 0 0 / 0.85)';
const OUTLINE_WIDTH = 1.5;
const SOCKET = { width: 5, height: 6 };
const BULB_RADIUS = { x: 5, y: 7.5 };
const HALO = { radius: 26, opacity: 0.8 };
// Neighbouring washes add up to about 1, so the canvas uses its full range without clipping.
const WASH = { radius: 220, opacity: 0.27 };
// The wash is a blur, so a quarter of the resolution looks the same and is cheaper to draw.
const WASH_RESOLUTION = 0.25;
const GLOW_SPRITE_SIZE = 256;
const GLOW_STOPS = 24;
const GLOW_FALLOFF = 4.5;
const MIN_BRIGHTNESS = 0.25;
// The string lands and takes its first swing before the power comes on.
const POWER_DELAY_MS = 500;
const ENTRANCE_MS = 2500;

interface Light {
  x: number;
  y: number;
  color: string;
  /** 0 is off, 1 is the brightest. */
  brightness: number;
}

const containerRef = ref<HTMLElement | null>(null);
const washCanvasRef = ref<HTMLCanvasElement | null>(null);
const bulbCanvasRef = ref<HTMLCanvasElement | null>(null);
const { width, height } = useElementSize(containerRef);
const bulbs = computed(() => getLightBulbs({ width: width.value }));
const isStill = useMediaQuery('(prefers-reduced-motion: reduce)');

const glowSprites = new Map<string, HTMLCanvasElement>();

/** Gaussian falloff from 1 at the center to exactly 0 at the edge. */
const getGlowStrength = ({ distance }: { distance: number }) => {
  const edge = Math.exp(-GLOW_FALLOFF);
  return (Math.exp(-GLOW_FALLOFF * distance ** 2) - edge) / (1 - edge);
};

const getGlowSprite = ({ color }: { color: string }) => {
  const cached = glowSprites.get(color);
  if (cached) return cached;

  const sprite = document.createElement('canvas');
  sprite.width = GLOW_SPRITE_SIZE;
  sprite.height = GLOW_SPRITE_SIZE;
  const ctx = sprite.getContext('2d');
  if (ctx) {
    const center = GLOW_SPRITE_SIZE / 2;
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
    for (let stop = 0; stop <= GLOW_STOPS; stop++) {
      const distance = stop / GLOW_STOPS;
      gradient.addColorStop(distance, `rgb(0 0 0 / ${getGlowStrength({ distance }).toFixed(4)})`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
    // Tints the mask. A gradient from the color to `transparent` would go grey, canvas blends it through black.
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
  }
  glowSprites.set(color, sprite);
  return sprite;
};

/** Clears the canvas and returns a context that draws in CSS pixels. */
const prepareCanvas = ({ canvas, scale }: { canvas: HTMLCanvasElement | null; scale: number }) => {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return null;

  const pixelWidth = Math.round(width.value * scale);
  const pixelHeight = Math.round(height.value * scale);
  // Assigning a size reallocates the canvas buffer, even when the value is the same.
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width.value, height.value);
  return ctx;
};

const getBrightness = ({ index, elapsedMs }: { index: number; elapsedMs: number }) => {
  if (isStill.value) return 1;
  if (!isBulbPowered({ index, count: bulbs.value.length, elapsedMs: elapsedMs - POWER_DELAY_MS })) return 0;

  const seconds = elapsedMs / 1000;
  const wave = (Math.sin(seconds * (1.4 + (index % 3) * 0.4) + index * 2.4) + 1) / 2;
  return MIN_BRIGHTNESS + (1 - MIN_BRIGHTNESS) * wave;
};

const getBulbCenterY = ({ y }: { y: number }) => y + SOCKET.height + BULB_RADIUS.y;

const drawGlows = ({
  ctx,
  lights,
  radius,
  opacity,
}: {
  ctx: CanvasRenderingContext2D;
  lights: Light[];
  radius: number;
  opacity: number;
}) => {
  ctx.globalCompositeOperation = 'lighter';
  for (const { x, y, color, brightness } of lights) {
    if (!brightness) continue;
    ctx.globalAlpha = opacity * brightness;
    ctx.drawImage(getGlowSprite({ color }), x - radius, getBulbCenterY({ y }) - radius, radius * 2, radius * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
};

const drawWire = ({
  ctx,
  offsetY,
  sagFactor,
}: {
  ctx: CanvasRenderingContext2D;
  offsetY: number;
  sagFactor: number;
}) => {
  const swagCount = getSwagCount({ width: width.value });
  const swagWidth = width.value / swagCount;

  ctx.beginPath();
  ctx.moveTo(0, offsetY);
  for (let swag = 0; swag < swagCount; swag++) {
    ctx.quadraticCurveTo(
      (swag + 0.5) * swagWidth,
      offsetY + SWAG_DEPTH_PX * sagFactor * 2,
      (swag + 1) * swagWidth,
      offsetY,
    );
  }
  ctx.stroke();
};

const drawBulb = ({
  ctx,
  light,
  socketColor,
}: {
  ctx: CanvasRenderingContext2D;
  light: Light;
  socketColor: string;
}) => {
  const { x, y, color, brightness } = light;
  const centerY = getBulbCenterY({ y });

  ctx.beginPath();
  ctx.ellipse(x, centerY, BULB_RADIUS.x, BULB_RADIUS.y, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = `rgb(0 0 0 / ${(1 - brightness) * 0.6})`;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(x - 1.5, centerY - 2, 1, 2.5, 0.3, 0, Math.PI * 2);
  ctx.fillStyle = `rgb(255 255 255 / ${0.15 + 0.5 * brightness})`;
  ctx.fill();

  ctx.beginPath();
  ctx.rect(x - SOCKET.width / 2, y, SOCKET.width, SOCKET.height);
  ctx.fillStyle = socketColor;
  ctx.fill();
  ctx.stroke();
};

const isEntering = ref(true);
let switchedOnAt: number | null = null;

const draw = ({ timestamp }: { timestamp: number }) => {
  if (!width.value || !containerRef.value) return;
  switchedOnAt ??= timestamp;

  const washCtx = prepareCanvas({ canvas: washCanvasRef.value, scale: WASH_RESOLUTION });
  const bulbCtx = prepareCanvas({ canvas: bulbCanvasRef.value, scale: window.devicePixelRatio });
  if (!washCtx || !bulbCtx) return;

  const styles = getComputedStyle(containerRef.value);
  const socketColor = styles.getPropertyValue('--muted-foreground');
  const colors = BULB_COLOR_VARS.map((name) => styles.getPropertyValue(name));
  const elapsedMs = timestamp - switchedOnAt;
  isEntering.value = elapsedMs < ENTRANCE_MS;
  const { offsetY, sagFactor } = isStill.value ? { offsetY: 0, sagFactor: 1 } : getStringDrop({ elapsedMs });
  const lights = bulbs.value.map(({ x, y }, index) => ({
    x,
    y: offsetY + y * sagFactor,
    color: colors[index % colors.length]!,
    brightness: getBrightness({ index, elapsedMs }),
  }));

  drawGlows({ ctx: washCtx, lights, ...WASH });
  drawGlows({ ctx: bulbCtx, lights, ...HALO });

  bulbCtx.strokeStyle = OUTLINE_COLOR;
  bulbCtx.lineWidth = OUTLINE_WIDTH;
  drawWire({ ctx: bulbCtx, offsetY, sagFactor });
  for (const light of lights) drawBulb({ ctx: bulbCtx, light, socketColor });
};

// Reduced motion keeps a slow redraw, so the still picture follows resizes and theme switches.
useRafFn(draw, { fpsLimit: () => (isStill.value ? 10 : isEntering.value ? null : 30) });
</script>
