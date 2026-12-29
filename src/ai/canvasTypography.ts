import type { ExtractedTextRun, NormalizedRect, PdfAnnotation } from '../pdf/types';
import { resolvePdfFontCssMatch, wrapAnnotationTextLines } from '../pdf/textLayout';
import { buildReconstructedEditBackdropRgba } from './fontForensics';
import {
  applySubpixelLcdAndLuminanceMatch,
  buildGlyphMaskedErasePatchRgba,
  computeCoreAlphaBounds,
  computeSafeOcrEditBoxBounds,
  extractCleanInkMaskAndColors,
} from './fontMatcher';
import {
  calibratePdfNativeTextMetrics,
  matchFontByRenderAndCompare,
  type MatchedFontOption,
} from './canvasFontMatcher';
import { computeBidirectionalEditPlan } from './bidirectionalEditPlan';
import {
  canRenderTextFromDonorAtlas,
  renderTextFromDonorAtlas,
  type PageGlyphAtlas,
  type TargetGlyphStyle,
} from './glyphAtlas';
import {
  buildDeBlendedSuffixStripRgba,
  type PageStyleProfile,
} from './pageStyleGraph';
import { isRtlText } from './everydayFontIndex';
import {
  buildGlyphDilatedInpaintMask,
  computeAlignedPatchLayoutPx,
  detectEnclosingUiContainer,
  detectTextRunAlignment,
  shouldUpgradeBackdropWithMigan,
  type ScreenshotTextAlign,
} from './screenshotEditEngine';
import {
  analyzeExpandableUiPill,
  buildErasedUiPillBackdropRgba,
  renderThreeSliceContainerRgba,
} from './screenshotElementEngine';

export interface MatchedEditTextSpec {
  rect: NormalizedRect;
  fontSize: number;
  fontFamily: 'sans' | 'serif' | 'mono';
  fontWeight: 'normal' | 'bold';
  fontWeightNumeric: number;
  fontStyle: 'normal' | 'italic';
  letterSpacingEm: number;
  fontScaleX: number;
  matchedFontCss: string;
  matchedFontLabel: string;
  matchedFontConfidence: number;
  matchedFontAlternatives: MatchedFontOption[];
  color: string;
  backgroundColor: string;
  backdropDataUrl?: string;
  isOcrEdit: boolean;
  textAlign: ScreenshotTextAlign;
  enclosingContainerNorm?: NormalizedRect;
  needsMiganBackdrop?: boolean;
  glyphInpaintMask?: {
    width: number;
    height: number;
    mask: Uint8Array;
  };
  originRect: NormalizedRect;
  sourceCropDataUrl?: string;
  deblendedSourceDataUrl?: string;
  ocrInkGeometry?: PdfAnnotation['ocrInkGeometry'];
  nativeTextGeometry?: PdfAnnotation['nativeTextGeometry'];
}

