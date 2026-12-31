import type { ExtractedTextRun, NormalizedRect, PdfAnnotation } from './types';

export type MeasureTextWidthPtFn = (text: string) => number;

export interface VisualLineSpan {
  /** Exact start character index in the full string */
  start: number;
  /** Exact exclusive end character index in the full string */
  end: number;
  /** Rendered text of this visual line (excluding trailing newline) */
  text: string;
}

export interface EditableFlowBlock {
  id: string;
  rect: NormalizedRect;
  text: string;
  source: 'annotation' | 'run';
  annotation?: PdfAnnotation;
  run?: ExtractedTextRun;
}

export interface ColumnReflowPlan {
  updates: Array<{ id: string; patch: Partial<PdfAnnotation> }>;
  promoteRuns: Array<{
    run: ExtractedTextRun;
    targetY: number;
    reflowedByAnnotationId: string;
  }>;
  removeIds: string[];
}

const DEFAULT_AVG_CHAR_RATIO = 0.54;

function makeFallbackMeasurer(fontSizePt: number): MeasureTextWidthPtFn {
  const safeSize = Math.max(4, fontSizePt || 12);
  return (str: string) => {
    let w = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === ' ') w += safeSize * 0.28;
      else if (/[ilI1.,:;!|']/.test(ch)) w += safeSize * 0.28;
      else if (/[mwMW@]/.test(ch)) w += safeSize * 0.82;
      else if (/[A-Z]/.test(ch)) w += safeSize * 0.64;
      else w += safeSize * DEFAULT_AVG_CHAR_RATIO;
    }
    return w;
  };
}

/**
 * Splits a string into visual wrapped line spans matching word-wrap inside `maxWidthPt`,
 * preserving exact `[start, end)` character offsets into the original string.
 */
export function computeVisualWrappedLineSpans(
  text: string,
  maxWidthPt: number,
  measureWidthPt: MeasureTextWidthPtFn
): VisualLineSpan[] {
  if (!text) {
    return [{ start: 0, end: 0, text: '' }];
  }

  const safeMaxW = Math.max(12, maxWidthPt);
  const lines: VisualLineSpan[] = [];
  let cursor = 0;

  while (cursor <= text.length) {
    const nlIdx = text.indexOf('\n', cursor);
    const paraEnd = nlIdx === -1 ? text.length : nlIdx;
    const paraText = text.slice(cursor, paraEnd);

    if (paraText.length === 0) {
      lines.push({ start: cursor, end: cursor, text: '' });
    } else if (measureWidthPt(paraText) <= safeMaxW * 1.02) {
      lines.push({ start: cursor, end: paraEnd, text: paraText });
    } else {
      // Greedy word wrap preserving exact character offsets
      let lineStart = cursor;
      let pos = cursor;
      while (pos < paraEnd) {
        let nextBreak = pos;
        let lastFitEnd = pos;
        let foundSpaceBreak = false;

        while (nextBreak < paraEnd) {
          const spaceIdx = text.indexOf(' ', nextBreak);
          const tokenEnd =
            spaceIdx === -1 || spaceIdx >= paraEnd ? paraEnd : spaceIdx + 1;
          const candidate = text.slice(lineStart, tokenEnd).replace(/\s+$/, '');
          if (measureWidthPt(candidate) <= safeMaxW * 1.02) {
            lastFitEnd = tokenEnd;
            nextBreak = tokenEnd;
            if (spaceIdx !== -1 && spaceIdx < paraEnd) {
              foundSpaceBreak = true;
            }
          } else {
            break;
          }
        }

        if (lastFitEnd > lineStart) {
          const rawLine = text.slice(lineStart, lastFitEnd);
          const trimmed = foundSpaceBreak ? rawLine.replace(/\s+$/, '') : rawLine;
          lines.push({
            start: lineStart,
            end: lineStart + trimmed.length,
            text: trimmed,
          });
          pos = lastFitEnd;
          lineStart = pos;
        } else {
          // Single giant token wider than box: hard-break by character
          let charEnd = lineStart + 1;
          while (
            charEnd < paraEnd &&
            measureWidthPt(text.slice(lineStart, charEnd + 1)) <= safeMaxW * 1.02
          ) {
            charEnd += 1;
          }
          lines.push({
            start: lineStart,
            end: charEnd,
            text: text.slice(lineStart, charEnd),
          });
          pos = charEnd;
          lineStart = pos;
        }
      }
    }

    if (nlIdx === -1) break;
    cursor = nlIdx + 1;
  }

  return lines.length > 0 ? lines : [{ start: 0, end: 0, text: '' }];
}

