import type { PdfAnnotation } from './types';
import { isDetachedMovedNativeEdit } from './moveRegion';
import { wrapAnnotationTextLines } from './textLayout';

export interface NativeCanvasEditLayout {
  coverX: number;
  coverY: number;
  coverW: number;
  coverH: number;
  textX: number;
  firstBaselineY: number;
  fontSizePx: number;
  lineHeightPx: number;
  maxTextWidthPx: number;
  fontWeightNumeric: number;
  fontStyle: 'normal' | 'italic';
  fontCss: string;
  fontScaleX: number;
  localW: number;
  localH: number;
  rotDeg: 0 | 90 | 180 | 270;
}

const backdropImageCache = new Map<string, HTMLImageElement>();

function resolveFallbackFontCss(family?: 'sans' | 'serif' | 'mono'): string {
  if (family === 'serif') return 'Georgia, "Times New Roman", "Liberation Serif", serif';
  if (family === 'mono') return '"Courier New", "IBM Plex Mono", monospace';
  return 'Helvetica, Arial, "Liberation Sans", sans-serif';
}

/**
 * Pure geometry calculator for Canvas2D rendering of committed native PDF `edit-text`
 * annotations. Anchors line 0 dead-on to the original PDF alphabetic baseline (`tx[5]`)
 * and left ink edge (`tx[4]`) in PDF points so widening or expanding the box NEVER shifts
 * text vertically or horizontally.
 */