function getDefaultCssForFallback(family: 'sans' | 'serif' | 'mono'): string {
  if (family === 'serif') return 'Georgia, "Times New Roman", serif';
  if (family === 'mono') return '"Courier New", "IBM Plex Mono", monospace';
  return 'Arial, Helvetica, system-ui, sans-serif';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function rgbaToPngDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string | undefined {
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const tmpCtx = tmp.getContext('2d');
  let url: string | undefined;
  if (tmpCtx) {
    const copy = new Uint8ClampedArray(rgba.length);
    copy.set(rgba);
    tmpCtx.putImageData(new ImageData(copy, width, height), 0, 0);
    url = tmp.toDataURL('image/png');
    tmpCtx.clearRect(0, 0, width, height);
  }
  tmp.width = 0;
  tmp.height = 0;
  return url;
}

function drawRgbaBufferOntoContext(
  ctx: CanvasRenderingContext2D,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  destW: number,
  destH: number
): void {
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const t = tmp.getContext('2d');
  if (t) {
    const copy = new Uint8ClampedArray(rgba.length);
    copy.set(rgba);
    t.putImageData(new ImageData(copy, width, height), 0, 0);
    ctx.drawImage(tmp, 0, 0, width, height, 0, 0, destW, destH);
    t.clearRect(0, 0, width, height);
  }
  tmp.width = 0;
  tmp.height = 0;
}

/**
 * Performs WhatTheFont-style Render-and-Compare pixel template matching + peak-contrast
 * core ink extraction directly on the live rendered page canvas (< 25 ms, 100% client-side),
 * reinforced by the Page-Level Visual Style Calibration Graph (unified page font family,
 * global ClearType subpixel order, and global stretch factor).
 * Also captures the original crop + ClearType-deblended transparent crop + seamless
 * reconstructed backdrop so prefix, suffix, and middle edits preserve untouched pixels 1:1.
 */
function parseHexToRgbTuple(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

export function analyzeCanvasTextRunForEdit(params: {
  canvas: HTMLCanvasElement | null;
  run: ExtractedTextRun;
  allRuns?: ExtractedTextRun[];
  pageWidthPt: number;
  pageHeightPt: number;
  nativeImagePxPerPt?: number;
  pageStyleProfile?: PageStyleProfile;
}): MatchedEditTextSpec {
  const { canvas, run, allRuns, pageWidthPt, pageHeightPt, nativeImagePxPerPt, pageStyleProfile } = params;
  const isOcrRun = run.id.startsWith('ocr-run-');
  const fallbackFamily = run.fontFamily ?? 'sans';
  const fallbackWeight = run.fontWeight ?? 'normal';

  const isParagraphRun = !isOcrRun && (run.lineCount ?? 1) > 1;
  const isOcrParagraphRun =
    isOcrRun && (run.lineCount ?? 1) > 1 && (run.sourceLineRects?.length ?? 0) > 1;
  const fallbackResolved = resolvePdfFontCssMatch(
    run.rawFontName,
    fallbackFamily,
    fallbackWeight,
    run.fontStyle
  );
  const fallbackRect: NormalizedRect = {
    x: Math.max(0, run.rect.x - 0.002),
    y: Math.max(0, run.rect.y - 0.001),
    w: Math.min(1 - Math.max(0, run.rect.x - 0.002), Math.max(run.rect.w + (isParagraphRun ? 0.006 : 0.012), 0.08)),
    h: Math.max(run.rect.h + 0.002, (run.fontSizePt * 1.15) / Math.max(1, pageHeightPt)),
  };

  const fallbackSpec: MatchedEditTextSpec = {
    rect: fallbackRect,
    fontSize: run.fontSizePt,
    fontFamily: fallbackResolved.fontFamily,
    fontWeight: fallbackResolved.fontWeight,
    fontWeightNumeric: fallbackResolved.fontWeightNumeric,
    fontStyle: fallbackResolved.fontStyle,
    letterSpacingEm: 0,
    fontScaleX: 1,
    matchedFontCss: fallbackResolved.cssFamily,
    matchedFontLabel: fallbackResolved.label,
    matchedFontConfidence: 0.9,
    matchedFontAlternatives: [],
    color: run.color || '#111827',
    backgroundColor: '#FFFFFF',
    isOcrEdit: isOcrRun,
    textAlign: run.detectedTextAlign ?? 'left',
    originRect: fallbackRect,
    nativeTextGeometry: !isOcrRun
      ? {
          baselineOffsetPt: Math.max(
            run.fontSizePt * 0.72,
            ((run.baselineY ?? run.rect.y + run.rect.h * (run.ascentRatio ?? 0.85)) -
              fallbackRect.y) *
              pageHeightPt
          ),
          textOffsetXPt: Math.max(0, (run.rect.x - fallbackRect.x) * pageWidthPt),
          ...(run.lineHeightRatio !== undefined ? { lineHeightRatio: run.lineHeightRatio } : {}),
          ...(isParagraphRun ? { isParagraph: true } : {}),
        }
      : undefined,
  };

  if (!canvas || canvas.width < 8 || canvas.height < 8) {
    return fallbackSpec;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallbackSpec;

  const W = canvas.width;
  const H = canvas.height;

  // For grouped multi-line OCR paragraphs, run single-line ink & Render-and-Compare font matching
  // strictly on Line 0 so aspect ratios, stroke density, and cap-height stay 100% accurate!
  const sampleRect = isOcrParagraphRun ? run.sourceLineRects![0] : run.rect;
  const sampleText = isOcrParagraphRun ? (run.firstLineText ?? run.text) : run.text;

  const rx = Math.floor(sampleRect.x * W);
  const ry = Math.floor(sampleRect.y * H);
  const rw = Math.max(8, Math.ceil(sampleRect.w * W));
  const rh = Math.max(8, Math.ceil(sampleRect.h * H));

  const excludedRunIds = new Set<string>([run.id, ...(run.sourceRunIds ?? [])]);
  const siblingRuns = (allRuns ?? []).filter((other) => {
    if (!other || excludedRunIds.has(other.id)) return false;
    if (other.sourceRunIds?.includes(run.id)) return false;
    return true;
  });

  // Scale vertical crop padding proportionally to line height so DBNet boxes that hug the baseline
  // still capture 100% of deep descenders (g/j/p/q/y) on large display headlines; clamp against
  // vertically adjacent sibling lines so tightly stacked headings/labels never contaminate the crop.
  const bPadX = Math.max(5, Math.min(18, Math.round(rh * 0.22)));
  const bPadY = Math.max(5, Math.min(26, Math.round(rh * 0.32)));
  const cropX0 = Math.max(0, rx - bPadX);
  let cropY0 = Math.max(0, ry - bPadY);
  const cropX1 = Math.min(W, rx + rw + bPadX);
  let cropY1 = Math.min(H, ry + rh + bPadY);

  const verticalClampRects: NormalizedRect[] = siblingRuns.map((s) => s.rect);
  if (isOcrParagraphRun && run.sourceLineRects && run.sourceLineRects.length > 1) {
    for (let i = 1; i < run.sourceLineRects.length; i++) {
      verticalClampRects.push(run.sourceLineRects[i]);
    }
  }
  for (const sibRect of verticalClampRects) {
    const sx0 = sibRect.x * W;
    const sx1 = (sibRect.x + sibRect.w) * W;
    if (sx1 <= cropX0 || sx0 >= cropX1) continue;
    const sy0 = sibRect.y * H;
    const sy1 = (sibRect.y + sibRect.h) * H;
    if (sy1 <= ry + 2) {
      cropY0 = Math.max(cropY0, Math.min(ry, Math.ceil(sy1) + 2));
    } else if (sy0 >= ry + rh - 2) {
      cropY1 = Math.min(cropY1, Math.max(ry + rh, Math.floor(sy0) - 2));
    }
  }

  const cropW = Math.max(4, cropX1 - cropX0);
  const cropH = Math.max(4, cropY1 - cropY0);

  let cropData: ImageData;
  try {
    cropData = ctx.getImageData(cropX0, cropY0, cropW, cropH);
  } catch {
    return fallbackSpec;
  }

  // 1. Clean peak-contrast core ink extraction + anti-aliased glyph mask (tight inner-ring bg stays inside colored buttons/cells!)
  const extraction = extractCleanInkMaskAndColors({
    cropRgba: cropData.data,
    cropW,
    cropH,
    runBoxInCrop: {
      x: rx - cropX0,
      y: ry - cropY0,
      w: rw,
      h: rh,
    },
  });

  // 2. Font & Metric Calibration:
  //    - For OCR/screenshots: Page-calibrated WhatTheFont Render-and-Compare with 50%-alpha core height calibration.
  //    - For native vector PDFs: Read exact PDF font descriptor (pdfPage.commonObjs) + mozilla/pdf.js
  //      TextLayer width/cap-height calibration (NEVER overwrite a PDF's Regular weight into Bold!).
  const pxPerPt = H / Math.max(1, pageHeightPt);
  const sourceCoreBounds = computeCoreAlphaBounds(
    extraction.tightAlphaMask,
    extraction.inkBoundsPx.w,
    extraction.inkBoundsPx.h,
    0.5
  );

  const visualMatch = isOcrRun
    ? matchFontByRenderAndCompare({
        text: sampleText,
        extraction,
        pageFontPrior: pageStyleProfile
          ? {
              dominantProportionalCssFamily: pageStyleProfile.dominantProportionalFamily?.cssFamily,
              dominantMonoCssFamily: pageStyleProfile.dominantMonoFamily?.cssFamily,
              globalProportionalScaleX: pageStyleProfile.globalProportionalScaleX,
            }
          : undefined,
      })
    : null;

  const pdfResolved = !isOcrRun
    ? resolvePdfFontCssMatch(run.rawFontName, run.fontFamily, run.fontWeight, run.fontStyle)
    : null;

  const matchedPt = visualMatch
    ? Math.max(
        4,
        Math.min(144, Math.round((visualMatch.exactFontSizePx / Math.max(0.25, pxPerPt)) * 2) / 2)
      )
    : run.fontSizePt;

  const nativeCalib =
    !isOcrRun && pdfResolved
      ? calibratePdfNativeTextMetrics({
          text: isParagraphRun ? (run.firstLineText ?? run.text) : run.text,
          nominalFontSizePt: run.fontSizePt,
          targetWidthPt: isParagraphRun
            ? (run.firstLineWidthPt ?? run.rect.w * pageWidthPt)
            : run.rect.w * pageWidthPt,
          cssFamily: pdfResolved.cssFamily,
          fontWeightNumeric: pdfResolved.fontWeightNumeric,
          fontStyle: pdfResolved.fontStyle,
          sourceCoreInkHPx: isParagraphRun ? 0 : sourceCoreBounds.h,
          pxPerPt,
        })
      : { fontSizePt: matchedPt, fontScaleX: 1 };

  const fontFamily: 'sans' | 'serif' | 'mono' = isOcrRun
    ? visualMatch!.best.pdfFallback
    : pdfResolved!.fontFamily;
  const fontWeightNumeric = isOcrRun
    ? visualMatch!.best.weight
    : pdfResolved!.fontWeightNumeric;
  const fontWeight: 'normal' | 'bold' = fontWeightNumeric >= 600 ? 'bold' : 'normal';
  const fontStyle: 'normal' | 'italic' = isOcrRun
    ? visualMatch!.best.style
    : pdfResolved!.fontStyle;
  const fontSize = isOcrRun ? matchedPt : nativeCalib.fontSizePt;
  const fontScaleX = isOcrRun ? visualMatch!.fontScaleX : nativeCalib.fontScaleX;
  const letterSpacingEm = isOcrRun ? visualMatch!.letterSpacingEm : 0;

  // 3. Exact sub-pixel geometry in canvas & normalized coordinates
  const inkAbsX = cropX0 + extraction.inkBoundsPx.x;
  const inkAbsY = cropY0 + extraction.inkBoundsPx.y;
  const inkAbsW = extraction.inkBoundsPx.w;
  const inkAbsH = extraction.inkBoundsPx.h;
  const baselineAbsY = isOcrRun
    ? inkAbsY + visualMatch!.baselineOffsetBelowInkTopPx
    : ry + rh * (run.ascentRatio ?? 0.85);

  const inkLeftNorm = inkAbsX / W;
  const inkTopNorm = inkAbsY / H;
  const inkWidthNorm = inkAbsW / W;
  const inkHeightNorm = inkAbsH / H;

  let editRect: NormalizedRect;
  if (isOcrParagraphRun) {
    const padX = Math.max(3, Math.min(8, Math.round(rh * 0.2))) / Math.max(1, W);
    const padTop = Math.max(2, Math.min(6, Math.round(rh * 0.16))) / Math.max(1, H);
    const padBot = Math.max(3, Math.min(8, Math.round(rh * 0.25))) / Math.max(1, H);
    const left = Math.max(0, Math.min(run.rect.x, inkLeftNorm) - padX);
    const top = Math.max(0, Math.min(run.rect.y, inkTopNorm) - padTop);
    const right = Math.min(0.996, Math.max(run.rect.x + run.rect.w, inkLeftNorm + inkWidthNorm) + padX);
    const bottom = Math.min(0.996, run.rect.y + run.rect.h + padBot);
    editRect = {
      x: left,
      y: top,
      w: Math.max(0.08, right - left),
      h: Math.max(0.02, bottom - top),
    };
  } else if (isOcrRun) {
    editRect = computeSafeOcrEditBoxBounds({
      inkAbsX,
      inkAbsY,
      inkAbsW,
      inkAbsH,
      baselineAbsY,
      fontSizePx: fontSize * pxPerPt,
      canvasW: W,
      canvasH: H,
      pageWidthPt,
      pageHeightPt,
    });
  } else {
    const padLeftNorm = Math.min(0.004, 1.5 / Math.max(1, pageWidthPt));
    const topPadNorm = Math.min(0.003, 0.8 / Math.max(1, pageHeightPt));
    const bottomPadNorm = Math.min(0.005, (isParagraphRun ? 2.2 : 1.4) / Math.max(1, pageHeightPt));
    const coverLeft = Math.max(0, run.rect.x - padLeftNorm);
    const coverTop = Math.max(0, run.rect.y - topPadNorm);
    const coverRight = Math.min(
      0.992,
      Math.max(run.rect.x + run.rect.w, inkLeftNorm + inkWidthNorm) + (isParagraphRun ? 0.005 : 0.006)
    );
    const desiredW = Math.min(
      0.995 - coverLeft,
      Math.max(coverRight - coverLeft + (isParagraphRun ? 0.006 : 0.014), 0.06)
    );
    const coverBottom = Math.min(
      0.995,
      Math.max(run.rect.y + run.rect.h + bottomPadNorm, inkTopNorm + inkHeightNorm + bottomPadNorm)
    );
    const minLineH = (fontSize * 1.18) / Math.max(1, pageHeightPt);
    const desiredH = Math.min(1 - coverTop, Math.max(coverBottom - coverTop, minLineH, 0.014));
    editRect = {
      x: coverLeft,
      y: coverTop,
      w: desiredW,
      h: desiredH,
    };
  }

  // 4. Extract original crop + ClearType-deblended transparent crop + glyph-masked erasure backdrop
  let ex0 = Math.max(0, Math.floor(editRect.x * W));
  let ey0 = Math.max(0, Math.floor(editRect.y * H));
  let ex1 = Math.min(W, Math.ceil((editRect.x + editRect.w) * W));
  let ey1 = Math.min(H, Math.ceil((editRect.y + editRect.h) * H));
  let ew = Math.max(4, ex1 - ex0);
  let eh = Math.max(4, ey1 - ey0);

  let sourceCropDataUrl: string | undefined;
  let deblendedSourceDataUrl: string | undefined;
  let backdropDataUrl: string | undefined;
  let detectedTextAlign: ScreenshotTextAlign = 'left';
  let enclosingContainerNorm: NormalizedRect | undefined;
  let expandableContainer: NonNullable<PdfAnnotation['ocrInkGeometry']>['expandableContainer'];
  let needsMiganBackdrop = false;
  let glyphInpaintMask: { width: number; height: number; mask: Uint8Array } | undefined;

  if (isOcrRun) {
    // Detect enclosing UI button/pill/badge/input container and infer natural text alignment (left/center/right)
    try {
      const scanPadX = Math.min(Math.round(W * 0.35), Math.max(56, Math.round(inkAbsH * 8)));
      const scanPadY = Math.min(Math.round(H * 0.2), Math.max(28, Math.round(inkAbsH * 3)));
      const sx0 = Math.max(0, inkAbsX - scanPadX);
      const sy0 = Math.max(0, inkAbsY - scanPadY);
      const sx1 = Math.min(W, inkAbsX + inkAbsW + scanPadX);
      const sy1 = Math.min(H, inkAbsY + inkAbsH + scanPadY);
      const sw = Math.max(8, sx1 - sx0);
      const sh = Math.max(8, sy1 - sy0);
      const scanImg = ctx.getImageData(sx0, sy0, sw, sh);
      const localContainer = detectEnclosingUiContainer({
        canvasRgba: scanImg.data,
        canvasW: sw,
        canvasH: sh,
        inkRectPx: {
          x: inkAbsX - sx0,
          y: inkAbsY - sy0,
          w: inkAbsW,
          h: inkAbsH,
        },
        bgRgb: extraction.bgRgb,
      });
      if (localContainer.found) {
        enclosingContainerNorm = {
          x: (sx0 + localContainer.rectPx.x) / W,
          y: (sy0 + localContainer.rectPx.y) / H,
          w: localContainer.rectPx.w / W,
          h: localContainer.rectPx.h / H,
        };

        // For single-line text inside a compact UI button, pill, or outlined badge, prepare a crisp
        // 3-slice auto-expanding container backdrop so longer edits expand the pill instead of overflowing!
        if (!isOcrParagraphRun) {
          const pillAnalysis = analyzeExpandableUiPill({
            canvasRgba: scanImg.data,
            canvasW: sw,
            canvasH: sh,
            enclosingRectPx: localContainer.rectPx,
            inkRectPx: {
              x: inkAbsX - sx0,
              y: inkAbsY - sy0,
              w: inkAbsW,
              h: inkAbsH,
            },
            innerBgRgb: extraction.bgRgb,
            fullCanvasW: W,
            fullCanvasH: H,
            scanOffsetX: sx0,
            scanOffsetY: sy0,
            siblingRunRectsNorm: siblingRuns.map((s) => s.rect),
          });
          if (pillAnalysis.qualifies) {
            const px0 = sx0 + pillAnalysis.containerRectPx.x;
            const py0 = sy0 + pillAnalysis.containerRectPx.y;
            const pw = pillAnalysis.containerRectPx.w;
            const ph = pillAnalysis.containerRectPx.h;
            const pillImg = ctx.getImageData(px0, py0, pw, ph);
            const erasedPillRgba = buildErasedUiPillBackdropRgba({
              containerRgba: pillImg.data,
              containerW: pw,
              containerH: ph,
              inkRectInContainer: {
                x: inkAbsX - px0,
                y: inkAbsY - py0,
                w: inkAbsW,
                h: inkAbsH,
              },
              tightAlphaMask: extraction.tightAlphaMask,
              innerBgRgb: extraction.bgRgb,
              outerBgRgb: pillAnalysis.outerBgRgb,
              capPx: pillAnalysis.capPx,
            });
            const erasedContainerDataUrl = rgbaToPngDataUrl(erasedPillRgba, pw, ph);
            if (erasedContainerDataUrl) {
              const pillNorm: NormalizedRect = {
                x: px0 / W,
                y: py0 / H,
                w: pw / W,
                h: ph / H,
              };
              ex0 = px0;
              ey0 = py0;
              ex1 = px0 + pw;
              ey1 = py0 + ph;
              ew = pw;
              eh = ph;
              editRect = pillNorm;
              enclosingContainerNorm = pillNorm;
              backdropDataUrl = erasedContainerDataUrl;
              expandableContainer = {
                origContainerNorm: pillNorm,
                erasedContainerDataUrl,
                capPx: pillAnalysis.capPx,
                padLeftNorm: pillAnalysis.padLeftPx / W,
                padRightNorm: pillAnalysis.padRightPx / W,
                expandAnchor: pillAnalysis.expandAnchor,
              };
            }
          }
        }
      }
      detectedTextAlign =
        run.detectedTextAlign ??
        detectTextRunAlignment({
          run,
          allRuns,
          enclosingContainer: localContainer,
        });
    } catch {
      detectedTextAlign = run.detectedTextAlign ?? detectTextRunAlignment({ run, allRuns });
    }

    try {
      const origImg = ctx.getImageData(ex0, ey0, ew, eh);
      sourceCropDataUrl = rgbaToPngDataUrl(origImg.data, ew, eh);
      // Pre-compute transparent ClearType-exact deblended crop so suffix pixels can be
      // transplanted horizontally anywhere on the line with ZERO background seam!
      if (!isOcrParagraphRun) {
        const deblended = buildDeBlendedSuffixStripRgba({
          sourceRgba: origImg.data,
          srcW: ew,
          srcH: eh,
          sliceStartX: 0,
          sliceEndX: ew,
          inkOffsetX: inkAbsX - ex0,
          inkOffsetY: inkAbsY - ey0,
          inkW: inkAbsW,
          inkH: inkAbsH,
          tightAlphaMask: extraction.tightAlphaMask,
          inkRgb: extraction.inkRgb,
          bgRgb: extraction.bgRgb,
        });
        deblendedSourceDataUrl = rgbaToPngDataUrl(deblended.rgba, deblended.width, deblended.height);
      }
    } catch {
      sourceCropDataUrl = undefined;
      deblendedSourceDataUrl = undefined;
    }

    if (!expandableContainer) {
      try {
      // For grouped OCR paragraphs, union every source line's tight glyph alpha mask inside the full paragraph box
      // so ALL lines erase cleanly while keeping inter-line background 100% untouched!
      let eraseInkAbsX = inkAbsX;
      let eraseInkAbsY = inkAbsY;
      let eraseInkAbsW = inkAbsW;
      let eraseInkAbsH = inkAbsH;
      let eraseAlphaMask = extraction.tightAlphaMask;

      if (isOcrParagraphRun && run.sourceLineRects && run.sourceLineRects.length > 1) {
        eraseInkAbsX = ex0;
        eraseInkAbsY = ey0;
        eraseInkAbsW = ew;
        eraseInkAbsH = eh;
        const combinedMask = new Float32Array(ew * eh);
        for (const lr of run.sourceLineRects) {
          const lrx = Math.floor(lr.x * W);
          const lry = Math.floor(lr.y * H);
          const lrw = Math.max(8, Math.ceil(lr.w * W));
          const lrh = Math.max(8, Math.ceil(lr.h * H));
          const lpX = Math.max(4, Math.min(14, Math.round(lrh * 0.2)));
          const lpY = Math.max(4, Math.min(18, Math.round(lrh * 0.28)));
          const lx0 = Math.max(0, lrx - lpX);
          const ly0 = Math.max(0, lry - lpY);
          const lx1 = Math.min(W, lrx + lrw + lpX);
          const ly1 = Math.min(H, lry + lrh + lpY);
          const lw = Math.max(4, lx1 - lx0);
          const lh = Math.max(4, ly1 - ly0);
          const lImg = ctx.getImageData(lx0, ly0, lw, lh);
          const lExt = extractCleanInkMaskAndColors({
            cropRgba: lImg.data,
            cropW: lw,
            cropH: lh,
            runBoxInCrop: { x: lrx - lx0, y: lry - ly0, w: lrw, h: lrh },
          });
          const absStartX = lx0 + lExt.inkBoundsPx.x;
          const absStartY = ly0 + lExt.inkBoundsPx.y;
          for (let py = 0; py < lExt.inkBoundsPx.h; py++) {
            const destY = absStartY + py - ey0;
            if (destY < 0 || destY >= eh) continue;
            for (let px = 0; px < lExt.inkBoundsPx.w; px++) {
              const destX = absStartX + px - ex0;
              if (destX < 0 || destX >= ew) continue;
              const a = lExt.tightAlphaMask[py * lExt.inkBoundsPx.w + px];
              const dIdx = destY * ew + destX;
              if (a > combinedMask[dIdx]) combinedMask[dIdx] = a;
            }
          }
        }
        eraseAlphaMask = combinedMask;
      }

      const winPad = Math.max(20, Math.min(44, Math.round(inkAbsH * 0.75)));
      const baseTopY = Math.min(ey0, eraseInkAbsY);
      const baseBotY = Math.max(ey1, eraseInkAbsY + eraseInkAbsH);
      const wx0 = Math.max(0, Math.min(ex0, eraseInkAbsX) - winPad);
      let wy0 = Math.max(0, baseTopY - winPad);
      const wx1 = Math.min(W, Math.max(ex1, eraseInkAbsX + eraseInkAbsW) + winPad);
      let wy1 = Math.min(H, baseBotY + winPad);

      // Keep vertical sampling window clear of adjacent sibling lines so stacked text never
      // pollutes background color interpolation or falsely triggers MI-GAN texture detection.
      for (const sib of siblingRuns) {
        const sx0 = sib.rect.x * W;
        const sx1 = (sib.rect.x + sib.rect.w) * W;
        if (sx1 <= wx0 || sx0 >= wx1) continue;
        const sy0 = sib.rect.y * H;
        const sy1 = (sib.rect.y + sib.rect.h) * H;
        if (sy1 <= baseTopY) {
          wy0 = Math.max(wy0, Math.min(baseTopY, Math.ceil(sy1) + 2));
        } else if (sy0 >= baseBotY) {
          wy1 = Math.min(wy1, Math.max(baseBotY, Math.floor(sy0) - 2));
        }
      }

      const winW = Math.max(8, wx1 - wx0);
      const winH = Math.max(8, wy1 - wy0);

      const winData = ctx.getImageData(wx0, wy0, winW, winH);
      const textureCheck = shouldUpgradeBackdropWithMigan({
        cropRgba: winData.data,
        cropW: winW,
        cropH: winH,
        inkRectInCrop: {
          x: eraseInkAbsX - wx0,
          y: eraseInkAbsY - wy0,
          w: eraseInkAbsW,
          h: eraseInkAbsH,
        },
      });
      if (textureCheck.shouldUpgrade) {
        needsMiganBackdrop = true;
        glyphInpaintMask = {
          width: ew,
          height: eh,
          mask: buildGlyphDilatedInpaintMask({
            boxW: ew,
            boxH: eh,
            inkOffsetX: eraseInkAbsX - ex0,
            inkOffsetY: eraseInkAbsY - ey0,
            inkW: eraseInkAbsW,
            inkH: eraseInkAbsH,
            tightAlphaMask: eraseAlphaMask,
            dilatePx: Math.max(2, Math.min(3, Math.round(inkAbsH * 0.08))),
            alphaThreshold: 0.22,
          }),
        };
      }

      const dilateRad = Math.max(2, Math.min(5, Math.round(inkAbsH * 0.11)));
      const featherRad = Math.max(2, Math.min(3, Math.round(dilateRad * 0.75)));
      const patch = buildGlyphMaskedErasePatchRgba({
        winRgba: winData.data,
        winW,
        winH,
        editBoxInWin: {
          x: ex0 - wx0,
          y: ey0 - wy0,
          w: ew,
          h: eh,
        },
        inkBoxInWin: {
          x: eraseInkAbsX - wx0,
          y: eraseInkAbsY - wy0,
          w: eraseInkAbsW,
          h: eraseInkAbsH,
        },
        tightAlphaMask: eraseAlphaMask,
        bgRgb: extraction.bgRgb,
        dilateRadiusPx: dilateRad,
        featherRadiusPx: featherRad,
        hasGradientBackground: extraction.hasGradientBackground,
        texturedBackground: needsMiganBackdrop,
      });
      backdropDataUrl = rgbaToPngDataUrl(patch.rgba, patch.width, patch.height);
      } catch {
        backdropDataUrl = undefined;
      }
    }
  } else if (extraction.hasGradientBackground) {
    try {
      const winPad = 16;
      const wx0 = Math.max(0, ex0 - winPad);
      const wy0 = Math.max(0, ey0 - winPad);
      const wx1 = Math.min(W, ex1 + winPad);
      const wy1 = Math.min(H, ey1 + winPad);
      const winW = Math.max(8, wx1 - wx0);
      const winH = Math.max(8, wy1 - wy0);

      const winData = ctx.getImageData(wx0, wy0, winW, winH);
      const patch = buildReconstructedEditBackdropRgba({
        canvasRgba: winData.data,
        canvasW: winW,
        canvasH: winH,
        rectPx: {
          x: ex0 - wx0,
          y: ey0 - wy0,
          w: ew,
          h: eh,
        },
      });
      backdropDataUrl = rgbaToPngDataUrl(patch.rgba, patch.width, patch.height);
    } catch {
      backdropDataUrl = undefined;
    }
  }

  // Inherit page-level ClearType subpixel consensus on short runs where local fringe signal is weak
  const usePageSubpixel =
    isOcrRun &&
    run.text.trim().length < 7 &&
    extraction.subpixelOrder === 'none' &&
    pageStyleProfile != null &&
    pageStyleProfile.globalSubpixelOrder !== 'none' &&
    pageStyleProfile.globalSubpixelStrength >= 0.18;

  const resolvedSubpixelOrder = usePageSubpixel
    ? pageStyleProfile!.globalSubpixelOrder
    : extraction.subpixelOrder;
  const resolvedSubpixelStrength = usePageSubpixel
    ? pageStyleProfile!.globalSubpixelStrength
    : extraction.subpixelStrength;

  let ocrParagraphLineHeightRatio: number | undefined;
  if (isOcrParagraphRun && run.sourceLineRects && run.sourceLineRects.length >= 2) {
    const stepPxs: number[] = [];
    for (let i = 1; i < run.sourceLineRects.length; i++) {
      const prev = run.sourceLineRects[i - 1];
      const curr = run.sourceLineRects[i];
      const prevMid = (prev.y + prev.h * 0.5) * H;
      const currMid = (curr.y + curr.h * 0.5) * H;
      if (currMid > prevMid) stepPxs.push(currMid - prevMid);
    }
    if (stepPxs.length > 0) {
      stepPxs.sort((a, b) => a - b);
      const medStepPx = stepPxs[Math.floor(stepPxs.length / 2)];
      const ratio = medStepPx / Math.max(6, fontSize * pxPerPt);
      ocrParagraphLineHeightRatio = Math.round(Math.max(1.12, Math.min(2.05, ratio)) * 1000) / 1000;
    }
  }

  const ocrInkGeometry: PdfAnnotation['ocrInkGeometry'] = isOcrRun
    ? {
        inkOffsetXFrac: Math.max(0, (inkAbsX - ex0) / ew),
        inkOffsetYFrac: Math.max(0, (inkAbsY - ey0) / eh),
        inkWFrac: Math.min(1, inkAbsW / ew),
        inkHFrac: Math.min(1, inkAbsH / eh),
        baselineYFrac: Math.max(0.05, Math.min(0.95, (baselineAbsY - ey0) / eh)),
        inkColHasInk: isOcrParagraphRun ? [] : Array.from(extraction.inkColHasInk),
        sourcePxPerPt: Math.round(pxPerPt * 100) / 100,
        nativeImagePxPerPt:
          nativeImagePxPerPt != null ? Math.round(nativeImagePxPerPt * 1000) / 1000 : undefined,
        edgeSoftnessPx: extraction.edgeSoftnessPx,
        bgGrainAmp: extraction.bgGrainAmp,
        subpixelOrder: resolvedSubpixelOrder,
        subpixelStrength: resolvedSubpixelStrength,
        coreMedianContrastRatio: extraction.coreMedianContrastRatio,
        coreUpperContrastRatio: extraction.coreUpperContrastRatio,
        effectiveUpscaleFactor: extraction.effectiveUpscaleFactor,
        sourceInkHeightPx: extraction.inkBoundsPx.h,
        strokeRatio: Math.round(extraction.strokeRatio * 1000) / 1000,
        isMono: fontFamily === 'mono',
        strokeDelta: visualMatch?.strokeDelta ?? 0,
        ...(isOcrParagraphRun
          ? {
              isParagraph: true,
              lineHeightRatio: ocrParagraphLineHeightRatio ?? run.lineHeightRatio ?? 1.28,
            }
          : {}),
        baselineNudgePx: 0,
        autoLetterSpacingEm: letterSpacingEm,
        autoStrokeDelta: visualMatch?.strokeDelta ?? 0,
        ...(expandableContainer ? { expandableContainer } : {}),
      }
    : undefined;

  let resolvedInkColor = extraction.inkColor;
  if (!isOcrRun && run.color && /^#[0-9a-fA-F]{6}$/.test(run.color)) {
    const rHex = parseInt(run.color.slice(1, 3), 16);
    const gHex = parseInt(run.color.slice(3, 5), 16);
    const bHex = parseInt(run.color.slice(5, 7), 16);
    const contrast = Math.hypot(
      rHex - extraction.bgRgb[0],
      gHex - extraction.bgRgb[1],
      bHex - extraction.bgRgb[2]
    );
    if (contrast >= 22) {
      resolvedInkColor = run.color.toUpperCase();
    }
  }

  const nativeTextGeometry: PdfAnnotation['nativeTextGeometry'] = !isOcrRun
    ? {
        baselineOffsetPt: Math.max(
          fontSize * 0.7,
          Math.min(
            editRect.h * pageHeightPt,
            ((run.baselineY ??
              run.rect.y +
                (isParagraphRun
                  ? (fontSize * 1.15) / Math.max(1, pageHeightPt)
                  : run.rect.h) *
                  (run.ascentRatio ?? 0.85)) -
              editRect.y) *
              pageHeightPt
          )
        ),
        textOffsetXPt: Math.max(0, (run.rect.x - editRect.x) * pageWidthPt),
        ...(run.lineHeightRatio !== undefined ? { lineHeightRatio: run.lineHeightRatio } : {}),
        ...(isParagraphRun ? { isParagraph: true } : {}),
      }
    : undefined;

  return {
    rect: editRect,
    fontSize,
    fontFamily,
    fontWeight,
    fontWeightNumeric,
    fontStyle,
    letterSpacingEm,
    fontScaleX,
    matchedFontCss: isOcrRun ? visualMatch!.best.cssFamily : pdfResolved!.cssFamily,
    matchedFontLabel: isOcrRun ? visualMatch!.best.label : pdfResolved!.label,
    matchedFontConfidence: isOcrRun ? Math.round(visualMatch!.best.score * 100) / 100 : 1,
    matchedFontAlternatives: isOcrRun ? visualMatch!.topMatches : [],
    color: resolvedInkColor,
    backgroundColor: extraction.backgroundColor,
    backdropDataUrl,
    isOcrEdit: isOcrRun,
    textAlign: detectedTextAlign,
    enclosingContainerNorm,
    needsMiganBackdrop: needsMiganBackdrop || undefined,
    glyphInpaintMask,
    originRect: editRect,
    sourceCropDataUrl,
    deblendedSourceDataUrl,
    ocrInkGeometry,
    nativeTextGeometry,
  };
}

/**
 * Composites a crisp HiDPI seamless screenshot-edit PNG patch (`renderedPatchDataUrl`) combining:
 * 1. Bidirectional pixel preservation (untouched left prefix AND untouched right suffix remain
 *    100% genuine original screenshot pixels — including ClearType subpixel fringes!)
 * 2. Verified 1:1 Donor Glyph Borrowing from the same screenshot's Page Glyph Atlas whenever
 *    100% of replaced characters exist in the exact matching font/size/color/weight
 * 3. Page-calibrated Canvas2D + LCD/luminance-locked rendering as seamless fallback for unseen glyphs.
 */
export async function compositeSeamlessOcrEditPatch(params: {
  ann: PdfAnnotation;
  pageWidthPt: number;
  pageHeightPt: number;
  preserveUnchangedPrefix?: boolean;
  pageGlyphAtlas?: PageGlyphAtlas;
}): Promise<string | undefined> {
  const {
    ann,
    pageWidthPt,
    pageHeightPt,
    preserveUnchangedPrefix = true,
    pageGlyphAtlas,
  } = params;
  if (!ann.isOcrEdit || !ann.backdropDataUrl) return undefined;

  const boxWidthPt = Math.max(16, ann.rect.w * pageWidthPt);
  const boxHeightPt = Math.max(10, ann.rect.h * pageHeightPt);
  const geom = ann.ocrInkGeometry;

  const embeddedScale = geom?.nativeImagePxPerPt ?? geom?.sourcePxPerPt ?? 1.5;
  const sourceScale = geom?.sourcePxPerPt ?? embeddedScale;
  const viewerScaleRatio = sourceScale / Math.max(0.1, embeddedScale);
  const measuredUpscale = geom?.effectiveUpscaleFactor ?? 1;
  // Only downscale text rendering when the source image ITSELF is genuinely blurry/upscaled
  // well beyond the viewer's own zoom ratio; crisp 1:1 screenshots render at full patchScale!
  const isGenuinelyUpscaledSource =
    measuredUpscale > Math.max(1.65, viewerScaleRatio * 1.45);
  const patchScale = Math.max(0.5, Math.min(2.6, Math.max(embeddedScale, sourceScale)));
  const nativeScale = isGenuinelyUpscaledSource
    ? Math.max(0.22, Math.min(embeddedScale, sourceScale / measuredUpscale))
    : patchScale;

  const W = Math.max(16, Math.round(boxWidthPt * patchScale));
  const H = Math.max(10, Math.round(boxHeightPt * patchScale));
  const textW = Math.max(12, Math.round(boxWidthPt * nativeScale));
  const textH = Math.max(8, Math.round(boxHeightPt * nativeScale));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return undefined;
  }

  try {
    const backdropImg = await loadImage(ann.backdropDataUrl);
    const deblendedImg = ann.deblendedSourceDataUrl
      ? await loadImage(ann.deblendedSourceDataUrl).catch(() => null)
      : null;

    const fontPx = (ann.fontSize ?? 12) * nativeScale;
    const weight = ann.fontWeightNumeric ?? (ann.fontWeight === 'bold' ? 700 : 400);
    const style = ann.fontStyle === 'italic' ? 'italic ' : '';
    const cssFamily = ann.matchedFontCss || getDefaultCssForFallback(ann.fontFamily ?? 'sans');

    const oversampledCanvas = document.createElement('canvas');
    oversampledCanvas.width = textW * 3;
    oversampledCanvas.height = textH;
    const tctx = oversampledCanvas.getContext('2d', { willReadFrequently: true });
    if (!tctx) {
      canvas.width = 0;
      canvas.height = 0;
      return undefined;
    }

    const scaleX =
      typeof ann.fontScaleX === 'number' && ann.fontScaleX >= 0.75 && ann.fontScaleX <= 1.38
        ? ann.fontScaleX
        : 1;
    tctx.setTransform(3 * scaleX, 0, 0, 1, 0, 0);
    tctx.font = `${style}${weight} ${fontPx}px ${cssFamily}`;
    tctx.fillStyle = '#000000';
    tctx.textBaseline = 'alphabetic';

    const trackingPx = (ann.letterSpacingEm ?? 0) * fontPx;
    if ('letterSpacing' in tctx) {
      (tctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
        Math.abs(trackingPx) >= 0.05 ? `${trackingPx.toFixed(2)}px` : '0px';
    }

    const originW = Math.max(16, Math.round((ann.originRect?.w ?? ann.rect.w) * pageWidthPt * patchScale));
    const originH = Math.max(10, Math.round((ann.originRect?.h ?? ann.rect.h) * pageHeightPt * patchScale));
    const originTextW = Math.max(16, Math.round((ann.originRect?.w ?? ann.rect.w) * pageWidthPt * nativeScale));
    const originTextH = Math.max(10, Math.round((ann.originRect?.h ?? ann.rect.h) * pageHeightPt * nativeScale));
    const inkStartTextX = geom ? geom.inkOffsetXFrac * originTextW : Math.round(3 * nativeScale);
    const inkStartPatchX = geom ? geom.inkOffsetXFrac * originW : Math.round(3 * patchScale);
    const baselineNudgePt = geom?.baselineNudgePx ?? 0;
    const baselineTextY =
      (geom ? geom.baselineYFrac * originTextH : Math.round(fontPx * 1.05)) +
      baselineNudgePt * nativeScale;
    const baselinePatchY =
      (geom ? geom.baselineYFrac * originH : Math.round((ann.fontSize ?? 12) * patchScale * 1.05)) +
      baselineNudgePt * patchScale;
    const patchPerTextScale = patchScale / Math.max(0.01, nativeScale);

    const newText = ann.text ?? '';
    const originalText = ann.originalText ?? '';
    const isParagraphOcr = Boolean(geom?.isParagraph);
    const expandable = geom?.expandableContainer;
    const isExpandedPill = Boolean(
      expandable && ann.rect.w > expandable.origContainerNorm.w + 0.002
    );
    const hasCustomPolish =
      Math.abs(baselineNudgePt) >= 0.1 ||
      (geom?.autoStrokeDelta != null &&
        Math.abs((geom.strokeDelta ?? 0) - geom.autoStrokeDelta) >= 0.02) ||
      (geom?.autoLetterSpacingEm != null &&
        Math.abs((ann.letterSpacingEm ?? 0) - geom.autoLetterSpacingEm) >= 0.003);
    const effectivePreservePrefix =
      preserveUnchangedPrefix && !isParagraphOcr && !hasCustomPolish && !isExpandedPill;

    const isRtlLine = isRtlText(newText) || isRtlText(originalText);
    if ('direction' in tctx) {
      tctx.direction = isRtlLine ? 'rtl' : 'ltr';
    }
    const inkRgb = parseHexToRgbTuple(ann.color, [17, 24, 39]);
    const bgRgb = parseHexToRgbTuple(ann.backgroundColor, [255, 255, 255]);
    const colorUnchanged =
      !ann.originalColor || ann.color.toUpperCase() === ann.originalColor.toUpperCase();

    const donorTargetStyle: TargetGlyphStyle | null =
      pageGlyphAtlas &&
      !isParagraphOcr &&
      !isExpandedPill &&
      !hasCustomPolish &&
      !isRtlLine &&
      colorUnchanged &&
      effectivePreservePrefix &&
      geom?.sourceInkHeightPx != null &&
      geom.strokeRatio != null
        ? {
            runInkHeightPx: geom.sourceInkHeightPx,
            inkRgb,
            bgRgb,
            strokeRatio: geom.strokeRatio,
            isMono: Boolean(geom.isMono),
          }
        : null;

    const textAlign: ScreenshotTextAlign = ann.textAlign ?? 'left';

    const isLeftOriginAnchored =
      ann.originRect != null &&
      Math.abs(ann.rect.x - ann.originRect.x) < 0.004 &&
      Math.abs(ann.rect.y - ann.originRect.y) < 0.004;

    // True whenever the edit still sits on its original baseline row (even if expanded leftward/center for longer text!)
    const isOriginRowAnchored =
      ann.originRect != null &&
      Math.abs(ann.rect.y - ann.originRect.y) < 0.012 &&
      ann.rect.x <= ann.originRect.x + ann.originRect.w + 0.01 &&
      ann.rect.x + ann.rect.w >= ann.originRect.x - 0.01;

    // Pre-compute longest common prefix/suffix widths to feed the pure bidirectional planner
    let prefixRatio = 0;
    let suffixStartRatio = 1;
    let tentativeMid = newText;
    if (
      !isParagraphOcr &&
      effectivePreservePrefix &&
      textAlign === 'left' &&
      !isRtlLine &&
      originalText &&
      newText &&
      originalText !== newText &&
      !originalText.includes('\n') &&
      !newText.includes('\n')
    ) {
      const minLen = Math.min(originalText.length, newText.length);
      let pLen = 0;
      while (pLen < minLen && originalText[pLen] === newText[pLen]) pLen++;
      let sLen = 0;
      const maxSLen = minLen - pLen;
      while (
        sLen < maxSLen &&
        originalText[originalText.length - 1 - sLen] === newText[newText.length - 1 - sLen]
      ) {
        sLen++;
      }
      const fullW = Math.max(1, tctx.measureText(originalText).width);
      if (pLen > 0) {
        prefixRatio = Math.max(0.02, Math.min(0.98, tctx.measureText(originalText.slice(0, pLen)).width / fullW));
      }
      if (sLen > 0) {
        suffixStartRatio = Math.max(
          prefixRatio,
          Math.min(0.98, tctx.measureText(originalText.slice(0, originalText.length - sLen)).width / fullW)
        );
      }
      tentativeMid = newText.slice(pLen, newText.length - sLen);
    }

    const hasExactDonorForMid =
      donorTargetStyle != null &&
      tentativeMid.trim().length > 0 &&
      canRenderTextFromDonorAtlas(pageGlyphAtlas, tentativeMid, donorTargetStyle);

    const biPlan =
      textAlign === 'left' && !isRtlLine && geom && geom.inkColHasInk.length >= 12
        ? computeBidirectionalEditPlan({
            originalText,
            newText,
            prefixWidthRatio: prefixRatio,
            suffixStartWidthRatio: suffixStartRatio,
            inkColHasInk: new Uint8Array(geom.inkColHasInk),
            matchedFontConfidence: ann.matchedFontConfidence ?? 0,
            isOriginAnchored: isLeftOriginAnchored,
            preserveUnchangedPixels: preserveUnchangedPrefix,
            hasExactDonorAtlasMatch: hasExactDonorForMid,
          })
        : null;

    let drewAnySyntheticCanvasText = false;
    let handledBidirectional = false;

    if (biPlan && biPlan.mode !== 'none' && geom) {
      const inkWTextPx = geom.inkWFrac * originTextW;
      const inkWPatchPx = geom.inkWFrac * originW;

      const isPureAppendPrefix = biPlan.keepPrefix && biPlan.prefixEndInkX >= geom.inkColHasInk.length;
      const isPurePrependSuffix = biPlan.keepSuffix && !biPlan.keepPrefix && biPlan.suffixStartInkX === 0;

      const prefixSplitPatchPx = biPlan.keepPrefix
        ? isPureAppendPrefix
          ? Math.min(originW, Math.ceil(inkStartPatchX + inkWPatchPx) + 1)
          : Math.max(
              2,
              Math.min(
                originW - 2,
                Math.round(inkStartPatchX + (biPlan.prefixEndInkX / geom.inkColHasInk.length) * inkWPatchPx)
              )
            )
        : 0;
      const prefixSplitTextPx = biPlan.keepPrefix
        ? isPureAppendPrefix
          ? Math.min(originTextW, Math.ceil(inkStartTextX + inkWTextPx) + 1)
          : Math.max(
              2,
              Math.min(
                originTextW - 2,
                Math.round(inkStartTextX + (biPlan.prefixEndInkX / geom.inkColHasInk.length) * inkWTextPx)
              )
            )
        : 0;

      const suffixSplitPatchPx = biPlan.keepSuffix
        ? isPurePrependSuffix
          ? Math.max(0, Math.floor(inkStartPatchX) - 1)
          : Math.max(
              prefixSplitPatchPx + 2,
              Math.min(
                originW - 2,
                Math.round(inkStartPatchX + (biPlan.suffixStartInkX / geom.inkColHasInk.length) * inkWPatchPx)
              )
            )
        : originW;

      const srcEraseStartX = biPlan.keepPrefix
        ? Math.min(backdropImg.width, Math.round((prefixSplitPatchPx / originW) * backdropImg.width))
        : 0;

      const canPaintEraseBackdrop =
        !biPlan.keepPrefix ||
        isPureAppendPrefix ||
        (srcEraseStartX > 1 && srcEraseStartX < backdropImg.width);
      const canTransplantSuffix = !biPlan.keepSuffix || deblendedImg != null;

      if (canPaintEraseBackdrop && canTransplantSuffix) {
        // 1. Erase ONLY from prefixSplitPatchPx to originW so untouched prefix stays 100% raw canvas pixels!
        //    On pure append (prefixSplitPatchPx >= originW), zero original pixels need erasing.
        //    Outside originW, canvas stays alpha=0 so genuine screenshot background shines through cleanly!
        if (srcEraseStartX < backdropImg.width && prefixSplitPatchPx < originW) {
          ctx.drawImage(
            backdropImg,
            srcEraseStartX,
            0,
            backdropImg.width - srcEraseStartX,
            backdropImg.height,
            prefixSplitPatchPx,
            0,
            originW - prefixSplitPatchPx,
            originH
          );
        }

        const spaceAdvTextPx = Math.max(2, tctx.measureText(' ').width * scaleX);
        const spaceAdvPatchForMidPx = spaceAdvTextPx * patchPerTextScale;
        const midStartsWithSpace = /^\s/.test(biPlan.replacementMiddle);
        const prefixEndsWithSpace = /\s$/.test(biPlan.preservedPrefix);

        let midDrawTextX: number;
        let midDrawPatchX: number;
        if (!biPlan.keepPrefix) {
          midDrawTextX = Math.round(inkStartTextX);
          midDrawPatchX = Math.round(inkStartPatchX);
        } else if (isPureAppendPrefix) {
          // Anchor directly to actual pixel ink right edge so font metric drift never creates a double space!
          const extraGap = midStartsWithSpace ? 0 : 1;
          midDrawTextX = Math.round(inkStartTextX + inkWTextPx) + extraGap;
          midDrawPatchX = Math.round(inkStartPatchX + inkWPatchPx) + extraGap;
        } else if (prefixEndsWithSpace && !midStartsWithSpace) {
          const measuredEndTextX = Math.round(
            inkStartTextX + tctx.measureText(biPlan.preservedPrefix).width * scaleX
          );
          const measuredEndPatchX = Math.round(
            inkStartPatchX + tctx.measureText(biPlan.preservedPrefix).width * scaleX * patchPerTextScale
          );
          const maxSpaceJumpText = Math.max(2, Math.round(spaceAdvTextPx * 0.85));
          const maxSpaceJumpPatch = Math.max(2, Math.round(spaceAdvPatchForMidPx * 0.85));
          midDrawTextX = Math.min(
            prefixSplitTextPx + maxSpaceJumpText,
            Math.max(prefixSplitTextPx + 1, measuredEndTextX)
          );
          midDrawPatchX = Math.min(
            prefixSplitPatchPx + maxSpaceJumpPatch,
            Math.max(prefixSplitPatchPx + 1, measuredEndPatchX)
          );
        } else {
          // Clean token/punctuation boundary (e.g. "TXN-" + "998877"): anchor straight to valley split.
          const extraGap = midStartsWithSpace ? 0 : 1;
          midDrawTextX = prefixSplitTextPx + extraGap;
          midDrawPatchX = prefixSplitPatchPx + extraGap;
        }

        let renderedMidWidthPatchPx = 0;

        // 2. Render ONLY the changed middle substring (ZERO text drawn on pure deletions!)
        if (biPlan.replacementMiddle.length > 0) {
          const spaceAdvPatchPx = Math.max(
            2,
            tctx.measureText(' ').width * scaleX * patchPerTextScale
          );
          const donorRendered =
            donorTargetStyle &&
            pageGlyphAtlas &&
            canRenderTextFromDonorAtlas(pageGlyphAtlas, biPlan.replacementMiddle, donorTargetStyle)
              ? renderTextFromDonorAtlas({
                  atlas: pageGlyphAtlas,
                  text: biPlan.replacementMiddle,
                  target: donorTargetStyle,
                  outW: W,
                  outH: H,
                  startX: midDrawPatchX,
                  baselineY: baselinePatchY,
                  spaceAdvancePx: spaceAdvPatchPx,
                })
              : null;

          if (donorRendered && donorRendered.glyphCount > 0) {
            drawRgbaBufferOntoContext(ctx, donorRendered.rgba, donorRendered.width, donorRendered.height, W, H);
            renderedMidWidthPatchPx = donorRendered.advanceWidthPx;
          } else {
            tctx.fillText(biPlan.replacementMiddle, midDrawTextX / scaleX, baselineTextY);
            drewAnySyntheticCanvasText = true;
            renderedMidWidthPatchPx =
              tctx.measureText(biPlan.replacementMiddle).width * scaleX * patchPerTextScale;
          }
        }

        // 3. Transplant untouched right suffix pixels directly from ClearType-deblended original crop!
        if (biPlan.keepSuffix && deblendedImg) {
          const oldMidMeasuredPatchPx =
            tctx.measureText(biPlan.removedMiddle).width * scaleX * patchPerTextScale;
          const deltaX = Math.round(renderedMidWidthPatchPx - oldMidMeasuredPatchPx);
          const rawTargetSuffixX =
            biPlan.mode === 'pure-deletion' && !biPlan.keepPrefix
              ? Math.round(inkStartPatchX)
              : suffixSplitPatchPx + deltaX;
          const minSafeSuffixX = biPlan.keepPrefix
            ? Math.max(prefixSplitPatchPx + 1, Math.round(midDrawPatchX + renderedMidWidthPatchPx))
            : Math.round(inkStartPatchX + renderedMidWidthPatchPx);
          const targetSuffixPatchX =
            biPlan.replacementMiddle.length > 0
              ? Math.max(minSafeSuffixX, rawTargetSuffixX)
              : Math.max(biPlan.keepPrefix ? prefixSplitPatchPx + 1 : Math.round(inkStartPatchX), rawTargetSuffixX);

          const srcSuffixX = Math.max(
            0,
            Math.min(deblendedImg.width - 1, Math.round((suffixSplitPatchPx / originW) * deblendedImg.width))
          );
          const srcSuffixW = deblendedImg.width - srcSuffixX;
          const drawSuffixW = originW - suffixSplitPatchPx;
          if (srcSuffixW > 1 && drawSuffixW > 1) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(
              deblendedImg,
              srcSuffixX,
              0,
              srcSuffixW,
              deblendedImg.height,
              targetSuffixPatchX,
              0,
              drawSuffixW,
              originH
            );
          }
        }

        handledBidirectional = true;
      }
    }

    if (!handledBidirectional) {
      const originRef = ann.originRect ?? ann.rect;
      const measuredLineTextPx = tctx.measureText(newText).width * scaleX;
      const measuredLinePatchPx = measuredLineTextPx * patchPerTextScale;

      const patchLayout = computeAlignedPatchLayoutPx({
        rect: ann.rect,
        originRect: originRef,
        inkOffsetXFrac: geom?.inkOffsetXFrac ?? 0.04,
        inkWFrac: geom?.inkWFrac ?? 0.9,
        patchW: W,
        originPatchW: originW,
        newTextWidthPx: measuredLinePatchPx,
        alignment: textAlign,
      });

      const textLayout = computeAlignedPatchLayoutPx({
        rect: ann.rect,
        originRect: originRef,
        inkOffsetXFrac: geom?.inkOffsetXFrac ?? 0.04,
        inkWFrac: geom?.inkWFrac ?? 0.9,
        patchW: textW,
        originPatchW: originTextW,
        newTextWidthPx: measuredLineTextPx,
        alignment: textAlign,
      });

      // Paint erasure backdrop:
      // - For 3-slice auto-expanding UI pills/buttons/badges, stretch the clean middle slice across the
      //   expanded width while preserving pixel-crisp rounded left/right caps & borders!
      // - For standard runs, paint erasure strictly over originRect so expanded space stays transparent.
      if (expandable && isExpandedPill) {
        const pillSrcImg =
          expandable.erasedContainerDataUrl === ann.backdropDataUrl
            ? backdropImg
            : await loadImage(expandable.erasedContainerDataUrl).catch(() => backdropImg);
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = pillSrcImg.width;
        srcCanvas.height = pillSrcImg.height;
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        if (sctx) {
          sctx.drawImage(pillSrcImg, 0, 0);
          const srcData = sctx.getImageData(0, 0, pillSrcImg.width, pillSrcImg.height);
          const stretchedRgba = renderThreeSliceContainerRgba({
            srcRgba: srcData.data,
            srcW: pillSrcImg.width,
            srcH: pillSrcImg.height,
            dstW: W,
            dstH: H,
            capPx: expandable.capPx,
          });
          drawRgbaBufferOntoContext(ctx, stretchedRgba, W, H, W, H);
          sctx.clearRect(0, 0, pillSrcImg.width, pillSrcImg.height);
        }
        srcCanvas.width = 0;
        srcCanvas.height = 0;
      } else if (isOriginRowAnchored) {
        ctx.drawImage(backdropImg, patchLayout.originDestX, 0, originW, originH);
      }

      const isSingleLineBox =
        !isParagraphOcr &&
        !newText.includes('\n') &&
        (!ann.originRect || ann.rect.h <= ann.originRect.h * 1.35);

      const spaceAdvPatchPx = Math.max(2, tctx.measureText(' ').width * scaleX * patchPerTextScale);
      const donorFull =
        isSingleLineBox &&
        donorTargetStyle &&
        pageGlyphAtlas &&
        canRenderTextFromDonorAtlas(pageGlyphAtlas, newText, donorTargetStyle)
          ? renderTextFromDonorAtlas({
              atlas: pageGlyphAtlas,
              text: newText,
              target: donorTargetStyle,
              outW: W,
              outH: H,
              startX: patchLayout.textDrawX,
              baselineY: baselinePatchY,
              spaceAdvancePx: spaceAdvPatchPx,
            })
          : null;

      if (donorFull && donorFull.glyphCount > 0) {
        // Re-align donor output tightly to exact right/center anchor if donor advance differs slightly from Canvas2D
        if (textAlign !== 'left' && Math.abs(donorFull.advanceWidthPx - measuredLinePatchPx) >= 1) {
          const donorExact = computeAlignedPatchLayoutPx({
            rect: ann.rect,
            originRect: originRef,
            inkOffsetXFrac: geom?.inkOffsetXFrac ?? 0.04,
            inkWFrac: geom?.inkWFrac ?? 0.9,
            patchW: W,
            originPatchW: originW,
            newTextWidthPx: donorFull.advanceWidthPx,
            alignment: textAlign,
          });
          const shiftedDonor = renderTextFromDonorAtlas({
            atlas: pageGlyphAtlas!,
            text: newText,
            target: donorTargetStyle!,
            outW: W,
            outH: H,
            startX: donorExact.textDrawX,
            baselineY: baselinePatchY,
            spaceAdvancePx: spaceAdvPatchPx,
          });
          if (shiftedDonor && shiftedDonor.glyphCount > 0) {
            drawRgbaBufferOntoContext(
              ctx,
              shiftedDonor.rgba,
              shiftedDonor.width,
              shiftedDonor.height,
              W,
              H
            );
          } else {
            drawRgbaBufferOntoContext(ctx, donorFull.rgba, donorFull.width, donorFull.height, W, H);
          }
        } else {
          drawRgbaBufferOntoContext(ctx, donorFull.rgba, donorFull.width, donorFull.height, W, H);
        }
      } else {
        const horizPadTextPx = isParagraphOcr
          ? Math.max(2, Math.min(inkStartTextX, textW * 0.06))
          : 2 * nativeScale;
        const maxTextW = Math.max(24, (textW - horizPadTextPx * 2) / scaleX);
        const lineHeightRatio = geom?.lineHeightRatio ?? 1.24;
        const lines = isSingleLineBox
          ? [newText]
          : wrapAnnotationTextLines(newText, maxTextW, (seg) => tctx.measureText(seg).width);
        lines.forEach((line, idx) => {
          const lineW = tctx.measureText(line).width * scaleX;
          let drawX: number;
          if (isSingleLineBox && expandable) {
            if (textAlign === 'center') {
              drawX = Math.max(2, Math.round((textW - lineW) * 0.5));
            } else if (textAlign === 'right') {
              const padR = (expandable.padRightNorm / Math.max(1e-5, ann.rect.w)) * textW;
              drawX = Math.max(2, Math.round(textW - padR - lineW));
            } else {
              const padL = (expandable.padLeftNorm / Math.max(1e-5, ann.rect.w)) * textW;
              drawX = Math.max(2, Math.round(padL));
            }
          } else if (isSingleLineBox) {
            drawX = textLayout.textDrawX;
          } else if (isParagraphOcr) {
            if (textAlign === 'center') {
              drawX = Math.max(1, Math.round((textW - lineW) * 0.5));
            } else if (textAlign === 'right') {
              drawX = Math.max(1, Math.round(textW - horizPadTextPx - lineW));
            } else {
              drawX = Math.max(1, Math.round(inkStartTextX));
            }
          } else {
            const lineLayout = computeAlignedPatchLayoutPx({
              rect: ann.rect,
              originRect: originRef,
              inkOffsetXFrac: geom?.inkOffsetXFrac ?? 0.04,
              inkWFrac: geom?.inkWFrac ?? 0.9,
              patchW: textW,
              originPatchW: originTextW,
              newTextWidthPx: lineW,
              alignment: textAlign,
            });
            drawX = lineLayout.textDrawX;
          }
          tctx.fillText(line, drawX / scaleX, baselineTextY + idx * fontPx * lineHeightRatio);
        });
        drewAnySyntheticCanvasText = lines.some((l) => l.length > 0);
      }
    }

    // Only run LCD subpixel + luminance match pass when Canvas2D synthetic text was actually drawn
    if (drewAnySyntheticCanvasText) {
      const overImg = tctx.getImageData(0, 0, textW * 3, textH).data;
      const oversampledAlpha = new Uint8Array(textW * 3 * textH);
      for (let i = 0; i < oversampledAlpha.length; i++) {
        oversampledAlpha[i] = overImg[i * 4 + 3];
      }

      const subpixelOrder = geom?.subpixelOrder ?? 'none';
      const subpixelStrength = geom?.subpixelStrength ?? 0;

      const matchedRgba = applySubpixelLcdAndLuminanceMatch({
        oversampledAlpha,
        outW: textW,
        outH: textH,
        inkRgb,
        bgRgb,
        subpixelOrder,
        subpixelStrength,
        targetMedianContrastRatio: geom?.coreMedianContrastRatio,
        targetUpperContrastRatio: geom?.coreUpperContrastRatio,
        matchSourceBrightness: colorUnchanged,
        grainAmp: geom?.bgGrainAmp ?? 0,
        strokeDelta: geom?.strokeDelta ?? 0,
      });

      const textOutCanvas = document.createElement('canvas');
      textOutCanvas.width = textW;
      textOutCanvas.height = textH;
      const outCtx = textOutCanvas.getContext('2d');
      if (outCtx) {
        const copy = new Uint8ClampedArray(matchedRgba.length);
        copy.set(matchedRgba);
        outCtx.putImageData(new ImageData(copy, textW, textH), 0, 0);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const softness = geom?.edgeSoftnessPx ?? 0;
        const useSubpixel = subpixelOrder !== 'none' && subpixelStrength >= 0.12;
        const isUpscaledDraw = W > textW * 1.18;
        if (!useSubpixel && !isUpscaledDraw && fontPx >= 11 && softness >= 0.62 && 'filter' in ctx) {
          const maxBlur = fontPx < 15 ? 0.2 : 0.28;
          const blurPx = Math.min(maxBlur, (softness - 0.56) * 0.52);
          ctx.save();
          ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
          ctx.drawImage(textOutCanvas, 0, 0, textW, textH, 0, 0, W, H);
          ctx.restore();
        } else {
          ctx.drawImage(textOutCanvas, 0, 0, textW, textH, 0, 0, W, H);
        }
        outCtx.clearRect(0, 0, textW, textH);
      }
      textOutCanvas.width = 0;
      textOutCanvas.height = 0;
    }

    tctx.clearRect(0, 0, textW * 3, textH);
    oversampledCanvas.width = 0;
    oversampledCanvas.height = 0;

    const outUrl = canvas.toDataURL('image/png');
    ctx.clearRect(0, 0, W, H);
    canvas.width = 0;
    canvas.height = 0;
    return outUrl;
  } catch {
    ctx.clearRect(0, 0, W, H);
    canvas.width = 0;
    canvas.height = 0;
    return undefined;
  }
}

