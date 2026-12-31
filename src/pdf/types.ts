export type EditorTool =
  | 'select'
  | 'edit-text'
  | 'text'
  | 'form'
  | 'highlight'
  | 'draw'
  | 'rect'
  | 'redact'
  | 'whiteout'
  | 'magic-erase'
  | 'move-region'
  | 'crop'
  | 'sign'
  | 'image';

export type FormStampType = 'check' | 'cross' | 'date';

export type CompressionPreset = 'original' | 'balanced' | 'compact';

export type DocumentSourceFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'csv'
  | 'md'
  | 'txt'
  | 'html'
  | 'rtf'
  | 'image'
  | 'unknown';

export type ExportDocumentFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'html'
  | 'md'
  | 'txt'
  | 'csv'
  | 'png'
  | 'jpg'
  | 'png-zip';

export interface AcroFormOptionWidget {
  value: string;
  pageIndex: number;
  rect: NormalizedRect;
}

export interface AcroFormFieldItem {
  name: string;
  label: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'radio';
  value: string | boolean;
  options?: string[];
  optionWidgets?: AcroFormOptionWidget[];
  pageIndex?: number;
  rect?: NormalizedRect;
}

export type PageRotation = 0 | 90 | 180 | 270;

export interface PageCanvasBox {
  /**
   * Normalized rectangle in the displayed (post-rotation) source-page frame:
   * - Cropping inward uses values inside [0..1] (e.g. x=0.1, y=0.1, w=0.8, h=0.8).
   * - Expanding margins/canvas outward uses values outside [0..1] (e.g. x=-0.1, w=1.2).
   */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Fill color used for expanded margin areas outside the original source page */
  fillColor?: string;
  /**
   * Optional clip window in post-rotation source-page [0..1] coordinates representing
   * the retained region after cropping. Expanding margins afterwards grows outside
   * `sourceClip` using `fillColor` instead of resurrecting previously cropped-out areas.
   */
  sourceClip?: NormalizedRect;
}

export interface PdfPageItem {
  /** Unique stable ID in the editor (persists through reorder/duplicate) */
  id: string;
  /** Index of source PDF bytes in sourceFiles map */
  sourceId: string;
  /** 0-based page index inside that source PDF, or -1 for a newly inserted blank page */
  sourcePageIndex: number;
  /** Additional clockwise rotation applied by user */
  rotation: PageRotation;
  /** Page width in PDF points (displayed width at user rotation = 0) */
  widthPt: number;
  /** Page height in PDF points (displayed height at user rotation = 0) */
  heightPt: number;
  /** Native /Rotate angle already stored on the source PDF page (0 | 90 | 180 | 270) */
  nativeRotation?: PageRotation;
  /** Native pixel dimensions when the page originates from an embedded raster image/screenshot */
  nativeImagePx?: { width: number; height: number };
  /** Optional non-destructive crop / margin-expansion frame in post-rotation source coordinates */
  canvasBox?: PageCanvasBox;
  /** True when created via "Start from Blank" so empty pages do not prompt for screenshot OCR */
  isBlankOrigin?: boolean;
}

