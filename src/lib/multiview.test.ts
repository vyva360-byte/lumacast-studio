import { describe, expect, it } from 'vitest';
import {
  MULTIVIEW_MAX_CELLS,
  clampMultiviewPage,
  multiviewGrid,
  multiviewMeterRects,
  multiviewPage,
  multiviewRects,
} from './multiview';

describe('multiview grid', () => {
  it('chooses a grid that fits up to 16 inputs on one page', () => {
    expect(multiviewGrid(0)).toEqual({ cols: 1, rows: 1, pageSize: 1, pages: 1 });
    expect(multiviewGrid(1)).toEqual({ cols: 1, rows: 1, pageSize: 1, pages: 1 });
    expect(multiviewGrid(2)).toEqual({ cols: 2, rows: 1, pageSize: 2, pages: 1 });
    expect(multiviewGrid(4)).toEqual({ cols: 2, rows: 2, pageSize: 4, pages: 1 });
    expect(multiviewGrid(5)).toEqual({ cols: 3, rows: 2, pageSize: 5, pages: 1 });
    expect(multiviewGrid(9)).toEqual({ cols: 3, rows: 3, pageSize: 9, pages: 1 });
    expect(multiviewGrid(10)).toEqual({ cols: 4, rows: 3, pageSize: 10, pages: 1 });
    expect(multiviewGrid(15)).toEqual({ cols: 4, rows: 4, pageSize: 15, pages: 1 });
    expect(multiviewGrid(16)).toEqual({ cols: 4, rows: 4, pageSize: 16, pages: 1 });
  });

  it('uses fixed 4x4 pages of 16 inputs above 16 sources', () => {
    expect(MULTIVIEW_MAX_CELLS).toBe(16);
    expect(multiviewGrid(17)).toEqual({ cols: 4, rows: 4, pageSize: 16, pages: 2 });
    expect(multiviewGrid(32)).toEqual({ cols: 4, rows: 4, pageSize: 16, pages: 2 });
    expect(multiviewGrid(33)).toEqual({ cols: 4, rows: 4, pageSize: 16, pages: 3 });
  });

  it('sanitizes bad counts and bad pages', () => {
    expect(multiviewGrid(-5)).toEqual({ cols: 1, rows: 1, pageSize: 1, pages: 1 });
    expect(multiviewGrid(Number.NaN)).toEqual({ cols: 1, rows: 1, pageSize: 1, pages: 1 });
    expect(clampMultiviewPage(0, 3)).toBe(0);
    expect(clampMultiviewPage(2, 3)).toBe(2);
    expect(clampMultiviewPage(3, 3)).toBe(0);
    expect(clampMultiviewPage(-1, 3)).toBe(2);
    expect(clampMultiviewPage(5, 1)).toBe(0);
    expect(clampMultiviewPage(Number.NaN, 3)).toBe(0);
    expect(clampMultiviewPage(1.9, 3)).toBe(1);
  });

  it('slices inputs into pages and keeps all inputs on one page for small decks', () => {
    const items = Array.from({ length: 20 }, (_, index) => `item-${index + 1}`);
    const first = multiviewPage(items, 0);
    expect(first.page).toBe(0);
    expect(first.grid.pages).toBe(2);
    expect(first.items).toHaveLength(16);
    expect(first.items[0]).toBe('item-1');

    const second = multiviewPage(items, 1);
    expect(second.page).toBe(1);
    expect(second.items).toEqual(['item-17', 'item-18', 'item-19', 'item-20']);
    expect(multiviewPage(items, 2).page).toBe(0);

    const small = ['a', 'b', 'c', 'd', 'e'];
    expect(multiviewPage(small, 4)).toMatchObject({ page: 0, items: small, grid: { cols: 3, rows: 2, pages: 1 } });
  });
});

