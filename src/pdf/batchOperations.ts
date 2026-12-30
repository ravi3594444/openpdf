import { clamp01 } from './coordinates';
import { isTextRunOccludedByAnnotations, sanitizeMoveRegionForClone } from './moveRegion';
import type {
  ExtractedTextRun,
  NormalizedRect,
  PageNumberFormat,
  PageNumberPosition,
  PdfAnnotation,
  PdfPageItem,
  SearchMatch,
  SensitivePatternPreset,
} from './types';
import { getPageTextRunsCacheKey } from './pageCanvas';

export const BATCH_PAGE_NUMBER_PREFIX = 'batch-pagenum-';
export const BATCH_WATERMARK_PREFIX = 'batch-watermark-';

export const SENSITIVE_PATTERN_DEFS: Record<
  SensitivePatternPreset,
  { label: string; regex: RegExp; description: string }
> = {
  email: {
    label: 'Emails',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    description: 'Email addresses',
  },
  ssn: {
    label: 'SSN / Tax ID',
    regex: /\b(?:\d{3}|[Xx*]{3})-(?:\d{2}|[Xx*]{2})-\d{4}\b|\b\d{2}-\d{7}\b/g,
    description: 'US SSN (full or masked) or EIN numbers',
  },
  phone: {
    label: 'Phone',
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g,
    description: 'Phone numbers',
  },
  account: {
    label: 'Acct / ID #',
    regex:
      /\b(?:\d{4}[-\s]?){3,4}\b|\b(?:ACCT|INV|ROUTING|REF)[-#:\s]*[A-Z0-9-]{4,}\b/gi,
    description: 'Account, card, routing, or invoice IDs',
  },
  currency: {
    label: '$ Amounts',
    regex: /\$[\d,]+(?:\.\d{2})?\b/g,
    description: 'Dollar amounts',
  },
};

/**
 * Computes a tight proportional horizontal sub-rectangle inside a text run for a
 * specific matched substring, adding a small horizontal & vertical safety pad
 * so burn-in redactions never leave half-glyph edges peeking out.
 */
export function computeSubRectForMatch(
  runRect: NormalizedRect,
  fullText: string,
  matchStart: number,
  matchLength: number
): NormalizedRect {
  const totalLen = Math.max(1, fullText.length);
  const clampedStart = Math.max(0, Math.min(totalLen, matchStart));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(totalLen, clampedStart + matchLength));

  const startFrac = clampedStart / totalLen;
  const endFrac = clampedEnd / totalLen;

  // Small safety padding around matched token (about 0.35 chars horizontally, 10% vertically)
  const padX = Math.min(0.006, (runRect.w / totalLen) * 0.45);
  const padY = Math.min(0.004, runRect.h * 0.12);

  const rawX = runRect.x + runRect.w * startFrac - padX;
  const rawRight = runRect.x + runRect.w * endFrac + padX;
  const x = clamp01(rawX);
  const right = clamp01(rawRight);
  const y = clamp01(runRect.y - padY);
  const bottom = clamp01(runRect.y + runRect.h + padY);

  return {
    x,
    y,
    w: Math.max(0.012, right - x),
    h: Math.max(0.012, bottom - y),
  };
}

/**
 * Scans every page's extracted text runs using either a free-text query or one of
 * the built-in sensitive pattern detectors, returning exact token sub-rects.
 */
