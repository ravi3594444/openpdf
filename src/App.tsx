import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import { UnsupportedBrowserScreen } from './components/ErrorBoundary';
import { InspectorPanel } from './components/InspectorPanel';
import { MobileBottomDock } from './components/MobileBottomDock';
import { PageThumbnailRail } from './components/PageThumbnailRail';
import { PdfCanvasStage, type ScrollToPageRequest } from './components/PdfCanvasStage';
import { ToolRibbon, type ToolStyleState } from './components/ToolRibbon';
import { TopBar, type WorkspaceView } from './components/TopBar';

const DocumentErrorModal = lazy(() =>
  import('./components/DocumentErrorModal').then((m) => ({ default: m.DocumentErrorModal }))
);
const LegalPagesView = lazy(() =>
  import('./components/LegalPagesView').then((m) => ({ default: m.LegalPagesView }))
);
const NewBlankDocumentModal = lazy(() =>
  import('./components/NewBlankDocumentModal').then((m) => ({ default: m.NewBlankDocumentModal }))
);
const NotFoundScreen = lazy(() =>
  import('./components/NotFoundScreen').then((m) => ({ default: m.NotFoundScreen }))
);
const PasswordUnlockModal = lazy(() =>
  import('./components/PasswordUnlockModal').then((m) => ({ default: m.PasswordUnlockModal }))
);
const PdfToolsHub = lazy(() =>
  import('./components/PdfToolsHub').then((m) => ({ default: m.PdfToolsHub }))
);
const ProtectPdfModal = lazy(() =>
  import('./components/ProtectPdfModal').then((m) => ({ default: m.ProtectPdfModal }))
);
const SignatureModal = lazy(() =>
  import('./components/SignatureModal').then((m) => ({ default: m.SignatureModal }))
);
const ToolLandingView = lazy(() =>
  import('./components/ToolLandingView').then((m) => ({ default: m.ToolLandingView }))
);
const EditorialGuideView = lazy(() =>
  import('./components/EditorialGuideView').then((m) => ({ default: m.EditorialGuideView }))
);
import { releaseWasmExportWorker } from './wasm/wasmExportClient';
import {
  EDITORIAL_GUIDE_BY_SLUG,
  isEditorialGuideSlug,
} from './site/editorialGuides';
import {
  TOOL_LANDING_BY_SLUG,
  buildAbsoluteUrl,
  buildStructuredDataJsonLd,
  getNormalizedSiteOrigin,
  isToolLandingSlug,
  type ToolLandingSpec,
} from './site/seoCatalog';
import {
  MAX_LOCAL_FILE_BYTES,
  SITE_ROUTE_PATHS,
  checkBrowserCapabilities,
  classifyDocumentLoadError,
  getSiteRouteMeta,
  parseSiteRoute,
  type DocumentLoadErrorInfo,
  type SiteRoute,
} from './site/siteRoutes';
import {
  clamp01,
  formatBytes,
  getDisplayDimensions,
  reorderItems,
  rotateClockwise,
} from './pdf/coordinates';
import {
  buildExportedPdf,
  buildPdfFromImages,
  buildUnicodeFormAnnotationsForPage,
  createSampleContractPdf,
  extractUnicodeFormOverlays,
  flattenFormValuesIntoPdfBytes,
  inspectPdfSource,
} from './pdf/pdfEngine';
import { createBlankPdfBytes, type CreateBlankPdfOptions } from './pdf/blankDocument';
import {
  clearPdfJsCache,
  extractTextRunsForPage,
  rasterizePageWithBurnedRedactions,
  renderUnicodeTextPatchCanvas,
  sampleCanvasRegionColors,
  samplePageEdgeColor,
} from './pdf/pdfRenderer';
import {
  classifyPdfPasswordError,
  isPdfEncryptedBytes,
  unlockEncryptedPdfLocally,
} from './pdf/pdfUnlock';
import {
  buildMarginDeltaBox,
  buildPresetCanvasDeltaBox,
  composeCanvasBox,
  computeDeltaBoxBetweenCanvasBoxes,
  getEffectivePageDimensions,
  getPageTextRunsCacheKey,
  isIdentityCanvasBox,
  remapAnnotationForDeltaBox,
  remapTextRunsForDeltaBox,
  rotateCanvasBoxClockwise,
  serializeCanvasBoxKey,
  type MarginDeltaPt,
  type PageSizePresetId,
} from './pdf/pageCanvas';
import {
  BATCH_PAGE_NUMBER_PREFIX,
  BATCH_WATERMARK_PREFIX,
  buildBatchAnnotationsFromMatches,
  buildBatchPageNumberAnnotations,
  buildBatchReplaceAnnotations,
  buildBatchWatermarkAnnotations,
  cloneAnnotationForPaste,
  findBatchMatches,
  nudgeAnnotationByPoints,
} from './pdf/batchOperations';
import {
  IDLE_WIPE_DURATION_MS,
  computeIdleRemainingMs,
  parsePageRange,
  purgeBrowserSessionTraces,
  zeroizePdfBuffers,
} from './pdf/privacyVault';
import { computeFitWidthZoom, wrapAnnotationTextLines } from './pdf/textLayout';
import {
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  computeAutoFitZoomForContainer,
  computeInitialDocumentZoom,
  computeSmoothWheelZoom,
} from './pdf/smoothInteraction';
import { resolveColorForToolSwitch } from './pdf/toolState';
import {
  computeContainedImageRect,
  computeMoveRegionCapturePixels,
  orderAnnotationsForTwoPassExport,
  rotateAnnotationGeometryClockwise,
  sanitizeMoveRegionForClone,
} from './pdf/moveRegion';
import {
  SUPPORTED_IMPORT_ACCEPT,
  computeNativeImageExportPixelSize,
  computeNativeImageExportScale,
  convertAnyFileToPdfBytes,
  exportDocumentAsFormat,
  resolvePrimaryExportAction,
  sanitizeDownloadFilename,
} from './pdf/documentFormats';
import { buildTransparentElementCutoutRgba } from './ai/screenshotElementEngine';
import type {
  AcroFormFieldItem,
  CompressionPreset,
  DocumentSourceFormat,
  EditorSnapshot,
  EditorTool,
  ExportDocumentFormat,
  ExtractedTextRun,
  FormStampType,
  InspectorTab,
  PageNumberFormat,
  PageNumberPosition,
  PdfAnnotation,
  PdfMetadataInfo,
  PdfPageItem,
  SavedSignature,
  SearchMatch,
  SensitivePatternPreset,
  NormalizedRect,
} from './pdf/types';
import {
  clearCachedAiModels,
  getCachedAiModelsSummary,
  releaseAiWorkerMemory,
  runLocalMagicEraseOnCanvas,
  runLocalOcrOnCanvas,
  type CachedModelSummary,
} from './ai/localAiClient';
import type { OcrEngineMode } from './ai/modelRegistry';
import {
  preloadFontsForDetectedRuns,
  warmMatcherFontsInBackground,
} from './ai/canvasFontMatcher';
import { compositeSeamlessOcrEditPatch } from './ai/canvasTypography';
import {
  extractImageFileFromClipboardData,
  isEditableKeyboardTarget,
} from './ai/screenshotEditEngine';

const SIGNATURES_STORAGE_KEY = 'foliopdf_saved_signatures_v1';

const EMPTY_METADATA: PdfMetadataInfo = {
  title: '',
  author: '',
  subject: '',
  creator: '',
  producer: '',
  keywords: '',
};

function readSavedSignatures(): SavedSignature[] {
  try {
    const raw = window.localStorage.getItem(SIGNATURES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSignature[]) : [];
  } catch {
    return [];
  }
}

async function convertWebpBytesToPng(webpBytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(webpBytes);
  const blob = new Blob([copy], { type: 'image/webp' });
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(bitmap, 0, 0);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png');
    });
    const pngBuf = await pngBlob.arrayBuffer();
    return new Uint8Array(pngBuf);
  } finally {
    bitmap.close();
    copy.fill(0);
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode layer image.'));
    img.src = src;
  });
}

async function rotateDataUrlClockwise90(dataUrl: string): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w <= 0 || h <= 0) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = h;
  canvas.height = w;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -w / 2, -h / 2);
  const out = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return out;
}

