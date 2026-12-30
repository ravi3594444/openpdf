import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  ExtractedTextRun,
  NormalizedRect,
  PageRotation,
  PdfAnnotation,
  PdfPageItem,
} from './types';
import {
  computeSafeCanvasDpr,
  computeViewportTextRectFromTransform,
  groupTextFragmentsIntoBlocks,
  pickDominantBackgroundRgb,
  pickReadableInkForBackground,
  rgbToHex,
  wrapAnnotationTextLines,
  type RawPdfTextFragment,
} from './textLayout';
export { pickDominantBackgroundRgb };
import {
  computeContainedImageRect,
  isDetachedMovedOcrEdit,
  orderAnnotationsForTwoPassExport,
} from './moveRegion';
import {
  getEffectivePageDimensions,
  getEffectiveSourceClip,
  isIdentityCanvasBox,
  remapTextRunsForDeltaBox,
} from './pageCanvas';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const docProxyCache = new Map<
  string,
  {
    bytesRef: Uint8Array;
    task: pdfjsLib.PDFDocumentLoadingTask;
    promise: Promise<pdfjsLib.PDFDocumentProxy>;
  }
>();
// Tracks ephemeral export-only loading tasks so renderPageToCanvas can destroy them on completion
const ephemeralDocTasks = new WeakMap<pdfjsLib.PDFDocumentProxy, pdfjsLib.PDFDocumentLoadingTask>();
// Tracks active pdf.js RenderTask per canvas so rapid zoom/page flips never crash or corrupt canvas state
const activeRenderTasks = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();
// Caches per-page embedded raster DPI so zoom re-renders never re-parse pdf.js operator lists
const nativePxPerPtCache = new Map<string, number | undefined>();

export function getPdfJsDocument(
  sourceId: string,
  bytes: Uint8Array
): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = docProxyCache.get(sourceId);
  if (existing && existing.bytesRef === bytes) return existing.promise;

  // CRITICAL: clone bytes with .slice() so pdf.js worker transfer never detaches our master pdf-lib Uint8Array!
  const cloned = bytes.slice();
  const task = pdfjsLib.getDocument({ data: cloned });

  // If this is an overridden/flattened export buffer (different ref than cached master),
  // don't overwrite the master cache entry so interactive canvas rendering stays fast and clean.
  if (existing && existing.bytesRef !== bytes) {
    return task.promise.then((doc) => {
      ephemeralDocTasks.set(doc, task);
      return doc;
    });
  }

  const promise = task.promise.catch((err) => {
    docProxyCache.delete(sourceId);
    void task.destroy().catch(() => {});
    throw err;
  });
  docProxyCache.set(sourceId, { bytesRef: bytes, task, promise });
  return promise;
}

export function clearPdfJsCache(sourceId?: string) {
  if (sourceId) {
    const existing = docProxyCache.get(sourceId);
    if (existing) {
      void existing.task.destroy().catch(() => {});
      docProxyCache.delete(sourceId);
    }
    return;
  }
  for (const [, entry] of docProxyCache.entries()) {
    void entry.task.destroy().catch(() => {});
  }
  docProxyCache.clear();
  nativePxPerPtCache.clear();
}

export function cancelCanvasRender(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  const active = activeRenderTasks.get(canvas);
  if (active) {
    try {
      active.cancel();
    } catch {
      // ignore cancellation race
    }
    activeRenderTasks.delete(canvas);
  }
}