describe('multiview layout rects', () => {
  const width = 1600;
  const height = 900;
  const margin = 18;
  const gap = 12;

  it('centres a 4x4 grid of 16:9 cells with even gaps', () => {
    const rects = multiviewRects(4, 4, width, height, margin, gap);
    expect(rects).toHaveLength(16);
    const cellW = 368;
    const cellH = 207;
    expect(rects[0].w).toBeCloseTo(cellW, 6);
    expect(rects[0].h).toBeCloseTo(cellH, 6);
    expect(rects[0].x).toBeCloseTo(46, 6);
    expect(rects[0].y).toBeCloseTo(18, 6);
    expect(rects[0].w / rects[0].h).toBeCloseTo(16 / 9, 3);
    expect(rects[1].x - (rects[0].x + rects[0].w)).toBeCloseTo(gap, 6);
    expect(rects[4].y - (rects[0].y + rects[0].h)).toBeCloseTo(gap, 6);
    const last = rects[15];
    expect(last.x + last.w).toBeCloseTo(width - 46, 6);
    expect(last.y + last.h).toBeCloseTo(height - 18, 6);
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(margin);
      expect(rect.y).toBeGreaterThanOrEqual(margin);
      expect(rect.x + rect.w).toBeLessThanOrEqual(width - margin);
      expect(rect.y + rect.h).toBeLessThanOrEqual(height - margin);
    }
  });

  it('fits a single input and other grid shapes inside the canvas', () => {
    const single = multiviewRects(1, 1, width, height, margin, gap);
    expect(single).toHaveLength(1);
    expect(single[0]).toEqual({ x: 32, y: 18, w: 1536, h: 864 });
    expect(single[0].w / single[0].h).toBeCloseTo(16 / 9, 5);

    for (const [cols, rows] of [
      [2, 2],
      [3, 2],
      [4, 3],
      [2, 1],
    ] as const) {
      const rects = multiviewRects(cols, rows, width, height, margin, gap);
      expect(rects).toHaveLength(cols * rows);
      for (const rect of rects) {
        expect(rect.x).toBeGreaterThanOrEqual(margin - 1e-6);
        expect(rect.y).toBeGreaterThanOrEqual(margin - 1e-6);
        expect(rect.x + rect.w).toBeLessThanOrEqual(width - margin + 1e-6);
        expect(rect.y + rect.h).toBeLessThanOrEqual(height - margin + 1e-6);
        expect(rect.w / rect.h).toBeCloseTo(16 / 9, 4);
      }
    }
  });

  it('returns no rects for invalid grid input', () => {
    expect(multiviewRects(0, 4, width, height)).toEqual([]);
    expect(multiviewRects(4, 0, width, height)).toEqual([]);
    expect(multiviewRects(4, 4, 0, height)).toEqual([]);
    expect(multiviewRects(4, 4, width, -10)).toEqual([]);
  });
});

describe('multiview audio meter rects', () => {
  it('places two slim stereo bars in the bottom-right corner of a 4x4 cell', () => {
    const meters = multiviewMeterRects({ x: 806, y: 456, w: 368, h: 207 });
    expect(meters.left).toEqual({ x: 806 + 368 - 11.04 - 4 * 2 - 2, y: 456 + 207 - 11.04 - 24.84, w: 4, h: 24.84 });
    expect(meters.right).toEqual({ x: meters.left.x + 6, y: meters.left.y, w: 4, h: 24.84 });
    expect(meters.right.x + meters.right.w).toBeCloseTo(806 + 368 - 11.04, 6);
    expect(meters.left.y + meters.left.h).toBeCloseTo(456 + 207 - 11.04, 6);
    expect(meters.left.x).toBeGreaterThan(1152);
    expect(meters.left.x).toBeLessThan(1154);
    expect(meters.left.y).toBeGreaterThan(627);
    expect(meters.left.y).toBeLessThan(628);
  });

  it('keeps the bars inside the cell for small and large rects', () => {
    for (const rect of [
      { x: 32, y: 18, w: 1536, h: 864 },
      { x: 0, y: 0, w: 180, h: 101 },
      { x: 100, y: 100, w: 60, h: 34 },
    ]) {
      const meters = multiviewMeterRects(rect);
      for (const bar of [meters.left, meters.right]) {
        expect(bar.x).toBeGreaterThan(rect.x);
        expect(bar.y).toBeGreaterThan(rect.y);
        expect(bar.x + bar.w).toBeLessThan(rect.x + rect.w);
        expect(bar.y + bar.h).toBeLessThan(rect.y + rect.h);
        expect(bar.w).toBeGreaterThanOrEqual(3);
        expect(bar.h).toBeGreaterThanOrEqual(12);
        expect(bar.h).toBeLessThanOrEqual(28);
      }
      expect(meters.right.x).toBeGreaterThan(meters.left.x + meters.left.w);
    }
  });
});