async function compositeVisiblePageLayersToCanvas(params: {
  baseCanvas: HTMLCanvasElement;
  nativeEditCanvas: HTMLCanvasElement | null;
  pageAnnotations: PdfAnnotation[];
  pageWidthPt: number;
}): Promise<HTMLCanvasElement> {
  const { baseCanvas, nativeEditCanvas, pageAnnotations, pageWidthPt } = params;
  const workCanvas = document.createElement('canvas');
  workCanvas.width = baseCanvas.width;
  workCanvas.height = baseCanvas.height;
  const ctx = workCanvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D canvas context.');

  const W = workCanvas.width;
  const H = workCanvas.height;
  const ptScale = pageWidthPt > 0 ? W / pageWidthPt : 1;

  // Base rendered PDF page
  ctx.drawImage(baseCanvas, 0, 0);

  // Pass 1: repair layers (healed move-region origins + moved OCR/native edit holes)
  const { repairLayers, solidRepairLayers, foregroundLayers, redactionLayers } =
    orderAnnotationsForTwoPassExport(pageAnnotations);
  for (const repair of repairLayers) {
    try {
      const img = await loadImageElement(repair.backdropDataUrl);
      ctx.drawImage(
        img,
        repair.originRect.x * W,
        repair.originRect.y * H,
        repair.originRect.w * W,
        repair.originRect.h * H
      );
    } catch {
      // skip unreadable patch
    }
  }
  for (const solidRepair of solidRepairLayers) {
    ctx.fillStyle = solidRepair.backgroundColor || '#FFFFFF';
    ctx.fillRect(
      solidRepair.originRect.x * W,
      solidRepair.originRect.y * H,
      solidRepair.originRect.w * W,
      solidRepair.originRect.h * H
    );
  }

  // Native PDF text edits overlay (covers original runs seamlessly)
  const hasNativeEditCanvas = Boolean(
    nativeEditCanvas && nativeEditCanvas.width > 0 && nativeEditCanvas.height > 0
  );
  if (hasNativeEditCanvas && nativeEditCanvas) {
    ctx.drawImage(nativeEditCanvas, 0, 0, W, H);
  }

  // Pass 2: foreground annotations (whiteouts, magic-erase patches, lifted cutouts, images, signatures, shapes, highlights, ink, text, stamps, watermarks)
  for (const ann of foregroundLayers) {
    const x = ann.rect.x * W;
    const y = ann.rect.y * H;
    const w = ann.rect.w * W;
    const h = ann.rect.h * H;

    if (ann.kind === 'whiteout') {
      ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
      ctx.fillRect(x, y, w, h);
    } else if (ann.kind === 'move-region' || ann.kind === 'image' || ann.kind === 'signature') {
      if (!ann.imageDataUrl) continue;
      try {
        const img = await loadImageElement(ann.imageDataUrl);
        const preserveAspect =
          ann.kind === 'signature' || (ann.kind === 'image' && !ann.id.startsWith('ann-erase-'));
        if (preserveAspect && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const fitted = computeContainedImageRect(x, y, w, h, img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, fitted.x, fitted.y, fitted.width, fitted.height);
        } else {
          ctx.drawImage(img, x, y, w, h);
        }
      } catch {
        // skip unreadable image
      }
    } else if (ann.kind === 'edit-text') {
      if (ann.renderedPatchDataUrl) {
        try {
          const img = await loadImageElement(ann.renderedPatchDataUrl);
          ctx.drawImage(img, x, y, w, h);
        } catch {
          // skip unreadable patch
        }
      } else if (!hasNativeEditCanvas) {
        ctx.fillStyle = ann.backgroundColor || '#FFFFFF';
        ctx.fillRect(x, y, w, h);
        if (ann.text) {
          const fontPx = Math.max(8, (ann.fontSize || 12) * ptScale);
          const rotDeg = ((ann.rotationDeg ?? 0) % 360 + 360) % 360;
          const isRotated90Or270 = rotDeg === 90 || rotDeg === 270;
          const boxW = isRotated90Or270 ? h : w;
          const boxH = isRotated90Or270 ? w : h;
          ctx.save();
          if (rotDeg !== 0) {
            ctx.translate(x + w / 2, y + h / 2);
            ctx.rotate((rotDeg * Math.PI) / 180);
            ctx.translate(-boxW / 2, -boxH / 2);
          } else {
            ctx.translate(x, y);
          }
          ctx.fillStyle = ann.color || '#111827';
          ctx.font = `${ann.fontStyle === 'italic' ? 'italic ' : ''}${ann.fontWeight === 'bold' ? '700 ' : '400 '}${fontPx}px ${ann.fontFamily || 'sans-serif'}`;
          ctx.textBaseline = 'top';
          const lines = wrapAnnotationTextLines(
            ann.text,
            Math.max(fontPx * 2, boxW - 4),
            (s) => ctx.measureText(s).width
          );
          const lineH = fontPx * (ann.nativeTextGeometry?.lineHeightRatio ?? 1.24);
          lines.forEach((line, idx) => {
            ctx.fillText(line, 2, 2 + idx * lineH);
          });
          ctx.restore();
        }
      }
    } else if (ann.kind === 'text') {
      const rotDeg = ((ann.rotationDeg ?? 0) % 360 + 360) % 360;
      const isRotated90Or270 = rotDeg === 90 || rotDeg === 270;
      const boxW = isRotated90Or270 ? h : w;
      const boxH = isRotated90Or270 ? w : h;
      ctx.save();
      if (rotDeg !== 0) {
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate((rotDeg * Math.PI) / 180);
        ctx.translate(-boxW / 2, -boxH / 2);
      } else {
        ctx.translate(x, y);
      }
      if (ann.backgroundColor) {
        ctx.fillStyle = ann.backgroundColor;
        ctx.fillRect(0, 0, boxW, boxH);
      }
      if (ann.text) {
        const fontPx = Math.max(8, (ann.fontSize || 12) * ptScale);
        ctx.fillStyle = ann.color || '#111827';
        ctx.font = `${ann.fontStyle === 'italic' ? 'italic ' : ''}${ann.fontWeight === 'bold' ? '700 ' : '400 '}${fontPx}px ${ann.fontFamily || 'sans-serif'}`;
        ctx.textBaseline = 'top';
        const lines = wrapAnnotationTextLines(
          ann.text,
          Math.max(fontPx * 2, boxW - 4),
          (s) => ctx.measureText(s).width
        );
        const lineH = fontPx * 1.24;
        lines.forEach((line, idx) => {
          ctx.fillText(line, 2, 2 + idx * lineH);
        });
      }
      ctx.restore();
    } else if (ann.kind === 'check') {
      ctx.save();
      ctx.strokeStyle = ann.color || '#111827';
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.16, y + h * 0.54);
      ctx.lineTo(x + w * 0.42, y + h * 0.8);
      ctx.lineTo(x + w * 0.86, y + h * 0.22);
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === 'cross') {
      ctx.save();
      ctx.strokeStyle = ann.color || '#111827';
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.2, y + h * 0.2);
      ctx.lineTo(x + w * 0.8, y + h * 0.8);
      ctx.moveTo(x + w * 0.8, y + h * 0.2);
      ctx.lineTo(x + w * 0.2, y + h * 0.8);
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === 'watermark' && ann.text) {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 0.2;
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(-Math.PI / 6);
      const fontPx = Math.max(16, (ann.fontSize || 42) * ptScale);
      ctx.fillStyle = ann.color || '#64748B';
      ctx.font = `700 ${fontPx}px ${ann.fontFamily || 'sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, 0, 0);
      ctx.restore();
    } else if (ann.kind === 'highlight') {
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = ann.color || '#FACC15';
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (ann.kind === 'rect') {
      ctx.strokeStyle = ann.color || '#1D4ED8';
      ctx.lineWidth = Math.max(1, (ann.strokeWidth || 2) * ptScale);
      ctx.strokeRect(x, y, w, h);
    } else if (ann.kind === 'ink' && ann.points && ann.points.length > 1) {
      ctx.save();
      ctx.strokeStyle = ann.color || '#111827';
      ctx.lineWidth = Math.max(1, (ann.strokeWidth || 2) * ptScale);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x * W, ann.points[0].y * H);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * W, ann.points[i].y * H);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // Pass 3: burn-in redaction blocks always on top
  for (const ann of redactionLayers) {
    ctx.fillStyle = '#0B0F19';
    ctx.fillRect(ann.rect.x * W, ann.rect.y * H, ann.rect.w * W, ann.rect.h * H);
  }

  return workCanvas;
}

export default function App() {
  const [fileName, setFileName] = useState('');
  const [wasSessionWiped, setWasSessionWiped] = useState(false);
  const [sourceFiles, setSourceFiles] = useState<Record<string, Uint8Array>>({});
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [formFields, setFormFields] = useState<AcroFormFieldItem[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [metadata, setMetadata] = useState<PdfMetadataInfo>(EMPTY_METADATA);
  const [scrubMetadata, setScrubMetadata] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [autoWipeAfterExport, setAutoWipeAfterExport] = useState(false);
  const [idleAutoWipeEnabled, setIdleAutoWipeEnabled] = useState(false);
  const [idleRemainingMs, setIdleRemainingMs] = useState(IDLE_WIPE_DURATION_MS);
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>('original');
  const [lastExportedBytes, setLastExportedBytes] = useState<number | null>(null);

  const [sourceDocumentFormat, setSourceDocumentFormat] = useState<DocumentSourceFormat>('pdf');
  const [historyPast, setHistoryPast] = useState<EditorSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<EditorSnapshot[]>([]);

  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [scrollRequest, setScrollRequest] = useState<ScrollToPageRequest | null>(null);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [comparingOriginalAnnotationId, setComparingOriginalAnnotationId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [groupParagraphs, setGroupParagraphs] = useState(true);
  const [activeFormStamp, setActiveFormStamp] = useState<FormStampType>('check');
  const [styleState, setStyleState] = useState<ToolStyleState>({
    color: '#111827',
    fontSize: 12,
    strokeWidth: 2,
  });

  useEffect(() => {
    setComparingOriginalAnnotationId(null);
  }, [selectedAnnotationId]);

  // Universal color guard across ALL activeTool transitions (clicks, shortcuts, Escape, async tool completions, doc replace)
  const prevToolForColorRef = useRef<EditorTool>(activeTool);
  useEffect(() => {
    const prevTool = prevToolForColorRef.current;
    if (prevTool !== activeTool) {
      prevToolForColorRef.current = activeTool;
      setStyleState((prev) => {
        const nextColor = resolveColorForToolSwitch(prevTool, activeTool, prev.color);
        return nextColor === prev.color ? prev : { ...prev, color: nextColor };
      });
    }
  }, [activeTool]);
  const [zoom, setZoom] = useState(() => {
    if (typeof window === 'undefined' || window.innerWidth < 240) return 1.35;
    const isMobile = window.innerWidth < 768;
    const estLeftW = window.innerWidth >= 900 ? 216 : 0;
    const estRightW = window.innerWidth >= 1120 ? 284 : 0;
    const estStageW = Math.max(320, window.innerWidth - estLeftW - estRightW);
    return computeInitialDocumentZoom({
      pageWidthPt: 612,
      containerWidthPx: isMobile ? window.innerWidth : estStageW,
      isMobile,
    });
  });

  const [siteRoute, setSiteRoute] = useState<SiteRoute>(() =>
    typeof window !== 'undefined' ? parseSiteRoute(window.location.pathname) : 'editor'
  );
  const [attemptedPath, setAttemptedPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [documentError, setDocumentError] = useState<DocumentLoadErrorInfo | null>(null);
  const [pendingEncryptedPdf, setPendingEncryptedPdf] = useState<{
    bytes: Uint8Array;
    fileName: string;
    mode: 'replace' | 'merge';
    errorMessage: string | null;
    isUnlocking: boolean;
    progressText: string | null;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const handleExportPrimaryRef = useRef<() => void>(() => {});
  const handlePrintPdfRef = useRef<() => void>(() => {});
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);

  const browserCheck = useMemo(() => checkBrowserCapabilities(), []);

  const navigateToRoute = useCallback((next: Exclude<SiteRoute, 'not-found'>) => {
    const nextPath = SITE_ROUTE_PATHS[next];
    if (typeof window !== 'undefined') {
      try {
        if (window.location.pathname !== nextPath) {
          window.history.pushState({ route: next }, '', nextPath);
        }
      } catch {
        // Ignore History API restrictions in sandboxed origins
      }
    }
    setSiteRoute(next);
    setAttemptedPath(nextPath);
  }, []);

  const activeView: WorkspaceView | null =
    siteRoute === 'editor' ? 'editor' : siteRoute === 'tools' ? 'tools' : null;

  // Sync browser Back/Forward navigation with SPA route state
  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      setAttemptedPath(path);
      setSiteRoute(parseSiteRoute(path));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Dynamically keep document <title>, meta description, OpenGraph, canonical URL, and JSON-LD synced per route
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = getSiteRouteMeta(siteRoute);
    document.title = meta.title;

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    const configuredOrigin = getNormalizedSiteOrigin(
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SITE_URL
    );
    const runtimeOrigin =
      configuredOrigin ||
      (typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : '');
    const ogImageUrl = buildAbsoluteUrl('/og-card.jpg', runtimeOrigin);

    upsertMeta('name', 'description', meta.description);
    upsertMeta('name', 'robots', siteRoute === 'not-found' ? 'noindex, nofollow' : 'index, follow');
    upsertMeta('property', 'og:title', meta.title);
    upsertMeta('property', 'og:description', meta.description);
    upsertMeta('property', 'og:image', ogImageUrl);
    upsertMeta('name', 'twitter:title', meta.title);
    upsertMeta('name', 'twitter:description', meta.description);
    upsertMeta('name', 'twitter:image', ogImageUrl);

    if (runtimeOrigin && siteRoute !== 'not-found') {
      const canonicalUrl = buildAbsoluteUrl(meta.path, runtimeOrigin);
      upsertMeta('property', 'og:url', canonicalUrl);
      let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.appendChild(link);
      }
      link.href = canonicalUrl;
    }

    const existingJsonLd = document.getElementById('foliopdf-jsonld');
    if (siteRoute === 'not-found') {
      existingJsonLd?.remove();
    } else {
      const jsonLd = buildStructuredDataJsonLd({
        routePath: meta.path,
        title: meta.title,
        description: meta.description,
        origin: runtimeOrigin,
        toolSpec: isToolLandingSlug(siteRoute) ? TOOL_LANDING_BY_SLUG[siteRoute] : undefined,
        guideSpec: isEditorialGuideSlug(siteRoute) ? EDITORIAL_GUIDE_BY_SLUG[siteRoute] : undefined,
      });
      let scriptEl = existingJsonLd as HTMLScriptElement | null;
      if (!scriptEl) {
        scriptEl = document.createElement('script');
        scriptEl.id = 'foliopdf-jsonld';
        scriptEl.type = 'application/ld+json';
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = JSON.stringify(jsonLd);
    }
  }, [siteRoute]);

  // Listen for real browser offline/online transitions (banner ONLY renders when actually offline)
  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setOfflineBannerDismissed(false);
    };
    const onOnline = () => {
      setIsOffline(false);
      setOfflineBannerDismissed(false);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Protect users from accidentally closing a tab with unsaved document edits (annotations, page rotations/deletions/merges, form values, or metadata)
  useEffect(() => {
    if (!hasUnsavedChanges && annotations.length === 0 && historyPast.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges, annotations.length, historyPast.length]);

  // Surface unexpected background async/worker rejections gently instead of failing silently
  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : '';
      if (!msg || /RenderingCancelledException/i.test(msg)) return;
      setStatusNotice(`Background task interrupted: ${msg.slice(0, 120)}`);
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', onUnhandledRejection);
  }, []);

  const [showLeftRail, setShowLeftRail] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [showRightInspector, setShowRightInspector] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1120 : true
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('find');

  const [textRunsByPage, setTextRunsByPage] = useState<Record<string, ExtractedTextRun[]>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activePatternPreset, setActivePatternPreset] = useState<SensitivePatternPreset | null>(
    null
  );

  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>(readSavedSignatures);
  const [activeSignatureId, setActiveSignatureId] = useState<string | null>(
    () => readSavedSignatures()[0]?.id ?? null
  );
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [newBlankModalOpen, setNewBlankModalOpen] = useState(false);
  const [protectModalOpen, setProtectModalOpen] = useState(false);
  const [pendingImageDataUrl, setPendingImageDataUrl] = useState<string | null>(null);
  const [pendingImageAspectRatio, setPendingImageAspectRatio] = useState<number>(1.4);
  const [cropFillMode, setCropFillMode] = useState<'auto' | string>('auto');
  const [autoEdgeFillColor, setAutoEdgeFillColor] = useState<string>('#FFFFFF');
  const [whiteoutFillMode, setWhiteoutFillMode] = useState<'auto' | string>('auto');

  const [isExporting, setIsExporting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [aiTask, setAiTask] = useState<{
    kind: 'ocr' | 'magic-erase' | 'move-region';
    pageId: string;
    stage: string;
    percent: number;
    rect?: NormalizedRect;
  } | null>(null);
  const [ocrEngineMode, setOcrEngineMode] = useState<OcrEngineMode>('ocria-multilingual');
  const [cachedAiSummary, setCachedAiSummary] = useState<CachedModelSummary>({
    cachedCount: 0,
    cachedIds: [],
    estimatedBytes: 0,
  });

  const openFileInputRef = useRef<HTMLInputElement | null>(null);
  const mergeFileInputRef = useRef<HTMLInputElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const imagesToPdfInputRef = useRef<HTMLInputElement | null>(null);
  const stageContainerRef = useRef<HTMLElement | null>(null);
  const pageCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const ocrRecompositeSeqRef = useRef<Map<string, number>>(new Map());
  const clipboardAnnotationRef = useRef<PdfAnnotation | null>(null);
  const lastActivityMsRef = useRef<number>(Date.now());
  const sourceFilesRef = useRef<Record<string, Uint8Array>>(sourceFiles);
  sourceFilesRef.current = sourceFiles;
  const pagesRef = useRef<PdfPageItem[]>(pages);
  pagesRef.current = pages;
  const annotationsRef = useRef<PdfAnnotation[]>(annotations);
  annotationsRef.current = annotations;
  const activePageIdRef = useRef<string | null>(activePageId);
  activePageIdRef.current = activePageId;
  const docSessionRef = useRef<number>(0);
  const autoOcrAttemptedPageIdsRef = useRef<Set<string>>(new Set());
  const isAutoZoomRef = useRef<boolean>(true);
  const userToggledLeftRailRef = useRef<boolean>(false);
  const userToggledRightInspectorRef = useRef<boolean>(false);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;

  const registerPageCanvas = useCallback((pageId: string, canvas: HTMLCanvasElement | null) => {
    if (canvas) {
      pageCanvasesRef.current.set(pageId, canvas);
    } else {
      pageCanvasesRef.current.delete(pageId);
    }
  }, []);

  const refreshCachedAiSummary = useCallback(() => {
    void getCachedAiModelsSummary().then(setCachedAiSummary);
  }, []);

  useEffect(() => {
    refreshCachedAiSummary();
  }, [refreshCachedAiSummary]);

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
  }, []);

  const jumpToPage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    setScrollRequest((prev) => ({ pageId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // Keep sidebars and auto-fit zoom synchronized when resizing or when an iframe expands
  // from a narrow/collapsed initial mount width into a full desktop workspace.
  useEffect(() => {
    const syncLayoutForViewport = () => {
      const vw = window.innerWidth;
      if (vw < 240) return; // Ignore hidden/collapsed 0px iframe frames

      if (vw < 900) {
        setShowLeftRail(false);
        setShowRightInspector(false);
      } else {
        if (!userToggledLeftRailRef.current) setShowLeftRail(true);
        if (!userToggledRightInspectorRef.current) {
          setShowRightInspector(vw >= 1120);
        }
      }

      const stageW = stageContainerRef.current?.clientWidth || vw;
      const refPage =
        pagesRef.current.find((p) => p.id === activePageIdRef.current) ?? pagesRef.current[0];
      const pageW = refPage ? getEffectivePageDimensions(refPage).width : 612;
      const nextZoom = computeAutoFitZoomForContainer({
        pageWidthPt: pageW,
        containerWidthPx: stageW,
        viewportWidthPx: vw,
        isAutoZoomEnabled: isAutoZoomRef.current,
        currentZoom: zoomRef.current,
      });
      if (nextZoom !== null) {
        setZoom(nextZoom);
      }
    };

    syncLayoutForViewport();
    window.addEventListener('resize', syncLayoutForViewport);

    const stageEl = stageContainerRef.current;
    let ro: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect?.width ?? stageEl.clientWidth;
        const vw = window.innerWidth;
        if (width < 220 || vw < 240) return;
        const refPage =
          pagesRef.current.find((p) => p.id === activePageIdRef.current) ?? pagesRef.current[0];
        const pageW = refPage ? getEffectivePageDimensions(refPage).width : 612;
        const nextZoom = computeAutoFitZoomForContainer({
          pageWidthPt: pageW,
          containerWidthPx: width,
          viewportWidthPx: vw,
          isAutoZoomEnabled: isAutoZoomRef.current,
          currentZoom: zoomRef.current,
        });
        if (nextZoom !== null) {
          setZoom(nextZoom);
        }
      });
      ro.observe(stageEl);
    }

    return () => {
      window.removeEventListener('resize', syncLayoutForViewport);
      ro?.disconnect();
    };
  }, [siteRoute]);

  // Automatically zero-fill sensitive PDF RAM buffers and release pdf.js workers on tab close
  useEffect(() => {
    const handleUnload = () => {
      zeroizePdfBuffers(Object.values(sourceFilesRef.current));
      clearPdfJsCache();
    };
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
    };
  }, []);

  useEffect(() => {
    try {
      if (savedSignatures.length === 0) {
        window.localStorage.removeItem(SIGNATURES_STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          SIGNATURES_STORAGE_KEY,
          JSON.stringify(savedSignatures.slice(0, 8))
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }, [savedSignatures]);

  const handleZeroTraceWipe = useCallback(
    async (reason?: string) => {
      docSessionRef.current += 1;
      setAiTask(null);
      const bytesWiped = zeroizePdfBuffers(Object.values(sourceFilesRef.current));
      clearPdfJsCache();
      setSourceFiles({});
      setPages([]);
      setAnnotations([]);
      setFormFields([]);
      setFormValues({});
      setMetadata(EMPTY_METADATA);
      setHistoryPast([]);
      setHistoryFuture([]);
      setHasUnsavedChanges(false);
      setActivePageId(null);
      setSelectedAnnotationId(null);
      setTextRunsByPage({});
      setSearchQuery('');
      setActivePatternPreset(null);
      setPendingImageDataUrl(null);
      setSavedSignatures([]);
      setActiveSignatureId(null);
      setLastExportedBytes(null);
      setFileName('');
      setWasSessionWiped(true);
      setSourceDocumentFormat('pdf');
      clipboardAnnotationRef.current = null;
      autoOcrAttemptedPageIdsRef.current.clear();
      lastActivityMsRef.current = Date.now();
      setIdleRemainingMs(IDLE_WIPE_DURATION_MS);

      await releaseAiWorkerMemory();
      releaseWasmExportWorker();
      const { clearedStorageKeys, preservedCaches } = await purgeBrowserSessionTraces();
      refreshCachedAiSummary();
      flashNotice(
        reason ??
          (preservedCaches > 0
            ? `Zero-Trace Wipe complete: overwritten ${formatBytes(bytesWiped)} in RAM & cleared ${clearedStorageKeys} session item(s). Local OCR models stay cached for instant reuse.`
            : `Zero-Trace Wipe complete: overwritten ${formatBytes(bytesWiped)} in RAM & cleared ${clearedStorageKeys} session item(s).`)
      );
    },
    [flashNotice, refreshCachedAiSummary]
  );

  // Optional 10-minute inactivity auto-wipe guard for sensitive documents
  useEffect(() => {
    if (!idleAutoWipeEnabled || pages.length === 0) {
      setIdleRemainingMs(IDLE_WIPE_DURATION_MS);
      return;
    }

    lastActivityMsRef.current = Date.now();
    setIdleRemainingMs(IDLE_WIPE_DURATION_MS);

    const markActive = () => {
      lastActivityMsRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'wheel',
      'input',
    ];
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const interval = window.setInterval(() => {
      const rem = computeIdleRemainingMs(lastActivityMsRef.current, Date.now(), IDLE_WIPE_DURATION_MS);
      setIdleRemainingMs(rem);
      if (rem <= 0) {
        window.clearInterval(interval);
        void handleZeroTraceWipe(
          '10-minute inactivity limit reached — document RAM & browser cache wiped automatically.'
        );
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
      events.forEach((evt) => window.removeEventListener(evt, markActive));
    };
  }, [handleZeroTraceWipe, idleAutoWipeEnabled, pages.length]);

  const loadPdfDocumentBytes = useCallback(
    async (
      bytes: Uint8Array,
      nextName: string,
      mode: 'replace' | 'merge',
      options?: {
        isBlankOrigin?: boolean;
        initialTool?: EditorTool;
        preExtractedTextRunsByPageIndex?: Record<number, ExtractedTextRun[]>;
        skipEncryptionCheck?: boolean;
      }
    ) => {
      try {
        if (!bytes || bytes.byteLength < 8) {
          throw new Error('This file is empty or not a valid PDF document.');
        }

        let workingBytes = bytes;
        let preExtractedRuns = options?.preExtractedTextRunsByPageIndex;
        let autoUnlockedPermissions = false;

        if (!options?.skipEncryptionCheck && (await isPdfEncryptedBytes(bytes))) {
          try {
            const unlocked = await unlockEncryptedPdfLocally({ bytes, password: '' });
            workingBytes = unlocked.unlockedBytes;
            preExtractedRuns = unlocked.preExtractedTextRunsByPageIndex;
            autoUnlockedPermissions = true;
          } catch (unlockErr) {
            const kind = classifyPdfPasswordError(unlockErr);
            if (kind === 'need-password' || kind === 'incorrect-password') {
              setPendingEncryptedPdf({
                bytes: bytes.slice(),
                fileName: nextName,
                mode,
                errorMessage: null,
                isUnlocking: false,
                progressText: null,
              });
              return false;
            }
            throw unlockErr;
          }
        }

        const info = await inspectPdfSource(workingBytes);
        if (info.pageCount === 0) {
          throw new Error('This PDF contains zero readable pages.');
        }

        const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newPages: PdfPageItem[] = info.pageDimensions.map((dim, idx) => ({
          id: `${sourceId}-p${idx}`,
          sourceId,
          sourcePageIndex: idx,
          rotation: 0,
          widthPt: dim.widthPt || 612,
          heightPt: dim.heightPt || 792,
          ...(dim.nativeRotation ? { nativeRotation: dim.nativeRotation } : {}),
          ...(dim.nativeImagePx ? { nativeImagePx: dim.nativeImagePx } : {}),
          ...(options?.isBlankOrigin ? { isBlankOrigin: true } : {}),
        }));

        const seededRuns: Record<string, ExtractedTextRun[]> = {};
        if (preExtractedRuns) {
          newPages.forEach((p, idx) => {
            const runs = preExtractedRuns?.[idx];
            if (runs && runs.length > 0) {
              seededRuns[getPageTextRunsCacheKey(p)] = runs;
            }
          });
        }

        if (mode === 'replace') {
          // Invalidate any in-flight local OCR / Magic Erase / Move Region workers from prior doc
          docSessionRef.current += 1;
          setAiTask(null);
          // Zero out previous document RAM buffers before loading the new file
          zeroizePdfBuffers(Object.values(sourceFilesRef.current));
          clearPdfJsCache();
          setSourceFiles({ [sourceId]: workingBytes });
          setPages(newPages);
          setAnnotations([]);
          setHistoryPast([]);
          setHistoryFuture([]);
          setHasUnsavedChanges(false);
          setMetadata(info.metadata);
          setFormFields(info.formFields);
          const initValues: Record<string, string | boolean> = {};
          for (const field of info.formFields) {
            initValues[field.name] = field.value;
          }
          setFormValues(initValues);
          setLastExportedBytes(null);
          setWasSessionWiped(false);
          setFileName(nextName);
          setActivePageId(newPages[0]?.id ?? null);
          setSelectedAnnotationId(null);
          setActiveTool(options?.initialTool ?? 'select');
          setPendingImageDataUrl(null);
          setTextRunsByPage(seededRuns);
          setSearchQuery('');
          setActivePatternPreset(null);
          if (stageContainerRef.current) {
            stageContainerRef.current.scrollTop = 0;
          }

          // Auto-fit every newly opened document cleanly to the active canvas width on both desktop & mobile
          isAutoZoomRef.current = true;
          const first = newPages[0];
          const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
          if (vw > 0 && vw < 1120) {
            setShowRightInspector(false);
          }
          if (vw > 0 && vw < 900) {
            setShowLeftRail(false);
          }
          const containerW = stageContainerRef.current?.clientWidth || vw;
          if (first && containerW >= 220 && vw >= 240) {
            setZoom(
              computeInitialDocumentZoom({
                pageWidthPt: first.widthPt,
                containerWidthPx: containerW,
                isMobile: vw < 768,
              })
            );
          }
          if (autoUnlockedPermissions) {
            flashNotice(`Unlocked restrictions on ${nextName} locally — ready to edit.`);
          }
        } else {
          setHistoryPast((prev) => [...prev.slice(-24), { pages, annotations }]);
          setHistoryFuture([]);
          setHasUnsavedChanges(true);
          setSourceFiles((prev) => ({ ...prev, [sourceId]: workingBytes }));
          setPages((prev) => [...prev, ...newPages]);
          if (Object.keys(seededRuns).length > 0) {
            setTextRunsByPage((prev) => ({ ...prev, ...seededRuns }));
          }
          if (info.formFields.length > 0) {
            setFormFields((prev) => [...prev, ...info.formFields]);
          }
          flashNotice(`Merged ${newPages.length} page(s) from ${nextName} locally.`);
        }
      } catch (err) {
        setDocumentError(
          classifyDocumentLoadError({
            error: err,
            fileName: nextName,
            fileSizeBytes: bytes?.byteLength,
          })
        );
        return false;
      }
      return true;
    },
    [annotations, flashNotice, pages]
  );

  const handleSubmitPdfPassword = useCallback(
    async (password: string) => {
      if (!pendingEncryptedPdf) return;
      const target = pendingEncryptedPdf;
      setPendingEncryptedPdf((prev) =>
        prev
          ? { ...prev, isUnlocking: true, errorMessage: null, progressText: 'Decrypting locally...' }
          : null
      );
      try {
        const unlocked = await unlockEncryptedPdfLocally({
          bytes: target.bytes,
          password,
          onProgress: (cur, total) => {
            setPendingEncryptedPdf((prev) =>
              prev ? { ...prev, progressText: `Unlocking page ${cur} of ${total} locally...` } : null
            );
          },
        });
        target.bytes.fill(0);
        setPendingEncryptedPdf(null);
        const loaded = await loadPdfDocumentBytes(
          unlocked.unlockedBytes,
          target.fileName,
          target.mode,
          {
            preExtractedTextRunsByPageIndex: unlocked.preExtractedTextRunsByPageIndex,
            skipEncryptionCheck: true,
          }
        );
        if (loaded) {
          navigateToRoute('editor');
          flashNotice(
            `Unlocked ${target.fileName} (${unlocked.pageCount} ${unlocked.pageCount === 1 ? 'page' : 'pages'}) locally — ready to edit.`
          );
        }
      } catch (err) {
        const kind = classifyPdfPasswordError(err);
        setPendingEncryptedPdf((prev) =>
          prev
            ? {
                ...prev,
                isUnlocking: false,
                progressText: null,
                errorMessage:
                  kind === 'incorrect-password'
                    ? 'Incorrect password. Please double-check and try again.'
                    : err instanceof Error
                      ? err.message
                      : 'Could not unlock this PDF.',
              }
            : null
        );
      }
    },
    [flashNotice, loadPdfDocumentBytes, navigateToRoute, pendingEncryptedPdf]
  );

  const handleCancelPdfPassword = useCallback(() => {
    setPendingEncryptedPdf((prev) => {
      if (prev) prev.bytes.fill(0);
      return null;
    });
  }, []);

  const handleCreateBlankDocument = useCallback(
    async (options: CreateBlankPdfOptions) => {
      const created = await createBlankPdfBytes(options);
      setSourceDocumentFormat('pdf');
      const loaded = await loadPdfDocumentBytes(created.bytes, created.fileName, 'replace', {
        isBlankOrigin: true,
        initialTool: 'text',
      });
      if (loaded) {
        navigateToRoute('editor');
        flashNotice(
          `Created ${created.fileName} (${created.pageCount} ${created.pageCount === 1 ? 'page' : 'pages'}) — click anywhere on the page to start typing.`
        );
      }
    },
    [flashNotice, loadPdfDocumentBytes, navigateToRoute]
  );

  const loadSampleDocument = useCallback(async () => {
    const bytes = await createSampleContractPdf();
    setSourceDocumentFormat('pdf');
    await loadPdfDocumentBytes(bytes, 'Northwind-Agreement-2026.pdf', 'replace');
  }, [loadPdfDocumentBytes]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? pages[0] ?? null,
    [pages, activePageId]
  );

  useEffect(() => {
    if (!activePage) return;
    const key = getPageTextRunsCacheKey(activePage);
    if (textRunsByPage[key]) return;
    let cancelled = false;

    void extractTextRunsForPage({
      pageItem: activePage,
      sourceBytes: sourceFiles[activePage.sourceId],
    })
      .then((runs) => {
        if (!cancelled) {
          setTextRunsByPage((prev) => ({ ...prev, [key]: runs }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activePage, sourceFiles, textRunsByPage]);

  // Refresh sampled edge color when entering Crop & Margins mode or changing active page
  useEffect(() => {
    if (activeTool !== 'crop' || !activePage) return;
    const sample = () => {
      const canvas = pageCanvasesRef.current.get(activePage.id) ?? null;
      if (canvas && canvas.width >= 8 && canvas.height >= 8) {
        setAutoEdgeFillColor(samplePageEdgeColor(canvas));
      } else {
        setAutoEdgeFillColor('#FFFFFF');
      }
    };
    sample();
    const timer = window.setTimeout(sample, 160);
    return () => window.clearTimeout(timer);
  }, [activeTool, activePage]);

  // Proactively index text runs across all pages in the background so Batch Find & Redact All
  // works instantaneously across the entire document without visiting every page first.
  useEffect(() => {
    if (pages.length === 0) return;
    let cancelled = false;
    const unindexed = pages.filter((p) => !textRunsByPage[getPageTextRunsCacheKey(p)]);
    if (unindexed.length === 0) return;

    void (async () => {
      for (const p of unindexed) {
        if (cancelled) break;
        const key = getPageTextRunsCacheKey(p);
        try {
          const runs = await extractTextRunsForPage({
            pageItem: p,
            sourceBytes: sourceFiles[p.sourceId],
          });
          if (!cancelled) {
            setTextRunsByPage((prev) => (prev[key] ? prev : { ...prev, [key]: runs }));
          }
        } catch {
          // Skip unreadable page cleanly
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pages, sourceFiles, textRunsByPage]);

  const pushHistory = useCallback(() => {
    setHistoryPast((prev) => [...prev.slice(-29), { pages, annotations }]);
    setHistoryFuture([]);
    setHasUnsavedChanges(true);
  }, [annotations, pages]);

  const handleFitWidth = useCallback(() => {
    if (!activePage) return;
    isAutoZoomRef.current = true;
    const dims = getEffectivePageDimensions(activePage);
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const containerW =
      stageContainerRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 800);
    const containerH =
      stageContainerRef.current?.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 600);
    const fitW = computeFitWidthZoom(dims.width, containerW, isMobile ? 28 : 76);
    const availH = Math.max(200, containerH - (isMobile ? 28 : 48));
    const fitH = Math.max(0.35, Math.min(3.0, Math.round((availH / Math.max(120, dims.height)) * 100) / 100));
    // If already fitted to width and the page still overflows vertically, toggle cleanly to fit whole page
    if (Math.abs(zoomRef.current - fitW) < 0.015 && fitH < fitW - 0.02) {
      isAutoZoomRef.current = false;
      setZoom(fitH);
    } else {
      setZoom(fitW);
    }
  }, [activePage]);

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryFuture((prev) => [{ pages, annotations }, ...prev.slice(0, 29)]);
    setHistoryPast((prev) => prev.slice(0, -1));
    setPages(previous.pages);
    setAnnotations(previous.annotations);
    setSelectedAnnotationId(null);
  }, [annotations, historyPast, pages]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryPast((prev) => [...prev.slice(-29), { pages, annotations }]);
    setHistoryFuture((prev) => prev.slice(1));
    setPages(next.pages);
    setAnnotations(next.annotations);
    setSelectedAnnotationId(null);
  }, [annotations, historyFuture, pages]);

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      pushHistory();
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      setSelectedAnnotationId((curr) => (curr === id ? null : curr));
    },
    [pushHistory]
  );

  const handleDuplicateAnnotation = useCallback(
    (id: string) => {
      const target = annotations.find((a) => a.id === id);
      if (!target) return;
      pushHistory();
      const cleanTarget = sanitizeMoveRegionForClone(target);
      const copyId = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const offsetX = Math.min(0.025, 1 - (cleanTarget.rect.x + cleanTarget.rect.w));
      const offsetY = Math.min(0.025, 1 - (cleanTarget.rect.y + cleanTarget.rect.h));
      const copy: PdfAnnotation = {
        ...cleanTarget,
        id: copyId,
        rect: {
          ...cleanTarget.rect,
          x: clamp01(cleanTarget.rect.x + offsetX),
          y: clamp01(cleanTarget.rect.y + offsetY),
        },
        points: cleanTarget.points?.map((p) => ({
          x: clamp01(p.x + offsetX),
          y: clamp01(p.y + offsetY),
        })),
      };
      setAnnotations((prev) => [...prev, copy]);
      setSelectedAnnotationId(copyId);
    },
    [annotations, pushHistory]
  );

  const handleCopySelectedAnnotation = useCallback(() => {
    if (!selectedAnnotationId) return;
    const target = annotations.find((a) => a.id === selectedAnnotationId);
    if (!target) return;
    clipboardAnnotationRef.current = { ...target, rect: { ...target.rect } };
    flashNotice('Copied — switch to any page and press Ctrl+V to paste in place.');
  }, [annotations, flashNotice, selectedAnnotationId]);

  const handlePasteAnnotation = useCallback(() => {
    const source = clipboardAnnotationRef.current;
    if (!source || !activePage) return;
    pushHistory();
    const newId = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const pasted = cloneAnnotationForPaste({
      source,
      targetPageId: activePage.id,
      newId,
    });
    setAnnotations((prev) => [...prev, pasted]);
    setSelectedAnnotationId(newId);
    setActiveTool('select');
    flashNotice(
      source.pageId === activePage.id
        ? 'Pasted copy on current page.'
        : 'Pasted in exact position on this page.'
    );
  }, [activePage, flashNotice, pushHistory]);

  // Keyboard shortcuts (Undo, Redo, Copy/Paste across pages, Duplicate, Delete, 1pt/10pt Arrow nudge, Single-key tools, Escape)
  useEffect(() => {
    const TOOL_SHORTCUTS: Record<string, EditorTool> = {
      v: 'select',
      e: 'edit-text',
      t: 'text',
      f: 'form',
      h: 'highlight',
      d: 'draw',
      b: 'rect',
      r: 'redact',
      w: 'whiteout',
      m: 'magic-erase',
      k: 'move-region',
      c: 'crop',
      s: 'sign',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (siteRoute !== 'editor' || documentError) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (siteRoute !== 'editor') navigateToRoute('editor');
        setSelectedAnnotationId(null);
        setShowRightInspector(true);
        setInspectorTab('find');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 35);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleExportPrimaryRef.current();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintPdfRef.current();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && selectedAnnotationId) {
        if (isTyping) return;
        e.preventDefault();
        handleCopySelectedAnnotation();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && clipboardAnnotationRef.current) {
        if (isTyping) return;
        e.preventDefault();
        handlePasteAnnotation();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd')) {
        e.preventDefault();
        isAutoZoomRef.current = false;
        setZoom((z) => Math.min(MAX_EDITOR_ZOOM, Math.round((z + 0.2) * 100) / 100));
        return;
      }

      if ((e.metaKey || e.ctrlKey) && (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        isAutoZoomRef.current = false;
        setZoom((z) => Math.max(MIN_EDITOR_ZOOM, Math.round((z - 0.2) * 100) / 100));
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault();
        if (e.shiftKey && activePage) {
          handleFitWidth();
        } else {
          isAutoZoomRef.current = false;
          setZoom(1);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && selectedAnnotationId) {
        if (isTyping) return;
        e.preventDefault();
        handleDuplicateAnnotation(selectedAnnotationId);
        return;
      }

      if (!isTyping && (e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        handleDeleteAnnotation(selectedAnnotationId);
        return;
      }

      if (
        !isTyping &&
        selectedAnnotationId &&
        activePage &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const stepPt = e.shiftKey ? 10 : 1;
        const dxPt = e.key === 'ArrowLeft' ? -stepPt : e.key === 'ArrowRight' ? stepPt : 0;
        const dyPt = e.key === 'ArrowUp' ? -stepPt : e.key === 'ArrowDown' ? stepPt : 0;
        const dims = getEffectivePageDimensions(activePage);
        pushHistory();
        setAnnotations((prev) =>
          prev.map((a) =>
            a.id === selectedAnnotationId
              ? nudgeAnnotationByPoints({
                  annotation: a,
                  dxPt,
                  dyPt,
                  pageWidthPt: dims.width,
                  pageHeightPt: dims.height,
                })
              : a
          )
        );
        return;
      }

      if (!isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'i') {
          e.preventDefault();
          imageFileInputRef.current?.click();
          return;
        }
        const mappedTool = TOOL_SHORTCUTS[lower];
        if (mappedTool) {
          e.preventDefault();
          if (mappedTool === 'sign' && savedSignatures.length === 0) {
            setSignatureModalOpen(true);
            return;
          }
          setStyleState((prev) => ({
            ...prev,
            color: resolveColorForToolSwitch(activeTool, mappedTool, prev.color),
          }));
          setActiveTool(mappedTool);
          if (mappedTool !== 'select') setSelectedAnnotationId(null);
          return;
        }
      }

      if (e.key === 'Escape') {
        if (document.activeElement instanceof HTMLTextAreaElement) {
          document.activeElement.blur();
        }
        setSelectedAnnotationId(null);
        setPendingImageDataUrl(null);
        setStyleState((prev) => ({
          ...prev,
          color: resolveColorForToolSwitch(activeTool, 'select', prev.color),
        }));
        setActiveTool('select');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePage,
    activeTool,
    documentError,
    handleCopySelectedAnnotation,
    handleDeleteAnnotation,
    handleDuplicateAnnotation,
    handlePasteAnnotation,
    handleRedo,
    handleUndo,
    navigateToRoute,
    pushHistory,
    savedSignatures.length,
    selectedAnnotationId,
    siteRoute,
  ]);

  const handleAddAnnotation = useCallback(
    (ann: PdfAnnotation) => {
      pushHistory();
      setAnnotations((prev) => [...prev, ann]);
      if (ann.kind === 'signature' || ann.kind === 'image' || ann.kind === 'text') {
        setActiveTool('select');
      }
    },
    [pushHistory]
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>, commitHistory = false) => {
      if (commitHistory) pushHistory();
      const existing = annotationsRef.current.find((a) => a.id === id);
      const mergedForRecomposite: PdfAnnotation | null =
        existing &&
        'renderedPatchDataUrl' in patch &&
        patch.renderedPatchDataUrl === undefined &&
        existing.kind === 'edit-text' &&
        existing.isOcrEdit &&
        existing.backdropDataUrl
          ? { ...existing, ...patch }
          : null;

      setAnnotations((prev) =>
        prev.map((a) => (a.id === id ? { ...a, ...patch } : a))
      );

      // Automatically recomposite OCR edit patches triggered from InspectorPanel or ToolRibbon
      if (mergedForRecomposite) {
        const targetAnn: PdfAnnotation = mergedForRecomposite;
        const pageItem = pagesRef.current.find((p) => p.id === targetAnn.pageId);
        if (pageItem) {
          const dims = getEffectivePageDimensions(pageItem);
          const nextSeq = (ocrRecompositeSeqRef.current.get(id) ?? 0) + 1;
          ocrRecompositeSeqRef.current.set(id, nextSeq);
          void compositeSeamlessOcrEditPatch({
            ann: targetAnn,
            pageWidthPt: dims.width,
            pageHeightPt: dims.height,
            preserveUnchangedPrefix: false,
          }).then((patchUrl) => {
            if (patchUrl && ocrRecompositeSeqRef.current.get(id) === nextSeq) {
              setAnnotations((prev) =>
                prev.map((a) => (a.id === id ? { ...a, renderedPatchDataUrl: patchUrl } : a))
              );
            }
          });
        }
      }
    },
    [pushHistory]
  );

  const handleApplyAnnotationBatch = useCallback(
    (
      mutation: {
        add?: PdfAnnotation[];
        update?: Array<{ id: string; patch: Partial<PdfAnnotation> }>;
        removeIds?: string[];
      },
      commitHistory = false
    ) => {
      const hasAdds = Boolean(mutation.add && mutation.add.length > 0);
      const hasUpdates = Boolean(mutation.update && mutation.update.length > 0);
      const hasRemovals = Boolean(mutation.removeIds && mutation.removeIds.length > 0);
      if (!hasAdds && !hasUpdates && !hasRemovals) return;
      if (commitHistory) pushHistory();

      const removeSet = hasRemovals ? new Set(mutation.removeIds) : null;
      const updateMap = hasUpdates
        ? new Map(mutation.update!.map((entry) => [entry.id, entry.patch]))
        : null;

      setAnnotations((prev) => {
        let next = removeSet ? prev.filter((a) => !removeSet.has(a.id)) : prev;
        if (updateMap && updateMap.size > 0) {
          next = next.map((a) => {
            const patch = updateMap.get(a.id);
            return patch ? { ...a, ...patch } : a;
          });
        }
        if (hasAdds) {
          const existingIds = new Set(next.map((a) => a.id));
          const fresh = mutation.add!.filter((a) => !existingIds.has(a.id));
          if (fresh.length > 0) {
            next = [...next, ...fresh];
          }
        }
        return next;
      });
    },
    [pushHistory]
  );

  const handleRotatePage = useCallback(
    async (pageId: string) => {
      if (document.activeElement instanceof HTMLTextAreaElement) {
        document.activeElement.blur();
        await new Promise((r) => window.setTimeout(r, 0));
      }
      const sessionAtStart = docSessionRef.current;
      const pageAnns = annotationsRef.current.filter((a) => a.pageId === pageId);

      // Rotate any raster patches/cutouts on this page 90° clockwise so they stay pixel-locked
      const rotatedById = new Map<string, PdfAnnotation>();
      for (const ann of pageAnns) {
        const rotatedGeom = rotateAnnotationGeometryClockwise(ann);
        const [rotImg, rotBackdrop, rotRendered] = await Promise.all([
          rotatedGeom.imageDataUrl
            ? rotateDataUrlClockwise90(rotatedGeom.imageDataUrl).catch(() => rotatedGeom.imageDataUrl)
            : Promise.resolve(undefined),
          rotatedGeom.backdropDataUrl
            ? rotateDataUrlClockwise90(rotatedGeom.backdropDataUrl).catch(
                () => rotatedGeom.backdropDataUrl
              )
            : Promise.resolve(undefined),
          rotatedGeom.renderedPatchDataUrl
            ? rotateDataUrlClockwise90(rotatedGeom.renderedPatchDataUrl).catch(
                () => rotatedGeom.renderedPatchDataUrl
              )
            : Promise.resolve(undefined),
        ]);
        rotatedById.set(ann.id, {
          ...rotatedGeom,
          ...(rotImg !== undefined ? { imageDataUrl: rotImg } : {}),
          ...(rotBackdrop !== undefined ? { backdropDataUrl: rotBackdrop } : {}),
          ...(rotRendered !== undefined ? { renderedPatchDataUrl: rotRendered } : {}),
        });
      }

      if (
        docSessionRef.current !== sessionAtStart ||
        !pagesRef.current.some((p) => p.id === pageId)
      ) {
        return;
      }

      pushHistory();
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                rotation: rotateClockwise(p.rotation),
                canvasBox: rotateCanvasBoxClockwise(p.canvasBox),
              }
            : p
        )
      );
      if (rotatedById.size > 0) {
        setAnnotations((prev) => prev.map((a) => rotatedById.get(a.id) ?? a));
      }
    },
    [pushHistory]
  );

  const resolveEffectiveCropFillColor = useCallback(
    (pageId: string): string => {
      if (cropFillMode !== 'auto') return cropFillMode;
      const canvas = pageCanvasesRef.current.get(pageId) ?? null;
      if (canvas && canvas.width >= 8 && canvas.height >= 8) {
        return samplePageEdgeColor(canvas);
      }
      return autoEdgeFillColor || '#FFFFFF';
    },
    [autoEdgeFillColor, cropFillMode]
  );

  const applyCanvasTransformToPages = useCallback(
    (
      targetPageIds: string[],
      computeDeltaForPage: (page: PdfPageItem) => NormalizedRect | null,
      noticeLabel: string,
      options?: { resetToIdentity?: boolean }
    ) => {
      const targetSet = new Set(targetPageIds);
      const deltasByPageId = new Map<string, NormalizedRect>();
      const nextPages = pagesRef.current.map((p) => {
        if (!targetSet.has(p.id)) return p;
        if (options?.resetToIdentity) {
          if (isIdentityCanvasBox(p.canvasBox)) return p;
          const actualDelta = computeDeltaBoxBetweenCanvasBoxes(p.canvasBox, undefined);
          deltasByPageId.set(p.id, actualDelta);
          return { ...p, canvasBox: undefined };
        }
        const requestedDelta = computeDeltaForPage(p);
        if (!requestedDelta) return p;
        const baseDims = getDisplayDimensions(p.widthPt, p.heightPt, p.rotation);
        const fillColor = resolveEffectiveCropFillColor(p.id);
        const nextBox = composeCanvasBox(
          p.canvasBox,
          requestedDelta,
          baseDims.width,
          baseDims.height,
          fillColor
        );
        const actualDelta = computeDeltaBoxBetweenCanvasBoxes(p.canvasBox, nextBox);
        if (isIdentityCanvasBox(actualDelta) && serializeCanvasBoxKey(p.canvasBox) === serializeCanvasBoxKey(nextBox)) {
          return p;
        }
        deltasByPageId.set(p.id, actualDelta);
        return { ...p, canvasBox: nextBox };
      });

      if (deltasByPageId.size === 0) {
        flashNotice('Canvas size unchanged (minimum page size is 36 × 36 pt).');
        return;
      }

      pushHistory();
      setPages(nextPages);

      // Remap all annotations on transformed pages so edits stay pixel-locked
      setAnnotations((prev) => {
        const next: PdfAnnotation[] = [];
        for (const ann of prev) {
          const delta = deltasByPageId.get(ann.pageId);
          if (!delta) {
            next.push(ann);
            continue;
          }
          const remapped = remapAnnotationForDeltaBox(ann, delta);
          if (remapped) next.push(remapped);
        }
        return next;
      });

      // Preserve any existing OCR text runs on screenshots without forcing a re-scan
      setTextRunsByPage((prev) => {
        const next = { ...prev };
        for (let i = 0; i < pagesRef.current.length; i += 1) {
          const oldPage = pagesRef.current[i];
          const newPage = nextPages[i];
          const delta = deltasByPageId.get(oldPage.id);
          if (!delta) continue;
          const oldKey = getPageTextRunsCacheKey(oldPage);
          const newKey = getPageTextRunsCacheKey(newPage);
          const existingRuns = prev[oldKey];
          if (Array.isArray(existingRuns) && existingRuns.length > 0 && !next[newKey]) {
            next[newKey] = remapTextRunsForDeltaBox(existingRuns, delta);
          }
        }
        return next;
      });

      setSelectedAnnotationId(null);
      flashNotice(noticeLabel);
    },
    [flashNotice, pushHistory, resolveEffectiveCropFillColor]
  );

  const handleApplyInteractiveCrop = useCallback(
    (pageId: string, cropRect: NormalizedRect, applyToAll: boolean) => {
      if (document.activeElement instanceof HTMLTextAreaElement) {
        document.activeElement.blur();
      }
      const targetIds = applyToAll ? pagesRef.current.map((p) => p.id) : [pageId];
      applyCanvasTransformToPages(
        targetIds,
        () => cropRect,
        applyToAll
          ? `Cropped all ${targetIds.length} pages cleanly. Press Ctrl+Z to undo.`
          : 'Cropped page cleanly. Press Ctrl+Z to undo.'
      );
    },
    [applyCanvasTransformToPages]
  );

  const handleApplyMargins = useCallback(
    (margins: MarginDeltaPt, applyToAll = false) => {
      if (!activePage) return;
      const targetIds = applyToAll ? pagesRef.current.map((p) => p.id) : [activePage.id];
      const isExpand =
        margins.top > 0 || margins.right > 0 || margins.bottom > 0 || margins.left > 0;
      applyCanvasTransformToPages(
        targetIds,
        (page) => {
          const dims = getEffectivePageDimensions(page);
          return buildMarginDeltaBox(dims.width, dims.height, margins);
        },
        isExpand
          ? applyToAll
            ? `Expanded margins across all ${targetIds.length} pages. Press Ctrl+Z to undo.`
            : 'Expanded page margins. Press Ctrl+Z to undo.'
          : applyToAll
            ? `Trimmed margins across all ${targetIds.length} pages. Press Ctrl+Z to undo.`
            : 'Trimmed page margins. Press Ctrl+Z to undo.'
      );
    },
    [activePage, applyCanvasTransformToPages]
  );

  const handleApplyPagePreset = useCallback(
    (preset: PageSizePresetId, applyToAll = false) => {
      if (!activePage) return;
      const targetIds = applyToAll ? pagesRef.current.map((p) => p.id) : [activePage.id];
      const presetNames: Record<PageSizePresetId, string> = {
        letter: 'Letter (8.5×11)',
        a4: 'A4',
        square: 'Square (1:1)',
        '16:9': 'Widescreen (16:9)',
      };
      applyCanvasTransformToPages(
        targetIds,
        (page) => {
          const dims = getEffectivePageDimensions(page);
          return buildPresetCanvasDeltaBox(dims.width, dims.height, preset);
        },
        `Resized canvas to ${presetNames[preset]} cleanly. Press Ctrl+Z to undo.`
      );
    },
    [activePage, applyCanvasTransformToPages]
  );

  const handleResetPageCanvas = useCallback(
    (applyToAll = false) => {
      if (!activePage) return;
      const targetIds = applyToAll
        ? pagesRef.current.filter((p) => !isIdentityCanvasBox(p.canvasBox)).map((p) => p.id)
        : !isIdentityCanvasBox(activePage.canvasBox)
          ? [activePage.id]
          : [];
      if (targetIds.length === 0) return;

      applyCanvasTransformToPages(
        targetIds,
        () => null,
        applyToAll
          ? 'Restored original page dimensions on all pages.'
          : 'Restored original uncropped page dimensions.',
        { resetToIdentity: true }
      );
    },
    [activePage, applyCanvasTransformToPages]
  );

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      const currPages = pagesRef.current;
      const index = currPages.findIndex((p) => p.id === pageId);
      if (index === -1) return;
      pushHistory();
      const original = currPages[index];
      const copyId = `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const copy: PdfPageItem = { ...original, id: copyId };
      const nextPages = [...currPages];
      nextPages.splice(index + 1, 0, copy);
      const copiedAnns = annotationsRef.current
        .filter((a) => a.pageId === pageId)
        .map((a) => ({
          ...a,
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pageId: copyId,
        }));
      setPages(nextPages);
      setAnnotations((prev) => [...prev, ...copiedAnns]);
      jumpToPage(copyId);
    },
    [jumpToPage, pushHistory]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      const currPages = pagesRef.current;
      if (currPages.length <= 1) return;
      pushHistory();
      const index = currPages.findIndex((p) => p.id === pageId);
      const nextPages = currPages.filter((p) => p.id !== pageId);
      setPages(nextPages);
      setAnnotations((prev) => prev.filter((a) => a.pageId !== pageId));
      if (activePageIdRef.current === pageId) {
        setActivePageId(nextPages[Math.max(0, index - 1)]?.id ?? nextPages[0]?.id ?? null);
      }
    },
    [pushHistory]
  );

  const handleReorderPages = useCallback(
    (fromIndex: number, toIndex: number) => {
      pushHistory();
      setPages((prev) => reorderItems(prev, fromIndex, toIndex));
    },
    [pushHistory]
  );

  const handleInsertBlankPage = useCallback(() => {
    pushHistory();
    const currPages = pagesRef.current;
    const activeIdx = currPages.findIndex((p) => p.id === activePageIdRef.current);
    const refPage = activeIdx >= 0 ? currPages[activeIdx] : currPages[currPages.length - 1];
    const refDims = refPage ? getEffectivePageDimensions(refPage) : { width: 612, height: 792 };
    const blankId = `blank-${Date.now()}`;
    const blank: PdfPageItem = {
      id: blankId,
      sourceId: 'blank',
      sourcePageIndex: -1,
      rotation: 0,
      widthPt: refDims.width,
      heightPt: refDims.height,
      isBlankOrigin: true,
    };
    const insertAt = activeIdx === -1 ? currPages.length : activeIdx + 1;
    const next = [...currPages];
    next.splice(insertAt, 0, blank);
    setPages(next);
    jumpToPage(blankId);
  }, [jumpToPage, pushHistory]);

  const triggerBinaryDownload = (bytes: Uint8Array, downloadName: string, mime: string) => {
    const safeName = sanitizeDownloadFilename(downloadName, 'document.pdf');
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // Revoke immediately and zero temporary copy
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      copy.fill(0);
    }, 500);
  };

  const handleExportPdf = async (
    subsetPages?: PdfPageItem[],
    customName?: string,
    presetOverride?: CompressionPreset,
    encryptPassword?: string
  ) => {
    if (document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      await new Promise((r) => window.setTimeout(r, 0));
    }
    const latestAnnotations = annotationsRef.current;
    const targetPages = subsetPages ?? pagesRef.current;
    if (targetPages.length === 0) return;
    const effectivePreset = presetOverride ?? compressionPreset;
    const cleanPassword = encryptPassword?.trim() || undefined;
    setIsExporting(true);
    try {
      const pdfBytes = await buildExportedPdf({
        pages: targetPages,
        sourceFiles,
        annotations: latestAnnotations,
        formValues,
        metadata,
        scrubMetadata,
        compressionPreset: effectivePreset,
        encryptPassword: cleanPassword,
        renderUnicodeTextPatch: renderUnicodeTextPatchCanvas,
        rasterizeRedactedPage: async (pageItem, pageAnns, opts, overrideSourceBytes) =>
          rasterizePageWithBurnedRedactions({
            pageItem,
            sourceBytes: overrideSourceBytes ?? sourceFiles[pageItem.sourceId],
            pageAnnotations: pageAnns,
            format: opts?.format ?? 'png',
            scale: opts?.scale ?? 2.0,
            quality: opts?.quality ?? 0.92,
          }),
      });
      const baseDefaultName = fileName.trim() || 'edited-document.pdf';
      const rawName =
        customName ??
        (cleanPassword
          ? `${baseDefaultName.replace(/\.pdf$/i, '')}-protected.pdf`
          : baseDefaultName);
      const outName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
      const exportedSize = pdfBytes.byteLength;
      triggerBinaryDownload(pdfBytes, outName, 'application/pdf');
      pdfBytes.fill(0);

      setLastExportedBytes(exportedSize);
      if (!subsetPages) {
        setHasUnsavedChanges(false);
      }
      const redCount = latestAnnotations.filter(
        (a) => a.kind === 'redact' && targetPages.some((p) => p.id === a.pageId)
      ).length;

      if (autoWipeAfterExport && !subsetPages) {
        await handleZeroTraceWipe(
          `Exported ${outName} (${formatBytes(exportedSize)}) & auto-wiped RAM and browser cache.`
        );
      } else if (cleanPassword) {
        flashNotice(
          `Exported ${outName} (${formatBytes(exportedSize)} · AES-256 encrypted) locally.`
        );
      } else {
        flashNotice(
          redCount > 0
            ? `Exported ${outName} (${formatBytes(exportedSize)}) with ${redCount} permanently burned redaction(s).`
            : `Exported ${outName} (${formatBytes(exportedSize)} · ${effectivePreset}) locally.`
        );
      }
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    if (document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      await new Promise((r) => window.setTimeout(r, 0));
    }
    const targetPages = pagesRef.current;
    if (targetPages.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const pdfBytes = await buildExportedPdf({
        pages: targetPages,
        sourceFiles,
        annotations: annotationsRef.current,
        formValues,
        metadata,
        scrubMetadata,
        compressionPreset: 'original',
        renderUnicodeTextPatch: renderUnicodeTextPatchCanvas,
        rasterizeRedactedPage: async (pageItem, pageAnns, opts, overrideSourceBytes) =>
          rasterizePageWithBurnedRedactions({
            pageItem,
            sourceBytes: overrideSourceBytes ?? sourceFiles[pageItem.sourceId],
            pageAnnotations: pageAnns,
            format: opts?.format ?? 'png',
            scale: opts?.scale ?? 2.0,
            quality: opts?.quality ?? 0.92,
          }),
      });
      const copy = new Uint8Array(pdfBytes);
      pdfBytes.fill(0);
      const blob = new Blob([copy], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.border = '0';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.src = url;

      let cleaned = false;
      let fallbackTimer: number | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
        window.removeEventListener('afterprint', cleanup);
        iframe.remove();
        URL.revokeObjectURL(url);
        copy.fill(0);
      };

      iframe.onload = () => {
        try {
          iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
          window.addEventListener('afterprint', cleanup, { once: true });
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          flashNotice('Your browser blocked embedded PDF printing — export the PDF to print.');
        }
        fallbackTimer = window.setTimeout(cleanup, 60_000);
      };
      document.body.appendChild(iframe);
      flashNotice('Opened print preview for your edited PDF (app toolbars excluded).');
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Unable to prepare PDF for printing.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSplitRange = (rangeText: string) => {
    const parsed = parsePageRange(rangeText, pages.length);
    if (parsed.error || parsed.indices.length === 0) {
      flashNotice(parsed.error || 'Enter a valid page range (e.g. 1-2, 3).');
      return;
    }
    const subset = parsed.indices.map((i) => pages[i]).filter(Boolean);
    const cleanRange = rangeText.replace(/\s+/g, '');
    const baseName = fileName.replace(/\.pdf$/i, '');
    void handleExportPdf(subset, `${baseName}-pages-${cleanRange}.pdf`);
  };

  const handleExportActivePagePng = async (
    customName?: string,
    imageFormat: 'png' | 'jpg' = 'png'
  ) => {
    if (document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      await new Promise((r) => window.setTimeout(r, 0));
    }
    const currentPages = pagesRef.current;
    const currentActiveId = activePageIdRef.current;
    const targetPage =
      currentPages.find((p) => p.id === currentActiveId) ?? currentPages[0] ?? null;
    if (!targetPage) return;
    const latestAnnotations = annotationsRef.current;
    const currentPageIdx = Math.max(0, currentPages.findIndex((p) => p.id === targetPage.id));
    setIsExporting(true);
    try {
      const pageAnns = latestAnnotations.filter((a) => a.pageId === targetPage.id);
      const rawSource = sourceFiles[targetPage.sourceId];
      const flattenedSource =
        rawSource && targetPage.sourcePageIndex !== -1
          ? await flattenFormValuesIntoPdfBytes(rawSource, formValues)
          : rawSource;
      const unicodeOverlays =
        rawSource && targetPage.sourcePageIndex !== -1 && Object.keys(formValues).length > 0
          ? await extractUnicodeFormOverlays(rawSource, formValues)
          : [];
      const unicodeFormAnns = buildUnicodeFormAnnotationsForPage(targetPage, unicodeOverlays);
      const effectivePageAnns =
        unicodeFormAnns.length > 0 ? [...unicodeFormAnns, ...pageAnns] : pageAnns;
      const exactPixelSize = computeNativeImageExportPixelSize(targetPage);
      const canvasEl = pageCanvasesRef.current.get(targetPage.id);
      const rawNativeScale = canvasEl?.dataset.nativePxPerPt
        ? Number(canvasEl.dataset.nativePxPerPt)
        : undefined;
      const exportScale = computeNativeImageExportScale({
        nativeImagePxPerPt: rawNativeScale,
        fallbackScale: 2.0,
      });
      const isJpg = imageFormat === 'jpg';
      const { bytes } = await rasterizePageWithBurnedRedactions({
        pageItem: targetPage,
        sourceBytes: flattenedSource,
        pageAnnotations: effectivePageAnns,
        format: isJpg ? 'jpeg' : 'png',
        quality: isJpg ? 0.92 : undefined,
        scale: exportScale,
        exactPixelSize,
      });
      if (flattenedSource && flattenedSource !== rawSource) {
        flattenedSource.fill(0);
      }
      const exportedSize = bytes.byteLength;
      const baseName = fileName.replace(/\.(pdf|png|jpe?g|webp)$/i, '');
      const ext = isJpg ? 'jpg' : 'png';
      const outName =
        customName ??
        (currentPages.length === 1 && sourceDocumentFormat === 'image'
          ? `${baseName}-edited.${ext}`
          : `${baseName}-page-${currentPageIdx + 1}.${ext}`);
      triggerBinaryDownload(bytes, outName, isJpg ? 'image/jpeg' : 'image/png');
      bytes.fill(0);
      setLastExportedBytes(exportedSize);
      if (currentPages.length === 1) {
        setHasUnsavedChanges(false);
      }
      const redCount = pageAnns.filter((a) => a.kind === 'redact').length;
      if (autoWipeAfterExport && sourceDocumentFormat === 'image') {
        await handleZeroTraceWipe(
          `Exported ${outName} (${formatBytes(exportedSize)}) & auto-wiped RAM and browser cache.`
        );
      } else {
        flashNotice(
          redCount > 0
            ? `Exported ${outName} (${formatBytes(exportedSize)}) with ${redCount} permanently burned redaction(s).`
            : `Saved ${outName} (${formatBytes(exportedSize)} · ${isJpg ? 'high-quality JPG' : 'native resolution PNG'}) locally.`
        );
      }
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Image export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportDocumentFormat = async (format: ExportDocumentFormat) => {
    if (document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      await new Promise((r) => window.setTimeout(r, 0));
    }
    const latestPages = pagesRef.current;
    const latestAnnotations = annotationsRef.current;
    if (latestPages.length === 0) return;
    if (format === 'pdf') {
      await handleExportPdf();
      return;
    }
    if (format === 'png') {
      await handleExportActivePagePng(undefined, 'png');
      return;
    }
    if (format === 'jpg') {
      await handleExportActivePagePng(undefined, 'jpg');
      return;
    }

    setIsExporting(true);
    try {
      // Ensure every page's text runs are indexed locally before composing non-PDF exports
      const completeTextRuns: Record<string, ExtractedTextRun[]> = { ...textRunsByPage };
      for (const p of latestPages) {
        const key = getPageTextRunsCacheKey(p);
        if (!completeTextRuns[key]) {
          try {
            completeTextRuns[key] = await extractTextRunsForPage({
              pageItem: p,
              sourceBytes: sourceFiles[p.sourceId],
            });
          } catch {
            completeTextRuns[key] = [];
          }
        }
      }

      const rasterizePagePng = async (pageItem: PdfPageItem) => {
        const pageAnns = latestAnnotations.filter((a) => a.pageId === pageItem.id);
        const rawSource = sourceFiles[pageItem.sourceId];
        const flattenedSource =
          rawSource && pageItem.sourcePageIndex !== -1
            ? await flattenFormValuesIntoPdfBytes(rawSource, formValues)
            : rawSource;
        try {
          const rendered = await rasterizePageWithBurnedRedactions({
            pageItem,
            sourceBytes: flattenedSource,
            pageAnnotations: pageAnns,
            format: 'png',
            scale: 2.0,
          });
          const dims = getEffectivePageDimensions(pageItem);
          return {
            bytes: rendered.bytes,
            widthPx: Math.round(dims.width * 2),
            heightPx: Math.round(dims.height * 2),
          };
        } finally {
          if (flattenedSource && flattenedSource !== rawSource) {
            flattenedSource.fill(0);
          }
        }
      };

      const exported = await exportDocumentAsFormat({
        format,
        baseFileName: fileName.trim() || 'document.pdf',
        pages: latestPages,
        textRunsByPage: completeTextRuns,
        annotations: latestAnnotations,
        formFields,
        formValues,
        metadata,
        scrubMetadata,
        rasterizePagePng,
      });

      const exportedSize = exported.bytes.byteLength;
      triggerBinaryDownload(exported.bytes, exported.fileName, exported.mimeType);
      exported.bytes.fill(0);
      setLastExportedBytes(exportedSize);

      const redCount = latestAnnotations.filter((a) => a.kind === 'redact').length;
      if (autoWipeAfterExport) {
        await handleZeroTraceWipe(
          `Released ${exported.fileName} (${formatBytes(exportedSize)}) & auto-wiped RAM and cache.`
        );
      } else {
        flashNotice(
          redCount > 0
            ? `Released ${exported.fileName} (${formatBytes(exportedSize)}) with ${redCount} redaction(s) scrubbed.`
            : `Released ${exported.fileName} (${formatBytes(exportedSize)}) 100% locally.`
        );
      }
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : `Export to ${format.toUpperCase()} failed.`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleImagesToPdfPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    try {
      const encoded: Array<{ bytes: Uint8Array; isPng: boolean }> = [];
      for (const file of files) {
        const lower = file.name.toLowerCase();
        const isWebp = file.type === 'image/webp' || lower.endsWith('.webp');
        const isPng = file.type === 'image/png' || lower.endsWith('.png');
        const isJpg =
          file.type === 'image/jpeg' || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
        if (!isPng && !isJpg && !isWebp) continue;
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        if (isWebp) {
          const pngBytes = await convertWebpBytesToPng(rawBytes);
          rawBytes.fill(0);
          encoded.push({ bytes: pngBytes, isPng: true });
        } else {
          encoded.push({ bytes: rawBytes, isPng });
        }
      }
      if (encoded.length === 0) {
        setDocumentError(
          classifyDocumentLoadError({
            error: new Error('Unsupported image format selected.'),
            fileName: files[0]?.name || 'selected files',
            fileSizeBytes: files[0]?.size,
          })
        );
        return;
      }
      const pdfBytes = await buildPdfFromImages(encoded);
      // Zero temporary image buffers
      zeroizePdfBuffers(encoded.map((i) => i.bytes));
      const base = files[0].name.replace(/\.(png|jpe?g|webp)$/i, '');
      const isSingleImage = encoded.length === 1;
      setSourceDocumentFormat(isSingleImage ? 'image' : 'pdf');
      const loaded = await loadPdfDocumentBytes(
        pdfBytes,
        isSingleImage ? files[0].name : `${base}-scans.pdf`,
        'replace'
      );
      if (loaded) {
        navigateToRoute('editor');
        flashNotice(
          isSingleImage
            ? `Opened ${files[0].name} locally — scanning screenshot text automatically...`
            : `Built ${encoded.length}-page PDF from local images — zero upload.`
        );
      }
    } catch (err) {
      setDocumentError(
        classifyDocumentLoadError({
          error: err,
          fileName: files[0]?.name || 'images',
          fileSizeBytes: files[0]?.size,
        })
      );
    }
  };

  const openUniversalLocalFile = useCallback(
    async (
      file: File,
      mode: 'replace' | 'merge',
      options?: { forcePdfOutput?: boolean }
    ) => {
      if (file.size === 0 || file.size > MAX_LOCAL_FILE_BYTES) {
        setDocumentError(
          classifyDocumentLoadError({
            error: new Error(file.size === 0 ? 'File is empty.' : 'File exceeds 150 MB browser limit.'),
            fileName: file.name,
            fileSizeBytes: file.size,
          })
        );
        return;
      }

      const rawBytes = new Uint8Array(await file.arrayBuffer());
      try {
        const converted = await convertAnyFileToPdfBytes({
          fileBytes: rawBytes,
          fileName: file.name,
          mimeType: file.type,
          convertWebpToPng: convertWebpBytesToPng,
        });
        if (converted.pdfBytes !== rawBytes) {
          rawBytes.fill(0);
        }
        const effectiveFormat = options?.forcePdfOutput ? 'pdf' : converted.sourceFormat;
        const displayName =
          effectiveFormat === 'image' ? file.name : converted.suggestedPdfName;
        if (mode === 'replace') {
          clipboardAnnotationRef.current = null;
          setSourceDocumentFormat(effectiveFormat);
        } else if (effectiveFormat !== 'image') {
          setSourceDocumentFormat('pdf');
        }
        const loaded = await loadPdfDocumentBytes(converted.pdfBytes, displayName, mode);
        if (!loaded) {
          converted.pdfBytes.fill(0);
          return;
        }
        navigateToRoute('editor');
        if (mode === 'replace') {
          flashNotice(
            effectiveFormat === 'pdf'
              ? converted.sourceFormat === 'image'
                ? `Converted ${file.name} into a local PDF — ready to compress or export.`
                : `Opened ${file.name} locally.`
              : effectiveFormat === 'image'
                ? `Opened ${file.name} locally — scanning screenshot text automatically...`
                : `Converted ${converted.sourceFormatLabel} locally — ready to edit, redact, or release in any format.`
          );
        }
      } catch (err) {
        rawBytes.fill(0);
        setDocumentError(
          classifyDocumentLoadError({
            error: err,
            fileName: file.name,
            fileSizeBytes: file.size,
          })
        );
      }
    },
    [flashNotice, loadPdfDocumentBytes, navigateToRoute]
  );

  const handleFilePick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'replace' | 'merge'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await openUniversalLocalFile(file, mode);
  };

  const applyToolLandingIntent = useCallback((spec: ToolLandingSpec) => {
    setActiveTool(spec.targetTool);
    if (spec.targetCompression) {
      setCompressionPreset(spec.targetCompression);
    }
    if (spec.targetPatternPreset) {
      setSearchQuery('');
      setActivePatternPreset(spec.targetPatternPreset);
    }
    if (spec.forcePdfOutput) {
      setSourceDocumentFormat('pdf');
    }
    if (spec.targetInspectorTab) {
      setInspectorTab(spec.targetInspectorTab);
      if (typeof window !== 'undefined' && window.innerWidth >= 1120) {
        setShowRightInspector(true);
      }
    }
  }, []);

  const handleToolLandingPickFiles = useCallback(
    async (files: File[], spec: ToolLandingSpec) => {
      if (files.length === 0) return;
      const loadOptions = spec.forcePdfOutput ? { forcePdfOutput: true } : undefined;
      await openUniversalLocalFile(files[0], 'replace', loadOptions);
      for (let i = 1; i < files.length; i += 1) {
        await openUniversalLocalFile(files[i], 'merge', loadOptions);
      }
      applyToolLandingIntent(spec);
    },
    [applyToolLandingIntent, openUniversalLocalFile]
  );

  const handleToolLandingTrySample = useCallback(
    (spec: ToolLandingSpec) => {
      if (pages.length === 0) {
        void loadSampleDocument().then(() => {
          applyToolLandingIntent(spec);
          navigateToRoute('editor');
        });
      } else {
        applyToolLandingIntent(spec);
        navigateToRoute('editor');
      }
      flashNotice(`Ready for ${spec.navLabel} — working locally on sample contract.`);
    },
    [applyToolLandingIntent, flashNotice, loadSampleDocument, navigateToRoute, pages.length]
  );

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setPendingImageDataUrl(dataUrl);
        setPendingImageAspectRatio(1.4);
        const probe = new Image();
        probe.onload = () => {
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            setPendingImageAspectRatio(probe.naturalWidth / probe.naturalHeight);
          }
        };
        probe.src = dataUrl;
        setActiveTool('image');
        setSelectedAnnotationId(null);
        flashNotice('Click anywhere on the page to place your image (or press Esc to cancel).');
      }
    };
    reader.readAsDataURL(file);
  };

  const activePageNumber = Math.max(
    1,
    pages.findIndex((p) => p.id === activePage?.id) + 1
  );

  const searchMatches = useMemo<SearchMatch[]>(() => {
    return findBatchMatches({
      pages,
      textRunsByPage,
      annotations,
      query: searchQuery,
      patternPreset: activePatternPreset,
    });
  }, [activePatternPreset, annotations, pages, searchQuery, textRunsByPage]);

  const handleReplaceAllMatches = (replacement: string, caseSensitive: boolean) => {
    const trimmed = searchQuery.trim();
    if (!trimmed || activePatternPreset) return;
    const result = buildBatchReplaceAnnotations({
      pages,
      textRunsByPage,
      existingAnnotations: annotationsRef.current,
      query: trimmed,
      replacement,
      caseSensitive,
      sampleBackdrop: (pageId, rect) => {
        const canvas = pageCanvasesRef.current.get(pageId);
        if (!canvas || canvas.width < 16 || canvas.height < 16) return null;
        return sampleCanvasRegionColors(canvas, rect);
      },
    });
    if (result.replacedOccurrences === 0) {
      flashNotice(`No matching occurrences of "${trimmed}" were replaced.`);
      return;
    }
    pushHistory();
    setAnnotations(result.nextAnnotations);
    const pageCount = result.affectedPageIds.length;
    flashNotice(
      `Replaced ${result.replacedOccurrences} occurrence(s) across ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}. Press Ctrl+Z to undo.`
    );
  };

  const handleBatchFromMatches = (kind: 'redact' | 'highlight') => {
    if (searchMatches.length === 0) return;
    const created = buildBatchAnnotationsFromMatches({
      matches: searchMatches,
      existingAnnotations: annotations,
      kind,
    });
    if (created.length === 0) {
      flashNotice(`All ${searchMatches.length} match(es) are already marked.`);
      return;
    }
    pushHistory();
    setAnnotations((prev) => [...prev, ...created]);
    const pageCount = new Set(created.map((c) => c.pageId)).size;
    flashNotice(
      kind === 'redact'
        ? `Marked ${created.length} burn-in redaction(s) across ${pageCount} page(s). Press Ctrl+Z to undo.`
        : `Highlighted ${created.length} match(es) across ${pageCount} page(s).`
    );
  };

  const handleClearAllRedactions = () => {
    const count = annotations.filter((a) => a.kind === 'redact').length;
    if (count === 0) return;
    pushHistory();
    setAnnotations((prev) => prev.filter((a) => a.kind !== 'redact'));
    flashNotice(`Removed ${count} redaction mark(s).`);
  };

  const handleApplyPageNumbers = (format: PageNumberFormat, position: PageNumberPosition) => {
    if (pages.length === 0) return;
    pushHistory();
    const generated = buildBatchPageNumberAnnotations({ pages, format, position });
    setAnnotations((prev) => [
      ...prev.filter((a) => !a.id.startsWith(BATCH_PAGE_NUMBER_PREFIX)),
      ...generated,
    ]);
    flashNotice(`Stamped page numbers across all ${pages.length} page(s).`);
  };

  const handleRemovePageNumbers = () => {
    pushHistory();
    setAnnotations((prev) => prev.filter((a) => !a.id.startsWith(BATCH_PAGE_NUMBER_PREFIX)));
    flashNotice('Removed batch page numbers.');
  };

  const handleApplyWatermark = (text: string, color: string, opacity: number) => {
    if (pages.length === 0 || !text.trim()) return;
    pushHistory();
    const generated = buildBatchWatermarkAnnotations({ pages, text, color, opacity });
    setAnnotations((prev) => [
      ...prev.filter((a) => !a.id.startsWith(BATCH_WATERMARK_PREFIX)),
      ...generated,
    ]);
    flashNotice(`Applied "${text.trim().toUpperCase()}" watermark across ${pages.length} page(s).`);
  };

  const handleRemoveWatermark = () => {
    pushHistory();
    setAnnotations((prev) => prev.filter((a) => !a.id.startsWith(BATCH_WATERMARK_PREFIX)));
    flashNotice('Removed batch watermark.');
  };

  const handleRunLocalOcr = useCallback(
    async (explicitPageId?: string) => {
      if (aiTask) return;
      const targetPage =
        (explicitPageId ? pages.find((p) => p.id === explicitPageId) : activePage) ?? pages[0];
      if (!targetPage) return;

      const canvas = pageCanvasesRef.current.get(targetPage.id);
      if (!canvas || canvas.width < 16 || canvas.height < 16) {
        flashNotice('Scroll to this page so it finishes rendering, then click Scan Page again.');
        return;
      }

      const sessionAtStart = docSessionRef.current;
      const rotationAtStart = targetPage.rotation;
      const pageKeyAtStart = getPageTextRunsCacheKey(targetPage);
      const dims = getEffectivePageDimensions(targetPage);

      setAiTask({
        kind: 'ocr',
        pageId: targetPage.id,
        stage:
          ocrEngineMode === 'ocria-multilingual'
            ? 'Starting local OCRia-nano 1.5 (Multilingual)...'
            : 'Starting local PP-OCRv5 engine...',
        percent: 4,
      });

      try {
        warmMatcherFontsInBackground();
        const result = await runLocalOcrOnCanvas(
          canvas,
          dims.height,
          (prog) => {
            if (docSessionRef.current !== sessionAtStart) return;
            setAiTask((prev) =>
              prev
                ? { ...prev, stage: prog.stage, percent: prog.percent }
                : { kind: 'ocr', pageId: targetPage.id, stage: prog.stage, percent: prog.percent }
            );
          },
          ocrEngineMode
        );

        const currentPage = pagesRef.current.find((p) => p.id === targetPage.id);
        if (
          docSessionRef.current !== sessionAtStart ||
          !currentPage ||
          currentPage.rotation !== rotationAtStart ||
          getPageTextRunsCacheKey(currentPage) !== pageKeyAtStart
        ) {
          return;
        }

        setTextRunsByPage((prev) => ({
          ...prev,
          [pageKeyAtStart]: result.runs,
        }));
        refreshCachedAiSummary();

        if (result.lineCount > 0) {
          // Immediately warm any non-Latin script fonts (Devanagari/Hindi, Arabic, CJK, etc.) detected on this page
          preloadFontsForDetectedRuns(result.runs);
          setActiveTool('edit-text');
          const scriptSummary =
            result.detectedScripts && result.detectedScripts.length > 0
              ? ` (${result.detectedScripts.join(' + ')})`
              : '';
          flashNotice(
            `Grabbed ${result.lineCount} text line(s)${scriptSummary} locally in ${(result.elapsedMs / 1000).toFixed(1)}s — click any text to edit in place or drag to move.`
          );
        } else {
          flashNotice('Local OCR finished — no readable text lines detected on this page.');
        }
      } catch (err) {
        if (docSessionRef.current !== sessionAtStart) return;
        flashNotice(
          err instanceof Error ? err.message : 'Local OCR could not complete on this page.'
        );
      } finally {
        if (docSessionRef.current === sessionAtStart) {
          setAiTask(null);
        }
      }
    },
    [activePage, aiTask, flashNotice, ocrEngineMode, pages, refreshCachedAiSummary]
  );

  // Global Ctrl+V screenshot paste: drop any copied PNG/JPG/WebP screenshot straight into the editor
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (documentError || signatureModalOpen || newBlankModalOpen) return;
      if (isEditableKeyboardTarget(e.target as HTMLElement | null)) return;
      const pastedImage = extractImageFileFromClipboardData(e.clipboardData);
      if (!pastedImage) return;
      e.preventDefault();
      void openUniversalLocalFile(pastedImage, 'replace');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [documentError, newBlankModalOpen, openUniversalLocalFile, signatureModalOpen]);

  // Automatically scan text locally when a single screenshot/image finishes rendering
  useEffect(() => {
    if (siteRoute !== 'editor' || sourceDocumentFormat !== 'image' || !activePage || aiTask) {
      return;
    }
    const pageId = activePage.id;
    if (autoOcrAttemptedPageIdsRef.current.has(pageId)) return;

    let cancelled = false;
    let attempts = 0;
    const poll = window.setInterval(() => {
      if (cancelled) return;
      attempts += 1;
      const canvas = pageCanvasesRef.current.get(pageId);
      const isRendered = Boolean(
        canvas &&
          canvas.width >= 32 &&
          canvas.height >= 32 &&
          canvas.closest('[data-canvas-rendered="true"]')
      );
      if (isRendered) {
        window.clearInterval(poll);
        autoOcrAttemptedPageIdsRef.current.add(pageId);
        void handleRunLocalOcr(pageId);
      } else if (attempts >= 35) {
        window.clearInterval(poll);
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [activePage, aiTask, handleRunLocalOcr, siteRoute, sourceDocumentFormat]);

  const handleMagicEraseRegion = useCallback(
    async (
      pageId: string,
      rect: NormalizedRect,
      canvas: HTMLCanvasElement | null,
      nativeEditCanvas: HTMLCanvasElement | null = null
    ) => {
      if (aiTask) return;
      const targetCanvas = canvas ?? pageCanvasesRef.current.get(pageId) ?? null;
      const targetPage = pagesRef.current.find((p) => p.id === pageId);
      if (!targetPage || !targetCanvas || targetCanvas.width < 16 || targetCanvas.height < 16) {
        flashNotice('Page is still rendering — try dragging Magic Erase again.');
        return;
      }

      const sessionAtStart = docSessionRef.current;
      const rotationAtStart = targetPage.rotation;

      setAiTask({
        kind: 'magic-erase',
        pageId,
        rect,
        stage: 'Preparing local MI-GAN v2 eraser...',
        percent: 6,
      });

      let workCanvas: HTMLCanvasElement | null = null;
      try {
        const dims = getEffectivePageDimensions(targetPage);
        workCanvas = await compositeVisiblePageLayersToCanvas({
          baseCanvas: targetCanvas,
          nativeEditCanvas,
          pageAnnotations: annotationsRef.current.filter((a) => a.pageId === pageId),
          pageWidthPt: dims.width,
        });

        const res = await runLocalMagicEraseOnCanvas(workCanvas, rect, (prog) => {
          if (docSessionRef.current !== sessionAtStart) return;
          setAiTask((prev) =>
            prev
              ? { ...prev, stage: prog.stage, percent: prog.percent }
              : {
                  kind: 'magic-erase',
                  pageId,
                  rect,
                  stage: prog.stage,
                  percent: prog.percent,
                }
          );
        });

        const currentPage = pagesRef.current.find((p) => p.id === pageId);
        if (
          docSessionRef.current !== sessionAtStart ||
          !currentPage ||
          currentPage.rotation !== rotationAtStart
        ) {
          return;
        }

        const id = `ann-erase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        pushHistory();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageId,
            kind: 'image',
            isMagicErase: true,
            rect: res.patchRect,
            color: '#111827',
            imageDataUrl: res.patchDataUrl,
          },
        ]);
        refreshCachedAiSummary();

        flashNotice(
          res.engine === 'local-gradient-precision'
            ? `Erased & matched background gradient locally in ${res.elapsedMs}ms. Press Ctrl+Z to undo.`
            : res.engine === 'local-harmonic-fallback'
              ? `Erased & rebuilt background locally in ${res.elapsedMs}ms (offline mode).`
              : `Erased & rebuilt textured background locally with MI-GAN v2 in ${(res.elapsedMs / 1000).toFixed(1)}s. Press Ctrl+Z to undo.`
        );
      } catch (err) {
        if (docSessionRef.current !== sessionAtStart) return;
        flashNotice(
          err instanceof Error ? err.message : 'Magic Erase failed on that selection.'
        );
      } finally {
        if (workCanvas) {
          workCanvas.width = 0;
          workCanvas.height = 0;
        }
        if (docSessionRef.current === sessionAtStart) {
          setAiTask(null);
        }
      }
    },
    [aiTask, flashNotice, pushHistory, refreshCachedAiSummary]
  );

  const handleMoveRegion = useCallback(
    async (
      pageId: string,
      rect: NormalizedRect,
      canvas: HTMLCanvasElement | null,
      nativeEditCanvas: HTMLCanvasElement | null,
      snapOptions?: {
        transparentExterior?: boolean;
        outerBgRgb?: [number, number, number];
      }
    ) => {
      if (aiTask) return;
      const targetCanvas = canvas ?? pageCanvasesRef.current.get(pageId) ?? null;
      const targetPage = pagesRef.current.find((p) => p.id === pageId);
      if (
        !targetPage ||
        !targetCanvas ||
        !targetCanvas.dataset.renderedKey ||
        targetCanvas.width < 16 ||
        targetCanvas.height < 16
      ) {
        flashNotice('Page is still rendering — try dragging Move Region again.');
        return;
      }

      const capture = computeMoveRegionCapturePixels(
        rect,
        targetCanvas.width,
        targetCanvas.height,
        4
      );
      if (!capture) {
        flashNotice('Drag a slightly larger area to lift and move.');
        return;
      }

      const sessionAtStart = docSessionRef.current;
      const rotationAtStart = targetPage.rotation;

      setAiTask({
        kind: 'move-region',
        pageId,
        rect: capture.alignedRect,
        stage: 'Lifting pixels & healing background locally...',
        percent: 12,
      });

      let workCanvas: HTMLCanvasElement | null = null;
      const cropCanvas = document.createElement('canvas');
      try {
        const dims = getEffectivePageDimensions(targetPage);
        // Composite base canvas + all existing repair/foreground layers + native edits
        // so repeated or overlapping moves/erases never resurrect ghosts from the original page.
        workCanvas = await compositeVisiblePageLayersToCanvas({
          baseCanvas: targetCanvas,
          nativeEditCanvas,
          pageAnnotations: annotationsRef.current.filter((a) => a.pageId === pageId),
          pageWidthPt: dims.width,
        });

        // Capture lossless exact-pixel cutout PNG
        cropCanvas.width = capture.sw;
        cropCanvas.height = capture.sh;
        const cctx = cropCanvas.getContext('2d');
        if (!cctx) throw new Error('Unable to encode lifted region pixels.');
        cctx.drawImage(
          workCanvas,
          capture.sx,
          capture.sy,
          capture.sw,
          capture.sh,
          0,
          0,
          capture.sw,
          capture.sh
        );
        if (snapOptions?.transparentExterior && snapOptions.outerBgRgb) {
          const rawCrop = cctx.getImageData(0, 0, capture.sw, capture.sh);
          const cleanCutout = buildTransparentElementCutoutRgba({
            rgba: rawCrop.data,
            width: capture.sw,
            height: capture.sh,
            outerBgRgb: snapOptions.outerBgRgb,
            colorThreshold: 16,
          });
          const cutoutCopy = new Uint8ClampedArray(cleanCutout.length);
          cutoutCopy.set(cleanCutout);
          cctx.putImageData(new ImageData(cutoutCopy, capture.sw, capture.sh), 0, 0);
        }
        const cutoutDataUrl = cropCanvas.toDataURL('image/png');

        // Auto-heal the exact vacated background locally using our existing hybrid inpainting engine
        const healed = await runLocalMagicEraseOnCanvas(
          workCanvas,
          capture.alignedRect,
          (prog) => {
            if (docSessionRef.current !== sessionAtStart) return;
            setAiTask((prev) =>
              prev
                ? { ...prev, stage: prog.stage, percent: prog.percent }
                : {
                    kind: 'move-region',
                    pageId,
                    rect: capture.alignedRect,
                    stage: prog.stage,
                    percent: prog.percent,
                  }
            );
          }
        );

        const currentPage = pagesRef.current.find((p) => p.id === pageId);
        if (
          docSessionRef.current !== sessionAtStart ||
          !currentPage ||
          currentPage.rotation !== rotationAtStart
        ) {
          return;
        }

        const id = `ann-move-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        pushHistory();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageId,
            kind: 'move-region',
            rect: capture.alignedRect,
            originRect: healed.patchRect,
            color: '#111827',
            imageDataUrl: cutoutDataUrl,
            backdropDataUrl: healed.patchDataUrl,
          },
        ]);
        setSelectedAnnotationId(id);
        setActiveTool((curr) => (curr === 'move-region' ? 'select' : curr));
        refreshCachedAiSummary();

        flashNotice(
          `Lifted region & healed background locally in ${healed.elapsedMs}ms — drag to move, Shift+resize to keep proportions.`
        );
      } catch (err) {
        if (docSessionRef.current !== sessionAtStart) return;
        flashNotice(
          err instanceof Error ? err.message : 'Move Region failed on that selection.'
        );
      } finally {
        if (workCanvas) {
          workCanvas.width = 0;
          workCanvas.height = 0;
        }
        cropCanvas.width = 0;
        cropCanvas.height = 0;
        if (docSessionRef.current === sessionAtStart) {
          setAiTask(null);
        }
      }
    },
    [aiTask, flashNotice, pushHistory, refreshCachedAiSummary]
  );

  const handleClearCachedAiModels = useCallback(async () => {
    await releaseAiWorkerMemory();
    await clearCachedAiModels();
    refreshCachedAiSummary();
    flashNotice('Cleared cached local AI ONNX weights from browser cache.');
  }, [flashNotice, refreshCachedAiSummary]);

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnotationId) ?? null,
    [annotations, selectedAnnotationId]
  );

  const activeSignature = useMemo(
    () => savedSignatures.find((s) => s.id === activeSignatureId) ?? savedSignatures[0] ?? null,
    [savedSignatures, activeSignatureId]
  );

  const totalRedactions = useMemo(
    () => annotations.filter((a) => a.kind === 'redact').length,
    [annotations]
  );

  const totalSourceBytes = useMemo(
    () => Object.values(sourceFiles).reduce((sum, arr) => sum + arr.byteLength, 0),
    [sourceFiles]
  );

  const activePageNeedsOcr = useMemo(() => {
    if (!activePage || activePage.sourcePageIndex === -1 || activePage.isBlankOrigin) return false;
    const runs =
      textRunsByPage[getPageTextRunsCacheKey(activePage)] ??
      textRunsByPage[`${activePage.id}:${activePage.rotation}`];
    return Array.isArray(runs) && runs.length === 0;
  }, [activePage, textRunsByPage]);

  const handleSelectTool = useCallback(
    (nextTool: EditorTool) => {
      if (document.activeElement instanceof HTMLTextAreaElement) {
        document.activeElement.blur();
      }
      setStyleState((prev) => ({
        ...prev,
        color: resolveColorForToolSwitch(activeTool, nextTool, prev.color),
      }));
      setActiveTool(nextTool);
      if (nextTool !== 'select') {
        setSelectedAnnotationId(null);
      }
      if (nextTool !== 'image') {
        setPendingImageDataUrl(null);
      }
    },
    [activeTool]
  );

  const handleExitTool = useCallback(() => {
    if (document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
    }
    setSelectedAnnotationId(null);
    setPendingImageDataUrl(null);
    setStyleState((prev) => ({
      ...prev,
      color: resolveColorForToolSwitch(activeTool, 'select', prev.color),
    }));
    setActiveTool('select');
  }, [activeTool]);

  const handleRailSelectPage = useCallback(
    (id: string) => {
      jumpToPage(id);
      setSelectedAnnotationId(null);
    },
    [jumpToPage]
  );

  const handleTriggerMergePdf = useCallback(() => {
    mergeFileInputRef.current?.click();
  }, []);

  const handleOpenToolsHub = useCallback(() => {
    navigateToRoute('tools');
  }, [navigateToRoute]);

  const handleCloseLeftRail = useCallback(() => {
    setShowLeftRail(false);
  }, []);

  const handleWheelZoom = useCallback((deltaY: number) => {
    isAutoZoomRef.current = false;
    setZoom((z) => computeSmoothWheelZoom(z, deltaY, MIN_EDITOR_ZOOM, MAX_EDITOR_ZOOM));
  }, []);

  const handleManualSetZoom = useCallback((nextZoom: number) => {
    isAutoZoomRef.current = false;
    setZoom(nextZoom);
  }, []);

  const handleRequireSignature = useCallback(() => {
    setSignatureModalOpen(true);
  }, []);

  const handleConsumePendingImage = useCallback(() => {
    setPendingImageDataUrl(null);
  }, []);

  const handleEditTextNeedsOcr = useCallback(() => {
    flashNotice('Click "Grab Text (Local OCR)" in the toolbar first to make screenshot text editable.');
  }, [flashNotice]);

  const handleTriggerOpenPdf = useCallback(() => {
    openFileInputRef.current?.click();
  }, []);

  const handleOpenNewBlankModal = useCallback(() => {
    setNewBlankModalOpen(true);
  }, []);

  const handleTriggerImagesToPdf = useCallback(() => {
    imagesToPdfInputRef.current?.click();
  }, []);

  const handleLoadSampleClick = useCallback(() => {
    void loadSampleDocument();
  }, [loadSampleDocument]);

  const handleChangeFormValue = useCallback((name: string, value: string | boolean) => {
    setHasUnsavedChanges(true);
    setFormValues((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleDropPdfFile = useCallback(
    (file: File) => {
      void openUniversalLocalFile(file, 'replace');
    },
    [openUniversalLocalFile]
  );

  const handleMagicEraseRegionProp = useCallback(
    (
      pid: string,
      rect: NormalizedRect,
      canvas: HTMLCanvasElement | null,
      nativeEditCanvas: HTMLCanvasElement | null
    ) => {
      void handleMagicEraseRegion(pid, rect, canvas, nativeEditCanvas);
    },
    [handleMagicEraseRegion]
  );

  const handleMoveRegionProp = useCallback(
    (
      pid: string,
      rect: NormalizedRect,
      canvas: HTMLCanvasElement | null,
      nativeEditCanvas: HTMLCanvasElement | null,
      snapOptions?: {
        transparentExterior?: boolean;
        outerBgRgb?: [number, number, number];
      }
    ) => {
      void handleMoveRegion(pid, rect, canvas, nativeEditCanvas, snapOptions);
    },
    [handleMoveRegion]
  );

  const handleRunLocalOcrProp = useCallback(
    (pid?: string) => {
      void handleRunLocalOcr(pid);
    },
    [handleRunLocalOcr]
  );

  handleExportPrimaryRef.current = () => {
    const action = resolvePrimaryExportAction({
      sourceFormat: sourceDocumentFormat,
      totalPages: pages.length,
      activePageNumber,
      redactionCount: totalRedactions,
      fileName,
    });
    if (action.primaryFormat === 'png') {
      void handleExportActivePagePng(action.suggestedExportName);
    } else {
      void handleExportPdf(undefined, action.suggestedExportName);
    }
  };
  handlePrintPdfRef.current = () => {
    void handlePrintPdf();
  };

  if (!browserCheck.supported) {
    return <UnsupportedBrowserScreen missing={browserCheck.missing} />;
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#E6E8EC]">
      {/* Hidden native file inputs */}
      <input
        ref={openFileInputRef}
        type="file"
        accept={SUPPORTED_IMPORT_ACCEPT}
        onChange={(e) => void handleFilePick(e, 'replace')}
        className="sr-only"
        aria-label="Open local document file"
      />
      <input
        ref={mergeFileInputRef}
        type="file"
        accept={SUPPORTED_IMPORT_ACCEPT}
        onChange={(e) => void handleFilePick(e, 'merge')}
        className="sr-only"
        aria-label="Merge another document file"
      />
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/png,image/jpeg"
        onChange={handleImagePick}
        className="sr-only"
        aria-label="Insert image onto PDF"
      />
      <input
        ref={imagesToPdfInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        onChange={(e) => void handleImagesToPdfPick(e)}
        className="sr-only"
        aria-label="Convert images to PDF"
      />

      <TopBar
        activeView={activeView}
        onChangeView={(nextView) => {
          navigateToRoute(nextView);
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setShowLeftRail(false);
            setShowRightInspector(false);
          }
        }}
        onNavigateRoute={navigateToRoute}
        fileName={fileName}
        onChangeFileName={setFileName}
        currentPageNumber={activePageNumber}
        totalPages={pages.length}
        zoom={zoom}
        onZoomIn={() => {
          isAutoZoomRef.current = false;
          setZoom((z) => Math.min(MAX_EDITOR_ZOOM, Math.round((z + 0.2) * 100) / 100));
        }}
        onZoomOut={() => {
          isAutoZoomRef.current = false;
          setZoom((z) => Math.max(MIN_EDITOR_ZOOM, Math.round((z - 0.2) * 100) / 100));
        }}
        onZoomReset={() => {
          isAutoZoomRef.current = false;
          setZoom(1);
        }}
        onFitWidth={handleFitWidth}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        showLeftRail={showLeftRail}
        onToggleLeftRail={() => {
          userToggledLeftRailRef.current = true;
          setShowLeftRail((v) => !v);
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setShowRightInspector(false);
          }
        }}
        showRightInspector={showRightInspector}
        onToggleRightInspector={() => {
          userToggledRightInspectorRef.current = true;
          setShowRightInspector((v) => !v);
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setShowLeftRail(false);
          }
        }}
        onNewBlankClick={handleOpenNewBlankModal}
        onOpenFileClick={() => openFileInputRef.current?.click()}
        onExportPrimary={() => {
          const action = resolvePrimaryExportAction({
            sourceFormat: sourceDocumentFormat,
            totalPages: pages.length,
            activePageNumber,
            redactionCount: totalRedactions,
            fileName,
          });
          if (action.primaryFormat === 'png') {
            void handleExportActivePagePng(action.suggestedExportName, 'png');
          } else {
            void handleExportPdf(undefined, action.suggestedExportName);
          }
        }}
        onExportFormat={(fmt) => void handleExportDocumentFormat(fmt)}
        onProtectPdfClick={() => setProtectModalOpen(true)}
        onPrintPdf={() => void handlePrintPdf()}
        compressionPreset={compressionPreset}
        onChangeCompressionPreset={setCompressionPreset}
        primaryExportLabel={
          resolvePrimaryExportAction({
            sourceFormat: sourceDocumentFormat,
            totalPages: pages.length,
            activePageNumber,
            redactionCount: totalRedactions,
            fileName,
          }).buttonLabel
        }
        primaryExportShortLabel={
          resolvePrimaryExportAction({
            sourceFormat: sourceDocumentFormat,
            totalPages: pages.length,
            activePageNumber,
            redactionCount: totalRedactions,
            fileName,
          }).shortLabel
        }
        isImageExportMode={
          resolvePrimaryExportAction({
            sourceFormat: sourceDocumentFormat,
            totalPages: pages.length,
            activePageNumber,
            redactionCount: totalRedactions,
            fileName,
          }).isImageMode
        }
        onWipeSession={() => void handleZeroTraceWipe()}
        isExporting={isExporting}
      />

      {isOffline && !offlineBannerDismissed && (
        <div
          data-testid="offline-banner"
          role="status"
          aria-live="polite"
          className="bg-[#FEF3C7] border-b border-[#F59E0B]/40 px-4 py-1.5 flex items-center justify-between gap-3 text-xs text-[#92400E] shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Offline mode — PDF editing, redaction, and export still work locally. Downloading new
              OCR language packs requires internet.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOfflineBannerDismissed(true)}
            aria-label="Dismiss offline notice"
            className="p-0.5 rounded hover:bg-[#FDE68A] text-[#92400E] shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {siteRoute === 'not-found' ? (
        <Suspense fallback={<div className="flex-1 bg-[#F4F6F9]" />}>
          <NotFoundScreen attemptedPath={attemptedPath} onNavigate={navigateToRoute} />
        </Suspense>
      ) : siteRoute === 'privacy' || siteRoute === 'terms' || siteRoute === 'security' ? (
        <Suspense fallback={<div className="flex-1 bg-[#F4F6F9]" />}>
          <LegalPagesView
            page={siteRoute}
            onNavigate={navigateToRoute}
            hasOpenDocument={pages.length > 0}
            onWipeSession={() => void handleZeroTraceWipe()}
          />
        </Suspense>
      ) : siteRoute === 'guides' || isEditorialGuideSlug(siteRoute) ? (
        <Suspense fallback={<div className="flex-1 bg-[#F4F6F9]" />}>
          <EditorialGuideView
            guide={siteRoute === 'guides' ? undefined : EDITORIAL_GUIDE_BY_SLUG[siteRoute]}
            onNavigate={navigateToRoute}
          />
        </Suspense>
      ) : isToolLandingSlug(siteRoute) ? (
        <Suspense fallback={<div className="flex-1 bg-[#F4F6F9]" />}>
          <ToolLandingView
            spec={TOOL_LANDING_BY_SLUG[siteRoute]}
            onNavigate={navigateToRoute}
            onPickFiles={(files, spec) => void handleToolLandingPickFiles(files, spec)}
            onTrySample={handleToolLandingTrySample}
          />
        </Suspense>
      ) : siteRoute === 'tools' ? (
        <Suspense fallback={<div className="flex-1 bg-[#F4F6F9]" />}>
          <PdfToolsHub
            fileName={fileName}
            pages={pages}
            activePageNumber={activePageNumber}
            totalBytes={totalSourceBytes}
            compressionPreset={compressionPreset}
            onChangeCompressionPreset={setCompressionPreset}
            lastExportedBytes={lastExportedBytes}
            isExporting={isExporting}
            onBackToEditor={() => navigateToRoute('editor')}
            onNewBlankClick={handleOpenNewBlankModal}
            onOpenPdfClick={() => openFileInputRef.current?.click()}
            onMergePdfClick={() => mergeFileInputRef.current?.click()}
            onImagesToPdfClick={() => imagesToPdfInputRef.current?.click()}
            onSplitRange={handleSplitRange}
            onExportFormat={(fmt) => void handleExportDocumentFormat(fmt)}
            onCompressAndExport={(preset) => {
              setCompressionPreset(preset);
              void handleExportPdf(undefined, undefined, preset);
            }}
            onProtectPdfClick={() => setProtectModalOpen(true)}
            onWipeSession={() => void handleZeroTraceWipe()}
            onOpenLegalRoute={navigateToRoute}
            onNavigateRoute={navigateToRoute}
          />
        </Suspense>
      ) : (
        <>
          {pages.length > 0 && (
          <ToolRibbon
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            onExitTool={handleExitTool}
            styleState={
              selectedAnnotation
                ? {
                    color: selectedAnnotation.color || styleState.color,
                    fontSize: selectedAnnotation.fontSize ?? styleState.fontSize,
                    strokeWidth: selectedAnnotation.strokeWidth ?? styleState.strokeWidth,
                  }
                : styleState
            }
            onChangeStyle={(patch) => {
              setStyleState((prev) => ({ ...prev, ...patch }));
              if (
                selectedAnnotation &&
                selectedAnnotation.kind !== 'redact' &&
                selectedAnnotation.kind !== 'whiteout' &&
                selectedAnnotation.kind !== 'signature' &&
                selectedAnnotation.kind !== 'image'
              ) {
                const annPatch: Partial<PdfAnnotation> = {};
                if (patch.color !== undefined) annPatch.color = patch.color;
                if (
                  patch.fontSize !== undefined &&
                  (selectedAnnotation.kind === 'text' || selectedAnnotation.kind === 'edit-text')
                ) {
                  annPatch.fontSize = patch.fontSize;
                }
                if (
                  patch.strokeWidth !== undefined &&
                  (selectedAnnotation.kind === 'ink' || selectedAnnotation.kind === 'rect')
                ) {
                  annPatch.strokeWidth = patch.strokeWidth;
                }
                if (Object.keys(annPatch).length > 0) {
                  if (selectedAnnotation.isOcrEdit) {
                    annPatch.renderedPatchDataUrl = undefined;
                  }
                  handleUpdateAnnotation(selectedAnnotation.id, annPatch, true);
                }
              }
            }}
            activeFormStamp={activeFormStamp}
            onSelectFormStamp={setActiveFormStamp}
            onOpenSignatureModal={() => setSignatureModalOpen(true)}
            onTriggerImageUpload={() => imageFileInputRef.current?.click()}
            hasActiveSignature={Boolean(activeSignature)}
            hasPendingImage={Boolean(pendingImageDataUrl)}
            activePageNeedsOcr={activePageNeedsOcr}
            onRunLocalOcr={() => void handleRunLocalOcr()}
            isAiBusy={Boolean(aiTask)}
            activePageHasCanvasBox={Boolean(activePage && !isIdentityCanvasBox(activePage.canvasBox))}
            cropFillMode={cropFillMode}
            resolvedAutoFillColor={autoEdgeFillColor}
            onChangeCropFillMode={setCropFillMode}
            onApplyMargins={handleApplyMargins}
            onApplyPagePreset={handleApplyPagePreset}
            onResetPageCanvas={handleResetPageCanvas}
            totalPages={pages.length}
            whiteoutFillMode={whiteoutFillMode}
            onChangeWhiteoutFillMode={setWhiteoutFillMode}
            groupParagraphs={groupParagraphs}
            onChangeGroupParagraphs={setGroupParagraphs}
          />
          )}

          <div className="flex-1 min-h-0 flex relative overflow-hidden z-0 isolate">
            {pages.length > 0 && showLeftRail && (
              <PageThumbnailRail
                pages={pages}
                activePageId={activePage?.id ?? null}
                sourceFiles={sourceFiles}
                annotations={annotations}
                onSelectPage={handleRailSelectPage}
                onRotatePage={handleRotatePage}
                onDuplicatePage={handleDuplicatePage}
                onDeletePage={handleDeletePage}
                onReorderPages={handleReorderPages}
                onInsertBlankPage={handleInsertBlankPage}
                onMergePdf={handleTriggerMergePdf}
                onOpenToolsHub={handleOpenToolsHub}
                onOpenLegalRoute={navigateToRoute}
                onCloseMobile={handleCloseLeftRail}
              />
            )}

            <PdfCanvasStage
              stageContainerRef={stageContainerRef}
              pages={pages}
              activePageId={activePage?.id ?? null}
              scrollRequest={scrollRequest}
              onVisiblePageChange={setActivePageId}
              sourceFiles={sourceFiles}
              zoom={zoom}
              onWheelZoom={handleWheelZoom}
              onSetZoom={handleManualSetZoom}
              activeTool={activeTool}
              activeFormStamp={activeFormStamp}
              styleState={styleState}
              annotations={annotations}
              textRunsByPage={textRunsByPage}
              searchMatches={searchMatches}
              selectedAnnotationId={selectedAnnotationId}
              onSelectAnnotation={setSelectedAnnotationId}
              onAddAnnotation={handleAddAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onApplyAnnotationBatch={handleApplyAnnotationBatch}
              onDuplicateAnnotation={handleDuplicateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              activeSignature={activeSignature}
              onRequireSignature={handleRequireSignature}
              pendingImageDataUrl={pendingImageDataUrl}
              pendingImageAspectRatio={pendingImageAspectRatio}
              onConsumePendingImage={handleConsumePendingImage}
              onEditTextNeedsOcr={handleEditTextNeedsOcr}
              onOpenPdfClick={handleTriggerOpenPdf}
              onNewBlankClick={handleOpenNewBlankModal}
              onImagesToPdfClick={handleTriggerImagesToPdf}
              onLoadSampleClick={handleLoadSampleClick}
              formFields={formFields}
              formValues={formValues}
              onChangeFormValue={handleChangeFormValue}
              onDropPdfFile={handleDropPdfFile}
              registerPageCanvas={registerPageCanvas}
              whiteoutFillMode={whiteoutFillMode}
              groupParagraphs={groupParagraphs}
              comparingOriginalAnnotationId={comparingOriginalAnnotationId}
              onSetComparingOriginalAnnotationId={setComparingOriginalAnnotationId}
              onMagicEraseRegion={handleMagicEraseRegionProp}
              onMoveRegion={handleMoveRegionProp}
              onApplyCrop={handleApplyInteractiveCrop}
              onCancelCrop={handleExitTool}
              onRunLocalOcr={handleRunLocalOcrProp}
              aiTask={aiTask}
              wasSessionWiped={wasSessionWiped}
              onOpenLegalRoute={navigateToRoute}
            />

            {pages.length > 0 && showRightInspector && (
              <InspectorPanel
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                selectedAnnotation={selectedAnnotation}
                onDeselectAnnotation={() => setSelectedAnnotationId(null)}
                onUpdateAnnotation={handleUpdateAnnotation}
                onCopySelectedAnnotation={handleCopySelectedAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                comparingOriginalAnnotationId={comparingOriginalAnnotationId}
                onSetComparingOriginalAnnotationId={setComparingOriginalAnnotationId}
                pages={pages}
                annotations={annotations}
                onJumpToPage={(pid) => {
                  jumpToPage(pid);
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setShowRightInspector(false);
                  }
                }}
                searchInputRef={searchInputRef}
                searchQuery={searchQuery}
                onChangeSearchQuery={setSearchQuery}
                activePatternPreset={activePatternPreset}
                onSelectPatternPreset={setActivePatternPreset}
                searchMatches={searchMatches}
                onReplaceAllMatches={handleReplaceAllMatches}
                onRedactAllMatches={() => handleBatchFromMatches('redact')}
                onHighlightAllMatches={() => handleBatchFromMatches('highlight')}
                onClearAllRedactions={handleClearAllRedactions}
                formFields={formFields}
                formValues={formValues}
                onChangeFormValue={(name, value) => {
                  setHasUnsavedChanges(true);
                  setFormValues((prev) => ({ ...prev, [name]: value }));
                }}
                savedSignatures={savedSignatures}
                activeSignatureId={activeSignature?.id ?? null}
                onSelectSignature={(sigId) => {
                  setActiveSignatureId(sigId);
                  setActiveTool('sign');
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setShowRightInspector(false);
                  }
                  flashNotice('Signature ready — tap anywhere on the PDF page to stamp.');
                }}
                onDeleteSignature={(sigId) => {
                  setSavedSignatures((prev) => prev.filter((s) => s.id !== sigId));
                }}
                onOpenSignatureModal={() => setSignatureModalOpen(true)}
                onApplyPageNumbers={handleApplyPageNumbers}
                onRemovePageNumbers={handleRemovePageNumbers}
                onApplyWatermark={handleApplyWatermark}
                onRemoveWatermark={handleRemoveWatermark}
                compressionPreset={compressionPreset}
                onChangeCompressionPreset={setCompressionPreset}
                lastExportedBytes={lastExportedBytes}
                isExporting={isExporting}
                onExportFormat={(fmt) => void handleExportDocumentFormat(fmt)}
                onProtectPdfClick={() => setProtectModalOpen(true)}
                onPrintPdf={() => void handlePrintPdf()}
                metadata={metadata}
                onChangeMetadata={(patch) => {
                  setHasUnsavedChanges(true);
                  setMetadata((prev) => ({ ...prev, ...patch }));
                }}
                scrubMetadata={scrubMetadata}
                onToggleScrubMetadata={setScrubMetadata}
                autoWipeAfterExport={autoWipeAfterExport}
                onToggleAutoWipeAfterExport={setAutoWipeAfterExport}
                idleAutoWipeEnabled={idleAutoWipeEnabled}
                onToggleIdleAutoWipe={setIdleAutoWipeEnabled}
                idleRemainingMs={idleRemainingMs}
                onWipeSessionNow={() => void handleZeroTraceWipe()}
                totalBytes={totalSourceBytes}
                activePageTextRunCount={
                  activePage
                    ? (textRunsByPage[getPageTextRunsCacheKey(activePage)]?.length ??
                      textRunsByPage[`${activePage.id}:${activePage.rotation}`]?.length ??
                      0)
                    : 0
                }
                isAiBusy={Boolean(aiTask)}
                aiProgressStage={aiTask?.stage ?? null}
                aiProgressPercent={aiTask?.percent ?? 0}
                ocrEngineMode={ocrEngineMode}
                onChangeOcrEngineMode={setOcrEngineMode}
                onRunLocalOcr={() => void handleRunLocalOcr()}
                cachedAiSummary={cachedAiSummary}
                onClearCachedAiModels={() => void handleClearCachedAiModels()}
                onCloseMobile={() => setShowRightInspector(false)}
              />
            )}
          </div>

          {pages.length > 0 && (
          <MobileBottomDock
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            onExitTool={handleExitTool}
            activeFormStamp={activeFormStamp}
            onSelectFormStamp={setActiveFormStamp}
            onOpenSignatureModal={() => setSignatureModalOpen(true)}
            onTriggerImageUpload={() => imageFileInputRef.current?.click()}
            hasActiveSignature={Boolean(activeSignature)}
            hasPendingImage={Boolean(pendingImageDataUrl)}
            activePageNeedsOcr={activePageNeedsOcr}
            onRunLocalOcr={() => void handleRunLocalOcr()}
            currentPageNumber={activePageNumber}
            totalPages={pages.length}
            onPrevPage={() => {
              const idx = pages.findIndex((p) => p.id === activePage?.id);
              if (idx > 0) {
                jumpToPage(pages[idx - 1].id);
                setSelectedAnnotationId(null);
              }
            }}
            onNextPage={() => {
              const idx = pages.findIndex((p) => p.id === activePage?.id);
              if (idx >= 0 && idx < pages.length - 1) {
                jumpToPage(pages[idx + 1].id);
                setSelectedAnnotationId(null);
              }
            }}
            onOpenPagesSheet={() => {
              setShowRightInspector(false);
              setShowLeftRail((v) => !v);
            }}
            zoom={zoom}
            onZoomIn={() => {
              isAutoZoomRef.current = false;
              setZoom((z) => Math.min(MAX_EDITOR_ZOOM, Math.round((z + 0.2) * 100) / 100));
            }}
            onZoomOut={() => {
              isAutoZoomRef.current = false;
              setZoom((z) => Math.max(MIN_EDITOR_ZOOM, Math.round((z - 0.2) * 100) / 100));
            }}
            onFitWidth={handleFitWidth}
            selectedAnnotation={selectedAnnotation}
            onCopySelected={handleCopySelectedAnnotation}
            onDuplicateSelected={() => {
              if (selectedAnnotation) handleDuplicateAnnotation(selectedAnnotation.id);
            }}
            onDeleteSelected={() => {
              if (selectedAnnotation) handleDeleteAnnotation(selectedAnnotation.id);
            }}
            onDeselect={() => setSelectedAnnotationId(null)}
            onOpenInspectorSheet={() => {
              setShowLeftRail(false);
              setShowRightInspector(true);
            }}
            onOpenPdfClick={() => openFileInputRef.current?.click()}
            onWipeSession={() => void handleZeroTraceWipe()}
          />
          )}
        </>
      )}

      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="studio-toast fixed bottom-28 md:bottom-4 left-1/2 z-50 px-4 py-2 rounded-md bg-[#111827] text-white text-xs font-medium shadow-lg max-w-[90vw] truncate"
        >
          {statusNotice}
        </div>
      )}

      {signatureModalOpen && (
        <Suspense fallback={null}>
          <SignatureModal
            open={signatureModalOpen}
            onClose={() => setSignatureModalOpen(false)}
            onSaveSignature={(sig) => {
              setSavedSignatures((prev) => [sig, ...prev].slice(0, 8));
              setActiveSignatureId(sig.id);
              setActiveTool('sign');
              flashNotice('Signature saved — tap anywhere on the PDF page to place it.');
            }}
          />
        </Suspense>
      )}

      {newBlankModalOpen && (
        <Suspense fallback={null}>
          <NewBlankDocumentModal
            open={newBlankModalOpen}
            onClose={() => setNewBlankModalOpen(false)}
            onCreate={handleCreateBlankDocument}
          />
        </Suspense>
      )}

      {pendingEncryptedPdf && (
        <Suspense fallback={null}>
          <PasswordUnlockModal
            isOpen={Boolean(pendingEncryptedPdf)}
            fileName={pendingEncryptedPdf.fileName}
            errorMessage={pendingEncryptedPdf.errorMessage}
            isUnlocking={pendingEncryptedPdf.isUnlocking}
            progressText={pendingEncryptedPdf.progressText}
            onSubmitPassword={(pwd) => void handleSubmitPdfPassword(pwd)}
            onCancel={handleCancelPdfPassword}
          />
        </Suspense>
      )}

      {protectModalOpen && (
        <Suspense fallback={null}>
          <ProtectPdfModal
            isOpen={protectModalOpen}
            fileName={fileName}
            isExporting={isExporting}
            onExportProtected={(pwd) => handleExportPdf(undefined, undefined, undefined, pwd)}
            onClose={() => setProtectModalOpen(false)}
          />
        </Suspense>
      )}

      {documentError && (
        <Suspense fallback={null}>
          <DocumentErrorModal
            errorInfo={documentError}
            onDismiss={() => setDocumentError(null)}
            onOpenAnotherFile={() => openFileInputRef.current?.click()}
            onLoadSample={() => {
              void loadSampleDocument().then(() => navigateToRoute('editor'));
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
