import type { ExtractedTextRun, NormalizedRect } from './types';

export interface RawPdfTextFragment {
  text: string;
  rect: NormalizedRect;
  fontSizePt: number;
  fontName?: string;
  color?: string;
  ascentRatio?: number;
  baselineY?: number;
  isBoldHint?: boolean;
  isItalicHint?: boolean;
  isMonospaceHint?: boolean;
  /** True when the glyph advance direction is predominantly vertical (e.g. text on 90°/270° rotated pages) */
  isVertical?: boolean;
}

/**
 * Computes the exact axis-aligned normalized viewport bounding box [0..1] of a PDF.js
 * text item transform `tx = Util.transform(viewport.transform, rawItem.transform)` at ANY
 * page or text rotation (0°, 90°, 180°, 270°, or arbitrary angles).
 */
export function computeViewportTextRectFromTransform(params: {
  tx: readonly number[];
  itemWidthPx: number;
  fontHeightPx: number;
  ascentRatio: number;
  viewportWidth: number;
  viewportHeight: number;
}): { rect: NormalizedRect; isVertical: boolean } {
  const { tx, itemWidthPx, fontHeightPx, ascentRatio, viewportWidth, viewportHeight } = params;
  const safeVpW = Math.max(1, viewportWidth);
  const safeVpH = Math.max(1, viewportHeight);
  const safeWidth = Math.max(4, itemWidthPx);
  const safeHeight = Math.max(4, fontHeightPx);
  const clampedAscent = Math.max(0.65, Math.min(0.95, ascentRatio));
  const descentRatio = Math.max(0.22, 1.15 - clampedAscent);

  const advLen = Math.hypot(tx[0], tx[1]);
  const ux = advLen > 1e-6 ? tx[0] / advLen : 1;
  const uy = advLen > 1e-6 ? tx[1] / advLen : 0;
  const dxAdv = ux * safeWidth;
  const dyAdv = uy * safeWidth;

  const ascLen = Math.hypot(tx[2], tx[3]);
  // In PDF.js viewport space, (tx[2], tx[3]) points from the baseline toward the ascender top.
  const ax = ascLen > 1e-6 ? (tx[2] / ascLen) * safeHeight : uy * safeHeight;
  const ay = ascLen > 1e-6 ? (tx[3] / ascLen) * safeHeight : -ux * safeHeight;

  const ascX = ax * clampedAscent;
  const ascY = ay * clampedAscent;
  const descX = -ax * descentRatio;
  const descY = -ay * descentRatio;

  const ox = tx[4];
  const oy = tx[5];
  const xs = [ox + ascX, ox + descX, ox + dxAdv + ascX, ox + dxAdv + descX];
  const ys = [oy + ascY, oy + descY, oy + dyAdv + ascY, oy + dyAdv + descY];

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const x = Math.max(0, Math.min(0.99, minX / safeVpW));
  const y = Math.max(0, Math.min(0.99, minY / safeVpH));
  const x1 = Math.max(x + 0.008, Math.min(1, maxX / safeVpW));
  const y1 = Math.max(y + 0.01, Math.min(1, maxY / safeVpH));

  return {
    rect: {
      x,
      y,
      w: Math.max(0.008, Math.min(1 - x, x1 - x)),
      h: Math.max(0.01, Math.min(1 - y, y1 - y)),
    },
    isVertical: Math.abs(uy) > Math.abs(ux) * 1.2,
  };
}

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number; // normalized 0..1
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

export interface InferredFontStyle {
  fontFamily: 'sans' | 'serif' | 'mono';
  fontWeight: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
}

export interface ResolvedPdfFontCss {
  fontFamily: 'sans' | 'serif' | 'mono';
  fontWeight: 'normal' | 'bold';
  fontWeightNumeric: number;
  fontStyle: 'normal' | 'italic';
  cssFamily: string;
  label: string;
}

/**
 * Strips 6-letter PDF subset prefixes like "ABCDEF+Helvetica-Bold" -> "Helvetica-Bold".
 */
export function stripPdfFontSubsetPrefix(rawName?: string): string {
  const clean = (rawName || '').trim();
  return clean.replace(/^[A-Z]{6}\+/, '');
}

