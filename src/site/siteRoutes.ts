import {
  TOOL_LANDING_BY_SLUG,
  TOOL_LANDING_SPECS,
  type ToolLandingSlug,
  isToolLandingSlug,
} from './seoCatalog';
import {
  EDITORIAL_GUIDE_BY_SLUG,
  EDITORIAL_GUIDE_SPECS,
  type EditorialGuideSlug,
  isEditorialGuideSlug,
} from './editorialGuides';

export type CoreSiteRoute = 'editor' | 'tools' | 'guides' | 'privacy' | 'terms' | 'security';
export type SiteRoute = CoreSiteRoute | ToolLandingSlug | EditorialGuideSlug | 'not-found';
export type NavigableSiteRoute = Exclude<SiteRoute, 'not-found'>;

export interface SiteRouteMeta {
  route: SiteRoute;
  path: string;
  title: string;
  description: string;
}

export type DocumentLoadErrorCode =
  | 'encrypted'
  | 'corrupted'
  | 'unsupported'
  | 'oversized'
  | 'empty'
  | 'unknown';

export interface DocumentLoadErrorInfo {
  code: DocumentLoadErrorCode;
  fileName: string;
  title: string;
  summary: string;
  suggestion: string;
  technicalDetail?: string;
}

export const MAX_LOCAL_FILE_BYTES = 150 * 1024 * 1024; // 150 MB safe browser RAM ceiling

export const SITE_ROUTE_PATHS: Record<NavigableSiteRoute, string> = {
  editor: '/',
  tools: '/tools',
  guides: '/guides',
  privacy: '/privacy',
  terms: '/terms',
  security: '/security',
  'redact-pdf': '/redact-pdf',
  'sign-pdf': '/sign-pdf',
  'unlock-pdf': '/unlock-pdf',
  'edit-screenshot-text': '/edit-screenshot-text',
  'find-replace-pdf': '/find-replace-pdf',
  'fill-pdf-form': '/fill-pdf-form',
  'compress-pdf': '/compress-pdf',
  'merge-pdf': '/merge-pdf',
  'compress-pdf-under-200kb': '/compress-pdf-under-200kb',
  'remove-password-bank-statement-pdf': '/remove-password-bank-statement-pdf',
  'redact-ssn-from-pdf': '/redact-ssn-from-pdf',
  'images-to-pdf-under-2mb': '/images-to-pdf-under-2mb',
  'compare/foliopdf-vs-adobe-smallpdf-ilovepdf': '/compare/foliopdf-vs-adobe-smallpdf-ilovepdf',
  'guides/is-adobe-acrobat-worth-it': '/guides/is-adobe-acrobat-worth-it',
  'guides/are-online-pdf-editors-safe': '/guides/are-online-pdf-editors-safe',
  'guides/how-to-permanently-redact-pdf': '/guides/how-to-permanently-redact-pdf',
  'guides/student-pdf-toolkit': '/guides/student-pdf-toolkit',
};

export const ALL_INDEXABLE_ROUTES: NavigableSiteRoute[] = [
  'editor',
  'tools',
  'guides',
  ...TOOL_LANDING_SPECS.map((s) => s.slug),
  ...EDITORIAL_GUIDE_SPECS.map((g) => g.slug),
  'privacy',
  'terms',
  'security',
];

const CORE_ROUTE_META_MAP: Record<CoreSiteRoute | 'not-found', SiteRouteMeta> = {
  editor: {
    route: 'editor',
    path: '/',
    title: 'FolioPDF — Free PDF Editor Online (No Watermark, Zero Upload)',
    description:
      'Edit PDF text, forms, and screenshots free in your browser with no watermark and zero uploads. Permanent redaction, local PDF unlock, signatures, merge, and compress.',
  },
  tools: {
    route: 'tools',
    path: '/tools',
    title: 'Local PDF Tools — Merge, Split, Compress & Convert | FolioPDF',
    description:
      'Merge, split, compress, unlock, redact, sign, and convert Word, Excel, or images to PDF 100% offline in browser RAM with zero server uploads.',
  },
  guides: {
    route: 'guides',
    path: '/guides',
    title: 'PDF Guides, Comparisons & Documentation — FolioPDF',
    description:
      'Honest PDF editor comparisons, Acrobat Pro cost breakdowns, redaction security docs, and free student PDF workflow playbooks from FolioPDF.',
  },
  privacy: {
    route: 'privacy',
    path: '/privacy',
    title: 'Privacy Policy — FolioPDF',
    description:
      'How FolioPDF processes your PDFs and documents strictly on your device with zero server uploads, zero tracking cookies, and instant RAM zeroization.',
  },
  terms: {
    route: 'terms',
    path: '/terms',
    title: 'Terms & Conditions — FolioPDF',
    description:
      'Terms of use, document verification responsibilities, e-signature notice, and warranty disclaimers for FolioPDF.',
  },
  security: {
    route: 'security',
    path: '/security',
    title: 'Security & Local Processing — FolioPDF',
    description:
      'Technical overview of FolioPDF burn-in redaction, metadata scrubbing, local OCR model caching, and browser memory wiping.',
  },
  'not-found': {
    route: 'not-found',
    path: '/404',
    title: 'Page Not Found (404) — FolioPDF',
    description: 'The requested page could not be found on FolioPDF.',
  },
};

