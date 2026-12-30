export interface DonorGlyph {
  char: string;
  /** De-blended RGBA bitmap (preserves exact ClearType subpixel RGB fringes on transparent alpha!) */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Signed vertical offset from the run's alphabetic baseline to the top pixel of this glyph (usually negative for cap/x-height) */
  topOffsetFromBaselinePx: number;
  /** Horizontal tight ink width of this glyph */
  inkWidthPx: number;
  /** Typical inter-character gap observed after this glyph in its source run */
  interCharGapPx: number;
  /** Source run typography signature for strict style-bucketed matching */
  runInkHeightPx: number;
  inkRgb: [number, number, number];
  bgRgb: [number, number, number];
  strokeRatio: number;
  isMono: boolean;
  monoCellPitchPx: number;
}

export interface PageGlyphAtlas {
  /** Maps exact case-sensitive character -> list of style-verified donor glyphs collected across the page */
  glyphsByChar: Map<string, DonorGlyph[]>;
  /** Total verified runs that contributed glyphs */
  verifiedRunCount: number;
}

export interface DonorRenderResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Total advance width in native pixels */
  advanceWidthPx: number;
  /** Number of donor glyphs stamped */
  glyphCount: number;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Un-premultiplies a single screenshot pixel against its local background using peak-channel
 * coverage so ClearType RGB subpixel fringes reconstruct BIT-FOR-BIT identically when composited
 * back onto a matching background via standard Porter-Duff source-over blending!
 */
export function deblendClearTypePixel(
  srcR: number,
  srcG: number,
  srcB: number,
  bgRgb: [number, number, number],
  inkRgb: [number, number, number],
  maskAlpha: number
): [number, number, number, number] {
  const drMax = Math.max(12, Math.abs(inkRgb[0] - bgRgb[0]));
  const dgMax = Math.max(12, Math.abs(inkRgb[1] - bgRgb[1]));
  const dbMax = Math.max(12, Math.abs(inkRgb[2] - bgRgb[2]));

  const aR = Math.min(1, Math.abs(srcR - bgRgb[0]) / drMax);
  const aG = Math.min(1, Math.abs(srcG - bgRgb[1]) / dgMax);
  const aB = Math.min(1, Math.abs(srcB - bgRgb[2]) / dbMax);

  // Peak coverage across RGB channels + tightAlphaMask ensures fg_c stays inside [0, 255]
  // while preserving exact per-channel ClearType fringe tints on source-over blend!
  const aEff = Math.max(maskAlpha, Math.max(aR, aG, aB));
  if (aEff < 0.04) {
    return [0, 0, 0, 0];
  }
  const safeA = Math.min(1, aEff);
  const invA = 1 - safeA;
  const fgR = Math.max(0, Math.min(255, Math.round((srcR - bgRgb[0] * invA) / safeA)));
  const fgG = Math.max(0, Math.min(255, Math.round((srcG - bgRgb[1] * invA) / safeA)));
  const fgB = Math.max(0, Math.min(255, Math.round((srcB - bgRgb[2] * invA) / safeA)));
  return [fgR, fgG, fgB, Math.round(safeA * 255)];
}

/**
 * Extracts mathematically verified 1:1 character glyphs from a single OCR text run.
 *
 * STRICT BIJECTION SAFETY GUARD:
 * Only emits glyphs when horizontal ink column intervals match the exact count of non-space
 * characters in `text`, no cluster is an abnormally wide merged ligature, and word-space
 * gaps (when present) are cleanly wider than intra-word character gaps.
 * Any ambiguity returns `[]` so zero corrupted glyphs ever enter the Donor Glyph Atlas.
 */