/**
 * Maps internal PDF font names (e.g. "BCDFEE+Helvetica-Bold", "Times-Roman", "CourierNewPSMT")
 * into our editable font family & weight so inline replacements match existing layouts.
 */
export function inferFontStyleFromPdfName(fontName?: string): InferredFontStyle {
  const name = stripPdfFontSubsetPrefix(fontName).toLowerCase();

  const isBold =
    name.includes('bold') ||
    name.includes('heavy') ||
    name.includes('black') ||
    name.includes('semibold') ||
    name.includes('demi') ||
    name.includes('medi') ||
    name.includes('cmbx') ||
    name.includes('-bd') ||
    name.endsWith('bd');

  let fontFamily: 'sans' | 'serif' | 'mono' = 'sans';
  let matchedExplicitFamily = false;
  if (
    name.includes('courier') ||
    name.includes('mono') ||
    name.includes('consolas') ||
    name.includes('menlo') ||
    name.includes('code') ||
    name.includes('inconsolata') ||
    name.includes('fira') ||
    name.includes('cmtt') ||
    name.includes('lmmono') ||
    name.includes('cursor') ||
    name.includes('typewriter')
  ) {
    fontFamily = 'mono';
    matchedExplicitFamily = true;
  } else if (
    name.includes('sans') ||
    name.includes('helvetica') ||
    name.includes('arial') ||
    name.includes('calibri') ||
    name.includes('inter') ||
    name.includes('roboto') ||
    name.includes('lato') ||
    name.includes('segoe') ||
    name.includes('verdana') ||
    name.includes('tahoma') ||
    name.includes('montserrat') ||
    name.includes('proxima') ||
    name.includes('avenir') ||
    name.includes('futura') ||
    name.includes('gotham') ||
    name.includes('nimbussan') ||
    name.includes('heros') ||
    name.includes('cmss') ||
    name.includes('lmsans')
  ) {
    fontFamily = 'sans';
    matchedExplicitFamily = true;
  } else if (
    name.includes('times') ||
    name.includes('serif') ||
    name.includes('georgia') ||
    name.includes('garamond') ||
    name.includes('cambria') ||
    name.includes('palatino') ||
    name.includes('minion') ||
    name.includes('baskerville') ||
    name.includes('merriweather') ||
    name.includes('playfair') ||
    name.includes('lora') ||
    name.includes('nimbusrom') ||
    name.includes('roman') ||
    name.includes('termes') ||
    name.includes('pagella') ||
    name.includes('libertine') ||
    name.includes('charter') ||
    name.includes('utopia') ||
    name.includes('century') ||
    name.includes('bookman') ||
    name.includes('stix') ||
    name.includes('sabon') ||
    name.includes('caslon') ||
    name.includes('bodoni') ||
    name.includes('didot') ||
    /\bcm(r|ti|bx|sl|mi|sy|csc)\d*/.test(name) ||
    name.includes('lmroman')
  ) {
    fontFamily = 'serif';
    matchedExplicitFamily = true;
  }

  return {
    fontFamily,
    fontWeight: isBold ? 'bold' : 'normal',
    ...(matchedExplicitFamily ? {} : { isGenericFallback: true }),
  };
}

/**
 * Maps a real PDF PostScript/TrueType font name (extracted from pdfPage.commonObjs)
 * directly to a high-fidelity web/OS font stack, numeric weight, and italic style
 * without relying on error-prone raster OCR guessing on native vector PDFs.
 */
