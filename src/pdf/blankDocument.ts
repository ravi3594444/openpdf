import { PDFDocument, rgb } from 'pdf-lib';

export type BlankPagePresetId = 'letter' | 'a4' | 'legal' | 'slide-16-9' | 'square' | 'custom';
export type BlankOrientation = 'portrait' | 'landscape';
export type BlankPaperStyle = 'plain' | 'lined' | 'dot-grid' | 'graph-grid' | 'cream';
export type BlankDimensionUnit = 'in' | 'mm' | 'pt';

export interface BlankPagePresetMeta {
  id: BlankPagePresetId;
  label: string;
  dimensionsLabel: string;
  /** Base portrait (or default) dimensions in PDF points (1 in = 72 pt) */
  widthPt: number;
  heightPt: number;
  defaultOrientation: BlankOrientation;
  supportsOrientation: boolean;
}

export const BLANK_PAGE_PRESETS: readonly BlankPagePresetMeta[] = [
  {
    id: 'letter',
    label: 'US Letter',
    dimensionsLabel: '8.5 × 11 in',
    widthPt: 612,
    heightPt: 792,
    defaultOrientation: 'portrait',
    supportsOrientation: true,
  },
  {
    id: 'a4',
    label: 'A4',
    dimensionsLabel: '210 × 297 mm',
    widthPt: 595.28,
    heightPt: 841.89,
    defaultOrientation: 'portrait',
    supportsOrientation: true,
  },
  {
    id: 'legal',
    label: 'US Legal',
    dimensionsLabel: '8.5 × 14 in',
    widthPt: 612,
    heightPt: 1008,
    defaultOrientation: 'portrait',
    supportsOrientation: true,
  },
  {
    id: 'slide-16-9',
    label: 'Slide 16:9',
    dimensionsLabel: '13.3 × 7.5 in',
    widthPt: 960,
    heightPt: 540,
    defaultOrientation: 'landscape',
    supportsOrientation: true,
  },
  {
    id: 'square',
    label: 'Square',
    dimensionsLabel: '8.3 × 8.3 in',
    widthPt: 600,
    heightPt: 600,
    defaultOrientation: 'portrait',
    supportsOrientation: false,
  },
  {
    id: 'custom',
    label: 'Custom',
    dimensionsLabel: 'Any size',
    widthPt: 612,
    heightPt: 792,
    defaultOrientation: 'portrait',
    supportsOrientation: false,
  },
] as const;

export interface BlankPaperStyleMeta {
  id: BlankPaperStyle;
  label: string;
  hint: string;
}

export const BLANK_PAPER_STYLES: readonly BlankPaperStyleMeta[] = [
  { id: 'plain', label: 'Blank White', hint: 'Clean crisp white sheet' },
  { id: 'lined', label: 'Ruled Lined', hint: 'Notes & letter writing' },
  { id: 'dot-grid', label: 'Dot Grid', hint: 'Wireframes & bullet journals' },
  { id: 'graph-grid', label: 'Graph Grid', hint: 'Diagrams & engineering' },
  { id: 'cream', label: 'Warm Cream', hint: 'Archival off-white paper' },
] as const;

export const MIN_BLANK_PAGE_PT = 72;
export const MAX_BLANK_PAGE_PT = 2400;
export const MIN_BLANK_PAGE_COUNT = 1;
export const MAX_BLANK_PAGE_COUNT = 50;

export function unitToPoints(value: number, unit: BlankDimensionUnit): number {
  if (!Number.isFinite(value) || value <= 0) return 612;
  if (unit === 'in') return value * 72;
  if (unit === 'mm') return (value * 72) / 25.4;
  return value;
}

export function clampBlankDimensionPt(pt: number): number {
  if (!Number.isFinite(pt)) return 612;
  return Math.round(Math.max(MIN_BLANK_PAGE_PT, Math.min(MAX_BLANK_PAGE_PT, pt)) * 100) / 100;
}

export function clampBlankPageCount(count: number): number {
  if (!Number.isFinite(count)) return 1;
  return Math.max(MIN_BLANK_PAGE_COUNT, Math.min(MAX_BLANK_PAGE_COUNT, Math.round(count)));
}

export function computeBlankPageDimensionsPt(params: {
  preset: BlankPagePresetId;
  orientation: BlankOrientation;
  customWidth?: number;
  customHeight?: number;
  customUnit?: BlankDimensionUnit;
}): { widthPt: number; heightPt: number } {
  const { preset, orientation, customWidth = 8.5, customHeight = 11, customUnit = 'in' } = params;

  if (preset === 'custom') {
    return {
      widthPt: clampBlankDimensionPt(unitToPoints(customWidth, customUnit)),
      heightPt: clampBlankDimensionPt(unitToPoints(customHeight, customUnit)),
    };
  }

  const meta = BLANK_PAGE_PRESETS.find((p) => p.id === preset) ?? BLANK_PAGE_PRESETS[0];
  if (!meta.supportsOrientation) {
    return {
      widthPt: clampBlankDimensionPt(meta.widthPt),
      heightPt: clampBlankDimensionPt(meta.heightPt),
    };
  }

  const shortSide = Math.min(meta.widthPt, meta.heightPt);
  const longSide = Math.max(meta.widthPt, meta.heightPt);
  return orientation === 'landscape'
    ? { widthPt: clampBlankDimensionPt(longSide), heightPt: clampBlankDimensionPt(shortSide) }
    : { widthPt: clampBlankDimensionPt(shortSide), heightPt: clampBlankDimensionPt(longSide) };
}