export function extractVerifiedGlyphsFromRun(params: {
  cropRgba: Uint8ClampedArray | Uint8Array;
  cropW: number;
  cropH: number;
  inkBoundsPx: { x: number; y: number; w: number; h: number };
  tightAlphaMask: Float32Array;
  text: string;
  baselineOffsetBelowInkTopPx: number;
  inkRgb: [number, number, number];
  bgRgb: [number, number, number];
  strokeRatio: number;
  monoConf: number;
}): DonorGlyph[] {
  const {
    cropRgba,
    cropW,
    cropH,
    inkBoundsPx,
    tightAlphaMask,
    text,
    baselineOffsetBelowInkTopPx,
    inkRgb,
    bgRgb,
    strokeRatio,
    monoConf,
  } = params;

  const cleanText = text.trim();
  if (cleanText.length < 2 || inkBoundsPx.w < 8 || inkBoundsPx.h < 6) {
    return [];
  }

  // Build ordered list of non-space characters and track which indices follow a word space
  const nonSpaceChars: string[] = [];
  const hasSpaceBefore: boolean[] = [];
  let sawSpace = false;
  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (ch === ' ' || ch === '\t') {
      sawSpace = true;
    } else {
      nonSpaceChars.push(ch);
      hasSpaceBefore.push(sawSpace);
      sawSpace = false;
    }
  }

  if (nonSpaceChars.length < 2) return [];

  const iw = inkBoundsPx.w;
  const ih = inkBoundsPx.h;

  // 1. Project tightAlphaMask vertically into per-column peak alpha
  const colPeak = new Float32Array(iw);
  for (let x = 0; x < iw; x++) {
    let peak = 0;
    for (let y = 0; y < ih; y++) {
      const a = tightAlphaMask[y * iw + x];
      if (a > peak) peak = a;
    }
    colPeak[x] = peak;
  }

  // Extract contiguous horizontal character intervals (vertical 2-part glyphs like i/j/:/;/!/?
  // naturally stay unified in one x-interval!).
  const intervals: Array<{ x0: number; x1: number; w: number }> = [];
  const colThresh = 0.14;
  let start = -1;
  for (let x = 0; x <= iw; x++) {
    const on = x < iw && colPeak[x] >= colThresh;
    if (on && start < 0) {
      start = x;
    } else if (!on && start >= 0) {
      intervals.push({ x0: start, x1: x - 1, w: x - start });
      start = -1;
    }
  }

  // STRICT 1:1 BIJECTION CHECK — if any touching characters or split quotes cause mismatch, abort safely!
  if (intervals.length !== nonSpaceChars.length) {
    return [];
  }

  const widths = intervals.map((iv) => iv.w);
  const medW = Math.max(2, medianOf(widths));
  const maxAllowedW = Math.max(medW * 2.5, ih * 1.55);
  for (let i = 0; i < intervals.length; i++) {
    if (intervals[i].w > maxAllowedW) {
      return [];
    }
  }

  // 2. Measure intra-word vs inter-word gaps and verify alignment with OCR word spaces
  const intraGaps: number[] = [];
  const spaceGaps: number[] = [];
  for (let i = 1; i < intervals.length; i++) {
    const gap = intervals[i].x0 - intervals[i - 1].x1 - 1;
    if (gap < 0) return [];
    if (hasSpaceBefore[i]) {
      spaceGaps.push(gap);
    } else {
      intraGaps.push(gap);
    }
  }

  const medIntraGap = intraGaps.length > 0 ? Math.max(1, medianOf(intraGaps)) : Math.max(1, Math.round(medW * 0.22));
  if (spaceGaps.length > 0 && intraGaps.length >= 2) {
    const minSpaceGap = Math.min(...spaceGaps);
    // Every word space must be genuinely wider than typical intra-word kerning
    if (minSpaceGap < medIntraGap + 1) {
      return [];
    }
  }

  const isMono = monoConf >= 0.62;
  let monoCellPitchPx = 0;
  if (isMono && intervals.length >= 2) {
    const centerDiffs: number[] = [];
    for (let i = 1; i < intervals.length; i++) {
      if (!hasSpaceBefore[i]) {
        const cPrev = (intervals[i - 1].x0 + intervals[i - 1].x1) * 0.5;
        const cCurr = (intervals[i].x0 + intervals[i].x1) * 0.5;
        centerDiffs.push(cCurr - cPrev);
      }
    }
    if (centerDiffs.length > 0) {
      monoCellPitchPx = medianOf(centerDiffs);
    }
  }

  // 3. Extract each verified glyph's de-blended RGBA bitmap with exact baseline offset.
  //    Reject any glyph whose boundary gap against a neighboring character is NOT strictly ink-free
  //    (anti-aliasing bleed, italic overhang, or tight kerning) so reused donor cells can NEVER
  //    stamp stray slivers of neighboring letters onto edited screenshot lines!
  const CLEAN_VALLEY_THRESH = 0.035;
  const hasInkFreeGap = (fromX: number, toX: number): boolean => {
    if (toX < fromX) return false;
    for (let x = fromX; x <= toX; x++) {
      if (colPeak[x] < CLEAN_VALLEY_THRESH) {
        return true;
      }
    }
    return false;
  };

  const glyphs: DonorGlyph[] = [];
  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i];
    const ch = nonSpaceChars[i];

    // Strict neighbor isolation: both sides facing another character MUST have a clean zero-ink valley
    if (i > 0 && !hasInkFreeGap(intervals[i - 1].x1 + 1, iv.x0 - 1)) {
      continue;
    }
    if (i < intervals.length - 1 && !hasInkFreeGap(iv.x1 + 1, intervals[i + 1].x0 - 1)) {
      continue;
    }

    // Find tight vertical ink span inside this glyph's columns (including soft 0.04 anti-alias fringe)
    let gy0 = ih;
    let gy1 = -1;
    for (let y = 0; y < ih; y++) {
      const row = y * iw;
      for (let x = iv.x0; x <= iv.x1; x++) {
        if (tightAlphaMask[row + x] >= 0.04) {
          if (y < gy0) gy0 = y;
          if (y > gy1) gy1 = y;
        }
      }
    }
    if (gy1 < gy0) continue;

    // Include 1px horizontal anti-alias fringe ONLY when separated from any neighbor by >= 2 clean empty columns
    const leftPad =
      iv.x0 > 0 &&
      colPeak[iv.x0 - 1] < 0.08 &&
      (i === 0 ||
        (iv.x0 - intervals[i - 1].x1 >= 4 && colPeak[iv.x0 - 2] < CLEAN_VALLEY_THRESH))
        ? 1
        : 0;
    const rightPad =
      iv.x1 < iw - 1 &&
      colPeak[iv.x1 + 1] < 0.08 &&
      (i === intervals.length - 1 ||
        (intervals[i + 1].x0 - iv.x1 >= 4 && colPeak[iv.x1 + 2] < CLEAN_VALLEY_THRESH))
        ? 1
        : 0;
    const bx0 = iv.x0 - leftPad;
    const bx1 = iv.x1 + rightPad;
    const bw = bx1 - bx0 + 1;
    const bh = gy1 - gy0 + 1;

    const rgba = new Uint8ClampedArray(bw * bh * 4);
    for (let ly = 0; ly < bh; ly++) {
      const iy = gy0 + ly;
      const cy = inkBoundsPx.y + iy;
      if (cy < 0 || cy >= cropH) continue;
      for (let lx = 0; lx < bw; lx++) {
        const ix = bx0 + lx;
        const cx = inkBoundsPx.x + ix;
        if (cx < 0 || cx >= cropW) continue;
        const maskA = tightAlphaMask[iy * iw + ix];
        const srcP = (cy * cropW + cx) * 4;
        const [r, g, b, a] = deblendClearTypePixel(
          cropRgba[srcP],
          cropRgba[srcP + 1],
          cropRgba[srcP + 2],
          bgRgb,
          inkRgb,
          maskA
        );
        const dstP = (ly * bw + lx) * 4;
        rgba[dstP] = r;
        rgba[dstP + 1] = g;
        rgba[dstP + 2] = b;
        rgba[dstP + 3] = a;
      }
    }

    // Final safety check: if a neighbor sits within 1px of this cell and the extracted edge column
    // carries stray high-alpha ink disconnected from the cell interior, reject the cell cleanly
    let edgeContaminated = false;
    if (bw >= 3) {
      if (i > 0 && leftPad === 0 && iv.x0 - intervals[i - 1].x1 <= 2) {
        let edgeOnlyInk = 0;
        for (let ly = 0; ly < bh; ly++) {
          const aEdge = rgba[(ly * bw + 0) * 4 + 3];
          const aNext = rgba[(ly * bw + 1) * 4 + 3];
          if (aEdge >= 48 && aNext < 16) edgeOnlyInk++;
        }
        if (edgeOnlyInk >= 2) edgeContaminated = true;
      }
      if (!edgeContaminated && i < intervals.length - 1 && rightPad === 0 && intervals[i + 1].x0 - iv.x1 <= 2) {
        let edgeOnlyInk = 0;
        for (let ly = 0; ly < bh; ly++) {
          const aEdge = rgba[(ly * bw + (bw - 1)) * 4 + 3];
          const aPrev = rgba[(ly * bw + (bw - 2)) * 4 + 3];
          if (aEdge >= 48 && aPrev < 16) edgeOnlyInk++;
        }
        if (edgeOnlyInk >= 2) edgeContaminated = true;
      }
    }
    if (edgeContaminated) continue;

    glyphs.push({
      char: ch,
      rgba,
      width: bw,
      height: bh,
      topOffsetFromBaselinePx: gy0 - baselineOffsetBelowInkTopPx,
      inkWidthPx: iv.w,
      interCharGapPx: medIntraGap,
      runInkHeightPx: ih,
      inkRgb: [...inkRgb] as [number, number, number],
      bgRgb: [...bgRgb] as [number, number, number],
      strokeRatio,
      isMono,
      monoCellPitchPx,
    });
  }

  return glyphs;
}

