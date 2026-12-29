import type { ExtractedTextRun, NormalizedRect } from './types';
import { stripPdfFontSubsetPrefix } from './textLayout';

const LIST_OR_HEADING_PREFIX_RE =
  /^(?:[•▪◦‣▸–—✓✔☐☑]|[-*+]\s+|(?:\d{1,3}[.)]|[A-Za-z][.)]|\(\d{1,3}\)|\([A-Za-z]\)|[IVXLCDM]{1,4}\.)\s+)/;

/**
 * Joins wrapped paragraph lines into flowing prose so inserting or deleting words
 * reflows naturally inside the paragraph's column bounds.
 * Removes soft word-break hyphens ("docu-" + "ment" -> "document") while preserving
 * compound hyphens followed by uppercase or digits.
 */
export function joinParagraphLines(lines: string[]): string {
  let out = '';
  for (const raw of lines) {
    const part = raw.trim();
    if (!part) continue;
    if (!out) {
      out = part;
      continue;
    }
    if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(part)) {
      out = out.slice(0, -1) + part;
    } else {
      out = `${out} ${part}`;
    }
  }
  return out;
}

/**
 * Returns true if a line begins with a bullet, checkbox symbol, or numbered item prefix
 * (e.g. "1. Scope...", "• Item", "(a) Clause") so it starts its own block instead of
 * merging into the line above it.
 */
export function isLikelyListOrHeadingLine(text: string): boolean {
  return LIST_OR_HEADING_PREFIX_RE.test(text.trim());
}

/**
 * Returns true if any other run shares the same horizontal row band as `target` while
 * sitting in a separate column (e.g. invoice tables, key-value rows, multi-column headers,
 * side-by-side signature blocks). Such tabular/multi-column runs must stay single-line.
 */
export function hasHorizontalSiblingOnSameRow(
  target: ExtractedTextRun,
  allRuns: ExtractedTextRun[]
): boolean {
  const tTop = target.rect.y;
  const tBottom = target.rect.y + target.rect.h;
  const tMidY = tTop + target.rect.h * 0.5;
  const tLeft = target.rect.x;
  const tRight = target.rect.x + target.rect.w;

  for (const other of allRuns) {
    if (other.id === target.id) continue;
    const oTop = other.rect.y;
    const oBottom = other.rect.y + other.rect.h;
    const oMidY = oTop + other.rect.h * 0.5;

    const yOverlap = Math.min(tBottom, oBottom) - Math.max(tTop, oTop);
    const minH = Math.max(1e-5, Math.min(target.rect.h, other.rect.h));
    const maxH = Math.max(target.rect.h, other.rect.h);
    const sameRow = yOverlap >= minH * 0.4 || Math.abs(tMidY - oMidY) <= maxH * 0.5;
    if (!sameRow) continue;

    const oLeft = other.rect.x;
    const oRight = other.rect.x + other.rect.w;
    const disjointHoriz = oLeft >= tRight - 0.004 || tLeft >= oRight - 0.004;
    if (disjointHoriz) {
      return true;
    }
  }
  return false;
}

function getRunBaselineYPt(run: ExtractedTextRun, pageHeightPt: number): number {
  const normBase =
    run.baselineY !== undefined
      ? run.baselineY
      : run.rect.y + run.rect.h * (run.ascentRatio ?? 0.85);
  return normBase * pageHeightPt;
}