/**
 * Computes the exact character caret index inside `text` corresponding to a pointer click
 * at normalized page coordinate `(clickNorm.x, clickNorm.y)`, so clicking between any two
 * letters immediately places the cursor right there like Notepad.
 */
export function computeCaretIndexFromClick(params: {
  text: string;
  rect: NormalizedRect;
  clickNorm: { x: number; y: number };
  fontSizePt: number;
  pageWidthPt: number;
  pageHeightPt: number;
  lineHeightRatio?: number;
  textAlign?: 'left' | 'center' | 'right';
  isMultiline?: boolean;
  measureWidthPt?: MeasureTextWidthPtFn;
}): number {
  const {
    text,
    rect,
    clickNorm,
    fontSizePt,
    pageWidthPt,
    pageHeightPt,
    lineHeightRatio = 1.24,
    textAlign = 'left',
    isMultiline,
  } = params;

  if (!text) return 0;

  const measure = params.measureWidthPt ?? makeFallbackMeasurer(fontSizePt);
  const boxWidthPt = Math.max(12, rect.w * Math.max(1, pageWidthPt));
  const boxHeightPt = Math.max(8, rect.h * Math.max(1, pageHeightPt));
  const shouldWrap = Boolean(isMultiline || text.includes('\n'));

  const lines = shouldWrap
    ? computeVisualWrappedLineSpans(text, boxWidthPt, measure)
    : [{ start: 0, end: text.length, text }];

  // Determine clicked row
  const relY = Math.max(0, Math.min(1, (clickNorm.y - rect.y) / Math.max(1e-5, rect.h)));
  let rowIdx = 0;
  if (lines.length > 1) {
    const lineStepPt = Math.max(6, fontSizePt * lineHeightRatio);
    const totalTextH = lineStepPt * lines.length;
    const clickYPt = relY * boxHeightPt;
    if (totalTextH > 0 && Math.abs(totalTextH - boxHeightPt) / Math.max(totalTextH, boxHeightPt) <= 0.35) {
      rowIdx = Math.floor(clickYPt / lineStepPt);
    } else {
      rowIdx = Math.floor(relY * lines.length);
    }
    rowIdx = Math.max(0, Math.min(lines.length - 1, rowIdx));
  }

  const line = lines[rowIdx];
  if (!line || line.text.length === 0) {
    return line ? line.start : text.length;
  }

  const clickXPt = (clickNorm.x - rect.x) * Math.max(1, pageWidthPt);
  const fullLineWidthPt = measure(line.text);
  let lineStartXPt = 0;
  if (textAlign === 'center') {
    lineStartXPt = Math.max(0, (boxWidthPt - fullLineWidthPt) / 2);
  } else if (textAlign === 'right') {
    lineStartXPt = Math.max(0, boxWidthPt - fullLineWidthPt);
  }

  const localXPt = clickXPt - lineStartXPt;
  if (localXPt <= 0) return line.start;
  if (localXPt >= fullLineWidthPt) return line.end;

  // Walk character advance widths and snap to the nearest glyph midpoint
  let prevW = 0;
  for (let i = 1; i <= line.text.length; i++) {
    const nextW = measure(line.text.slice(0, i));
    const mid = (prevW + nextW) * 0.5;
    if (localXPt < mid) {
      return line.start + (i - 1);
    }
    prevW = nextW;
  }
  return line.end;
}

/**
 * Computes the normalized horizontal X position (0..1 on page) of a given caret character index
 * inside a text block — used to preserve horizontal column when pressing ArrowUp / ArrowDown
 * across separate PDF text blocks.
 */