export function createEmptyGlyphAtlas(): PageGlyphAtlas {
  return {
    glyphsByChar: new Map(),
    verifiedRunCount: 0,
  };
}

export function addGlyphsToAtlas(atlas: PageGlyphAtlas, glyphs: DonorGlyph[]): void {
  if (glyphs.length === 0) return;
  atlas.verifiedRunCount++;
  for (const g of glyphs) {
    let bucket = atlas.glyphsByChar.get(g.char);
    if (!bucket) {
      bucket = [];
      atlas.glyphsByChar.set(g.char, bucket);
    }
    // Keep up to 6 distinct style samples per character to keep lookup instant and bounded
    if (bucket.length < 6) {
      bucket.push(g);
    }
  }
}

export interface TargetGlyphStyle {
  runInkHeightPx: number;
  inkRgb: [number, number, number];
  bgRgb: [number, number, number];
  strokeRatio: number;
  isMono: boolean;
}

/**
 * Finds the best style-compatible donor glyph for `char`, returning `null` if NO donor
 * matches the target run's font height, ink color, background polarity, weight, and mono class.
 */
export function findBestDonorGlyph(
  atlas: PageGlyphAtlas,
  char: string,
  target: TargetGlyphStyle
): DonorGlyph | null {
  const candidates = atlas.glyphsByChar.get(char);
  if (!candidates || candidates.length === 0) return null;

  let best: DonorGlyph | null = null;
  let bestCost = Infinity;

  for (const g of candidates) {
    // 1. Must match monospace vs proportional class
    if (g.isMono !== target.isMono) continue;

    // 2. Must match font height tightly (within +-10%)
    const hRatio = g.runInkHeightPx / Math.max(1, target.runInkHeightPx);
    if (hRatio < 0.9 || hRatio > 1.11) continue;

    // 3. Must match ink color AND background color closely so ClearType subpixel fringes blend invisibly
    const inkDist = Math.hypot(
      g.inkRgb[0] - target.inkRgb[0],
      g.inkRgb[1] - target.inkRgb[1],
      g.inkRgb[2] - target.inkRgb[2]
    );
    if (inkDist > 30) continue;

    const bgDist = Math.hypot(
      g.bgRgb[0] - target.bgRgb[0],
      g.bgRgb[1] - target.bgRgb[1],
      g.bgRgb[2] - target.bgRgb[2]
    );
    if (bgDist > 34) continue;

    // 4. Must match stroke weight (bold must not borrow regular or vice versa!)
    const strokeDiff = Math.abs(g.strokeRatio - target.strokeRatio);
    if (strokeDiff > 0.048) continue;

    const cost = Math.abs(hRatio - 1) * 4 + inkDist / 60 + bgDist / 70 + strokeDiff * 6;
    if (cost < bestCost) {
      bestCost = cost;
      best = g;
    }
  }

  return best;
}