export function parseSiteRoute(pathname: string): SiteRoute {
  const cleaned = (pathname || '/')
    .split('?')[0]
    .split('#')[0]
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '');

  if (cleaned === '' || cleaned === '/' || cleaned === '/index.html' || cleaned === '/editor') {
    return 'editor';
  }
  if (cleaned === '/tools') return 'tools';
  if (cleaned === '/guides' || cleaned === '/compare' || cleaned === '/docs') return 'guides';
  if (cleaned === '/privacy' || cleaned === '/privacy-policy') return 'privacy';
  if (cleaned === '/terms' || cleaned === '/terms-of-service' || cleaned === '/conditions') {
    return 'terms';
  }
  if (cleaned === '/security' || cleaned === '/trust') return 'security';

  const slug = cleaned.replace(/^\/+/, '');
  if (isToolLandingSlug(slug)) {
    return slug;
  }
  if (isEditorialGuideSlug(slug)) {
    return slug;
  }

  return 'not-found';
}

export function getSiteRouteMeta(route: SiteRoute): SiteRouteMeta {
  if (isToolLandingSlug(route)) {
    const spec = TOOL_LANDING_BY_SLUG[route];
    return {
      route,
      path: spec.path,
      title: spec.title,
      description: spec.description,
    };
  }
  if (isEditorialGuideSlug(route)) {
    const spec = EDITORIAL_GUIDE_BY_SLUG[route];
    return {
      route,
      path: spec.path,
      title: spec.title,
      description: spec.description,
    };
  }
  return CORE_ROUTE_META_MAP[route];
}

export function classifyDocumentLoadError(params: {
  error: unknown;
  fileName: string;
  fileSizeBytes?: number;
}): DocumentLoadErrorInfo {
  const { error, fileName, fileSizeBytes } = params;
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unexpected error while reading file.';
  const lower = rawMessage.toLowerCase();

  if (typeof fileSizeBytes === 'number' && fileSizeBytes === 0) {
    return {
      code: 'empty',
      fileName,
      title: 'This file is empty',
      summary: `"${fileName}" contains 0 bytes and has no readable pages or content.`,
      suggestion: 'Check that the file finished downloading or exporting, then try opening it again.',
      technicalDetail: rawMessage,
    };
  }

  if (typeof fileSizeBytes === 'number' && fileSizeBytes > MAX_LOCAL_FILE_BYTES) {
    const mb = Math.round(fileSizeBytes / (1024 * 1024));
    return {
      code: 'oversized',
      fileName,
      title: 'File exceeds safe browser memory limit',
      summary: `"${fileName}" is ${mb} MB. Because FolioPDF processes everything locally in browser RAM, files above 150 MB can crash the tab.`,
      suggestion: 'Split the document into smaller parts or compress heavy scans before opening.',
      technicalDetail: rawMessage,
    };
  }

  if (
    lower.includes('password') ||
    lower.includes('encrypted') ||
    lower.includes('encryption') ||
    lower.includes('decrypt')
  ) {
    return {
      code: 'encrypted',
      fileName,
      title: 'Password-protected or encrypted PDF',
      summary: `"${fileName}" is encrypted and requires a password or permissions unlock before its pages can be edited.`,
      suggestion:
        'Try opening the file again to enter its password locally in FolioPDF, or save an unencrypted copy if it uses an unsupported DRM wrapper.',
      technicalDetail: rawMessage,
    };
  }

  if (
    lower.includes('unsupported') ||
    lower.includes('not supported') ||
    lower.includes('unknown format') ||
    lower.includes('invalid image')
  ) {
    return {
      code: 'unsupported',
      fileName,
      title: 'Unsupported file format',
      summary: `"${fileName}" is not a supported document or image format.`,
      suggestion:
        'Open a PDF, Word (.docx), Excel (.xlsx / .csv), Markdown, HTML, RTF, TXT, PNG, JPG, or WebP file.',
      technicalDetail: rawMessage,
    };
  }

  if (
    lower.includes('invalid pdf') ||
    lower.includes('no pdf header') ||
    lower.includes('corrupt') ||
    lower.includes('xref') ||
    lower.includes('unexpected eof') ||
    lower.includes('failed to parse') ||
    lower.includes('zip')
  ) {
    return {
      code: 'corrupted',
      fileName,
      title: 'Unable to read damaged file',
      summary: `"${fileName}" appears to be corrupted, truncated, or renamed from a different file format.`,
      suggestion:
        'Re-download the original file from its source or try opening a fresh copy.',
      technicalDetail: rawMessage,
    };
  }

  return {
    code: 'unknown',
    fileName,
    title: 'Could not open document',
    summary: `FolioPDF ran into a problem while loading "${fileName}".`,
    suggestion: 'Try opening the file again, or switch to another document. Your workspace remains safe.',
    technicalDetail: rawMessage,
  };
}

export interface BrowserCapabilityCheck {
  supported: boolean;
  missing: string[];
}

export function checkBrowserCapabilities(env?: {
  hasCanvas?: boolean;
  hasWasm?: boolean;
  hasBlob?: boolean;
  hasFileReader?: boolean;
}): BrowserCapabilityCheck {
  const missing: string[] = [];
  const hasCanvas =
    env?.hasCanvas ??
    (typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      Boolean(document.createElement('canvas').getContext?.('2d')));
  const hasWasm = env?.hasWasm ?? typeof WebAssembly === 'object';
  const hasBlob = env?.hasBlob ?? typeof Blob === 'function';
  const hasFileReader = env?.hasFileReader ?? typeof FileReader === 'function';

  if (!hasCanvas) missing.push('HTML5 Canvas 2D');
  if (!hasWasm) missing.push('WebAssembly');
  if (!hasBlob) missing.push('Blob File Export');
  if (!hasFileReader) missing.push('Local FileReader API');

  return {
    supported: missing.length === 0,
    missing,
  };
}