export function sanitizeBlankDocumentFileName(rawName: string): string {
  const trimmed = rawName
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ');
  const base = trimmed.length > 0 ? trimmed : 'Untitled-Document';
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

export interface CreateBlankPdfOptions {
  preset: BlankPagePresetId;
  orientation: BlankOrientation;
  paperStyle: BlankPaperStyle;
  pageCount: number;
  fileName: string;
  customWidth?: number;
  customHeight?: number;
  customUnit?: BlankDimensionUnit;
}

/**
 * Generates a real, 100% vector PDF document locally using pdf-lib with optional
 * crisp paper styles (Blank White, Ruled Lined, Dot Grid, Graph Grid, or Warm Cream).
 */
export async function createBlankPdfBytes(
  options: CreateBlankPdfOptions
): Promise<{ bytes: Uint8Array; fileName: string; widthPt: number; heightPt: number; pageCount: number }> {
  const { widthPt, heightPt } = computeBlankPageDimensionsPt({
    preset: options.preset,
    orientation: options.orientation,
    customWidth: options.customWidth,
    customHeight: options.customHeight,
    customUnit: options.customUnit,
  });
  const pageCount = clampBlankPageCount(options.pageCount);
  const fileName = sanitizeBlankDocumentFileName(options.fileName);

  const doc = await PDFDocument.create();
  doc.setTitle(fileName.replace(/\.pdf$/i, ''));
  doc.setCreator('FolioPDF');

  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage([widthPt, heightPt]);

    if (options.paperStyle === 'cream') {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: widthPt,
        height: heightPt,
        color: rgb(0.988, 0.976, 0.945),
      });
    } else if (options.paperStyle === 'lined') {
      const topMargin = Math.min(72, Math.max(28, heightPt * 0.09));
      const bottomMargin = Math.min(54, Math.max(24, heightPt * 0.065));
      const sideMargin = Math.min(36, Math.max(16, widthPt * 0.05));
      const lineSpacing = 24;

      // Subtle vertical margin rule on standard-width sheets
      if (widthPt >= 300) {
        const marginX = Math.max(sideMargin + 28, Math.min(76, widthPt * 0.115));
        page.drawLine({
          start: { x: marginX, y: bottomMargin * 0.5 },
          end: { x: marginX, y: heightPt - topMargin * 0.45 },
          thickness: 0.7,
          color: rgb(0.93, 0.74, 0.75),
        });
      }

      for (let y = heightPt - topMargin; y >= bottomMargin; y -= lineSpacing) {
        page.drawLine({
          start: { x: sideMargin, y },
          end: { x: widthPt - sideMargin, y },
          thickness: 0.6,
          color: rgb(0.83, 0.87, 0.92),
        });
      }
    } else if (options.paperStyle === 'dot-grid') {
      const spacing = 18;
      const marginX = Math.min(36, Math.max(14, widthPt * 0.055));
      const marginY = Math.min(36, Math.max(14, heightPt * 0.045));
      const dotColor = rgb(0.75, 0.78, 0.84);

      const cols = Math.floor((widthPt - marginX * 2) / spacing);
      const rows = Math.floor((heightPt - marginY * 2) / spacing);
      const startX = (widthPt - cols * spacing) * 0.5;
      const startY = (heightPt - rows * spacing) * 0.5;

      for (let r = 0; r <= rows; r++) {
        const y = startY + r * spacing;
        for (let c = 0; c <= cols; c++) {
          page.drawCircle({
            x: startX + c * spacing,
            y,
            size: 0.85,
            color: dotColor,
          });
        }
      }
    } else if (options.paperStyle === 'graph-grid') {
      const spacing = 18;
      const marginX = Math.min(36, Math.max(14, widthPt * 0.055));
      const marginY = Math.min(36, Math.max(14, heightPt * 0.045));
      const minorColor = rgb(0.88, 0.91, 0.95);
      const majorColor = rgb(0.76, 0.82, 0.9);

      const cols = Math.floor((widthPt - marginX * 2) / spacing);
      const rows = Math.floor((heightPt - marginY * 2) / spacing);
      const startX = (widthPt - cols * spacing) * 0.5;
      const endX = startX + cols * spacing;
      const startY = (heightPt - rows * spacing) * 0.5;
      const endY = startY + rows * spacing;

      for (let c = 0; c <= cols; c++) {
        const x = startX + c * spacing;
        const isMajor = c % 4 === 0;
        page.drawLine({
          start: { x, y: startY },
          end: { x, y: endY },
          thickness: isMajor ? 0.75 : 0.4,
          color: isMajor ? majorColor : minorColor,
        });
      }

      for (let r = 0; r <= rows; r++) {
        const y = startY + r * spacing;
        const isMajor = r % 4 === 0;
        page.drawLine({
          start: { x: startX, y },
          end: { x: endX, y },
          thickness: isMajor ? 0.75 : 0.4,
          color: isMajor ? majorColor : minorColor,
        });
      }
    }
  }

  const rawBytes = await doc.save();
  return {
    bytes: new Uint8Array(rawBytes),
    fileName,
    widthPt,
    heightPt,
    pageCount,
  };
}