export function resolvePdfFontCssMatch(
  rawFontName?: string,
  fallbackFamily?: 'sans' | 'serif' | 'mono',
  fallbackWeight?: 'normal' | 'bold',
  fallbackStyle?: 'normal' | 'italic'
): ResolvedPdfFontCss {
  const cleaned = stripPdfFontSubsetPrefix(rawFontName);
  const lower = cleaned.toLowerCase();
  const base = inferFontStyleFromPdfName(cleaned) as InferredFontStyle & {
    isGenericFallback?: boolean;
  };

  const fontFamily: 'sans' | 'serif' | 'mono' =
    cleaned.length > 0 && !base.isGenericFallback
      ? base.fontFamily
      : (fallbackFamily ?? base.fontFamily);

  const isItalic =
    fallbackStyle === 'italic' ||
    lower.includes('italic') ||
    lower.includes('ital') ||
    lower.includes('oblique') ||
    lower.includes('slant') ||
    /\bcm(ti|sl|mi)\d*/.test(lower) ||
    /-it\b|it$|oblique/.test(lower);
  const fontStyle: 'normal' | 'italic' = isItalic ? 'italic' : 'normal';

  let fontWeightNumeric = fallbackWeight === 'bold' || base.fontWeight === 'bold' ? 700 : 400;
  if (lower.includes('black') || lower.includes('heavy') || lower.includes('extrabold')) {
    fontWeightNumeric = 800;
  } else if (
    lower.includes('bold') ||
    lower.includes('cmbx') ||
    lower.includes('-bd') ||
    lower.endsWith('bd')
  ) {
    fontWeightNumeric = 700;
  } else if (lower.includes('semibold') || lower.includes('demi') || lower.includes('medi')) {
    fontWeightNumeric = 600;
  } else if (lower.includes('medium')) {
    fontWeightNumeric = 500;
  } else if (lower.includes('light') || lower.includes('thin')) {
    fontWeightNumeric = 300;
  }
  const fontWeight: 'normal' | 'bold' = fontWeightNumeric >= 600 ? 'bold' : 'normal';

  let cssFamily = 'Arial, Helvetica, "Liberation Sans", sans-serif';
  let baseLabel = 'Arial / Helvetica';

  if (lower.includes('inter')) {
    cssFamily = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
    baseLabel = 'Inter';
  } else if (lower.includes('roboto') && lower.includes('mono')) {
    cssFamily = '"Roboto Mono", "Courier New", monospace';
    baseLabel = 'Roboto Mono';
  } else if (lower.includes('roboto')) {
    cssFamily = '"Roboto", Arial, Helvetica, sans-serif';
    baseLabel = 'Roboto';
  } else if (lower.includes('open sans') || lower.includes('opensans')) {
    cssFamily = '"Open Sans", Arial, Helvetica, sans-serif';
    baseLabel = 'Open Sans';
  } else if (lower.includes('lato')) {
    cssFamily = '"Lato", Arial, Helvetica, sans-serif';
    baseLabel = 'Lato';
  } else if (lower.includes('montserrat')) {
    cssFamily = '"Montserrat", Arial, sans-serif';
    baseLabel = 'Montserrat';
  } else if (lower.includes('dm sans') || lower.includes('dmsans')) {
    cssFamily = '"DM Sans", Arial, sans-serif';
    baseLabel = 'DM Sans';
  } else if (lower.includes('work sans') || lower.includes('worksans')) {
    cssFamily = '"Work Sans", Arial, sans-serif';
    baseLabel = 'Work Sans';
  } else if (lower.includes('verdana')) {
    cssFamily = 'Verdana, Geneva, "DejaVu Sans", sans-serif';
    baseLabel = 'Verdana';
  } else if (lower.includes('oswald') || lower.includes('narrow') || lower.includes('condensed')) {
    cssFamily = '"Oswald", "Arial Narrow", "Liberation Sans Narrow", sans-serif';
    baseLabel = 'Oswald Condensed';
  } else if (lower.includes('calibri') || lower.includes('carlito')) {
    cssFamily = 'Calibri, "Inter", Arial, Helvetica, sans-serif';
    baseLabel = 'Calibri';
  } else if (lower.includes('segoe')) {
    cssFamily = '"Segoe UI", "Inter", Arial, sans-serif';
    baseLabel = 'Segoe UI';
  } else if (lower.includes('helvetica')) {
    cssFamily = 'Helvetica, Arial, "Liberation Sans", sans-serif';
    baseLabel = 'Helvetica';
  } else if (lower.includes('arial')) {
    cssFamily = 'Arial, Helvetica, "Liberation Sans", sans-serif';
    baseLabel = 'Arial';
  } else if (lower.includes('times')) {
    cssFamily = '"Times New Roman", Times, "Liberation Serif", serif';
    baseLabel = 'Times New Roman';
  } else if (lower.includes('georgia')) {
    cssFamily = 'Georgia, "Liberation Serif", serif';
    baseLabel = 'Georgia';
  } else if (lower.includes('merriweather')) {
    cssFamily = '"Merriweather", Georgia, serif';
    baseLabel = 'Merriweather';
  } else if (lower.includes('playfair')) {
    cssFamily = '"Playfair Display", Georgia, serif';
    baseLabel = 'Playfair Display';
  } else if (lower.includes('garamond')) {
    cssFamily = 'Garamond, "EB Garamond", "Lora", Georgia, serif';
    baseLabel = 'Garamond';
  } else if (lower.includes('cambria')) {
    cssFamily = 'Cambria, "Lora", Georgia, "Times New Roman", serif';
    baseLabel = 'Cambria';
  } else if (lower.includes('lora')) {
    cssFamily = '"Lora", Georgia, "Times New Roman", serif';
    baseLabel = 'Lora';
  } else if (lower.includes('jetbrains')) {
    cssFamily = '"JetBrains Mono", "Courier New", monospace';
    baseLabel = 'JetBrains Mono';
  } else if (lower.includes('ibm plex') || lower.includes('ibmplex')) {
    cssFamily = '"IBM Plex Mono", "Courier New", monospace';
    baseLabel = 'IBM Plex Mono';
  } else if (fontFamily === 'mono') {
    cssFamily = '"Courier New", Courier, "Liberation Mono", monospace';
    baseLabel = 'Courier New';
  } else if (fontFamily === 'serif') {
    cssFamily = '"Times New Roman", Times, Georgia, serif';
    baseLabel = 'Times New Roman';
  }

  const weightTag =
    fontWeightNumeric >= 800
      ? ' ExtraBold'
      : fontWeightNumeric >= 600
        ? ' Bold'
        : fontWeightNumeric === 500
          ? ' Medium'
          : fontWeightNumeric <= 300
            ? ' Light'
            : '';
  const italicTag = fontStyle === 'italic' ? ' Italic' : '';

  return {
    fontFamily,
    fontWeight,
    fontWeightNumeric,
    fontStyle,
    cssFamily,
    label: `${baseLabel}${weightTag}${italicTag}`,
  };
}

