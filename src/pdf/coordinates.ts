import type { NormalizedPoint, NormalizedRect, PageRotation } from './types';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function normalizeRectFromDrag(
  start: NormalizedPoint,
  end: NormalizedPoint,
  minSize = 0.006
): NormalizedRect {
  const x1 = clamp01(Math.min(start.x, end.x));
  const y1 = clamp01(Math.min(start.y, end.y));
  const x2 = clamp01(Math.max(start.x, end.x));
  const y2 = clamp01(Math.max(start.y, end.y));

  const w = Math.max(minSize, Math.min(1 - x1, x2 - x1));
  const h = Math.max(minSize, Math.min(1 - y1, y2 - y1));

  return { x: x1, y: y1, w, h };
}

export function computeInkBounds(points: NormalizedPoint[]): NormalizedRect {
  if (points.length === 0) {
    return { x: 0, y: 0, w: 0.01, h: 0.01 };
  }
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;

  for (const pt of points) {
    const px = clamp01(pt.x);
    const py = clamp01(pt.y);
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }

  return {
    x: minX,
    y: minY,
    w: Math.max(0.008, maxX - minX),
    h: Math.max(0.008, maxY - minY),
  };
}

export function getDisplayDimensions(
  widthPt: number,
  heightPt: number,
  rotation: PageRotation
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: heightPt, height: widthPt };
  }
  return { width: widthPt, height: heightPt };
}

export function normalizedRectToPdfPoints(
  rect: NormalizedRect,
  pageWidthPt: number,
  pageHeightPt: number,
  originX = 0,
  originY = 0
): { x: number; y: number; width: number; height: number } {
  const width = rect.w * pageWidthPt;
  const height = rect.h * pageHeightPt;
  const x = originX + rect.x * pageWidthPt;
  // PDF coordinate origin is bottom-left; normalized coordinates are top-left
  const y = originY + pageHeightPt - (rect.y + rect.h) * pageHeightPt;
  return { x, y, width, height };
}

export function normalizedPointToPdfPoint(
  point: NormalizedPoint,
  pageWidthPt: number,
  pageHeightPt: number,
  originX = 0,
  originY = 0
): { x: number; y: number } {
  return {
    x: originX + point.x * pageWidthPt,
    y: originY + pageHeightPt - point.y * pageHeightPt,
  };
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#111827').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);

  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 0.07, g: 0.09, b: 0.15 };
  }
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function rotateClockwise(current: PageRotation): PageRotation {
  return ((current + 90) % 360) as PageRotation;
}

export function reorderItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