export async function renderPageToCanvas(params: {
  pageItem: PdfPageItem;
  sourceBytes?: Uint8Array;
  scale: number;
  canvas: HTMLCanvasElement;
  dpr?: number;
  disableAnnotations?: boolean;
  exactPixelSize?: { width: number; height: number };
}): Promise<{ cssWidth: number; cssHeight: number; nativeImagePxPerPt?: number }> {
  const {
    pageItem,
    sourceBytes,
    scale,
    canvas,
    disableAnnotations = false,
    exactPixelSize,
  } = params;
  cancelCanvasRender(canvas);

  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  // Keep display canvases at >=2.25x backing resolution on 1x monitors (capped safely by computeSafeCanvasDpr)
  // so 1080p/Retina screenshots never get crushed to blurry 792px canvases and OCR samples native pixels!
  const requestedDpr = exactPixelSize ? 1 : (params.dpr ?? Math.max(deviceDpr, 2.25));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { cssWidth: Math.round(612 * scale), cssHeight: Math.round(792 * scale) };

  const canvasBox = isIdentityCanvasBox(pageItem.canvasBox) ? undefined : pageItem.canvasBox;

  if (pageItem.sourcePageIndex === -1 || !sourceBytes) {
    const isRotated = pageItem.rotation === 90 || pageItem.rotation === 270;
    const baseW = isRotated ? pageItem.heightPt : pageItem.widthPt;
    const baseH = isRotated ? pageItem.widthPt : pageItem.heightPt;
    const effW = canvasBox ? Math.max(36, baseW * canvasBox.w) : baseW;
    const effH = canvasBox ? Math.max(36, baseH * canvasBox.h) : baseH;
    const cssWidth = exactPixelSize
      ? Math.max(1, Math.round(exactPixelSize.width))
      : Math.max(1, Math.round(effW * scale));
    const cssHeight = exactPixelSize
      ? Math.max(1, Math.round(exactPixelSize.height))
      : Math.max(1, Math.round(effH * scale));
    const safeDpr = exactPixelSize
      ? 1
      : computeSafeCanvasDpr({ cssWidth, cssHeight, requestedDpr });

    canvas.width = Math.max(1, Math.round(cssWidth * safeDpr));
    canvas.height = Math.max(1, Math.round(cssHeight * safeDpr));
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
    if (canvasBox) {
      const clip = getEffectiveSourceClip(canvasBox);
      ctx.fillStyle = canvasBox.fillColor || '#FFFFFF';
      ctx.fillRect(0, 0, cssWidth, cssHeight);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(
        (-canvasBox.x + clip.x) * (cssWidth / Math.max(1e-4, canvasBox.w)),
        (-canvasBox.y + clip.y) * (cssHeight / Math.max(1e-4, canvasBox.h)),
        clip.w * (cssWidth / Math.max(1e-4, canvasBox.w)),
        clip.h * (cssHeight / Math.max(1e-4, canvasBox.h))
      );
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cssWidth, cssHeight);
    }
    return { cssWidth, cssHeight };
  }

  const existingEntry = docProxyCache.get(pageItem.sourceId);
  const isEphemeralDoc = Boolean(existingEntry && existingEntry.bytesRef !== sourceBytes);
  const doc = await getPdfJsDocument(pageItem.sourceId, sourceBytes);
  try {
  const pdfPage = await doc.getPage(pageItem.sourcePageIndex + 1);
  const totalRotation = ((pdfPage.rotate || 0) + pageItem.rotation) % 360;
  const unitVp = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
  const baseCssViewport = pdfPage.getViewport({ scale, rotation: totalRotation });
  const cssWidth = exactPixelSize
    ? Math.max(1, Math.round(exactPixelSize.width))
    : canvasBox
      ? Math.max(1, Math.round(baseCssViewport.width * canvasBox.w))
      : Math.max(1, Math.floor(baseCssViewport.width));
  const cssHeight = exactPixelSize
    ? Math.max(1, Math.round(exactPixelSize.height))
    : canvasBox
      ? Math.max(1, Math.round(baseCssViewport.height * canvasBox.h))
      : Math.max(1, Math.floor(baseCssViewport.height));

  const safeDpr = exactPixelSize
    ? 1
    : computeSafeCanvasDpr({
        cssWidth,
        cssHeight,
        requestedDpr,
      });
  const effectiveRenderScale = exactPixelSize
    ? exactPixelSize.width / Math.max(1, unitVp.width * (canvasBox ? canvasBox.w : 1))
    : scale * safeDpr;
  const renderViewport = pdfPage.getViewport({ scale: effectiveRenderScale, rotation: totalRotation });

  // Re-cancel in case another call started while awaiting getPage
  cancelCanvasRender(canvas);

  const targetPixelW = exactPixelSize
    ? Math.max(1, Math.round(exactPixelSize.width))
    : canvasBox
      ? Math.max(1, Math.round(cssWidth * safeDpr))
      : Math.max(1, Math.floor(renderViewport.width));
  const targetPixelH = exactPixelSize
    ? Math.max(1, Math.round(exactPixelSize.height))
    : canvasBox
      ? Math.max(1, Math.round(cssHeight * safeDpr))
      : Math.max(1, Math.floor(renderViewport.height));

  // Double-buffer whenever the visible canvas already has painted pixels so zooming or rotating
  // NEVER blanks the sheet to white mid-render; blit atomically once pdf.js completes!
  const useDoubleBuffer =
    canvas.width > 0 && canvas.height > 0 && typeof document !== 'undefined';
  const drawCanvas = useDoubleBuffer ? document.createElement('canvas') : canvas;
  const drawCtx = useDoubleBuffer
    ? drawCanvas.getContext('2d', { alpha: false })
    : ctx;
  if (!drawCtx) {
    return { cssWidth, cssHeight };
  }

  drawCanvas.width = targetPixelW;
  drawCanvas.height = targetPixelH;
  if (!useDoubleBuffer) {
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  drawCtx.setTransform(1, 0, 0, 1, 0, 0);
  if (canvasBox) {
    drawCtx.fillStyle = canvasBox.fillColor || '#FFFFFF';
    drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
  } else {
    drawCtx.fillStyle = '#FFFFFF';
    drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
  }

  let didClipSave = false;
  let renderTask: pdfjsLib.RenderTask;
  if (canvasBox) {
    const destX = -canvasBox.x * renderViewport.width;
    const destY = -canvasBox.y * renderViewport.height;
    const clip = getEffectiveSourceClip(canvasBox);
    const clipX0 = Math.round(destX + clip.x * renderViewport.width);
    const clipY0 = Math.round(destY + clip.y * renderViewport.height);
    const clipX1 = Math.round(destX + (clip.x + clip.w) * renderViewport.width);
    const clipY1 = Math.round(destY + (clip.y + clip.h) * renderViewport.height);
    const clipW = Math.max(0, clipX1 - clipX0);
    const clipH = Math.max(0, clipY1 - clipY0);
    drawCtx.save();
    didClipSave = true;
    drawCtx.beginPath();
    drawCtx.rect(clipX0, clipY0, clipW, clipH);
    drawCtx.clip();
    // Paint white paper inside retained source clip; inset slightly when margin fill is non-white
    // so opaque dark screenshots never develop a 1px white anti-aliasing halo along their edge.
    const fillHex = (canvasBox.fillColor || '#FFFFFF').toUpperCase();
    const whiteInset = fillHex === '#FFFFFF' ? 0 : 1.5;
    if (clipW > whiteInset * 2 && clipH > whiteInset * 2) {
      drawCtx.fillStyle = '#FFFFFF';
      drawCtx.fillRect(
        clipX0 + whiteInset,
        clipY0 + whiteInset,
        clipW - whiteInset * 2,
        clipH - whiteInset * 2
      );
    }
    const annotationMode = disableAnnotations ? pdfjsLib.AnnotationMode.DISABLE : undefined;
    renderTask = pdfPage.render({
      canvasContext: drawCtx,
      viewport: renderViewport,
      transform: [1, 0, 0, 1, destX, destY],
      background: 'rgba(0,0,0,0)',
      canvas: drawCanvas,
      ...(annotationMode !== undefined ? { annotationMode } : {}),
    });
  } else {
    const annotationMode = disableAnnotations ? pdfjsLib.AnnotationMode.DISABLE : undefined;
    renderTask = pdfPage.render({
      canvasContext: drawCtx,
      viewport: renderViewport,
      canvas: drawCanvas,
      ...(annotationMode !== undefined ? { annotationMode } : {}),
    });
  }
  activeRenderTasks.set(canvas, renderTask);

  try {
    await renderTask.promise;
    if (useDoubleBuffer && activeRenderTasks.get(canvas) === renderTask) {
      // Atomic zero-flash swap onto the visible canvas
      canvas.width = targetPixelW;
      canvas.height = targetPixelH;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(drawCanvas, 0, 0);
    }
  } catch (err) {
    // RenderingCancelledException is normal during rapid zoom/page switch
    if (
      err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'RenderingCancelledException'
    ) {
      return {
        cssWidth,
        cssHeight,
      };
    }
    throw err;
  } finally {
    if (didClipSave) {
      drawCtx.restore();
    }
    if (useDoubleBuffer) {
      drawCanvas.width = 0;
      drawCanvas.height = 0;
    }
    if (activeRenderTasks.get(canvas) === renderTask) {
      activeRenderTasks.delete(canvas);
    }
  }

  // Inspect (once per page+rotation) the largest embedded raster image XObject for native screenshot DPI
  const nativeDpiKey = `${pageItem.sourceId}:${pageItem.sourcePageIndex}:${totalRotation}`;
  let nativeImagePxPerPt: number | undefined;
  if (nativePxPerPtCache.has(nativeDpiKey)) {
    nativeImagePxPerPt = nativePxPerPtCache.get(nativeDpiKey);
  } else {
    try {
      const opList = await pdfPage.getOperatorList();
      const baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
      const OPS = pdfjsLib.OPS as Record<string, number>;
      const paintXObj = OPS.paintImageXObject;
      const paintInline = OPS.paintInlineImageXObject;
      let bestPixels = 0;
      let bestImgW = 0;
      let bestImgH = 0;

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        if (fn === paintXObj) {
          const imgName = opList.argsArray[i]?.[0];
          if (typeof imgName === 'string' && pdfPage.objs.has(imgName)) {
            const obj = pdfPage.objs.get(imgName) as { width?: number; height?: number } | null;
            if (obj && typeof obj.width === 'number' && typeof obj.height === 'number') {
              const area = obj.width * obj.height;
              if (area > bestPixels) {
                bestPixels = area;
                bestImgW = obj.width;
                bestImgH = obj.height;
              }
            }
          }
        } else if (fn === paintInline) {
          const inlineObj = opList.argsArray[i]?.[0] as { width?: number; height?: number } | null;
          if (inlineObj && typeof inlineObj.width === 'number' && typeof inlineObj.height === 'number') {
            const area = inlineObj.width * inlineObj.height;
            if (area > bestPixels) {
              bestPixels = area;
              bestImgW = inlineObj.width;
              bestImgH = inlineObj.height;
            }
          }
        }
      }

      if (bestImgW >= 48 && bestImgH >= 48 && baseVp.width > 0 && baseVp.height > 0) {
        const isRotated = totalRotation === 90 || totalRotation === 270;
        const alignedW = isRotated ? bestImgH : bestImgW;
        const alignedH = isRotated ? bestImgW : bestImgH;
        const ratio = Math.min(alignedW / baseVp.width, alignedH / baseVp.height);
        if (ratio >= 0.12 && ratio <= 6.0) {
          nativeImagePxPerPt = Math.round(ratio * 1000) / 1000;
        }
      }
      nativePxPerPtCache.set(nativeDpiKey, nativeImagePxPerPt);
    } catch {
      nativeImagePxPerPt = undefined;
    }
  }

  return {
    cssWidth,
    cssHeight,
    nativeImagePxPerPt,
  };
  } finally {
    if (isEphemeralDoc) {
      const task = ephemeralDocTasks.get(doc);
      if (task) {
        ephemeralDocTasks.delete(doc);
        void task.destroy().catch(() => {});
      }
    }
  }
}