function normalizedFontKey(run: ExtractedTextRun): string {
  const raw = stripPdfFontSubsetPrefix(run.rawFontName).toLowerCase();
  if (raw) return raw;
  return `${run.fontFamily ?? 'sans'}|${run.fontWeight ?? 'normal'}|${run.fontStyle ?? 'normal'}`;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

interface ParagraphGroupAccumulator {
  lines: ExtractedTextRun[];
  stepsPt: number[];
  marginLeftX: number;
  maxWidth: number;
}

function canAppendLineToParagraph(params: {
  group: ParagraphGroupAccumulator;
  next: ExtractedTextRun;
  pageWidthPt: number;
  pageHeightPt: number;
}): { ok: boolean; stepPt: number; nextMarginLeftX: number } {
  const { group, next, pageWidthPt, pageHeightPt } = params;
  const prev = group.lines[group.lines.length - 1];
  const first = group.lines[0];

  // 1. Typography match: same font, weight, italic style, color, and body-range size
  const fontSizePt = Math.max(4, first.fontSizePt);
  if (fontSizePt > 20 || next.fontSizePt > 20) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if (Math.abs(next.fontSizePt - prev.fontSizePt) > Math.max(0.6, prev.fontSizePt * 0.08)) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if ((next.fontFamily ?? 'sans') !== (prev.fontFamily ?? 'sans')) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if ((next.fontWeight ?? 'normal') !== (prev.fontWeight ?? 'normal')) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if ((next.fontStyle ?? 'normal') !== (prev.fontStyle ?? 'normal')) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if (prev.rawFontName && next.rawFontName && normalizedFontKey(prev) !== normalizedFontKey(next)) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if (prev.color && next.color && prev.color.toLowerCase() !== next.color.toLowerCase()) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }

  // 2. Vertical baseline-to-baseline leading check (reject double-spaced paragraph breaks)
  const prevBaseY = getRunBaselineYPt(prev, pageHeightPt);
  const nextBaseY = getRunBaselineYPt(next, pageHeightPt);
  const stepPt = nextBaseY - prevBaseY;
  if (stepPt < fontSizePt * 0.92 || stepPt > fontSizePt * 2.05) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if (group.stepsPt.length > 0) {
    const establishedLeading = computeMedian(group.stepsPt);
    if (Math.abs(stepPt - establishedLeading) > Math.max(2.4, establishedLeading * 0.28)) {
      return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
    }
  }

  // 3. List item, numbered heading, and colon-label guards
  if (isLikelyListOrHeadingLine(next.text)) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  if (group.lines.length === 1 && isLikelyListOrHeadingLine(prev.text)) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }
  const prevTrimmed = prev.text.trim();
  if (prevTrimmed.endsWith(':')) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }

  // 4. Horizontal overlap sanity (reject completely disjoint columns)
  const prevLeft = prev.rect.x;
  const prevRight = prev.rect.x + prev.rect.w;
  const nextLeft = next.rect.x;
  const nextRight = next.rect.x + next.rect.w;
  const hOverlap = Math.min(prevRight, nextRight) - Math.max(prevLeft, nextLeft);
  if (hOverlap < Math.min(prev.rect.w, next.rect.w) * 0.35) {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }

  // 5. Left-edge alignment (including classic first-line paragraph indent)
  const leftDiffPt = (nextLeft - group.marginLeftX) * pageWidthPt;
  const alignTolPt = Math.max(4.5, fontSizePt * 0.45);
  let nextMarginLeftX = group.marginLeftX;
  let isFirstLineIndent = false;

  if (Math.abs(leftDiffPt) <= alignTolPt) {
    nextMarginLeftX = group.marginLeftX;
  } else if (
    group.lines.length === 1 &&
    leftDiffPt < -fontSizePt * 0.6 &&
    leftDiffPt >= -fontSizePt * 3.6 &&
    prevRight >= nextRight - (fontSizePt * 5) / Math.max(1, pageWidthPt)
  ) {
    // Line 0 had a first-line indent to the right of Line 1's left margin
    isFirstLineIndent = true;
    nextMarginLeftX = nextLeft;
  } else {
    return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
  }

  // 6. Short-line / paragraph-end guard: a noticeably short previous line ends the paragraph
  const refWidth = Math.max(group.maxWidth, next.rect.w);
  const endsSentence = /[.!?]["'”’)]?$/.test(prevTrimmed);

  if (group.lines.length >= 2) {
    if (prev.rect.w < group.maxWidth * 0.78) {
      return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
    }
    if (endsSentence && prev.rect.w < group.maxWidth * 0.86) {
      return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
    }
  } else if (!isFirstLineIndent) {
    // 2-line candidate: reject if line 0 is a short heading/label above a much wider body line
    if (prev.rect.w < next.rect.w * 0.72) {
      return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
    }
    if (endsSentence && prev.rect.w < refWidth * 0.84) {
      return { ok: false, stepPt: 0, nextMarginLeftX: group.marginLeftX };
    }
  }

  return { ok: true, stepPt, nextMarginLeftX };
}