export function findBatchMatches(params: {
  pages: PdfPageItem[];
  textRunsByPage: Record<string, ExtractedTextRun[]>;
  annotations?: PdfAnnotation[];
  query: string;
  patternPreset: SensitivePatternPreset | null;
  caseSensitive?: boolean;
}): SearchMatch[] {
  const { pages, textRunsByPage, annotations = [], query, patternPreset, caseSensitive = false } = params;
  const trimmed = query.trim();
  if (!trimmed && !patternPreset) return [];

  const regex = patternPreset
    ? new RegExp(
        SENSITIVE_PATTERN_DEFS[patternPreset].regex.source,
        SENSITIVE_PATTERN_DEFS[patternPreset].regex.flags
      )
    : new RegExp(
        trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        caseSensitive ? 'g' : 'gi'
      );

  const matches: SearchMatch[] = [];
  const annsByPage = new Map<string, PdfAnnotation[]>();
  for (const ann of annotations) {
    const list = annsByPage.get(ann.pageId);
    if (list) list.push(ann);
    else annsByPage.set(ann.pageId, [ann]);
  }

  pages.forEach((page, pageIdx) => {
    const pageAnns = annsByPage.get(page.id) ?? [];
    const key = getPageTextRunsCacheKey(page);
    const runs = textRunsByPage[key] ?? textRunsByPage[`${page.id}:${page.rotation}`] ?? [];
    for (const run of runs) {
      if (pageAnns.length > 0 && isTextRunOccludedByAnnotations(run.rect, pageAnns)) {
        continue;
      }
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      let occ = 0;
      while ((m = regex.exec(run.text)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex += 1;
          continue;
        }
        const rect = computeSubRectForMatch(run.rect, run.text, m.index, m[0].length);
        matches.push({
          pageId: page.id,
          pageNumber: pageIdx + 1,
          runId: `${run.id}::m${occ}`,
          text: m[0],
          rect,
          runRect: { ...run.rect },
        });
        occ += 1;
        if (occ > 32) break; // guard pathological inputs
      }
    }

    // Also scan user-created / edited text boxes so Find sees replaced or newly typed text
    for (const ann of pageAnns) {
      if ((ann.kind !== 'text' && ann.kind !== 'edit-text') || !ann.text) continue;
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      let occ = 0;
      while ((m = regex.exec(ann.text)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex += 1;
          continue;
        }
        const rect = computeSubRectForMatch(ann.rect, ann.text, m.index, m[0].length);
        matches.push({
          pageId: page.id,
          pageNumber: pageIdx + 1,
          runId: `${ann.id}::m${occ}`,
          text: m[0],
          rect,
          runRect: { ...ann.rect },
        });
        occ += 1;
        if (occ > 32) break;
      }
    }
  });

  return matches;
}

export interface BatchReplaceResult {
  nextAnnotations: PdfAnnotation[];
  replacedOccurrences: number;
  affectedItems: number;
  affectedPageIds: string[];
}

/**
 * Replaces every occurrence of `query` with `replacement` across all un-occluded
 * native PDF text runs AND existing text / edit-text annotations, returning a
 * single atomic nextAnnotations array so 1-click Undo (Ctrl+Z) reverts the entire batch.
 */