export function computeCaretXNormFromIndex(params: {
  text: string;
  caretIndex: number;
  rect: NormalizedRect;
  fontSizePt: number;
  pageWidthPt: number;
  textAlign?: 'left' | 'center' | 'right';
  isMultiline?: boolean;
  measureWidthPt?: MeasureTextWidthPtFn;
}): number {
  const { text, caretIndex, rect, fontSizePt, pageWidthPt, textAlign = 'left', isMultiline } =
    params;
  const clampedCaret = Math.max(0, Math.min(text.length, caretIndex));
  const measure = params.measureWidthPt ?? makeFallbackMeasurer(fontSizePt);
  const safePageW = Math.max(1, pageWidthPt);
  const boxWidthPt = Math.max(12, rect.w * safePageW);
  const lines =
    isMultiline || text.includes('\n')
      ? computeVisualWrappedLineSpans(text, boxWidthPt, measure)
      : [{ start: 0, end: text.length, text }];

  let targetLine = lines[lines.length - 1];
  for (const line of lines) {
    if (clampedCaret >= line.start && clampedCaret <= line.end) {
      targetLine = line;
      break;
    }
  }

  const fullLineW = measure(targetLine.text);
  let lineStartXPt = 0;
  if (textAlign === 'center') {
    lineStartXPt = Math.max(0, (boxWidthPt - fullLineW) / 2);
  } else if (textAlign === 'right') {
    lineStartXPt = Math.max(0, boxWidthPt - fullLineW);
  }

  const prefixLen = Math.max(0, Math.min(targetLine.text.length, clampedCaret - targetLine.start));
  const prefixW = measure(targetLine.text.slice(0, prefixLen));
  const absXPt = rect.x * safePageW + lineStartXPt + prefixW;
  return Math.max(0, Math.min(1, absXPt / safePageW));
}

/**
 * Determines whether the current caret sits on the first and/or last visual line of a
 * (possibly soft-wrapped) text block so ArrowUp / ArrowDown only jumps to adjacent blocks
 * once the cursor actually reaches the vertical edge of the active block.
 */
export function getCaretVisualLineEdge(params: {
  text: string;
  caretIndex: number;
  boxWidthPt: number;
  fontSizePt: number;
  isMultiline?: boolean;
  measureWidthPt?: MeasureTextWidthPtFn;
}): {
  lineIndex: number;
  totalLines: number;
  onFirstLine: boolean;
  onLastLine: boolean;
} {
  const { text, caretIndex, boxWidthPt, fontSizePt, isMultiline } = params;
  const clamped = Math.max(0, Math.min(text.length, caretIndex));
  const measure = params.measureWidthPt ?? makeFallbackMeasurer(fontSizePt);
  const lines =
    isMultiline || text.includes('\n')
      ? computeVisualWrappedLineSpans(text, boxWidthPt, measure)
      : [{ start: 0, end: text.length, text }];

  let lineIndex = lines.length - 1;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (clamped >= ln.start && clamped <= ln.end) {
      lineIndex = i;
      break;
    }
    if (i < lines.length - 1 && clamped > ln.end && clamped < lines[i + 1].start) {
      // Caret sits on trailing whitespace right before wrap boundary -> treat as end of current line
      lineIndex = i;
      break;
    }
  }

  return {
    lineIndex,
    totalLines: lines.length,
    onFirstLine: lineIndex === 0,
    onLastLine: lineIndex === lines.length - 1,
  };
}

/**
 * Sorts editable blocks in natural document reading order (row bands left-to-right, then top-to-bottom).
 */
export function sortBlocksInReadingOrder(blocks: EditableFlowBlock[]): EditableFlowBlock[] {
  const ROW_BAND_EPS = 0.014;
  return [...blocks].sort((a, b) => {
    const aMidY = a.rect.y + a.rect.h * 0.5;
    const bMidY = b.rect.y + b.rect.h * 0.5;
    if (Math.abs(aMidY - bMidY) <= ROW_BAND_EPS) {
      return a.rect.x - b.rect.x;
    }
    return a.rect.y - b.rect.y;
  });
}

/**
 * Finds the next editable text block when navigating by keyboard (`ArrowUp`, `ArrowDown`,
 * `Tab`, or `Shift+Tab`), preserving horizontal column for vertical movement and natural
 * table/prose reading order for Tab navigation.
 */