/**
 * Samples pixels around the 4 outer edges of a rendered page canvas using median RGB
 * so margin expansion on dark-mode screenshots auto-matches the dark canvas instead of stark white.
 */
export function samplePageEdgeColor(canvas: HTMLCanvasElement | null): string {
  if (!canvas || canvas.width < 8 || canvas.height < 8) return '#FFFFFF';
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#FFFFFF';

  const W = canvas.width;
  const H = canvas.height;
  const insetX = Math.max(2, Math.min(8, Math.floor(W * 0.015)));
  const insetY = Math.max(2, Math.min(8, Math.floor(H * 0.015)));

  const pts: Array<[number, number]> = [
    [insetX, insetY],
    [Math.round(W * 0.25), insetY],
    [Math.round(W * 0.5), insetY],
    [Math.round(W * 0.75), insetY],
    [W - 1 - insetX, insetY],
    [insetX, Math.round(H * 0.3)],
    [insetX, Math.round(H * 0.55)],
    [insetX, Math.round(H * 0.8)],
    [W - 1 - insetX, Math.round(H * 0.3)],
    [W - 1 - insetX, Math.round(H * 0.55)],
    [W - 1 - insetX, Math.round(H * 0.8)],
    [Math.round(W * 0.25), H - 1 - insetY],
    [Math.round(W * 0.5), H - 1 - insetY],
    [Math.round(W * 0.75), H - 1 - insetY],
  ];

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  try {
    for (const [x, y] of pts) {
      const d = ctx.getImageData(
        Math.max(0, Math.min(W - 1, x)),
        Math.max(0, Math.min(H - 1, y)),
        1,
        1
      ).data;
      if (d[3] > 200) {
        rs.push(d[0]);
        gs.push(d[1]);
        bs.push(d[2]);
      }
    }
  } catch {
    return '#FFFFFF';
  }

  if (rs.length === 0) return '#FFFFFF';
  const median = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const r = median(rs);
  const g = median(gs);
  const b = median(bs);
  if (r >= 246 && g >= 246 && b >= 246) return '#FFFFFF';
  return rgbToHex(r, g, b);
}