/**
 * Groups fragmented PDF.js text runs into natural editable phrases/cells while
 * strictly preserving table column gutters and multi-column layouts.
 */
export function groupTextFragmentsIntoBlocks(
  pageId: string,
  fragments: RawPdfTextFragment[]
): ExtractedTextRun[] {
  const valid = fragments.filter((f) => f.text.trim().length > 0);
  if (valid.length === 0) return [];

  // Sort top-to-bottom in line bands, then left-to-right
  const sorted = [...valid].sort((a, b) => {
    const lineTol = Math.max(a.rect.h, b.rect.h) * 0.45;
    if (Math.abs(a.rect.y - b.rect.y) > lineTol) {
      return a.rect.y - b.rect.y;
    }
    return a.rect.x - b.rect.x;
  });

  const groups: Array<{
    texts: string[];
    rect: NormalizedRect;
    fontSizePt: number;
    fontName?: string;
    color?: string;
    ascentRatio?: number;
    baselineY?: number;
    isBoldHint?: boolean;
    isItalicHint?: boolean;
    isMonospaceHint?: boolean;
    isVertical?: boolean;
    lastRight: number;
    baselineCenterY: number;
  }> = [];

  for (const frag of sorted) {
    const fragCenterY = frag.rect.y + frag.rect.h * 0.5;
    const prev = groups[groups.length - 1];

    if (prev && !prev.isVertical && !frag.isVertical) {
      const sameLine =
        Math.abs(fragCenterY - prev.baselineCenterY) <= Math.max(frag.rect.h, prev.rect.h) * 0.52;
      const similarSize = Math.abs(frag.fontSizePt - prev.fontSizePt) <= Math.max(1.2, prev.fontSizePt * 0.14);
      const sameColor =
        !prev.color ||
        !frag.color ||
        prev.color.toLowerCase() === frag.color.toLowerCase();
      const sameWeight =
        prev.isBoldHint === undefined ||
        frag.isBoldHint === undefined ||
        prev.isBoldHint === frag.isBoldHint;

      // Horizontal gap between end of previous run and start of next run
      const gap = frag.rect.x - prev.lastRight;
      // Preserve table columns & multi-column gutters: only merge small word gaps
      const maxWordGap = Math.max(0.014, Math.min(0.042, prev.rect.h * 1.15));

      if (sameLine && similarSize && sameColor && sameWeight && gap >= -0.008 && gap <= maxWordGap) {
        const needsSpace =
          gap > prev.rect.h * 0.16 &&
          !prev.texts[prev.texts.length - 1].endsWith(' ') &&
          !frag.text.startsWith(' ');
        if (needsSpace) {
          prev.texts.push(' ');
        }
        prev.texts.push(frag.text);

        const nextLeft = Math.min(prev.rect.x, frag.rect.x);
        const nextTop = Math.min(prev.rect.y, frag.rect.y);
        const nextRight = Math.max(prev.rect.x + prev.rect.w, frag.rect.x + frag.rect.w);
        const nextBottom = Math.max(prev.rect.y + prev.rect.h, frag.rect.y + frag.rect.h);

        prev.rect = {
          x: nextLeft,
          y: nextTop,
          w: Math.min(1 - nextLeft, nextRight - nextLeft),
          h: Math.min(1 - nextTop, nextBottom - nextTop),
        };
        prev.lastRight = nextRight;
        prev.baselineCenterY = (prev.baselineCenterY + fragCenterY) * 0.5;
        if (!prev.color && frag.color) prev.color = frag.color;
        continue;
      }
    }

    groups.push({
      texts: [frag.text],
      rect: { ...frag.rect },
      fontSizePt: frag.fontSizePt,
      fontName: frag.fontName,
      color: frag.color,
      ascentRatio: frag.ascentRatio,
      baselineY: frag.baselineY,
      isBoldHint: frag.isBoldHint,
      isItalicHint: frag.isItalicHint,
      isMonospaceHint: frag.isMonospaceHint,
      isVertical: frag.isVertical,
      lastRight: frag.rect.x + frag.rect.w,
      baselineCenterY: fragCenterY,
    });
  }

  return groups.map((g, idx) => {
    const inferred = inferFontStyleFromPdfName(g.fontName);
    const fontFamily: 'sans' | 'serif' | 'mono' = g.isMonospaceHint
      ? 'mono'
      : inferred.fontFamily;
    const fontWeight: 'normal' | 'bold' =
      g.isBoldHint !== undefined ? (g.isBoldHint ? 'bold' : 'normal') : inferred.fontWeight;
    const lowerName = (g.fontName || '').toLowerCase();
    const fontStyle: 'normal' | 'italic' =
      g.isItalicHint || lowerName.includes('italic') || lowerName.includes('oblique')
        ? 'italic'
        : 'normal';

    return {
      id: `${pageId}-run-${idx}`,
      text: g.texts.join('').replace(/\s+/g, ' ').trim(),
      rect: g.rect,
      fontSizePt: g.fontSizePt,
      fontFamily,
      fontWeight,
      fontStyle,
      ...(g.fontName ? { rawFontName: g.fontName } : {}),
      ...(g.ascentRatio !== undefined ? { ascentRatio: g.ascentRatio } : {}),
      ...(g.baselineY !== undefined ? { baselineY: g.baselineY } : {}),
      ...(g.color ? { color: g.color } : {}),
    };
  });
}

