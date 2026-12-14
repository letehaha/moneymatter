import { describe, expect, it } from 'vitest';

import {
  compactUpward,
  keepUnchangedWidgets,
  placeWidgets,
  resizeRect,
  resizeWidget,
  sortByPosition,
  toStoredWidget,
} from './place-widgets';

const positions = (widgets: ReturnType<typeof placeWidgets>) =>
  widgets.map(({ widgetId, x, y, w, h }) => ({ widgetId, x, y, w, h }));

describe('placeWidgets', () => {
  it('converts a span-only layout the way the old dense 3-column grid laid it out', () => {
    const placed = placeWidgets({
      widgets: [
        { widgetId: 'balance-trend', colSpan: 2 },
        { widgetId: 'latest-records', colSpan: 1, rowSpan: 2 },
        { widgetId: 'subscriptions-overview', colSpan: 1 },
        { widgetId: 'spending-categories', colSpan: 1 },
      ],
    });

    expect(positions(placed)).toEqual([
      { widgetId: 'balance-trend', x: 0, y: 0, w: 8, h: 6 },
      { widgetId: 'latest-records', x: 8, y: 0, w: 4, h: 12 },
      { widgetId: 'subscriptions-overview', x: 0, y: 6, w: 4, h: 6 },
      { widgetId: 'spending-categories', x: 4, y: 6, w: 4, h: 6 },
    ]);
  });

  it('backfills earlier holes like grid-auto-flow: dense', () => {
    const placed = placeWidgets({
      widgets: [
        { widgetId: 'a', colSpan: 1 },
        { widgetId: 'b', colSpan: 3 },
        { widgetId: 'c', colSpan: 1 },
      ],
    });

    expect(positions(placed)).toEqual([
      { widgetId: 'a', x: 0, y: 0, w: 4, h: 6 },
      { widgetId: 'b', x: 0, y: 6, w: 12, h: 6 },
      { widgetId: 'c', x: 4, y: 0, w: 4, h: 6 },
    ]);
  });

  it('keeps placed widgets and fits the rest around them, using their own size when set', () => {
    const placed = placeWidgets({
      widgets: [
        { widgetId: 'new', w: 3, h: 2 },
        { widgetId: 'placed', x: 0, y: 0, w: 10, h: 4, config: { a: 1 } },
        { widgetId: 'legacy', colSpan: 1 },
      ],
    });

    expect(placed[1]).toEqual({ widgetId: 'placed', x: 0, y: 0, w: 10, h: 4, config: { a: 1 } });
    expect(positions(placed)).toEqual([
      { widgetId: 'new', x: 0, y: 4, w: 3, h: 2 },
      { widgetId: 'placed', x: 0, y: 0, w: 10, h: 4 },
      { widgetId: 'legacy', x: 3, y: 4, w: 4, h: 6 },
    ]);
  });

  it('clamps out-of-range and non-finite sizes instead of searching forever', () => {
    const placed = placeWidgets({
      widgets: [
        { widgetId: 'huge', w: 50, h: 100 },
        { widgetId: 'nan-w', w: NaN, h: 0 },
        { widgetId: 'negative-w', w: -3, h: NaN },
      ],
    });

    expect(positions(placed)).toEqual([
      { widgetId: 'huge', x: 0, y: 0, w: 12, h: 48 },
      { widgetId: 'nan-w', x: 0, y: 48, w: 4, h: 1 },
      { widgetId: 'negative-w', x: 4, y: 48, w: 1, h: 6 },
    ]);
  });
});

describe('sortByPosition / toStoredWidget', () => {
  it('orders row by row and keeps only stored fields', () => {
    const sorted = sortByPosition({
      widgets: [
        { widgetId: 'b', id: 'b', x: 6, y: 0, w: 6, h: 2, colSpan: 2 },
        { widgetId: 'c', id: 'c', x: 0, y: 2, w: 12, h: 2, config: { k: 'v' } },
        { widgetId: 'a', id: 'a', x: 0, y: 0, w: 6, h: 2 },
      ],
    });

    expect(sorted.map(toStoredWidget)).toEqual([
      { widgetId: 'a', id: 'a', x: 0, y: 0, w: 6, h: 2 },
      { widgetId: 'b', id: 'b', x: 6, y: 0, w: 6, h: 2 },
      { widgetId: 'c', id: 'c', x: 0, y: 2, w: 12, h: 2, config: { k: 'v' } },
    ]);
  });
});