/**
 * Merges adjacent native PDF body lines into single editable multi-line paragraph blocks
 * while strictly preserving single-line headings, tables, key-value columns, list items,
 * footers, and OCR screenshot runs.
 *
 * Keeps the original `textRuns` array untouched so Find & Batch Redact and format exporters
 * continue operating on exact line bounds, while Edit Text lets users edit whole paragraphs
 * with natural word-wrapping and exact PDF line-height preservation.
 */
export function groupNativeRunsIntoParagraphs(
  runs: ExtractedTextRun[],
  pageWidthPt: number,
  pageHeightPt: number
): ExtractedTextRun[] {
  if (runs.length <= 1) return runs;

  const safeW = Math.max(120, pageWidthPt);
  const safeH = Math.max(120, pageHeightPt);

  // Separate OCR runs (kept untouched) from native PDF runs
  const ocrRuns: ExtractedTextRun[] = [];
  const nativeRuns: ExtractedTextRun[] = [];
  for (const r of runs) {
    if (r.id.startsWith('ocr-run-')) ocrRuns.push(r);
    else nativeRuns.push(r);
  }
  if (nativeRuns.length <= 1) return runs;

  // Pre-compute tabular/multi-column flags across all native runs on the page
  const tabularIds = new Set<string>();
  for (const r of nativeRuns) {
    if (hasHorizontalSiblingOnSameRow(r, nativeRuns)) {
      tabularIds.add(r.id);
    }
  }

  // Sort native runs top-to-bottom, left-to-right for deterministic grouping
  const sorted = [...nativeRuns].sort((a, b) => {
    const tol = Math.max(a.rect.h, b.rect.h) * 0.45;
    if (Math.abs(a.rect.y - b.rect.y) > tol) return a.rect.y - b.rect.y;
    return a.rect.x - b.rect.x;
  });

  const groups: ParagraphGroupAccumulator[] = [];

  for (const run of sorted) {
    const isTabular = tabularIds.has(run.id);
    const prevGroup = groups[groups.length - 1];

    if (!isTabular && prevGroup && !tabularIds.has(prevGroup.lines[0].id)) {
      const check = canAppendLineToParagraph({
        group: prevGroup,
        next: run,
        pageWidthPt: safeW,
        pageHeightPt: safeH,
      });
      if (check.ok) {
        prevGroup.lines.push(run);
        prevGroup.stepsPt.push(check.stepPt);
        prevGroup.marginLeftX = check.nextMarginLeftX;
        prevGroup.maxWidth = Math.max(prevGroup.maxWidth, run.rect.w);
        continue;
      }
    }

    groups.push({
      lines: [run],
      stepsPt: [],
      marginLeftX: run.rect.x,
      maxWidth: run.rect.w,
    });
  }

  const mergedNative: ExtractedTextRun[] = groups.map((g) => {
    if (g.lines.length === 1) {
      return g.lines[0];
    }

    const first = g.lines[0];
    let minLeft = first.rect.x;
    let minTop = first.rect.y;
    let maxRight = first.rect.x + first.rect.w;
    let maxBottom = first.rect.y + first.rect.h;

    for (let i = 1; i < g.lines.length; i += 1) {
      const r = g.lines[i].rect;
      minLeft = Math.min(minLeft, r.x);
      minTop = Math.min(minTop, r.y);
      maxRight = Math.max(maxRight, r.x + r.w);
      maxBottom = Math.max(maxBottom, r.y + r.h);
    }

    const unionRect: NormalizedRect = {
      x: minLeft,
      y: minTop,
      w: Math.min(1 - minLeft, maxRight - minLeft),
      h: Math.min(1 - minTop, maxBottom - minTop),
    };

    const medianStepPt = computeMedian(g.stepsPt);
    const rawRatio = medianStepPt / Math.max(4, first.fontSizePt);
    const lineHeightRatio = Math.round(Math.max(1.05, Math.min(2.2, rawRatio)) * 1000) / 1000;

    return {
      ...first,
      id: `${first.id}__p${g.lines.length}`,
      text: joinParagraphLines(g.lines.map((l) => l.text)),
      rect: unionRect,
      lineCount: g.lines.length,
      lineHeightRatio,
      firstLineText: first.text,
      firstLineWidthPt: first.rect.w * safeW,
      sourceRunIds: g.lines.map((l) => l.id),
    };
  });

  return [...mergedNative, ...ocrRuns];
}

