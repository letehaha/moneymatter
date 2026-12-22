export type Tone = 'purple' | 'blue' | 'green' | 'orange' | 'pink' | 'teal' | 'yellow' | 'red';

// Full class names so Tailwind picks them up.
export const TONES: Record<Tone, { text: string; tint: string }> = {
  purple: { text: 'text-tile-purple', tint: 'bg-tile-purple/15' },
  blue: { text: 'text-tile-blue', tint: 'bg-tile-blue/15' },
  green: { text: 'text-tile-green', tint: 'bg-tile-green/15' },
  orange: { text: 'text-tile-orange', tint: 'bg-tile-orange/15' },
  pink: { text: 'text-tile-pink', tint: 'bg-tile-pink/15' },
  teal: { text: 'text-tile-teal', tint: 'bg-tile-teal/15' },
  yellow: { text: 'text-tile-yellow', tint: 'bg-tile-yellow/15' },
  red: { text: 'text-tile-red', tint: 'bg-tile-red/15' },
};
