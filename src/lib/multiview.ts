export interface MultiviewGrid {
  cols: number;
  rows: number;
  pageSize: number;
  pages: number;
}

export interface MultiviewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MULTIVIEW_MAX_CELLS = 16;

/** Chooses a 16:9 multiview grid. More than 16 inputs use fixed 4x4 pages. */
export function multiviewGrid(count: number): MultiviewGrid {
  const total = Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0));
  if (total > MULTIVIEW_MAX_CELLS) {
    return {
      cols: 4,
      rows: 4,
      pageSize: MULTIVIEW_MAX_CELLS,
      pages: Math.ceil(total / MULTIVIEW_MAX_CELLS),
    };
  }
  const n = Math.max(1, total);
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  return { cols, rows, pageSize: n, pages: 1 };
}

export function clampMultiviewPage(page: number, pages: number): number {
  if (!Number.isFinite(page) || !Number.isFinite(pages) || pages <= 1) return 0;
  const p = Math.trunc(page);
  return ((p % pages) + pages) % pages;
}

/** Returns the inputs visible on one page and the grid layout for the whole list. */
export function multiviewPage<T>(items: T[], page: number): { items: T[]; page: number; grid: MultiviewGrid } {
  const grid = multiviewGrid(items.length);
  const current = clampMultiviewPage(page, grid.pages);
  if (grid.pages === 1) return { items: items.slice(), page: 0, grid };
  return {
    items: items.slice(current * grid.pageSize, (current + 1) * grid.pageSize),
    page: current,
    grid,
  };
}

/** Places 16:9 cells in a centred grid inside a canvas of the given size. */
export function multiviewRects(cols: number, rows: number, width: number, height: number, margin = 18, gap = 12): MultiviewRect[] {
  if (cols < 1 || rows < 1 || width <= 0 || height <= 0) return [];
  const availW = Math.max(1, width - margin * 2);
  const availH = Math.max(1, height - margin * 2);
  const slotW = (availW - gap * (cols - 1)) / cols;
  const slotH = (availH - gap * (rows - 1)) / rows;
  const w = Math.max(1, Math.min(slotW, slotH * (16 / 9)));
  const h = Math.max(1, w * (9 / 16));
  const totalW = w * cols + gap * (cols - 1);
  const totalH = h * rows + gap * (rows - 1);
  const startX = (width - totalW) / 2;
  const startY = (height - totalH) / 2;
  const rects: MultiviewRect[] = [];
  for (let i = 0; i < cols * rows; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    rects.push({
      x: startX + col * (w + gap),
      y: startY + row * (h + gap),
      w,
      h,
    });
  }
  return rects;
}

export interface MultiviewMeterRects {
  left: MultiviewRect;
  right: MultiviewRect;
}

/** Places two slim stereo level bars in the bottom-right corner of a multiview cell. */
export function multiviewMeterRects(rect: MultiviewRect): MultiviewMeterRects {
  const barW = Math.max(3, Math.round(rect.w * 0.011));
  const gap = Math.max(2, Math.round(barW * 0.6));
  const height = Math.min(28, Math.max(12, rect.h * 0.12));
  const margin = Math.max(8, Math.min(14, rect.w * 0.03));
  const x = rect.x + rect.w - margin - barW * 2 - gap;
  const y = rect.y + rect.h - margin - height;
  return {
    left: { x, y, w: barW, h: height },
    right: { x: x + barW + gap, y, w: barW, h: height },
  };
}