/**
 * Samples 28 points around the perimeter of a region on the rendered PDF canvas using
 * dominant-cluster RGB so Whiteout and inline text editing match dark headers, tinted callouts,
 * or white paper cleanly without getting poisoned by nearby text ink or corner crossings.
 */
export function sampleCanvasRegionColors(
  canvas: HTMLCanvasElement | null,
  rect: NormalizedRect
): { backgroundColor: string; inkColor: string } {
  if (!canvas || canvas.width < 4 || canvas.height < 4) {
    return { backgroundColor: '#FFFFFF', inkColor: '#111827' };
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { backgroundColor: '#FFFFFF', inkColor: '#111827' };

  const W = canvas.width;
  const H = canvas.height;
  const x0 = Math.max(1, Math.floor(rect.x * W) - 3);
  const y0 = Math.max(1, Math.floor(rect.y * H) - 3);
  const x1 = Math.min(W - 2, Math.ceil((rect.x + rect.w) * W) + 3);
  const y1 = Math.min(H - 2, Math.ceil((rect.y + rect.h) * H) + 3);
  const spanX = Math.max(1, x1 - x0);
  const spanY = Math.max(1, y1 - y0);

  const samplePoints: Array<[number, number]> = [];
  // 8 evenly distributed samples along top & bottom edges
  for (let i = 0; i < 8; i++) {
    const t = (i + 0.5) / 8;
    const px = Math.max(0, Math.min(W - 1, Math.round(x0 + spanX * t)));
    samplePoints.push([px, y0], [px, y1]);
  }
  // 6 evenly distributed samples along left & right edges
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const py = Math.max(0, Math.min(H - 1, Math.round(y0 + spanY * t)));
    samplePoints.push([x0, py], [x1, py]);
  }

  const pixels: Array<[number, number, number]> = [];
  try {
    for (const [px, py] of samplePoints) {
      const pixel = ctx.getImageData(px, py, 1, 1).data;
      if (pixel[3] > 200) {
        pixels.push([pixel[0], pixel[1], pixel[2]]);
      }
    }
  } catch {
    return { backgroundColor: '#FFFFFF', inkColor: '#111827' };
  }

  if (pixels.length === 0) {
    return { backgroundColor: '#FFFFFF', inkColor: '#111827' };
  }

  const [r, g, b] = pickDominantBackgroundRgb(pixels);

  // Snap near-pure white paper cleanly to #FFFFFF so slight compression noise doesn't tint white pages
  const isNearWhite = r >= 246 && g >= 246 && b >= 246;
  const backgroundColor = isNearWhite ? '#FFFFFF' : rgbToHex(r, g, b);
  const inkColor = pickReadableInkForBackground(r, g, b);

  return { backgroundColor, inkColor };
}

function normalizePdfColorChannel(v: number, isUnitScale: boolean): number {
  const scaled = isUnitScale ? v * 255 : v;
  return Math.max(0, Math.min(255, Math.round(scaled)));
}

function parseRgbArgsToHex(args: unknown): string | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  if (typeof args[0] === 'string' && /^#[0-9a-fA-F]{6}$/.test(args[0])) {
    return args[0].toUpperCase();
  }
  if (args.length >= 3 && typeof args[0] === 'number' && typeof args[1] === 'number' && typeof args[2] === 'number') {
    const [r, g, b] = args as [number, number, number];
    const isUnit = r <= 1 && g <= 1 && b <= 1 && (r < 1 || g < 1 || b < 1 || (r === 1 && g === 1 && b === 1));
    // pdf.js v4+ passes Uint8ClampedArray or 0..255 ints (e.g. [28, 79, 217]); v3/raw ops pass 0..1 floats
    const looksByte = r > 1 || g > 1 || b > 1;
    const useUnit = !looksByte && isUnit;
    return rgbToHex(
      normalizePdfColorChannel(r, useUnit),
      normalizePdfColorChannel(g, useUnit),
      normalizePdfColorChannel(b, useUnit)
    );
  }
  return null;
}

function extractTextDrawColorsFromOperatorList(opList: {
  fnArray: number[];
  argsArray: unknown[];
}): string[] {
  const OPS = pdfjsLib.OPS;
  const colors: string[] = [];
  const colorStack: string[] = [];
  let currentFill = '#000000';

  const len = Math.min(opList.fnArray.length, opList.argsArray.length);
  for (let i = 0; i < len; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      colorStack.push(currentFill);
    } else if (fn === OPS.restore) {
      if (colorStack.length > 0) {
        currentFill = colorStack.pop()!;
      }
    } else if (fn === OPS.setFillRGBColor) {
      const hex = parseRgbArgsToHex(args);
      if (hex) currentFill = hex;
    } else if (fn === OPS.setFillGray && Array.isArray(args) && typeof args[0] === 'number') {
      const g = args[0];
      const ch = normalizePdfColorChannel(g, g <= 1);
      currentFill = rgbToHex(ch, ch, ch);
    } else if (
      fn === OPS.setFillCMYKColor &&
      Array.isArray(args) &&
      args.length >= 4 &&
      typeof args[0] === 'number'
    ) {
      const [c, m, y, k] = args as [number, number, number, number];
      const r = Math.round(255 * (1 - c) * (1 - k));
      const g = Math.round(255 * (1 - m) * (1 - k));
      const b = Math.round(255 * (1 - y) * (1 - k));
      currentFill = rgbToHex(r, g, b);
    } else if (
      fn === OPS.showText ||
      fn === OPS.showSpacedText ||
      fn === OPS.nextLineShowText ||
      fn === OPS.nextLineSetSpacingShowText
    ) {
      // Only push for draw ops containing at least one non-space glyph
      const glyphs = Array.isArray(args) ? args[0] : null;
      let hasVisibleGlyph = true;
      if (Array.isArray(glyphs)) {
        hasVisibleGlyph = glyphs.some(
          (g) =>
            g &&
            typeof g === 'object' &&
            'unicode' in g &&
            typeof (g as { unicode?: string }).unicode === 'string' &&
            (g as { unicode: string }).unicode.trim().length > 0
        );
      }
      if (hasVisibleGlyph) {
        colors.push(currentFill);
      }
    }
  }
  return colors;
}

