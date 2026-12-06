import type { DashboardDensity, DashboardWidgetConfig, PlacedDashboardWidget } from '@/api/user-settings';
import { DASHBOARD_GRID_COLS, DASHBOARD_WIDGET_MAX_H } from '@bt/shared/types';

export { DASHBOARD_GRID_COLS, DASHBOARD_WIDGET_MAX_H };
export const DASHBOARD_ROW_HEIGHT_PX = 50;
export const DASHBOARD_GAP_PX: Record<DashboardDensity, number> = { tight: 4, compact: 8, standard: 16 };

// Grid cells per span in the span-only format (3 columns, 24rem rows).
const LEGACY_SPAN_W = 4;
const LEGACY_SPAN_H = 6;

const toSpan = ({ value, fallback, max }: { value: number; fallback: number; max: number }) =>
  Number.isFinite(value) ? clamp({ value, min: 1, max }) : fallback;

const isPlaced = (widget: DashboardWidgetConfig): widget is PlacedDashboardWidget =>
  widget.x !== undefined && widget.y !== undefined && widget.w !== undefined && widget.h !== undefined;

/**
 * Gives every widget a grid position. Widgets that have one keep it; the rest are placed
 * first-fit in array order, scanning rows top to bottom and columns left to right.
 */
export function placeWidgets({ widgets }: { widgets: DashboardWidgetConfig[] }): PlacedDashboardWidget[] {
  const occupied = new Set<string>();

  const cells = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
    const keys: string[] = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) keys.push(`${x + dx}:${y + dy}`);
    }
    return keys;
  };

  for (const widget of widgets) {
    if (isPlaced(widget)) cells(widget).forEach((key) => occupied.add(key));
  }

  return widgets.map((widget) => {
    if (isPlaced(widget)) return widget;

    // An unclamped `w` outside 1..cols (or NaN) never fits a row and the search below never ends.
    const w = toSpan({
      value: widget.w ?? (widget.colSpan ?? 1) * LEGACY_SPAN_W,
      fallback: LEGACY_SPAN_W,
      max: DASHBOARD_GRID_COLS,
    });
    const h = toSpan({
      value: widget.h ?? (widget.rowSpan ?? 1) * LEGACY_SPAN_H,
      fallback: LEGACY_SPAN_H,
      max: DASHBOARD_WIDGET_MAX_H,
    });

    for (let y = 0; ; y++) {
      for (let x = 0; x + w <= DASHBOARD_GRID_COLS; x++) {
        const keys = cells({ x, y, w, h });
        if (keys.every((key) => !occupied.has(key))) {
          keys.forEach((key) => occupied.add(key));
          return { ...widget, x, y, w, h };
        }
      }
    }
  });
}

export const sortByPosition = <T extends PlacedDashboardWidget>({ widgets }: { widgets: T[] }): T[] =>
  [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);

type Rect = Pick<PlacedDashboardWidget, 'x' | 'y' | 'w' | 'h'>;

const overlaps = ({ a, b }: { a: Rect; b: Rect }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Moves every widget up as far as it fits, top rows first, keeping the array order. */
export function compactUpward<T extends PlacedDashboardWidget>({ widgets }: { widgets: T[] }): T[] {
  const compacted = new Map<string, T>();
  for (const widget of sortByPosition({ widgets })) {
    let y = widget.y;
    while (y > 0 && ![...compacted.values()].some((other) => overlaps({ a: { ...widget, y: y - 1 }, b: other }))) y--;
    compacted.set(widget.widgetId, { ...widget, y });
  }
  return widgets.map((widget) => compacted.get(widget.widgetId)!);
}

export type ResizeEdge = 'w' | 'e' | 's' | 'sw' | 'se';

export const clamp = ({ value, min, max }: { value: number; min: number; max: number }) =>
  Math.min(Math.max(value, min), max);

/** The rect after dragging `edge` by whole cells, kept inside the grid and the size limits. */
export function resizeRect({
  start,
  edge,
  dCols,
  dRows,
  minW,
  minH,
}: {
  start: Rect;
  edge: ResizeEdge;
  dCols: number;
  dRows: number;
  minW: number;
  minH: number;
}): Rect {
  let { x, w, h } = start;
  if (edge.includes('e')) {
    w = clamp({ value: start.w + dCols, min: minW, max: DASHBOARD_GRID_COLS - start.x });
  }
  if (edge.includes('w')) {
    x = clamp({ value: start.x + dCols, min: 0, max: start.x + start.w - minW });
    w = start.x + start.w - x;
  }
  if (edge.includes('s')) {
    h = clamp({ value: start.h + dRows, min: minH, max: DASHBOARD_WIDGET_MAX_H });
  }
  return { x, y: start.y, w, h };
}

/** Gives one widget a new rect and pushes whatever it now covers further down. */
export function resizeWidget<T extends PlacedDashboardWidget>({
  widgets,
  widgetId,
  rect,
  stackUpward,
}: {
  widgets: T[];
  widgetId: string;
  rect: Rect;
  stackUpward: boolean;
}): T[] {
  const settled = new Map<string, T>();
  const resized = widgets.find((widget) => widget.widgetId === widgetId);
  if (!resized) return widgets;
  settled.set(widgetId, { ...resized, ...rect });

  for (const widget of sortByPosition({ widgets })) {
    if (widget.widgetId === widgetId) continue;
    const blockerAt = (y: number) => [...settled.values()].find((other) => overlaps({ a: { ...widget, y }, b: other }));
    let y = widget.y;
    for (let blocker = blockerAt(y); blocker; blocker = blockerAt(y)) y = blocker.y + blocker.h;
    settled.set(widget.widgetId, { ...widget, y });
  }

  const result = widgets.map((widget) => settled.get(widget.widgetId)!);
  return stackUpward ? compactUpward({ widgets: result }) : result;
}

/** `next`, with every widget whose rect matches its `previous` one swapped for that previous object. */
export const keepUnchangedWidgets = <T extends PlacedDashboardWidget>({
  previous,
  next,
}: {
  previous: T[];
  next: T[];
}): T[] => {
  const previousById = new Map(previous.map((widget) => [widget.widgetId, widget]));
  return next.map((widget) => {
    const before = previousById.get(widget.widgetId);
    return before && before.x === widget.x && before.y === widget.y && before.w === widget.w && before.h === widget.h
      ? before
      : widget;
  });
};

export const toStoredWidget = ({ widgetId, x, y, w, h, config }: PlacedDashboardWidget): PlacedDashboardWidget =>
  config ? { widgetId, x, y, w, h, config } : { widgetId, x, y, w, h };