export function buildBatchReplaceAnnotations(params: {
  pages: PdfPageItem[];
  textRunsByPage: Record<string, ExtractedTextRun[]>;
  existingAnnotations: PdfAnnotation[];
  query: string;
  replacement: string;
  caseSensitive?: boolean;
  nowSeed?: number;
  sampleBackdrop?: (
    pageId: string,
    rect: NormalizedRect
  ) => { backgroundColor: string; inkColor?: string; textColor?: string } | null;
}): BatchReplaceResult {
  const {
    pages,
    textRunsByPage,
    existingAnnotations,
    query,
    replacement,
    caseSensitive = false,
    nowSeed = Date.now(),
    sampleBackdrop,
  } = params;

  const trimmed = query.trim();
  if (!trimmed) {
    return {
      nextAnnotations: existingAnnotations,
      replacedOccurrences: 0,
      affectedItems: 0,
      affectedPageIds: [],
    };
  }

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
  const safeReplacement = () => replacement; // avoid $& / $1 special replacement pitfalls

  let replacedOccurrences = 0;
  let affectedItems = 0;
  const affectedPageSet = new Set<string>();

  // Step 1: Update any existing text / edit-text annotations that contain the query
  const updatedExisting: PdfAnnotation[] = existingAnnotations.map((ann) => {
    if ((ann.kind !== 'text' && ann.kind !== 'edit-text') || !ann.text) return ann;
    let countInAnn = 0;
    const nextText = ann.text.replace(regex, () => {
      countInAnn += 1;
      return safeReplacement();
    });
    if (countInAnn === 0 || nextText === ann.text) return ann;

    replacedOccurrences += countInAnn;
    affectedItems += 1;
    affectedPageSet.add(ann.pageId);

    let nextW = ann.rect.w;
    if (nextText.length > ann.text.length && ann.text.length > 0) {
      const ratio = nextText.length / ann.text.length;
      const maxAvailW = Math.max(ann.rect.w, 0.985 - ann.rect.x);
      nextW = Math.min(maxAvailW, Math.max(ann.rect.w, ann.rect.w * Math.min(1.65, ratio + 0.06)));
    }

    return {
      ...ann,
      text: nextText,
      renderedPatchDataUrl: undefined,
      rect: { ...ann.rect, w: nextW },
    };
  });

  // Step 2: Create seamless edit-text overlays for un-occluded PDF text runs matching the query
  const annsByPage = new Map<string, PdfAnnotation[]>();
  for (const ann of updatedExisting) {
    const list = annsByPage.get(ann.pageId);
    if (list) list.push(ann);
    else annsByPage.set(ann.pageId, [ann]);
  }

  const created: PdfAnnotation[] = [];
  let seq = 0;

  for (const page of pages) {
    const pageAnns = annsByPage.get(page.id) ?? [];
    const key = getPageTextRunsCacheKey(page);
    const runs = textRunsByPage[key] ?? textRunsByPage[`${page.id}:${page.rotation}`] ?? [];

    for (const run of runs) {
      if (pageAnns.length > 0 && isTextRunOccludedByAnnotations(run.rect, pageAnns)) {
        continue;
      }
      let countInRun = 0;
      const nextText = run.text.replace(regex, () => {
        countInRun += 1;
        return safeReplacement();
      });
      if (countInRun === 0 || nextText === run.text) continue;

      replacedOccurrences += countInRun;
      affectedItems += 1;
      affectedPageSet.add(page.id);

      const sampled = sampleBackdrop?.(page.id, run.rect);
      const bgHex = sampled?.backgroundColor || '#FFFFFF';
      const inkHex = sampled?.inkColor || sampled?.textColor || '#111827';

      let nextW = run.rect.w;
      if (nextText.length > run.text.length && run.text.length > 0) {
        const ratio = nextText.length / run.text.length;
        const maxAvailW = Math.max(run.rect.w, 0.985 - run.rect.x);
        nextW = Math.min(maxAvailW, Math.max(run.rect.w, run.rect.w * Math.min(1.65, ratio + 0.06)));
      }

      const fontSize = Math.max(6, Math.min(72, Math.round(run.fontSizePt * 10) / 10));
      const newAnn: PdfAnnotation = {
        id: `batch-replace-${nowSeed}-${seq++}`,
        pageId: page.id,
        kind: 'edit-text',
        rect: {
          x: run.rect.x,
          y: run.rect.y,
          w: nextW,
          h: run.rect.h,
        },
        originRect: { ...run.rect },
        text: nextText,
        originalText: run.text,
        fontSize,
        fontFamily: run.fontFamily,
        fontWeight: run.fontWeight,
        fontStyle: run.fontStyle,
        color: inkHex,
        backgroundColor: bgHex,
        opacity: 1,
        nativeTextGeometry: {
          baselineOffsetPt: fontSize * 0.9,
          textOffsetXPt: 1,
          lineHeightRatio: 1.16,
        },
      };
      created.push(newAnn);
      pageAnns.push(newAnn);
    }
  }

  return {
    nextAnnotations: created.length > 0 ? [...updatedExisting, ...created] : updatedExisting,
    replacedOccurrences,
    affectedItems,
    affectedPageIds: Array.from(affectedPageSet),
  };
}

function rectOverlapRatio(a: NormalizedRect, b: NormalizedRect): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Converts a batch of search matches into deduplicated redaction or highlight
 * annotations across every matched page (skips already-covered matches).
 *
 * Security: For `kind === 'redact'`, always covers the full source text run (`match.runRect`)
 * with generous edge padding instead of character-count sub-rect interpolation, so proportional
 * fonts can NEVER leave leading or trailing digits exposed.
 */
export function buildBatchAnnotationsFromMatches(params: {
  matches: SearchMatch[];
  existingAnnotations: PdfAnnotation[];
  kind: 'redact' | 'highlight';
  nowSeed?: number;
}): PdfAnnotation[] {
  const { matches, existingAnnotations, kind, nowSeed = Date.now() } = params;
  const created: PdfAnnotation[] = [];

  matches.forEach((match, idx) => {
    let targetRect: NormalizedRect;
    if (kind === 'redact') {
      const base = match.runRect ?? match.rect;
      const padX = Math.max(0.004, Math.min(0.008, base.w * 0.03));
      const padY = Math.max(0.0025, Math.min(0.006, base.h * 0.14));
      const x0 = clamp01(base.x - padX);
      const y0 = clamp01(base.y - padY);
      const x1 = clamp01(base.x + base.w + padX);
      const y1 = clamp01(base.y + base.h + padY);
      targetRect = {
        x: x0,
        y: y0,
        w: Math.max(0.012, x1 - x0),
        h: Math.max(0.012, y1 - y0),
      };
    } else {
      targetRect = match.rect;
    }

    const alreadyCovered = [...existingAnnotations, ...created].some(
      (ann) =>
        ann.pageId === match.pageId &&
        ann.kind === kind &&
        rectOverlapRatio(ann.rect, targetRect) > 0.65
    );
    if (alreadyCovered) return;

    created.push({
      id: `batch-${kind}-${nowSeed}-${idx}`,
      pageId: match.pageId,
      kind,
      rect: targetRect,
      color: kind === 'redact' ? '#000000' : '#FACC15',
      opacity: kind === 'redact' ? 1 : 0.36,
    });
  });

  return created;
}