export function findNextEditableBlockTarget(params: {
  currentId: string;
  currentRect: NormalizedRect;
  direction: 'up' | 'down' | 'next' | 'prev';
  caretXNorm?: number;
  blocks: EditableFlowBlock[];
}): EditableFlowBlock | null {
  const { currentId, currentRect, direction, blocks } = params;
  const others = blocks.filter((b) => b.id !== currentId);
  if (others.length === 0) return null;

  if (direction === 'next' || direction === 'prev') {
    const ordered = sortBlocksInReadingOrder(blocks);
    const curIdx = ordered.findIndex((b) => b.id === currentId);
    if (curIdx === -1) return ordered[0] ?? null;
    const nextIdx = direction === 'next' ? curIdx + 1 : curIdx - 1;
    if (nextIdx < 0 || nextIdx >= ordered.length) return null;
    return ordered[nextIdx];
  }

  const targetX = params.caretXNorm ?? currentRect.x + currentRect.w * 0.5;
  const curMidY = currentRect.y + currentRect.h * 0.5;

  const candidates = others.filter((b) => {
    const bMidY = b.rect.y + b.rect.h * 0.5;
    if (direction === 'down') {
      return bMidY > curMidY + Math.max(0.006, currentRect.h * 0.25);
    }
    return bMidY < curMidY - Math.max(0.006, currentRect.h * 0.25);
  });

  if (candidates.length === 0) return null;

  // Score by vertical distance (primary) + horizontal alignment penalty (keeps cursor in same column)
  let best: EditableFlowBlock | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const dy =
      direction === 'down'
        ? Math.max(0, cand.rect.y - (currentRect.y + currentRect.h))
        : Math.max(0, currentRect.y - (cand.rect.y + cand.rect.h));
    const centerDy = Math.abs(cand.rect.y + cand.rect.h * 0.5 - curMidY);

    const xContainsCaret = targetX >= cand.rect.x - 0.015 && targetX <= cand.rect.x + cand.rect.w + 0.015;
    const horizontalOverlap =
      Math.min(currentRect.x + currentRect.w, cand.rect.x + cand.rect.w) -
      Math.max(currentRect.x, cand.rect.x);
    const sameColumn = xContainsCaret || horizontalOverlap > 0.02;

    const dxToCaret = xContainsCaret
      ? 0
      : Math.min(Math.abs(targetX - cand.rect.x), Math.abs(targetX - (cand.rect.x + cand.rect.w)));

    const score = dy * 2.2 + centerDy * 0.4 + dxToCaret * (sameColumn ? 0.35 : 2.6) + (sameColumn ? 0 : 0.08);
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

function isFooterLikeText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    /^page\s+\d+(\s*(of|\/)\s*\d+)?$/i.test(trimmed) ||
    /^confidential\b/i.test(trimmed) ||
    /^\d+\s*\/\s*\d+$/.test(trimmed)
  );
}

function rectsHaveSameColumn(source: NormalizedRect, cand: NormalizedRect): boolean {
  const overlapX =
    Math.min(source.x + source.w, cand.x + cand.w) - Math.max(source.x, cand.x);
  const minW = Math.max(1e-4, Math.min(source.w, cand.w));
  const leftAligned = Math.abs(cand.x - source.x) <= 0.045;
  return overlapX >= minW * 0.38 || (leftAligned && overlapX >= 0);
}

interface ReflowCandidate {
  id: string;
  source: 'annotation' | 'run';
  originRect: NormalizedRect;
  currentRect: NormalizedRect;
  text: string;
  annotation?: PdfAnnotation;
  run?: ExtractedTextRun;
}

/**
 * Level 2 Smart Same-Column Paragraph Reflow:
 * When an edited paragraph grows taller (or shrinks back), smoothly nudges only plain body
 * blocks directly underneath in the SAME vertical column — stopping automatically at tables,
 * multi-column rows, and page footers, and cleanly pulling back untouched siblings when lines
 * are deleted.
 */
