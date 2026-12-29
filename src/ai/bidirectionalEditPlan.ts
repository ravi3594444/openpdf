export interface BidirectionalEditPlan {
  /** 'none' = full line redraw; 'pure-deletion' = zero synthetic glyphs; 'partial-replace' = keep P and/or S original pixels */
  mode: 'none' | 'pure-deletion' | 'partial-replace';
  preservedPrefix: string;
  removedMiddle: string;
  replacementMiddle: string;
  preservedSuffix: string;
  /** Ink-local X (in [0..inkW]) where untouched prefix ends (0 if no prefix preserved) */
  prefixEndInkX: number;
  /** Ink-local X (in [0..inkW]) where untouched suffix starts (inkW if no suffix preserved) */
  suffixStartInkX: number;
  /** Whether left prefix pixels should remain untouched directly on canvas */
  keepPrefix: boolean;
  /** Whether right suffix pixels should be transplanted cleanly from sourceCrop */
  keepSuffix: boolean;
}

/**
 * Finds the nearest zero-ink column within searchRadius around estX,
 * returning the center of that clean gap (or -1 if no clean zero-ink gap exists).
 */
function findNearestCleanZeroGap(
  inkColHasInk: Uint8Array,
  estX: number,
  minX: number,
  maxX: number,
  searchRadius: number,
  bias: 'center' | 'right-half' | 'left-half'
): number {
  const inkW = inkColHasInk.length;
  const lo = Math.max(1, minX, estX - searchRadius);
  const hi = Math.min(inkW - 2, maxX, estX + searchRadius);

  let bestGapX = -1;
  let bestDist = Infinity;
  for (let x = lo; x <= hi; x++) {
    if (inkColHasInk[x] === 0) {
      const dist = Math.abs(x - estX);
      if (dist < bestDist) {
        bestDist = dist;
        bestGapX = x;
      }
    }
  }
  if (bestGapX < 1) return -1;

  let gapStart = bestGapX;
  let gapEnd = bestGapX;
  while (gapStart > 1 && inkColHasInk[gapStart - 1] === 0) gapStart--;
  while (gapEnd < inkW - 2 && inkColHasInk[gapEnd + 1] === 0) gapEnd++;

  if (bias === 'right-half') {
    return Math.min(gapEnd, Math.ceil((gapStart + gapEnd) / 2));
  }
  if (bias === 'left-half') {
    return Math.max(gapStart, Math.floor((gapStart + gapEnd) / 2));
  }
  return Math.round((gapStart + gapEnd) / 2);
}

/**
 * Computes a pure, deterministic bidirectional pixel-preservation plan for single-line screenshot edits.
 *
 * Splits `originalText` into `[P, oldMid, S]` and `newText` into `[P, newMid, S]`:
 * - Pure deletions (start, middle, OR end of line): `newMid === ''` -> ZERO synthetic glyphs rendered;
 *   100% of remaining characters are genuine untouched screenshot pixels!
 * - Partial replacements ("10.4 / 167.1 GB" -> "24.8 / 167.1 GB" or
 *   "Python 3 Google Compute Engine backend (GPU)" -> "Python 3 Google Cloud Engine backend (GPU)"):
 *   preserves BOTH untouched left prefix `P` AND untouched right suffix `S` as genuine original
 *   screenshot pixels, synthesizing ONLY the changed middle substring `newMid`!
 */