export async function extractTextRunsForPage(params: {
  pageItem: PdfPageItem;
  sourceBytes?: Uint8Array;
}): Promise<ExtractedTextRun[]> {
  const { pageItem, sourceBytes } = params;
  if (pageItem.sourcePageIndex === -1 || !sourceBytes) return [];

  const doc = await getPdfJsDocument(pageItem.sourceId, sourceBytes);
  const pdfPage = await doc.getPage(pageItem.sourcePageIndex + 1);
  const totalRotation = ((pdfPage.rotate || 0) + pageItem.rotation) % 360;
  const viewport = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
  const textContent = await pdfPage.getTextContent();
  const styles = (textContent.styles ?? {}) as Record<
    string,
    { fontFamily?: string; ascent?: number; descent?: number }
  >;

  let opTextColors: string[] = [];
  try {
    const opList = await pdfPage.getOperatorList();
    opTextColors = extractTextDrawColorsFromOperatorList(opList);
  } catch {
    opTextColors = [];
  }

  // Resolve true PostScript / TrueType font descriptors from pdfPage.commonObjs
  // (rawItem.fontName alone is an opaque ID like "g_d0_f1" with no family/bold/italic metadata!)
  interface PdfCommonFontMeta {
    realName: string;
    isBold?: boolean;
    isItalic?: boolean;
    isMonospace?: boolean;
    ascent?: number;
  }
  const fontMetaCache = new Map<string, PdfCommonFontMeta>();
  const resolveCommonFontMeta = (fontKey?: string): PdfCommonFontMeta | undefined => {
    if (!fontKey) return undefined;
    if (fontMetaCache.has(fontKey)) return fontMetaCache.get(fontKey);
    const meta: PdfCommonFontMeta = { realName: '' };
    try {
      const commonObjs = pdfPage.commonObjs as unknown as {
        has?: (id: string) => boolean;
        get?: (id: string) => Record<string, unknown> | undefined;
      };
      if (commonObjs && (!commonObjs.has || commonObjs.has(fontKey)) && commonObjs.get) {
        const fontObj = commonObjs.get(fontKey);
        if (fontObj && typeof fontObj === 'object') {
          if (typeof fontObj.name === 'string') meta.realName = fontObj.name;
          if (typeof fontObj.bold === 'boolean') meta.isBold = fontObj.bold;
          if (typeof fontObj.black === 'boolean' && fontObj.black) meta.isBold = true;
          if (typeof fontObj.italic === 'boolean') meta.isItalic = fontObj.italic;
          if (typeof fontObj.isMonospace === 'boolean') meta.isMonospace = fontObj.isMonospace;
          if (typeof fontObj.ascent === 'number' && fontObj.ascent > 0.4 && fontObj.ascent < 1.2) {
            meta.ascent = fontObj.ascent;
          }
        }
      }
    } catch {
      // Font not yet resolved in commonObjs — gracefully fall back to textContent.styles
    }
    fontMetaCache.set(fontKey, meta);
    return meta;
  };

  const nonEmptyItems = textContent.items.filter(
    (rawItem): rawItem is Extract<typeof rawItem, { str: string }> =>
      'str' in rawItem && Boolean(rawItem.str && rawItem.str.trim())
  );
  // Only map operator-list fill colors directly when draw count matches text item count closely
  const useExactOpColors =
    opTextColors.length > 0 && opTextColors.length === nonEmptyItems.length;

  const fragments: RawPdfTextFragment[] = [];

  for (let idx = 0; idx < nonEmptyItems.length; idx++) {
    const rawItem = nonEmptyItems[idx];
    const str = rawItem.str;

    const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(rawItem.height) || 11;
    const itemWidth = Math.max(4, (rawItem.width || str.length * fontHeight * 0.52) * viewport.scale);

    const styleEntry = rawItem.fontName ? styles[rawItem.fontName] : undefined;
    const commonMeta = resolveCommonFontMeta(rawItem.fontName);

    const rawAscent =
      (typeof styleEntry?.ascent === 'number' && styleEntry.ascent > 0.5 && styleEntry.ascent < 1.1
        ? styleEntry.ascent
        : commonMeta?.ascent) ?? 0.85;
    const ascentRatio = Math.max(0.68, Math.min(0.95, rawAscent));

    const { rect, isVertical } = computeViewportTextRectFromTransform({
      tx,
      itemWidthPx: itemWidth,
      fontHeightPx: fontHeight,
      ascentRatio,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
    });

    const styleFamily = styleEntry?.fontFamily ?? '';
    const combinedFontHint = `${commonMeta?.realName || ''} ${rawItem.fontName || ''} ${styleFamily}`.trim();
    // Preserve exact fractional PDF font size (0.1pt precision across 4..144pt — never clamp small fonts up to 8pt!)
    const exactPt = Math.round(Math.max(4, Math.min(144, fontHeight)) * 10) / 10;

    const baselineY = Math.max(0, Math.min(0.999, tx[5] / Math.max(1, viewport.height)));

    fragments.push({
      text: str,
      rect,
      fontSizePt: exactPt,
      fontName: combinedFontHint,
      ascentRatio,
      baselineY,
      ...(isVertical ? { isVertical: true } : {}),
      ...(commonMeta?.isBold !== undefined ? { isBoldHint: commonMeta.isBold } : {}),
      ...(commonMeta?.isItalic !== undefined ? { isItalicHint: commonMeta.isItalic } : {}),
      ...(commonMeta?.isMonospace !== undefined ? { isMonospaceHint: commonMeta.isMonospace } : {}),
      ...(useExactOpColors ? { color: opTextColors[idx] } : {}),
    });
  }

  const grouped = groupTextFragmentsIntoBlocks(pageItem.id, fragments);
  return remapTextRunsForDeltaBox(grouped, pageItem.canvasBox);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * True Burn-In Redaction & Rotated-Edit Flattening Pipeline:
 * Renders the page onto an offscreen HiDPI canvas (clamped safely against OOM),
 * draws all edits cleanly, and paints opaque #000000 permanently over redaction
 * regions so zero underlying PDF text stream remains in the exported document.
 */
export async function rasterizePageWithBurnedRedactions(params: {
  pageItem: PdfPageItem;
  sourceBytes?: Uint8Array;
  pageAnnotations: PdfAnnotation[];
  rotation?: PageRotation;
  format?: 'png' | 'jpeg';
  scale?: number;
  quality?: number;
  exactPixelSize?: { width: number; height: number };
}): Promise<{ bytes: Uint8Array; isPng: boolean }> {
  const {
    pageItem,
    sourceBytes,
    pageAnnotations,
    format = 'png',
    scale = 2.0,
    quality = 0.92,
    exactPixelSize,
  } = params;
  const canvas = document.createElement('canvas');
  const hasRedactions = pageAnnotations.some((a) => a.kind === 'redact');

  await renderPageToCanvas({
    pageItem,
    sourceBytes,
    scale,
    canvas,
    dpr: 1,
    disableAnnotations: hasRedactions,
    exactPixelSize,
  });

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D canvas context for rendering.');

  const W = canvas.width;
  const H = canvas.height;
  const effDims = getEffectivePageDimensions(pageItem);
  const effectiveScale = W / Math.max(1, effDims.width);

  const { repairLayers, solidRepairLayers, foregroundLayers, redactionLayers } =
    orderAnnotationsForTwoPassExport(pageAnnotations);

  // Pass 1: Draw all healed origin patches FIRST so swapped/overlapping cutouts never get covered by holes
  for (const repair of repairLayers) {
    try {
      const repairImg = await loadImageElement(repair.backdropDataUrl);
      ctx.drawImage(
        repairImg,
        repair.originRect.x * W,
        repair.originRect.y * H,
        repair.originRect.w * W,
        repair.originRect.h * H
      );
    } catch {
      // Ignore repair draw error
    }
  }
  for (const solid of solidRepairLayers) {
    ctx.fillStyle = solid.backgroundColor;
    ctx.fillRect(
      solid.originRect.x * W - 1,
      solid.originRect.y * H - 1,
      solid.originRect.w * W + 2,
      solid.originRect.h * H + 2
    );
  }

  // Pass 2: Draw all non-redaction foreground layers in stable user stacking order
  for (const ann of foregroundLayers) {
    const x = ann.rect.x * W;
    const y = ann.rect.y * H;
    const w = ann.rect.w * W;
    const h = ann.rect.h * H;

    if (ann.kind === 'whiteout') {
      ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
      ctx.fillRect(x, y, w, h);
    } else if (ann.kind === 'highlight') {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 0.34;
      ctx.fillStyle = ann.color;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (ann.kind === 'rect') {
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = (ann.strokeWidth ?? 2) * effectiveScale;
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    } else if (ann.kind === 'check') {
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, h * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.16, y + h * 0.52);
      ctx.lineTo(x + w * 0.42, y + h * 0.8);
      ctx.lineTo(x + w * 0.86, y + h * 0.18);
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === 'cross') {
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, h * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.2, y + h * 0.2);
      ctx.lineTo(x + w * 0.8, y + h * 0.8);
      ctx.moveTo(x + w * 0.2, y + h * 0.8);
      ctx.lineTo(x + w * 0.8, y + h * 0.2);
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === 'text' || ann.kind === 'edit-text') {
      const isMovedOcrEdit = isDetachedMovedOcrEdit(ann);

      if (ann.kind === 'edit-text' && ann.renderedPatchDataUrl) {
        try {
          const patchImg = await loadImageElement(ann.renderedPatchDataUrl);
          ctx.drawImage(patchImg, x, y, w, h);
          continue;
        } catch {
          // Fall through to standard backdrop + text draw
        }
      }
      const isInPlaceParagraph = Boolean(
        ann.kind === 'edit-text' &&
          ann.nativeTextGeometry?.isParagraph &&
          ann.originRect &&
          Math.abs(ann.rect.x - ann.originRect.x) < 0.004 &&
          Math.abs(ann.rect.y - ann.originRect.y) < 0.004
      );
      const maskX = isInPlaceParagraph && ann.originRect ? ann.originRect.x * W : x;
      const maskY = isInPlaceParagraph && ann.originRect ? ann.originRect.y * H : y;
      const maskW = isInPlaceParagraph && ann.originRect ? ann.originRect.w * W : w;
      const maskH = isInPlaceParagraph && ann.originRect ? ann.originRect.h * H : h;
      const maskPad = ann.kind === 'edit-text' ? 0.5 * effectiveScale : 2;
      if (ann.kind === 'edit-text' && ann.backdropDataUrl && !isMovedOcrEdit) {
        try {
          const backdropImg = await loadImageElement(ann.backdropDataUrl);
          const bw = ann.originRect ? ann.originRect.w * canvas.width : w;
          const bh = ann.originRect ? ann.originRect.h * canvas.height : h;
          ctx.drawImage(backdropImg, x, y, bw, bh);
        } catch {
          ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
          ctx.fillRect(maskX - maskPad, maskY - maskPad, maskW + maskPad * 2, maskH + maskPad * 2);
        }
      } else if ((ann.kind === 'edit-text' && !isMovedOcrEdit) || ann.backgroundColor) {
        ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
        ctx.fillRect(maskX - maskPad, maskY - maskPad, maskW + maskPad * 2, maskH + maskPad * 2);
      }
      const pxSize = (ann.fontSize ?? 12) * effectiveScale;
      const scaleX = ann.fontScaleX && ann.fontScaleX > 0.7 && ann.fontScaleX < 1.3 ? ann.fontScaleX : 1;
      const family =
        ann.matchedFontCss ||
        (ann.fontFamily === 'serif'
          ? 'Georgia, serif'
          : ann.fontFamily === 'mono'
            ? '"IBM Plex Mono", monospace'
            : 'Arial, Helvetica, sans-serif');
      const weight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
      const style = ann.fontStyle === 'italic' ? 'italic ' : '';
      const rotDeg =
        ann.kind === 'edit-text' || ann.kind === 'text'
          ? ((((ann.rotationDeg ?? 0) % 360) + 360) % 360)
          : 0;
      const isQuarterTurn = rotDeg === 90 || rotDeg === 270;
      const localW = isQuarterTurn ? h : w;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w + 1, h + 1);
      ctx.clip();
      if (rotDeg === 90) {
        ctx.translate(x + w, y);
        ctx.rotate(Math.PI / 2);
      } else if (rotDeg === 180) {
        ctx.translate(x + w, y + h);
        ctx.rotate(Math.PI);
      } else if (rotDeg === 270) {
        ctx.translate(x, y + h);
        ctx.rotate(-Math.PI / 2);
      } else {
        ctx.translate(x, y);
      }
      ctx.fillStyle = ann.color;
      ctx.font = `${style}${weight} ${pxSize}px ${family}`;
      const textOffsetXPx =
        ann.nativeTextGeometry?.textOffsetXPt !== undefined
          ? ann.nativeTextGeometry.textOffsetXPt * effectiveScale
          : ann.kind === 'edit-text'
            ? 1
            : 3;
      const lineHeightRatio =
        ann.nativeTextGeometry?.lineHeightRatio ?? (ann.kind === 'edit-text' ? 1.16 : 1.24);
      const maxW = Math.max(24, (localW - textOffsetXPx - 1) / scaleX);
      const lines = wrapAnnotationTextLines(ann.text || '', maxW, (seg) =>
        ctx.measureText(seg).width
      );
      const hasNativeBaseline = ann.nativeTextGeometry?.baselineOffsetPt !== undefined;
      const align = ann.textAlign ?? 'left';
      const innerAvailUnscaled = Math.max(0, (localW - textOffsetXPx * 2) / scaleX);
      const computeAlignedX = (line: string) => {
        if (align === 'left') return 0;
        const lineW = ctx.measureText(line).width;
        if (align === 'center') return Math.max(0, (innerAvailUnscaled - lineW) / 2);
        return Math.max(0, innerAvailUnscaled - lineW);
      };
      if (hasNativeBaseline) {
        ctx.textBaseline = 'alphabetic';
        const firstBaselinePx = ann.nativeTextGeometry!.baselineOffsetPt * effectiveScale;
        ctx.translate(textOffsetXPx, 0);
        if (Math.abs(scaleX - 1) >= 0.01) {
          ctx.scale(scaleX, 1);
        }
        lines.forEach((line, idx) => {
          if (!line) return;
          ctx.fillText(line, computeAlignedX(line), firstBaselinePx + idx * pxSize * lineHeightRatio);
        });
      } else {
        ctx.textBaseline = 'top';
        ctx.translate(textOffsetXPx, ann.kind === 'edit-text' ? 0.5 : 2);
        if (Math.abs(scaleX - 1) >= 0.01) {
          ctx.scale(scaleX, 1);
        }
        lines.forEach((line, idx) => {
          if (!line) return;
          ctx.fillText(line, computeAlignedX(line), idx * pxSize * lineHeightRatio);
        });
      }
      ctx.restore();
    } else if (ann.kind === 'ink' && ann.points && ann.points.length > 1) {
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = (ann.strokeWidth ?? 2.2) * effectiveScale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x * W, ann.points[0].y * H);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * W, ann.points[i].y * H);
      }
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === 'watermark' && ann.text) {
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(((ann.rotationDeg ?? -32) * Math.PI) / 180);
      ctx.globalAlpha = ann.opacity ?? 0.16;
      ctx.fillStyle = ann.color;
      const pxSize = (ann.fontSize ?? 52) * effectiveScale;
      ctx.font = `700 ${pxSize}px "Plus Jakarta Sans", Helvetica, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, 0, 0);
      ctx.restore();
    } else if (
      (ann.kind === 'signature' || ann.kind === 'image' || ann.kind === 'move-region') &&
      ann.imageDataUrl
    ) {
      try {
        const img = await loadImageElement(ann.imageDataUrl);
        const shouldContain =
          ann.kind === 'signature' || (ann.kind === 'image' && !ann.id.startsWith('ann-erase-'));
        if (shouldContain) {
          const fit = computeContainedImageRect(x, y, w, h, img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, fit.x, fit.y, fit.width, fit.height);
        } else {
          ctx.drawImage(img, x, y, w, h);
        }
      } catch {
        // skip invalid image
      }
    }
  }

  // Pass 3: Burn solid opaque black redaction blocks LAST on top of everything
  ctx.fillStyle = '#000000';
  for (const ann of redactionLayers) {
    const x = Math.floor(ann.rect.x * W);
    const y = Math.floor(ann.rect.y * H);
    const w = Math.ceil(ann.rect.w * W);
    const h = Math.ceil(ann.rect.h * H);
    ctx.fillRect(x, y, w, h);
  }

  let encodedBytes: Uint8Array | null = null;
  if (format === 'jpeg') {
    try {
      const imageData = ctx.getImageData(0, 0, W, H);
      const { encodeJpegWithMozJpegWasm } = await import('../wasm/wasmImageCodec');
      encodedBytes = await encodeJpegWithMozJpegWasm(imageData, quality);
    } catch {
      encodedBytes = null;
    }
  }

  if (!encodedBytes) {
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, format === 'jpeg' ? quality : undefined)
    );
    if (!blob) {
      ctx.clearRect(0, 0, W, H);
      canvas.width = 0;
      canvas.height = 0;
      throw new Error('Failed to encode rendered page image.');
    }
    encodedBytes = new Uint8Array(await blob.arrayBuffer());
  }

  // Zero offscreen canvas buffer immediately after encoding for zero-trace privacy
  ctx.clearRect(0, 0, W, H);
  canvas.width = 0;
  canvas.height = 0;

  if (format === 'png') {
    try {
      const { optimizePngWithRustWasm } = await import('../wasm/wasmImageCodec');
      const opt = await optimizePngWithRustWasm(encodedBytes, 2);
      if (opt.optimized && opt.bytes !== encodedBytes) {
        encodedBytes.fill(0);
        encodedBytes = opt.bytes;
      }
    } catch {
      // Keep original lossless PNG bytes if WASM optimizer is unavailable
    }
  }

  return {
    bytes: encodedBytes,
    isPng: format === 'png',
  };
}

/**
 * Renders a single text annotation containing non-WinAnsi Unicode glyphs (e.g. ₹,
 * Hindi, Arabic, CJK, Cyrillic, emoji) or non-zero rotation to a crisp 3× HiDPI
 * transparent PNG patch so vector PDF export never degrades international scripts to "???".
 */
export async function renderUnicodeTextPatchCanvas(params: {
  annotation: PdfAnnotation;
  boxWidthPt: number;
  boxHeightPt: number;
}): Promise<{ bytes: Uint8Array; isPng: boolean } | null> {
  if (typeof document === 'undefined') return null;
  const { annotation: ann, boxWidthPt, boxHeightPt } = params;
  const text = ann.text || '';
  if (!text || boxWidthPt <= 1 || boxHeightPt <= 1) return null;

  const scale = 3.0;
  const wPx = Math.max(4, Math.min(3200, Math.round(boxWidthPt * scale)));
  const hPx = Math.max(4, Math.min(3200, Math.round(boxHeightPt * scale)));
  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rotDeg = ((ann.rotationDeg ?? 0) % 360 + 360) % 360;
  const isRotated90Or270 = rotDeg === 90 || rotDeg === 270;
  const localW = isRotated90Or270 ? hPx : wPx;
  const pxSize = Math.max(6, (ann.fontSize ?? 12) * scale);
  const weight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
  const style = ann.fontStyle === 'italic' ? 'italic ' : '';
  const family =
    ann.matchedFontCss ||
    (ann.fontFamily === 'serif'
      ? 'Georgia, "Noto Serif", serif'
      : ann.fontFamily === 'mono'
        ? '"JetBrains Mono", "Courier New", monospace'
        : '"Inter", "Noto Sans", system-ui, -apple-system, sans-serif');
  const scaleX = ann.fontScaleX && Math.abs(ann.fontScaleX - 1) >= 0.01 ? ann.fontScaleX : 1;

  ctx.save();
  if (rotDeg === 90) {
    ctx.translate(wPx, 0);
    ctx.rotate(Math.PI / 2);
  } else if (rotDeg === 180) {
    ctx.translate(wPx, hPx);
    ctx.rotate(Math.PI);
  } else if (rotDeg === 270) {
    ctx.translate(0, hPx);
    ctx.rotate(-Math.PI / 2);
  } else if (rotDeg !== 0) {
    ctx.translate(wPx / 2, hPx / 2);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.translate(-wPx / 2, -hPx / 2);
  }

  ctx.fillStyle = ann.color || '#111827';
  ctx.font = `${style}${weight} ${pxSize}px ${family}`;
  const textOffsetXPx =
    ann.nativeTextGeometry?.textOffsetXPt !== undefined
      ? ann.nativeTextGeometry.textOffsetXPt * scale
      : ann.kind === 'edit-text'
        ? 1 * scale
        : 2 * scale;
  const lineHeightRatio =
    ann.nativeTextGeometry?.lineHeightRatio ?? (ann.kind === 'edit-text' ? 1.16 : 1.28);
  const maxW = Math.max(24, (localW - textOffsetXPx * 2) / scaleX);
  const lines = wrapAnnotationTextLines(text, maxW, (seg) => ctx.measureText(seg).width);
  const align = ann.textAlign ?? 'left';
  const innerAvailUnscaled = Math.max(0, (localW - textOffsetXPx * 2) / scaleX);
  const computeAlignedX = (line: string) => {
    if (align === 'left') return 0;
    const lineW = ctx.measureText(line).width;
    if (align === 'center') return Math.max(0, (innerAvailUnscaled - lineW) / 2);
    return Math.max(0, innerAvailUnscaled - lineW);
  };

  if (ann.nativeTextGeometry?.baselineOffsetPt !== undefined) {
    ctx.textBaseline = 'alphabetic';
    const firstBaselinePx = ann.nativeTextGeometry.baselineOffsetPt * scale;
    ctx.translate(textOffsetXPx, 0);
    if (Math.abs(scaleX - 1) >= 0.01) ctx.scale(scaleX, 1);
    lines.forEach((line, idx) => {
      if (!line) return;
      ctx.fillText(line, computeAlignedX(line), firstBaselinePx + idx * pxSize * lineHeightRatio);
    });
  } else {
    ctx.textBaseline = 'top';
    ctx.translate(textOffsetXPx, (ann.kind === 'edit-text' ? 0.5 : 2) * scale);
    if (Math.abs(scaleX - 1) >= 0.01) ctx.scale(scaleX, 1);
    lines.forEach((line, idx) => {
      if (!line) return;
      ctx.fillText(line, computeAlignedX(line), idx * pxSize * lineHeightRatio);
    });
  }
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  ctx.clearRect(0, 0, wPx, hPx);
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) return null;
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    isPng: true,
  };
}