/**
 * Prevents browser canvas crashes or silent blank renders on oversized architectural,
 * poster, or high-DPI PDF pages by clamping backing-store pixel budget cleanly.
 */
export function computeSafeCanvasDpr(params: {
  cssWidth: number;
  cssHeight: number;
  requestedDpr: number;
  maxPixels?: number;
  maxDimension?: number;
}): number {
  const {
    cssWidth,
    cssHeight,
    requestedDpr,
    maxPixels = 10_000_000,
    maxDimension = 4096,
  } = params;

  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  let dpr = Math.max(0.5, Math.min(2, requestedDpr || 1));

  if (safeW * dpr > maxDimension) {
    dpr = Math.min(dpr, maxDimension / safeW);
  }
  if (safeH * dpr > maxDimension) {
    dpr = Math.min(dpr, maxDimension / safeH);
  }
  if (safeW * safeH * dpr * dpr > maxPixels) {
    dpr = Math.min(dpr, Math.sqrt(maxPixels / (safeW * safeH)));
  }

  return Math.max(0.5, dpr);
}

/**
 * Computes optimal "Fit Width" zoom for any page size (Letter, A4, Landscape slides, A3 blueprints).
 */
export function computeFitWidthZoom(
  pageDisplayWidthPt: number,
  containerWidthPx: number,
  horizontalPaddingPx = 64
): number {
  const available = Math.max(240, containerWidthPx - horizontalPaddingPx);
  const raw = available / Math.max(120, pageDisplayWidthPt);
  return Math.max(0.35, Math.min(3.0, Math.round(raw * 100) / 100));
}