export function computeBidirectionalEditPlan(params: {
  originalText: string;
  newText: string;
  /** Fraction [0..1] of original rendered width occupied by common prefix P */
  prefixWidthRatio: number;
  /** Fraction [0..1] of original rendered width where common suffix S begins (1 if no suffix) */
  suffixStartWidthRatio: number;
  inkColHasInk: Uint8Array;
  matchedFontConfidence: number;
  isOriginAnchored: boolean;
  preserveUnchangedPixels: boolean;
  /** True when donor glyph atlas can render 100% of newMid from real screenshot pixels */
  hasExactDonorAtlasMatch?: boolean;
}): BidirectionalEditPlan {
  const {
    originalText,
    newText,
    prefixWidthRatio,
    suffixStartWidthRatio,
    inkColHasInk,
    matchedFontConfidence,
    isOriginAnchored,
    preserveUnchangedPixels,
    hasExactDonorAtlasMatch = false,
  } = params;

  const inkW = inkColHasInk.length;
  const fallback: BidirectionalEditPlan = {
    mode: 'none',
    preservedPrefix: '',
    removedMiddle: originalText,
    replacementMiddle: newText,
    preservedSuffix: '',
    prefixEndInkX: 0,
    suffixStartInkX: inkW,
    keepPrefix: false,
    keepSuffix: false,
  };

  if (
    !preserveUnchangedPixels ||
    !isOriginAnchored ||
    inkW < 12 ||
    !originalText ||
    !newText ||
    originalText === newText ||
    originalText.includes('\n') ||
    newText.includes('\n')
  ) {
    return fallback;
  }

  // 1. Longest common prefix
  const minLen = Math.min(originalText.length, newText.length);
  let prefixLen = 0;
  while (prefixLen < minLen && originalText[prefixLen] === newText[prefixLen]) {
    prefixLen++;
  }

  // 2. Longest common suffix (strictly non-overlapping with prefix!)
  let suffixLen = 0;
  const maxSuffixLen = minLen - prefixLen;
  while (
    suffixLen < maxSuffixLen &&
    originalText[originalText.length - 1 - suffixLen] === newText[newText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  // For replacements (not pure deletions and not pure append/prepend), snap prefix/suffix back to
  // a clean word/token boundary so we never slice inside an alphanumeric ID or word like
  // "TXN-904821" -> "TXN-998877" (splitting after "9" creates an ugly "9 98877" kerning seam!).
  const rawIsPureDeletion =
    prefixLen + suffixLen === newText.length && originalText.length > newText.length;
  const isPureAppend = prefixLen === originalText.length && suffixLen === 0;
  const isPurePrepend = suffixLen === originalText.length && prefixLen === 0;
  const isWordChar = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9]/.test(ch));

  if (!rawIsPureDeletion && !isPureAppend && !isPurePrepend) {
    if (
      prefixLen > 0 &&
      isWordChar(originalText[prefixLen - 1]) &&
      (isWordChar(originalText[prefixLen]) || isWordChar(newText[prefixLen]))
    ) {
      let snapped = prefixLen;
      while (snapped > 0 && isWordChar(originalText[snapped - 1])) {
        snapped--;
      }
      prefixLen = snapped;
    }

    if (
      suffixLen > 0 &&
      isWordChar(originalText[originalText.length - suffixLen]) &&
      (isWordChar(originalText[originalText.length - suffixLen - 1]) ||
        isWordChar(newText[newText.length - suffixLen - 1]))
    ) {
      let snapped = suffixLen;
      while (snapped > 0 && isWordChar(originalText[originalText.length - snapped])) {
        snapped--;
      }
      suffixLen = snapped;
    }
  }

  const rawPrefix = originalText.slice(0, prefixLen);
  const rawSuffix = suffixLen > 0 ? originalText.slice(originalText.length - suffixLen) : '';
  const removedMiddle = originalText.slice(prefixLen, originalText.length - suffixLen);
  const replacementMiddle = newText.slice(prefixLen, newText.length - suffixLen);

  const hasUsablePrefix = rawPrefix.trim().length >= 2;
  const hasUsableSuffix = rawSuffix.trim().length >= 2;

  if (!hasUsablePrefix && !hasUsableSuffix) {
    return fallback;
  }

  const isPureDeletion = replacementMiddle.length === 0 && removedMiddle.length > 0;
  const preservedCharCount = (hasUsablePrefix ? prefixLen : 0) + (hasUsableSuffix ? suffixLen : 0);
  const preservedFrac = preservedCharCount / Math.max(1, originalText.length);

  // Two-way quality gate:
  // - Pure deletions draw ZERO synthetic glyphs -> safe down to confidence >= 0.45.
  // - Exact donor-atlas replacements use genuine screenshot pixels -> safe down to confidence >= 0.45 and >= 25% preserved.
  // - Synthetic Canvas2D replacements require high confidence (>= 0.74) and meaningful untouched text (>= 35%)
  //   so we never create an ugly font-weight seam next to a mismatched Canvas2D word.
  if (isPureDeletion) {
    if (matchedFontConfidence < 0.45) return fallback;
  } else if (hasExactDonorAtlasMatch) {
    if (matchedFontConfidence < 0.45 || preservedFrac < 0.25) return fallback;
  } else {
    if (matchedFontConfidence < 0.74 || preservedFrac < 0.35) return fallback;
  }

  const searchRadius = Math.max(4, Math.min(30, Math.round(inkW * 0.085)));

  let keepPrefix = false;
  let prefixEndInkX = 0;
  if (hasUsablePrefix) {
    if (prefixLen === originalText.length && !hasUsableSuffix) {
      // Pure append (e.g. "Platform License" -> "Platform License Plus"):
      // 100% of original ink stays untouched; never search inward and clip the final letter!
      keepPrefix = true;
      prefixEndInkX = inkW;
    } else {
      const estPrefixX = Math.max(2, Math.min(inkW - 2, Math.round(prefixWidthRatio * inkW)));
      const found = findNearestCleanZeroGap(
        inkColHasInk,
        estPrefixX,
        2,
        inkW - 2,
        searchRadius,
        isPureDeletion ? 'right-half' : 'center'
      );
      if (found >= 2) {
        keepPrefix = true;
        prefixEndInkX = found;
      }
    }
  }

  let keepSuffix = false;
  let suffixStartInkX = inkW;
  if (hasUsableSuffix) {
    if (suffixLen === originalText.length && !keepPrefix) {
      // Pure prepend (e.g. "Platform License" -> "Enterprise Cloud Platform License"):
      // 100% of original ink shifts right cleanly starting at column 0; never clip the first letter!
      keepSuffix = true;
      suffixStartInkX = 0;
    } else {
      const estSuffixX = Math.max(2, Math.min(inkW - 2, Math.round(suffixStartWidthRatio * inkW)));
      const minAllowedSuffixX = keepPrefix ? prefixEndInkX + 2 : 2;
      const found = findNearestCleanZeroGap(
        inkColHasInk,
        estSuffixX,
        minAllowedSuffixX,
        inkW - 2,
        searchRadius,
        'left-half'
      );
      if (found >= minAllowedSuffixX && found <= inkW - 2) {
        keepSuffix = true;
        suffixStartInkX = found;
      }
    }
  }

  // If neither boundary landed on a clean zero-ink gap, fall back safely to full-line redraw
  if (!keepPrefix && !keepSuffix) {
    return fallback;
  }

  // Re-evaluate final removed/replacement strings if only one side snapped cleanly
  const finalPrefix = keepPrefix ? rawPrefix : '';
  const finalSuffix = keepSuffix ? rawSuffix : '';
  const finalRemoved = originalText.slice(
    finalPrefix.length,
    originalText.length - finalSuffix.length
  );
  const finalReplacement = newText.slice(
    finalPrefix.length,
    newText.length - finalSuffix.length
  );

  // If one side failed to snap cleanly, make sure we still meet the preserved fraction gate
  const finalPreservedFrac =
    (finalPrefix.length + finalSuffix.length) / Math.max(1, originalText.length);
  const finalIsPureDeletion = finalReplacement.length === 0 && finalRemoved.length > 0;
  if (!finalIsPureDeletion && !hasExactDonorAtlasMatch && finalPreservedFrac < 0.32) {
    return fallback;
  }

  return {
    mode: finalIsPureDeletion ? 'pure-deletion' : 'partial-replace',
    preservedPrefix: finalPrefix,
    removedMiddle: finalRemoved,
    replacementMiddle: finalReplacement,
    preservedSuffix: finalSuffix,
    prefixEndInkX: keepPrefix ? prefixEndInkX : 0,
    suffixStartInkX: keepSuffix ? suffixStartInkX : inkW,
    keepPrefix,
    keepSuffix,
  };
}