export interface NormalizedRect {
  /** 0..1 from left edge of rendered page */
  x: number;
  /** 0..1 from top edge of rendered page */
  y: number;
  /** 0..1 fraction of rendered page width */
  w: number;
  /** 0..1 fraction of rendered page height */
  h: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export type AnnotationKind =
  | 'text'
  | 'edit-text'
  | 'highlight'
  | 'redact'
  | 'whiteout'
  | 'rect'
  | 'ink'
  | 'check'
  | 'cross'
  | 'watermark'
  | 'signature'
  | 'image'
  | 'move-region';

export type InspectorTab = 'find' | 'forms' | 'export';

export type SensitivePatternPreset = 'email' | 'ssn' | 'phone' | 'account' | 'currency';

export type PageNumberFormat = 'page-of' | 'slash' | 'number';
export type PageNumberPosition = 'bottom-right' | 'bottom-center';

export interface PdfAnnotation {
  id: string;
  pageId: string;
  kind: AnnotationKind;
  rect: NormalizedRect;
  text?: string;
  originalText?: string;
  fontSize?: number;
  fontFamily?: 'sans' | 'serif' | 'mono';
  fontWeight?: 'normal' | 'bold';
  /** Exact numeric CSS font weight (300..800) matched via pixel template scoring */
  fontWeightNumeric?: number;
  /** Italic vs normal style matched from screenshot glyphs */
  fontStyle?: 'normal' | 'italic';
  /** Optical letter-spacing adjustment in em to match original glyph rhythm */
  letterSpacingEm?: number;
  /** Horizontal width calibration factor (0.82..1.18) like pdf.js TextLayer scaleX so edited lines never jump wider */
  fontScaleX?: number;
  /** Exact matched CSS font-family stack (e.g., Arial, Inter, Georgia, Courier New) */
  matchedFontCss?: string;
  /** Human-readable name of matched font shown in toolbar (e.g. "Arial Bold", "Georgia") */
  matchedFontLabel?: string;
  /** Visual pixel-template match confidence (0..1) */
  matchedFontConfidence?: number;
  /** Top alternative visual font matches for 1-click user override */
  matchedFontAlternatives?: Array<{
    label: string;
    cssFamily: string;
    pdfFallback: 'sans' | 'serif' | 'mono';
    weight: number;
    style: 'normal' | 'italic';
    score: number;
  }>;
  color: string;
  /** Original sampled/extracted ink color before any manual user override */
  originalColor?: string;
  backgroundColor?: string;
  strokeWidth?: number;
  opacity?: number;
  rotationDeg?: number;
  /** Normalized points for freehand ink paths */
  points?: NormalizedPoint[];
  /** Data URL (PNG/JPEG) for signatures & inserted images */
  imageDataUrl?: string;
  /** Reconstructed seamless gradient/surface PNG patch rendered behind edit-text annotations */
  backdropDataUrl?: string;
  /** True when edit-text originated from an OCR screenshot/scan run */
  isOcrEdit?: boolean;
  /** True when this image patch was created by the local Magic Erase tool */
  isMagicErase?: boolean;
  /** Horizontal alignment for text and screenshot edit-text blocks */
  textAlign?: 'left' | 'center' | 'right';
  /** Detected enclosing UI button/pill/card bounds for screenshot OCR edits */
  enclosingContainerNorm?: NormalizedRect;
  /** True when the screenshot background behind this OCR text is textured/photo and benefits from MI-GAN v2 healing */
  needsMiganBackdrop?: boolean;
  /** True once local MI-GAN v2 has upgraded backdropDataUrl for textured backgrounds */
  miganBackdropApplied?: boolean;
  /** Original rect at creation time so unchanged-prefix pixel preservation disables if user drags box away */
  originRect?: NormalizedRect;
  /** ID of an expanding paragraph annotation that automatically nudged this sibling block downward */
  reflowedByAnnotationId?: string;
  /** Original untouched screenshot pixels inside originRect for hybrid partial-line preservation */
  sourceCropDataUrl?: string;
  /** ClearType-unpremultiplied transparent PNG of original run for pixel-exact suffix transplanting */
  deblendedSourceDataUrl?: string;
  /** Normalized ink geometry inside originRect for sub-pixel baseline, prefix, and raster-physics matching */
  ocrInkGeometry?: {
    inkOffsetXFrac: number;
    inkOffsetYFrac: number;
    inkWFrac: number;
    inkHFrac: number;
    baselineYFrac: number;
    inkColHasInk: number[];
    /** Display canvas pixel density when sampled (canvas px per PDF pt) */
    sourcePxPerPt?: number;
    /** Exact native embedded screenshot pixel density (original image px per PDF pt) */
    nativeImagePxPerPt?: number;
    /** Measured anti-alias edge softness of source glyphs (0..0.75 px) */
    edgeSoftnessPx?: number;
    /** Measured subtle luminance grain of surrounding background (0..2.2 RGB) */
    bgGrainAmp?: number;
    /** Detected LCD/ClearType horizontal subpixel layout ('rgb' | 'bgr' | 'none') */
    subpixelOrder?: 'none' | 'rgb' | 'bgr';
    /** Measured LCD/ClearType horizontal subpixel fringe strength in [0, 1] */
    subpixelStrength?: number;
    /** Source median foreground contrast ratio (p50 / p98) for exact brightness match */
    coreMedianContrastRatio?: number;
    /** Source upper-core foreground contrast ratio (p80 / p98) for exact brightness match */
    coreUpperContrastRatio?: number;
    /** Measured optical pixel upscale factor (>1 when screenshot itself was upscaled/zoomed before upload) */
    effectiveUpscaleFactor?: number;
    /** Source tight ink height in canvas pixels (used for style-bucketed donor glyph borrowing) */
    sourceInkHeightPx?: number;
    /** Measured stroke-width-to-height ratio (used for donor glyph weight matching) */
    strokeRatio?: number;
    /** True when the run was classified as monospace */
    isMono?: boolean;
    /** Continuous horizontal sub-pixel stroke delta in [-0.42, +0.52] to eliminate weight jumps */
    strokeDelta?: number;
    /** True when this OCR edit represents a grouped multi-line screenshot paragraph */
    isParagraph?: boolean;
    /** Measured baseline-to-baseline ratio (leading / fontSizePt) for grouped OCR paragraphs */
    lineHeightRatio?: number;
    /** Manual vertical baseline micro-nudge in PDF points ([-3, +3]) from Match Polish controls */
    baselineNudgePx?: number;
    /** Original auto-matched tracking in em so Match Polish Reset restores exact auto match */
    autoLetterSpacingEm?: number;
    /** Original auto-matched strokeDelta so Match Polish Reset restores exact auto match */
    autoStrokeDelta?: number;
    /** 3-slice auto-expanding UI button/pill/badge metadata when OCR text sits inside a compact UI container */
    expandableContainer?: {
      origContainerNorm: NormalizedRect;
      erasedContainerDataUrl: string;
      capPx: number;
      padLeftNorm: number;
      padRightNorm: number;
      expandAnchor: 'left' | 'center' | 'right';
    };
  };
  /** Exact PDF alphabetic baseline & left-origin offsets in PDF points inside rect for pixel-identical Canvas2D rendering */
  nativeTextGeometry?: {
    baselineOffsetPt: number;
    textOffsetXPt: number;
    /** Exact measured PDF line-height ratio (baseline-to-baseline / fontSizePt) for multi-line paragraphs */
    lineHeightRatio?: number;
    /** True when this edit-text represents a grouped multi-line PDF paragraph (wraps inside rect.w, Enter inserts newline) */
    isParagraph?: boolean;
  };
  /** HiDPI composited seamless edit patch (untouched prefix + inpainted backdrop + exact matched font) */
  renderedPatchDataUrl?: string;
}

export interface ExtractedTextRun {
  id: string;
  text: string;
  rect: NormalizedRect;
  fontSizePt: number;
  fontFamily?: 'sans' | 'serif' | 'mono';
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  /** Real PDF PostScript/TrueType font name resolved from pdfPage.commonObjs (e.g. "Helvetica-Bold", "Calibri") */
  rawFontName?: string;
  /** Font ascent ratio (typically 0.72..0.92) for exact baseline placement */
  ascentRatio?: number;
  /** Exact normalized alphabetic baseline Y (0..1 from page top) taken directly from pdf.js text matrix tx[5] */
  baselineY?: number;
  /** Exact vector fill color extracted from PDF operator stream when available */
  color?: string;
  /** Number of merged PDF lines when grouped as a multi-line paragraph (>1) */
  lineCount?: number;
  /** Exact measured PDF baseline-to-baseline ratio (leading / fontSizePt) for grouped paragraphs */
  lineHeightRatio?: number;
  /** Original first line text for accurate single-line horizontal scale calibration */
  firstLineText?: string;
  /** Original first line width in PDF points for accurate horizontal scale calibration */
  firstLineWidthPt?: number;
  /** Original single-line run IDs merged into this paragraph block */
  sourceRunIds?: string[];
  /** Individual source line rects merged into a multi-line OCR paragraph for per-line glyph erasure & line-0 font matching */
  sourceLineRects?: NormalizedRect[];
  /** Detected alignment of a grouped OCR paragraph ('left' | 'center' | 'right') */
  detectedTextAlign?: 'left' | 'center' | 'right';
}

export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  aspectRatio: number;
  createdAt: string;
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
  keywords: string;
}

export interface EditorSnapshot {
  pages: PdfPageItem[];
  annotations: PdfAnnotation[];
}

export interface SearchMatch {
  pageId: string;
  pageNumber: number;
  runId: string;
  text: string;
  /** Tight approximate token rect for search preview and highlight annotations */
  rect: NormalizedRect;
  /** Full source text-run bounding box so fail-closed redactions never leak digits in proportional fonts */
  runRect?: NormalizedRect;
}