/**
 * Smart magnetic alignment snapping against page center and neighboring annotations.
 */
export function computeSnapPosition(
  movingRect: NormalizedRect,
  siblingRects: NormalizedRect[],
  threshold = 0.009
): SnapResult {
  let x = movingRect.x;
  let y = movingRect.y;
  const guides: SnapGuide[] = [];

  const targetXs: number[] = [0.5]; // Page horizontal center
  const targetYs: number[] = [0.5]; // Page vertical center

  for (const s of siblingRects) {
    targetXs.push(s.x, s.x + s.w * 0.5, s.x + s.w);
    targetYs.push(s.y, s.y + s.h * 0.5, s.y + s.h);
  }

  // Try snapping left edge, center, or right edge
  let bestDx = threshold + 1;
  let snappedXGuide: number | null = null;
  for (const tx of targetXs) {
    const candidates = [
      { edge: movingRect.x, delta: tx - movingRect.x },
      { edge: movingRect.x + movingRect.w * 0.5, delta: tx - (movingRect.x + movingRect.w * 0.5) },
      { edge: movingRect.x + movingRect.w, delta: tx - (movingRect.x + movingRect.w) },
    ];
    for (const c of candidates) {
      if (Math.abs(c.delta) <= threshold && Math.abs(c.delta) < Math.abs(bestDx)) {
        bestDx = c.delta;
        snappedXGuide = tx;
      }
    }
  }
  if (snappedXGuide !== null) {
    x = Math.max(0, Math.min(1 - movingRect.w, movingRect.x + bestDx));
    guides.push({ axis: 'x', position: snappedXGuide });
  }

  // Try snapping top edge, middle, or bottom edge
  let bestDy = threshold + 1;
  let snappedYGuide: number | null = null;
  for (const ty of targetYs) {
    const candidates = [
      { edge: movingRect.y, delta: ty - movingRect.y },
      { edge: movingRect.y + movingRect.h * 0.5, delta: ty - (movingRect.y + movingRect.h * 0.5) },
      { edge: movingRect.y + movingRect.h, delta: ty - (movingRect.y + movingRect.h) },
    ];
    for (const c of candidates) {
      if (Math.abs(c.delta) <= threshold && Math.abs(c.delta) < Math.abs(bestDy)) {
        bestDy = c.delta;
        snappedYGuide = ty;
      }
    }
  }
  if (snappedYGuide !== null) {
    y = Math.max(0, Math.min(1 - movingRect.h, movingRect.y + bestDy));
    guides.push({ axis: 'y', position: snappedYGuide });
  }

  return { x, y, guides };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Picks crisp readable text color automatically when editing text over dark banners
 * vs light shaded table cells vs plain white paper.
 */
export function pickReadableInkForBackground(r: number, g: number, b: number): string {
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.48 ? '#FFFFFF' : '#111827';
}

/**
 * Wraps multi-line annotation text to fit within maxWidthPt using any text measurement
 * function (pdf-lib font width, CanvasRenderingContext2D measureText, or character fallback).
 * Preserves explicit line breaks and hard-breaks unbroken tokens wider than the box.
 */
export function wrapAnnotationTextLines(
  text: string,
  maxWidthPt: number,
  measureWidth: (segment: string) => number
): string[] {
  const safeMaxW = Math.max(24, maxWidthPt);
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      out.push('');
      continue;
    }

    const words = para.split(/(\s+)/).filter((part) => part.length > 0);
    let current = '';

    for (const token of words) {
      const candidate = current + token;
      if (measureWidth(candidate) <= safeMaxW) {
        current = candidate;
        continue;
      }

      if (current.trim().length > 0) {
        out.push(current.trimEnd());
        current = token.trimStart();
      } else {
        current = token;
      }

      // Hard-wrap single unbroken tokens wider than box width
      while (current.length > 1 && measureWidth(current) > safeMaxW) {
        let splitAt = 1;
        while (splitAt < current.length && measureWidth(current.slice(0, splitAt + 1)) <= safeMaxW) {
          splitAt += 1;
        }
        out.push(current.slice(0, splitAt));
        current = current.slice(splitAt);
      }
    }

    if (current.length > 0 || para.trim().length === 0) {
      out.push(current.trimEnd());
    }
  }

  return out.length > 0 ? out : [''];
}