export function computeColumnReflowPlan(params: {
  sourceId: string;
  sourceOriginRect: NormalizedRect;
  sourceNextRect: NormalizedRect;
  pageAnnotations: PdfAnnotation[];
  pageTextRuns: ExtractedTextRun[];
  minGapNorm?: number;
  footerBarrierY?: number;
}): ColumnReflowPlan {
  const {
    sourceId,
    sourceOriginRect,
    sourceNextRect,
    pageAnnotations,
    pageTextRuns,
    minGapNorm = 0.008,
    footerBarrierY = 0.905,
  } = params;

  const updates: ColumnReflowPlan['updates'] = [];
  const promoteRuns: ColumnReflowPlan['promoteRuns'] = [];
  const removeIds: string[] = [];

  // Identify runs already represented by an edit-text annotation on this page
  const coveredRunIds = new Set<string>();
  const editableAnns = pageAnnotations.filter(
    (a) => (a.kind === 'edit-text' || a.kind === 'text') && a.id !== sourceId
  );

  for (const run of pageTextRuns) {
    // Skip runs belonging to the source annotation itself or any existing edit-text annotation
    const isCovered = pageAnnotations.some((ann) => {
      if (ann.kind !== 'edit-text' && ann.kind !== 'whiteout' && ann.kind !== 'redact') {
        return false;
      }
      const ref = ann.originRect ?? ann.rect;
      const ix0 = Math.max(ref.x, run.rect.x);
      const iy0 = Math.max(ref.y, run.rect.y);
      const ix1 = Math.min(ref.x + ref.w, run.rect.x + run.rect.w);
      const iy1 = Math.min(ref.y + ref.h, run.rect.y + run.rect.h);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      const area = Math.max(1e-6, run.rect.w * run.rect.h);
      return inter / area >= 0.45;
    });
    if (isCovered) coveredRunIds.add(run.id);
  }

  // Build unified list of all blocks on the page (for multi-column/table row detection)
  const allBlocks: ReflowCandidate[] = [];
  for (const ann of editableAnns) {
    const originRect = ann.originRect ?? ann.rect;
    allBlocks.push({
      id: ann.id,
      source: 'annotation',
      originRect,
      currentRect: ann.rect,
      text: ann.text ?? '',
      annotation: ann,
    });
  }
  for (const run of pageTextRuns) {
    if (coveredRunIds.has(run.id)) continue;
    allBlocks.push({
      id: run.id,
      source: 'run',
      originRect: run.rect,
      currentRect: run.rect,
      text: run.text,
      run,
    });
  }

  // Detect horizontal multi-column / table rows (2+ non-overlapping blocks sharing the same Y band)
  const multiColumnBlockIds = new Set<string>();
  const ROW_EPS = 0.013;
  for (let i = 0; i < allBlocks.length; i++) {
    const a = allBlocks[i];
    const aMidY = a.originRect.y + a.originRect.h * 0.5;
    for (let j = i + 1; j < allBlocks.length; j++) {
      const b = allBlocks[j];
      const bMidY = b.originRect.y + b.originRect.h * 0.5;
      if (Math.abs(aMidY - bMidY) > ROW_EPS) continue;
      const horizGap =
        Math.max(a.originRect.x, b.originRect.x) -
        Math.min(a.originRect.x + a.originRect.w, b.originRect.x + b.originRect.w);
      if (horizGap >= 0.018) {
        multiColumnBlockIds.add(a.id);
        multiColumnBlockIds.add(b.id);
      }
    }
  }

  // Filter blocks strictly below the source block's original top and in the same column
  const sourceOrigBottom = sourceOriginRect.y + sourceOriginRect.h;
  const columnBelow = allBlocks
    .filter((b) => {
      if (b.originRect.y < sourceOrigBottom - 0.008) return false;
      if (!rectsHaveSameColumn(sourceOriginRect, b.originRect)) return false;
      return true;
    })
    .sort((a, b) => a.originRect.y - b.originRect.y);

  // Also capture any existing annotations previously reflowed by this sourceId (even if moved)
  const previouslyReflowedIds = new Set(
    editableAnns
      .filter((a) => a.reflowedByAnnotationId === sourceId)
      .map((a) => a.id)
  );

  // Walk downward in column order, stopping cleanly at table/multi-column or footer barriers
  const eligibleChain: ReflowCandidate[] = [];
  let hardStopY = footerBarrierY;

  for (const cand of columnBelow) {
    if (
      cand.originRect.y >= footerBarrierY ||
      isFooterLikeText(cand.text) ||
      multiColumnBlockIds.has(cand.id)
    ) {
      hardStopY = Math.min(hardStopY, cand.originRect.y - minGapNorm);
      break;
    }
    // Don't hijack blocks actively managed by a different source reflow or manually dragged horizontally
    if (
      cand.annotation &&
      cand.annotation.reflowedByAnnotationId &&
      cand.annotation.reflowedByAnnotationId !== sourceId
    ) {
      continue;
    }
    if (
      cand.annotation &&
      cand.annotation.originRect &&
      Math.abs(cand.annotation.rect.x - cand.annotation.originRect.x) > 0.02
    ) {
      continue;
    }
    eligibleChain.push(cand);
  }

  const maxAllowedBottom = Math.min(0.955, Math.max(sourceNextRect.y + sourceNextRect.h, hardStopY));
  let cursorBottom = sourceNextRect.y + sourceNextRect.h;
  let prevOrigBottom = sourceOrigBottom;
  const handledIds = new Set<string>();

  for (const item of eligibleChain) {
    handledIds.add(item.id);
    const origGap = Math.max(minGapNorm, Math.min(0.028, item.originRect.y - prevOrigBottom));
    const neededY = cursorBottom + origGap;
    const unclampedTargetY = Math.max(item.originRect.y, neededY);
    const maxYForItem = Math.max(item.originRect.y, maxAllowedBottom - item.currentRect.h);
    const targetY = Math.min(unclampedTargetY, maxYForItem);

    const movedFromOrigin = targetY > item.originRect.y + 0.0015;

    if (movedFromOrigin) {
      if (item.source === 'annotation' && item.annotation) {
        if (
          Math.abs(item.currentRect.y - targetY) > 0.0015 ||
          item.annotation.reflowedByAnnotationId !== sourceId
        ) {
          updates.push({
            id: item.id,
            patch: {
              rect: { ...item.currentRect, y: targetY },
              reflowedByAnnotationId: item.annotation.reflowedByAnnotationId ?? sourceId,
            },
          });
        }
      } else if (item.source === 'run' && item.run) {
        promoteRuns.push({
          run: item.run,
          targetY,
          reflowedByAnnotationId: sourceId,
        });
      }
    } else if (item.source === 'annotation' && item.annotation?.reflowedByAnnotationId === sourceId) {
      // Source paragraph shrank back! Restore original position & clean up untouched auto-reflowed runs.
      const untouched =
        item.annotation.kind === 'edit-text' &&
        (item.annotation.text ?? '') === (item.annotation.originalText ?? '');
      if (untouched) {
        removeIds.push(item.id);
      } else if (Math.abs(item.currentRect.y - item.originRect.y) > 0.0015) {
        updates.push({
          id: item.id,
          patch: {
            rect: { ...item.currentRect, y: item.originRect.y },
            reflowedByAnnotationId: undefined,
          },
        });
      }
    }

    cursorBottom = targetY + item.currentRect.h;
    prevOrigBottom = item.originRect.y + item.originRect.h;
  }

  // Pull back any previously reflowed sibling that fell outside eligibleChain
  for (const prevId of previouslyReflowedIds) {
    if (handledIds.has(prevId)) continue;
    const ann = editableAnns.find((a) => a.id === prevId);
    if (!ann) continue;
    const orig = ann.originRect ?? ann.rect;
    const untouched = ann.kind === 'edit-text' && (ann.text ?? '') === (ann.originalText ?? '');
    if (untouched) {
      removeIds.push(ann.id);
    } else if (Math.abs(ann.rect.y - orig.y) > 0.0015) {
      updates.push({
        id: ann.id,
        patch: {
          rect: { ...ann.rect, y: orig.y },
          reflowedByAnnotationId: undefined,
        },
      });
    }
  }

  return { updates, promoteRuns, removeIds };
}