/**
 * Generates clean, deterministic footer page numbers across all pages.
 */
export function buildBatchPageNumberAnnotations(params: {
  pages: PdfPageItem[];
  format: PageNumberFormat;
  position: PageNumberPosition;
}): PdfAnnotation[] {
  const { pages, format, position } = params;
  const total = pages.length;

  return pages.map((page, idx) => {
    const num = idx + 1;
    const text =
      format === 'page-of'
        ? `Page ${num} of ${total}`
        : format === 'slash'
          ? `${num} / ${total}`
          : `${num}`;

    const w = format === 'page-of' ? 0.16 : 0.1;
    const x = position === 'bottom-center' ? (1 - w) / 2 : 0.94 - w;

    return {
      id: `${BATCH_PAGE_NUMBER_PREFIX}${page.id}`,
      pageId: page.id,
      kind: 'edit-text',
      rect: { x, y: 0.935, w, h: 0.03 },
      text,
      fontSize: 9,
      fontFamily: 'mono',
      fontWeight: 'normal',
      color: '#4B5563',
      backgroundColor: '#FFFFFF',
    };
  });
}

/**
 * Generates deterministic diagonal watermark annotations across every page.
 */
export function buildBatchWatermarkAnnotations(params: {
  pages: PdfPageItem[];
  text: string;
  color: string;
  opacity: number;
}): PdfAnnotation[] {
  const clean = params.text.trim().slice(0, 36);
  if (!clean) return [];

  return params.pages.map((page) => ({
    id: `${BATCH_WATERMARK_PREFIX}${page.id}`,
    pageId: page.id,
    kind: 'watermark',
    rect: { x: 0.12, y: 0.41, w: 0.76, h: 0.16 },
    text: clean.toUpperCase(),
    fontSize: 52,
    fontFamily: 'sans',
    fontWeight: 'bold',
    color: params.color,
    opacity: Math.max(0.06, Math.min(0.45, params.opacity)),
    rotationDeg: -32,
  }));
}

/**
 * Moves an annotation by exact PDF points (1pt normal, 10pt with Shift) while
 * keeping box and ink coordinates strictly inside page bounds.
 */
export function nudgeAnnotationByPoints(params: {
  annotation: PdfAnnotation;
  dxPt: number;
  dyPt: number;
  pageWidthPt: number;
  pageHeightPt: number;
}): PdfAnnotation {
  const { annotation, dxPt, dyPt, pageWidthPt, pageHeightPt } = params;
  const dx = dxPt / Math.max(100, pageWidthPt);
  const dy = dyPt / Math.max(100, pageHeightPt);

  const nextX = clamp01(Math.min(1 - annotation.rect.w, annotation.rect.x + dx));
  const nextY = clamp01(Math.min(1 - annotation.rect.h, annotation.rect.y + dy));
  const appliedDx = nextX - annotation.rect.x;
  const appliedDy = nextY - annotation.rect.y;

  return {
    ...annotation,
    rect: { ...annotation.rect, x: nextX, y: nextY },
    points: annotation.points?.map((p) => ({
      x: clamp01(p.x + appliedDx),
      y: clamp01(p.y + appliedDy),
    })),
  };
}

/**
 * Clones a copied annotation onto a target page. Preserves exact coordinates
 * across different pages, and offsets slightly when pasting onto the same page.
 */
export function cloneAnnotationForPaste(params: {
  source: PdfAnnotation;
  targetPageId: string;
  newId: string;
}): PdfAnnotation {
  const { source, targetPageId, newId } = params;
  const cleanSource = sanitizeMoveRegionForClone(source);
  const samePage = cleanSource.pageId === targetPageId;
  const offsetX = samePage ? Math.min(0.022, 1 - (cleanSource.rect.x + cleanSource.rect.w)) : 0;
  const offsetY = samePage ? Math.min(0.022, 1 - (cleanSource.rect.y + cleanSource.rect.h)) : 0;

  return {
    ...cleanSource,
    id: newId,
    pageId: targetPageId,
    rect: {
      ...cleanSource.rect,
      x: clamp01(cleanSource.rect.x + offsetX),
      y: clamp01(cleanSource.rect.y + offsetY),
    },
    points: cleanSource.points?.map((p) => ({
      x: clamp01(p.x + offsetX),
      y: clamp01(p.y + offsetY),
    })),
  };
}