function parseOptionalHexRgb(hex?: string): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) return null;
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface OcrParagraphAccumulator {
  lines: ExtractedTextRun[];
  stepsNorm: number[];
  heightsNorm: number[];
  marginLeftX: number;
  centerSumX: number;
  marginRightX: number;
  maxWidth: number;
  alignMode: 'left' | 'center' | 'right';
}

function canAppendOcrLineToParagraph(params: {
  group: OcrParagraphAccumulator;
  next: ExtractedTextRun;
  pageWidthPt: number;
  pageHeightPt: number;
}): {
  ok: boolean;
  stepNorm: number;
  nextMarginLeftX: number;
  nextMarginRightX: number;
  nextAlignMode: 'left' | 'center' | 'right';
} {
  const { group, next, pageWidthPt, pageHeightPt } = params;
  const prev = group.lines[group.lines.length - 1];
  const first = group.lines[0];
  const reject = {
    ok: false,
    stepNorm: 0,
    nextMarginLeftX: group.marginLeftX,
    nextMarginRightX: group.marginRightX,
    nextAlignMode: group.alignMode,
  };

  // 1. Reject display headlines / hero titles (keep body/UI paragraphs <= 26pt)
  const firstSize = Math.max(4, first.fontSizePt);
  if (firstSize > 26 || next.fontSizePt > 26) return reject;

  // 2. OCR box-height & font-size consistency (strict enough to prevent 24-28px headings from swallowing 16-18px body text!)
  const medianH = computeMedian(group.heightsNorm);
  if (Math.abs(next.rect.h - medianH) > Math.max(medianH * 0.18, 2.5 / pageHeightPt)) {
    return reject;
  }
  if (Math.abs(next.fontSizePt - prev.fontSizePt) > Math.max(1.8, prev.fontSizePt * 0.15)) {
    return reject;
  }

  // 3. Ink color continuity (prevents dark title + muted gray subtitle from merging)
  const prevRgb = parseOptionalHexRgb(prev.color);
  const nextRgb = parseOptionalHexRgb(next.color);
  if (prevRgb && nextRgb) {
    const colorDist = Math.hypot(
      prevRgb[0] - nextRgb[0],
      prevRgb[1] - nextRgb[1],
      prevRgb[2] - nextRgb[2]
    );
    if (colorDist > 48) return reject;
  }

  // 4. Vertical center-to-center step (robust against descenders in DBNet boxes)
  const prevMidY = prev.rect.y + prev.rect.h * 0.5;
  const nextMidY = next.rect.y + next.rect.h * 0.5;
  const stepNorm = nextMidY - prevMidY;
  if (stepNorm < medianH * 0.96 || stepNorm > medianH * 2.2) return reject;

  if (group.stepsNorm.length > 0) {
    const establishedStep = computeMedian(group.stepsNorm);
    if (Math.abs(stepNorm - establishedStep) > Math.max(establishedStep * 0.26, 3.2 / pageHeightPt)) {
      return reject;
    }
  }

  // 5. List item, numbered heading, and colon-label guards
  if (isLikelyListOrHeadingLine(next.text)) return reject;
  if (group.lines.length === 1 && isLikelyListOrHeadingLine(prev.text)) return reject;
  const prevTrimmed = prev.text.trim();
  const nextTrimmed = next.text.trim();
  if (prevTrimmed.endsWith(':')) return reject;

  // 6. Protect stacked short UI nav links / button stacks (<= 2 words on both lines and narrow)
  const prevWordCount = prevTrimmed.split(/\s+/).filter(Boolean).length;
  const nextWordCount = nextTrimmed.split(/\s+/).filter(Boolean).length;
  if (prevWordCount <= 2 && nextWordCount <= 2 && prev.rect.w < 0.22 && next.rect.w < 0.22) {
    return reject;
  }

  // 7. Horizontal overlap sanity
  const prevLeft = prev.rect.x;
  const prevRight = prev.rect.x + prev.rect.w;
  const nextLeft = next.rect.x;
  const nextRight = next.rect.x + next.rect.w;
  const hOverlap = Math.min(prevRight, nextRight) - Math.max(prevLeft, nextLeft);
  if (hOverlap < Math.min(prev.rect.w, next.rect.w) * 0.35) return reject;

  // 8. Alignment continuity (left-aligned, centered modal/hero paragraph, OR right-aligned!)
  const alignTolPt = Math.max(6, firstSize * 0.65);
  const leftDiffPt = Math.abs(nextLeft - group.marginLeftX) * pageWidthPt;
  const rightDiffPt = Math.abs(nextRight - group.marginRightX) * pageWidthPt;
  const groupCenterX = group.centerSumX / group.lines.length;
  const nextCenterX = nextLeft + next.rect.w * 0.5;
  const centerDiffPt = Math.abs(nextCenterX - groupCenterX) * pageWidthPt;

  let nextAlignMode: 'left' | 'center' | 'right' = group.alignMode;
  let nextMarginLeftX = group.marginLeftX;
  let nextMarginRightX = group.marginRightX;

  if (group.lines.length === 1) {
    // Decide alignment mode from the first pair of lines
    if (leftDiffPt <= alignTolPt) {
      nextAlignMode = 'left';
      nextMarginLeftX = Math.min(group.marginLeftX, nextLeft);
    } else if (centerDiffPt <= alignTolPt) {
      nextAlignMode = 'center';
      nextMarginLeftX = Math.min(group.marginLeftX, nextLeft);
      nextMarginRightX = Math.max(group.marginRightX, nextRight);
    } else if (rightDiffPt <= alignTolPt) {
      nextAlignMode = 'right';
      nextMarginRightX = Math.max(group.marginRightX, nextRight);
    } else {
      return reject;
    }
  } else if (group.alignMode === 'left') {
    if (leftDiffPt > alignTolPt) return reject;
  } else if (group.alignMode === 'center') {
    if (centerDiffPt > alignTolPt * 1.25) return reject;
    nextMarginLeftX = Math.min(group.marginLeftX, nextLeft);
    nextMarginRightX = Math.max(group.marginRightX, nextRight);
  } else if (group.alignMode === 'right') {
    if (rightDiffPt > alignTolPt) return reject;
  }

  // 9. Short-line / paragraph-end guard
  const refWidth = Math.max(group.maxWidth, next.rect.w);
  const endsSentence = /[.!?]["'”’)]?$/.test(prevTrimmed);

  if (group.lines.length >= 2) {
    if (prev.rect.w < group.maxWidth * 0.72) return reject;
    if (endsSentence && prev.rect.w < group.maxWidth * 0.82) return reject;
  } else {
    // Reject when Line 0 is noticeably narrower than Line 1 (classic short Heading / Title above a full-width body line!)
    if (prev.rect.w < next.rect.w * 0.80) return reject;
    if (endsSentence && prev.rect.w < refWidth * 0.82) return reject;
  }

  return {
    ok: true,
    stepNorm,
    nextMarginLeftX,
    nextMarginRightX,
    nextAlignMode,
  };
}

/**
 * Merges adjacent multi-line screenshot OCR body lines (chat bubbles, email bodies, card descriptions,
 * modal paragraphs) into cohesive reflowable paragraph blocks while protecting invoice tables,
 * stacked buttons/nav items, headings, and multi-color caption pairs.
 */
export function groupOcrRunsIntoParagraphs(
  runs: ExtractedTextRun[],
  pageWidthPt: number,
  pageHeightPt: number
): ExtractedTextRun[] {
  if (runs.length <= 1) return runs;

  const safeW = Math.max(120, pageWidthPt);
  const safeH = Math.max(120, pageHeightPt);

  const ocrRuns: ExtractedTextRun[] = [];
  const otherRuns: ExtractedTextRun[] = [];
  for (const r of runs) {
    if (r.id.startsWith('ocr-run-')) ocrRuns.push(r);
    else otherRuns.push(r);
  }
  if (ocrRuns.length <= 1) return runs;

  const tabularIds = new Set<string>();
  for (const r of ocrRuns) {
    if (hasHorizontalSiblingOnSameRow(r, ocrRuns)) {
      tabularIds.add(r.id);
    }
  }

  const sorted = [...ocrRuns].sort((a, b) => {
    const tol = Math.max(a.rect.h, b.rect.h) * 0.45;
    if (Math.abs(a.rect.y - b.rect.y) > tol) return a.rect.y - b.rect.y;
    return a.rect.x - b.rect.x;
  });

  const groups: OcrParagraphAccumulator[] = [];

  for (const run of sorted) {
    const isTabular = tabularIds.has(run.id);
    const prevGroup = groups[groups.length - 1];

    if (!isTabular && prevGroup && !tabularIds.has(prevGroup.lines[0].id)) {
      const check = canAppendOcrLineToParagraph({
        group: prevGroup,
        next: run,
        pageWidthPt: safeW,
        pageHeightPt: safeH,
      });
      if (check.ok) {
        prevGroup.lines.push(run);
        prevGroup.stepsNorm.push(check.stepNorm);
        prevGroup.heightsNorm.push(run.rect.h);
        prevGroup.marginLeftX = check.nextMarginLeftX;
        prevGroup.marginRightX = check.nextMarginRightX;
        prevGroup.centerSumX += run.rect.x + run.rect.w * 0.5;
        prevGroup.maxWidth = Math.max(prevGroup.maxWidth, run.rect.w);
        prevGroup.alignMode = check.nextAlignMode;
        continue;
      }
    }

    groups.push({
      lines: [run],
      stepsNorm: [],
      heightsNorm: [run.rect.h],
      marginLeftX: run.rect.x,
      centerSumX: run.rect.x + run.rect.w * 0.5,
      marginRightX: run.rect.x + run.rect.w,
      maxWidth: run.rect.w,
      alignMode: 'left',
    });
  }

  const mergedOcr: ExtractedTextRun[] = groups.map((g) => {
    if (g.lines.length === 1) return g.lines[0];

    const first = g.lines[0];
    let minLeft = first.rect.x;
    let minTop = first.rect.y;
    let maxRight = first.rect.x + first.rect.w;
    let maxBottom = first.rect.y + first.rect.h;

    for (let i = 1; i < g.lines.length; i += 1) {
      const r = g.lines[i].rect;
      minLeft = Math.min(minLeft, r.x);
      minTop = Math.min(minTop, r.y);
      maxRight = Math.max(maxRight, r.x + r.w);
      maxBottom = Math.max(maxBottom, r.y + r.h);
    }

    const unionRect: NormalizedRect = {
      x: minLeft,
      y: minTop,
      w: Math.min(1 - minLeft, maxRight - minLeft),
      h: Math.min(1 - minTop, maxBottom - minTop),
    };

    const medianStepPt = computeMedian(g.stepsNorm) * safeH;
    const rawRatio = medianStepPt / Math.max(4, first.fontSizePt);
    const lineHeightRatio = Math.round(Math.max(1.08, Math.min(2.15, rawRatio)) * 1000) / 1000;

    return {
      ...first,
      id: `${first.id}__p${g.lines.length}`,
      text: joinParagraphLines(g.lines.map((l) => l.text)),
      rect: unionRect,
      lineCount: g.lines.length,
      lineHeightRatio,
      firstLineText: first.text,
      firstLineWidthPt: first.rect.w * safeW,
      sourceRunIds: g.lines.map((l) => l.id),
      sourceLineRects: g.lines.map((l) => ({ ...l.rect })),
      detectedTextAlign: g.alignMode,
    };
  });

  return [...otherRuns, ...mergedOcr];
}

/**
 * Convenience pipeline that groups both native PDF body paragraphs AND screenshot OCR paragraphs
 * while keeping tables, headings, buttons, and single-line items cleanly separated.
 */
export function groupAllEditableRunsIntoParagraphs(
  runs: ExtractedTextRun[],
  pageWidthPt: number,
  pageHeightPt: number
): ExtractedTextRun[] {
  const nativeGrouped = groupNativeRunsIntoParagraphs(runs, pageWidthPt, pageHeightPt);
  return groupOcrRunsIntoParagraphs(nativeGrouped, pageWidthPt, pageHeightPt);
}