/**
 * Computes an auto-expanded normalized rect height so typing multi-line wrapped text
 * inside a text/edit-text box grows smoothly instead of clipping lines.
 */
export function computeAutoExpandedTextRect(params: {
  rect: NormalizedRect;
  text: string;
  fontSizePt: number;
  pageWidthPt: number;
  pageHeightPt: number;
}): NormalizedRect {
  const { rect, text, fontSizePt, pageWidthPt, pageHeightPt } = params;
  const safePageW = Math.max(120, pageWidthPt);
  const safePageH = Math.max(120, pageHeightPt);
  const boxWidthPt = Math.max(32, rect.w * safePageW - 8);
  const avgCharWidthPt = Math.max(4, fontSizePt * 0.56);

  const wrapped = wrapAnnotationTextLines(text, boxWidthPt, (seg) => seg.length * avgCharWidthPt);
  const lineHeightPt = fontSizePt * 1.36;
  const neededH = (wrapped.length * lineHeightPt + 8) / safePageH;
  const nextH = Math.min(1 - rect.y, Math.max(rect.h, neededH));
  return { ...rect, h: nextH };
}

/**
 * Returns the inclusive set of page indices that should actively keep canvas backing pixels
 * rendered around the currently focused/visible page so 50+ page PDFs stay fast and low-RAM.
 */
export function computeVisiblePageWindow(
  activeIndex: number,
  totalPages: number,
  radius = 2
): { start: number; end: number } {
  if (totalPages <= 0) return { start: 0, end: -1 };
  const clamped = Math.max(0, Math.min(totalPages - 1, activeIndex));
  return {
    start: Math.max(0, clamped - Math.max(0, radius)),
    end: Math.min(totalPages - 1, clamped + Math.max(0, radius)),
  };
}

/**
 * Picks the dominant background RGB color from a set of perimeter pixel samples by finding
 * the largest color cluster (within RGB Chebyshev distance 24) and taking its median.
 * Prevents minority text ink strokes or a single crossed corner from poisoning Whiteout fill.
 */
export function pickDominantBackgroundRgb(
  pixels: Array<[number, number, number]>
): [number, number, number] {
  if (pixels.length === 0) return [255, 255, 255];
  if (pixels.length === 1) return pixels[0];

  let bestCluster: Array<[number, number, number]> = [pixels[0]];
  for (let i = 0; i < pixels.length; i++) {
    const [r0, g0, b0] = pixels[i];
    const cluster: Array<[number, number, number]> = [];
    for (let j = 0; j < pixels.length; j++) {
      const [r1, g1, b1] = pixels[j];
      const dist = Math.max(Math.abs(r1 - r0), Math.abs(g1 - g0), Math.abs(b1 - b0));
      if (dist <= 24) {
        cluster.push(pixels[j]);
      }
    }
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  const median = (arr: number[]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  return [
    median(bestCluster.map((p) => p[0])),
    median(bestCluster.map((p) => p[1])),
    median(bestCluster.map((p) => p[2])),
  ];
}