export function computeNativeCanvasEditLayout(params: {
  ann: PdfAnnotation;
  cssWidth: number;
  cssHeight: number;
  zoom: number;
}): NativeCanvasEditLayout {
  const { ann, cssWidth, cssHeight, zoom } = params;
  const coverX = ann.rect.x * cssWidth;
  const coverY = ann.rect.y * cssHeight;
  const coverW = ann.rect.w * cssWidth;
  const coverH = ann.rect.h * cssHeight;

  const fontSizePt = Math.max(4, Math.min(144, ann.fontSize ?? 12));
  const fontSizePx = fontSizePt * zoom;
  const lineHeightRatio = ann.nativeTextGeometry?.lineHeightRatio ?? 1.16;
  const lineHeightPx = fontSizePx * lineHeightRatio;

  const textOffsetXPt = ann.nativeTextGeometry?.textOffsetXPt ?? 1;
  const baselineOffsetPt = ann.nativeTextGeometry?.baselineOffsetPt ?? fontSizePt * 0.85;

  const textX = coverX + textOffsetXPt * zoom;
  const firstBaselineY = coverY + baselineOffsetPt * zoom;

  const fontScaleX =
    typeof ann.fontScaleX === 'number' && Number.isFinite(ann.fontScaleX)
      ? Math.max(0.75, Math.min(1.25, ann.fontScaleX))
      : 1;

  const rotDeg = ((((ann.rotationDeg ?? 0) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const isQuarterTurn = rotDeg === 90 || rotDeg === 270;
  const localW = isQuarterTurn ? coverH : coverW;
  const localH = isQuarterTurn ? coverW : coverH;

  const availableW = Math.max(12, localW - textOffsetXPt * zoom - 1);
  const maxTextWidthPx = availableW / fontScaleX;

  const fontWeightNumeric = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
  const fontStyle: 'normal' | 'italic' = ann.fontStyle === 'italic' ? 'italic' : 'normal';
  const fontCss = ann.matchedFontCss || resolveFallbackFontCss(ann.fontFamily);

  return {
    coverX,
    coverY,
    coverW,
    coverH,
    textX: rotDeg === 0 ? textX : textOffsetXPt * zoom,
    firstBaselineY: rotDeg === 0 ? firstBaselineY : baselineOffsetPt * zoom,
    fontSizePx,
    lineHeightPx,
    maxTextWidthPx,
    fontWeightNumeric,
    fontStyle,
    fontCss,
    fontScaleX,
    localW,
    localH,
    rotDeg,
  };
}

/**
 * Renders every committed native PDF `edit-text` annotation (`!ann.isOcrEdit` and not actively
 * focused in `<textarea>`) onto a dedicated HiDPI `<canvas>` synchronized 1:1 with the PDF
 * `<canvas>` pixel dimensions (`safeDpr`).
 *
 * Rendering committed edits on `<canvas>` guarantees the EXACT same Skia grayscale anti-aliasing
 * pipeline as `pdf.js` across Windows (no ClearType RGB subpixel fringing or DirectWrite
 * grid-snapping height jump), macOS, and Linux, aligned sub-pixel to the PDF baseline.
 */
export function renderNativeEditTextsToCanvas(params: {
  overlayCanvas: HTMLCanvasElement;
  sourcePdfCanvas: HTMLCanvasElement | null;
  cssWidth: number;
  cssHeight: number;
  zoom: number;
  annotations: PdfAnnotation[];
  editingTextId: string | null;
  onBackdropLoaded?: () => void;
}): void {
  const {
    overlayCanvas,
    sourcePdfCanvas,
    cssWidth,
    cssHeight,
    zoom,
    annotations,
    editingTextId,
    onBackdropLoaded,
  } = params;

  const committedNativeEdits = annotations.filter(
    (ann) => ann.kind === 'edit-text' && !ann.isOcrEdit && ann.id !== editingTextId
  );

  // Match the exact backing-store pixel dimensions of the pdf.js canvas so DPR scaling
  // and grayscale anti-aliasing are 100% identical between unedited & edited PDF lines!
  const targetW =
    sourcePdfCanvas && sourcePdfCanvas.width > 0
      ? sourcePdfCanvas.width
      : Math.max(1, Math.round(cssWidth * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));
  const targetH =
    sourcePdfCanvas && sourcePdfCanvas.height > 0
      ? sourcePdfCanvas.height
      : Math.max(1, Math.round(cssHeight * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));

  if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
    overlayCanvas.width = targetW;
    overlayCanvas.height = targetH;
  }
  overlayCanvas.style.width = `${cssWidth}px`;
  overlayCanvas.style.height = `${cssHeight}px`;

  const ctx = overlayCanvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, targetW, targetH);

  if (committedNativeEdits.length === 0 || cssWidth <= 0 || cssHeight <= 0) {
    return;
  }

  const scaleXRatio = targetW / cssWidth;
  const scaleYRatio = targetH / cssHeight;

  // Pass 1: Cover original text line positions for any native edit-text dragged elsewhere
  ctx.save();
  ctx.setTransform(scaleXRatio, 0, 0, scaleYRatio, 0, 0);
  for (const ann of committedNativeEdits) {
    if (isDetachedMovedNativeEdit(ann) && ann.originRect) {
      ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
      ctx.fillRect(
        ann.originRect.x * cssWidth - 0.5,
        ann.originRect.y * cssHeight - 0.5,
        ann.originRect.w * cssWidth + 1,
        ann.originRect.h * cssHeight + 1
      );
    }
  }
  ctx.restore();

  for (const ann of committedNativeEdits) {
    const layout = computeNativeCanvasEditLayout({ ann, cssWidth, cssHeight, zoom });
    const isMovedNative = isDetachedMovedNativeEdit(ann);

    ctx.save();
    ctx.setTransform(scaleXRatio, 0, 0, scaleYRatio, 0, 0);

    // 1. Paint exact cover backdrop over old PDF glyphs (skip stale origin backdrop when dragged away).
    // For in-place grouped paragraphs, cover ONLY originRect so expanding downward into whitespace
    // never paints an opaque slab over the heading or divider line below!
    const isInPlaceParagraph = Boolean(
      ann.nativeTextGeometry?.isParagraph &&
        ann.originRect &&
        Math.abs(ann.rect.x - ann.originRect.x) < 0.004 &&
        Math.abs(ann.rect.y - ann.originRect.y) < 0.004
    );
    const maskX = isInPlaceParagraph && ann.originRect ? ann.originRect.x * cssWidth : layout.coverX;
    const maskY = isInPlaceParagraph && ann.originRect ? ann.originRect.y * cssHeight : layout.coverY;
    const maskW = isInPlaceParagraph && ann.originRect ? ann.originRect.w * cssWidth : layout.coverW;
    const maskH = isInPlaceParagraph && ann.originRect ? ann.originRect.h * cssHeight : layout.coverH;

    ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
    ctx.fillRect(maskX, maskY, maskW, maskH);
    if (ann.backdropDataUrl && !isMovedNative) {
      let img = backdropImageCache.get(ann.backdropDataUrl);
      if (!img) {
        img = new Image();
        img.onload = () => {
          onBackdropLoaded?.();
        };
        img.src = ann.backdropDataUrl;
        backdropImageCache.set(ann.backdropDataUrl, img);
      }
      if (img.complete && img.naturalWidth > 0) {
        const bgW =
          ann.originRect && ann.originRect.w > 0 ? ann.originRect.w * cssWidth : layout.coverW;
        const bgH =
          ann.originRect && ann.originRect.h > 0 ? ann.originRect.h * cssHeight : layout.coverH;
        ctx.drawImage(img, layout.coverX, layout.coverY, bgW, bgH);
      }
    }

    // 2. Clip strictly to cover box so long words never bleed across neighboring columns
    ctx.beginPath();
    ctx.rect(layout.coverX, layout.coverY, layout.coverW + 1, layout.coverH + 1);
    ctx.clip();

    // 3. Apply page-rotation transform when annotation was rotated with its page (90/180/270°)
    if (layout.rotDeg === 90) {
      ctx.translate(layout.coverX + layout.coverW, layout.coverY);
      ctx.rotate(Math.PI / 2);
    } else if (layout.rotDeg === 180) {
      ctx.translate(layout.coverX + layout.coverW, layout.coverY + layout.coverH);
      ctx.rotate(Math.PI);
    } else if (layout.rotDeg === 270) {
      ctx.translate(layout.coverX, layout.coverY + layout.coverH);
      ctx.rotate(-Math.PI / 2);
    }

    // 4. Draw text with exact PDF font, weight, size, color, alphabetic baseline & scaleX
    const fontDecl = `${layout.fontStyle === 'italic' ? 'italic ' : ''}${layout.fontWeightNumeric} ${layout.fontSizePx}px ${layout.fontCss}`;
    ctx.font = fontDecl;
    ctx.fillStyle = ann.color || '#111827';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    const text = ann.text ?? '';
    const lines = wrapAnnotationTextLines(text, layout.maxTextWidthPx, (seg) => ctx.measureText(seg).width);

    if (layout.fontScaleX !== 1) {
      ctx.translate(layout.textX, 0);
      ctx.scale(layout.fontScaleX, 1);
      lines.forEach((line, idx) => {
        if (!line) return;
        ctx.fillText(line, 0, layout.firstBaselineY + idx * layout.lineHeightPx);
      });
    } else {
      lines.forEach((line, idx) => {
        if (!line) return;
        ctx.fillText(line, layout.textX, layout.firstBaselineY + idx * layout.lineHeightPx);
      });
    }

    ctx.restore();
  }
}