describe('compactUpward', () => {
  it('floats widgets up into free rows and keeps the array order', () => {
    const compacted = compactUpward({
      widgets: [
        { widgetId: 'low', id: 'low', x: 0, y: 10, w: 6, h: 2 },
        { widgetId: 'top', id: 'top', x: 0, y: 3, w: 12, h: 2 },
        { widgetId: 'side', id: 'side', x: 8, y: 9, w: 4, h: 4 },
      ],
    });

    expect(positions(compacted)).toEqual([
      { widgetId: 'low', x: 0, y: 2, w: 6, h: 2 },
      { widgetId: 'top', x: 0, y: 0, w: 12, h: 2 },
      { widgetId: 'side', x: 8, y: 2, w: 4, h: 4 },
    ]);
  });
});

describe('resizeRect', () => {
  const start = { x: 4, y: 2, w: 4, h: 6 };
  const limits = { minW: 3, minH: 4 };

  it.each([
    { edge: 'e', dCols: 2, dRows: 9, expected: { x: 4, y: 2, w: 6, h: 6 } },
    { edge: 'e', dCols: 20, dRows: 0, expected: { x: 4, y: 2, w: 8, h: 6 } },
    { edge: 'w', dCols: -3, dRows: 9, expected: { x: 1, y: 2, w: 7, h: 6 } },
    { edge: 'w', dCols: -9, dRows: 0, expected: { x: 0, y: 2, w: 8, h: 6 } },
    { edge: 'w', dCols: 3, dRows: 0, expected: { x: 5, y: 2, w: 3, h: 6 } },
    { edge: 's', dCols: 5, dRows: -5, expected: { x: 4, y: 2, w: 4, h: 4 } },
    { edge: 's', dCols: 0, dRows: 99, expected: { x: 4, y: 2, w: 4, h: 48 } },
    { edge: 'sw', dCols: -1, dRows: 2, expected: { x: 3, y: 2, w: 5, h: 8 } },
    { edge: 'se', dCols: -4, dRows: 1, expected: { x: 4, y: 2, w: 3, h: 7 } },
  ] as const)('$edge by $dCols cols, $dRows rows', ({ edge, dCols, dRows, expected }) => {
    expect(resizeRect({ start, edge, dCols, dRows, ...limits })).toEqual(expected);
  });
});

describe('resizeWidget', () => {
  const widgets = [
    { widgetId: 'left', id: 'left', x: 0, y: 0, w: 4, h: 6 },
    { widgetId: 'grown', id: 'grown', x: 4, y: 0, w: 4, h: 6 },
    { widgetId: 'below', id: 'below', x: 0, y: 6, w: 4, h: 6 },
  ];

  it('keeps the resized widget in place when it grows left and pushes the neighbour down', () => {
    const resized = resizeWidget({ widgets, id: 'grown', rect: { x: 2, y: 0, w: 6, h: 6 }, stackUpward: false });

    expect(positions(resized)).toEqual([
      { widgetId: 'left', x: 0, y: 6, w: 4, h: 6 },
      { widgetId: 'grown', x: 2, y: 0, w: 6, h: 6 },
      { widgetId: 'below', x: 0, y: 12, w: 4, h: 6 },
    ]);
  });

  it('lets the rest float back up when stacking upward', () => {
    const resized = resizeWidget({ widgets, id: 'grown', rect: { x: 4, y: 0, w: 4, h: 3 }, stackUpward: true });

    expect(positions(resized)).toEqual([
      { widgetId: 'left', x: 0, y: 0, w: 4, h: 6 },
      { widgetId: 'grown', x: 4, y: 0, w: 4, h: 3 },
      { widgetId: 'below', x: 0, y: 6, w: 4, h: 6 },
    ]);
  });

  it('tells apart two widgets of the same type', () => {
    const twins = [
      { widgetId: 'tag-analysis', id: 'tag-analysis', x: 0, y: 0, w: 4, h: 6 },
      { widgetId: 'tag-analysis', id: 'tag-analysis-2', x: 0, y: 6, w: 4, h: 6 },
    ];

    const resized = resizeWidget({
      widgets: twins,
      id: 'tag-analysis',
      rect: { x: 0, y: 0, w: 4, h: 8 },
      stackUpward: false,
    });

    expect(resized.map(({ id, y, h }) => ({ id, y, h }))).toEqual([
      { id: 'tag-analysis', y: 0, h: 8 },
      { id: 'tag-analysis-2', y: 8, h: 6 },
    ]);
  });
});

describe('keepUnchangedWidgets', () => {
  it('keeps the previous object of a widget whose rect is the same', () => {
    const still = { widgetId: 'still', id: 'still', x: 0, y: 0, w: 4, h: 6 };
    const moved = { widgetId: 'moved', id: 'moved', x: 4, y: 0, w: 4, h: 6 };
    const next = [{ ...still }, { ...moved, y: 6 }];

    const kept = keepUnchangedWidgets({ previous: [still, moved], next });

    expect(kept[0]).toBe(still);
    expect(kept[1]).toBe(next[1]);
  });
});