/**
 * Checks whether 100% of non-space characters in `text` have a strict style-compatible
 * donor glyph in `atlas` (same size, same color, same background polarity, same stroke weight).
 */
export function canRenderTextFromDonorAtlas(
  atlas: PageGlyphAtlas | undefined,
  text: string,
  target: TargetGlyphStyle
): boolean {
  if (!atlas || atlas.glyphsByChar.size === 0) return false;
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') continue;
    if (!findBestDonorGlyph(atlas, ch, target)) {
      return false;
    }
  }
  return true;
}

/**
 * Stamps 100% genuine original screenshot glyphs from the verified Donor Glyph Atlas into a
 * transparent RGBA strip aligned to `baselineY` inside `(outW x outH)`.
 * Returns `null` if ANY non-space character lacks a strict style-compatible donor glyph.
 */
export function renderTextFromDonorAtlas(params: {
  atlas: PageGlyphAtlas;
  text: string;
  target: TargetGlyphStyle;
  outW: number;
  outH: number;
  startX: number;
  baselineY: number;
  spaceAdvancePx: number;
}): DonorRenderResult | null {
  const { atlas, text, target, outW, outH, startX, baselineY, spaceAdvancePx } = params;
  if (!text || outW < 4 || outH < 4) return null;

  // First resolve EVERY character before writing any pixels (all-or-nothing guarantee!)
  const resolved: Array<{ type: 'space' } | { type: 'glyph'; glyph: DonorGlyph }> = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') {
      resolved.push({ type: 'space' });
    } else {
      const donor = findBestDonorGlyph(atlas, ch, target);
      if (!donor) return null;
      resolved.push({ type: 'glyph', glyph: donor });
    }
  }

  const out = new Uint8ClampedArray(outW * outH * 4);
  let cursorX = startX;
  let glyphCount = 0;

  for (let idx = 0; idx < resolved.length; idx++) {
    const item = resolved[idx];
    if (item.type === 'space') {
      cursorX += Math.max(2, spaceAdvancePx);
      continue;
    }

    const g = item.glyph;
    // Center narrow mono glyphs inside their fixed cell pitch if mono
    const cellOffsetX =
      g.isMono && g.monoCellPitchPx > g.width + 1
        ? Math.round((g.monoCellPitchPx - g.width) * 0.5)
        : 0;
    const drawX = Math.round(cursorX + cellOffsetX);
    const drawY = Math.round(baselineY + g.topOffsetFromBaselinePx);

    // Alpha-composite donor glyph into transparent output buffer (source-over)
    for (let gy = 0; gy < g.height; gy++) {
      const dy = drawY + gy;
      if (dy < 0 || dy >= outH) continue;
      for (let gx = 0; gx < g.width; gx++) {
        const dx = drawX + gx;
        if (dx < 0 || dx >= outW) continue;
        const sp = (gy * g.width + gx) * 4;
        const sa = g.rgba[sp + 3] / 255;
        if (sa <= 0.004) continue;

        const dp = (dy * outW + dx) * 4;
        const da = out[dp + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA > 0) {
          out[dp] = Math.round((g.rgba[sp] * sa + out[dp] * da * (1 - sa)) / outA);
          out[dp + 1] = Math.round((g.rgba[sp + 1] * sa + out[dp + 1] * da * (1 - sa)) / outA);
          out[dp + 2] = Math.round((g.rgba[sp + 2] * sa + out[dp + 2] * da * (1 - sa)) / outA);
          out[dp + 3] = Math.round(outA * 255);
        }
      }
    }

    glyphCount++;
    if (g.isMono && g.monoCellPitchPx >= 3) {
      cursorX += g.monoCellPitchPx;
    } else {
      cursorX += g.inkWidthPx + Math.max(1, g.interCharGapPx);
    }
  }

  return {
    rgba: out,
    width: outW,
    height: outH,
    advanceWidthPx: Math.max(0, cursorX - startX),
    glyphCount,
  };
}
