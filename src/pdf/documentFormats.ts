import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { buildPdfFromImages } from './pdfEngine';
import { getPageTextRunsCacheKey } from './pageCanvas';
import { neutralizeSpreadsheetFormula } from './ooxmlWorkbook';
export { neutralizeSpreadsheetFormula };
import type {
  AcroFormFieldItem,
  DocumentSourceFormat,
  ExportDocumentFormat,
  ExtractedTextRun,
  NormalizedRect,
  PdfAnnotation,
  PdfMetadataInfo,
  PdfPageItem,
} from './types';

export const SUPPORTED_IMPORT_ACCEPT = [
  '.pdf',
  'application/pdf',
  '.docx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx',
  '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  '.csv',
  '.tsv',
  'text/csv',
  '.md',
  '.markdown',
  '.txt',
  '.log',
  '.json',
  'text/plain',
  '.html',
  '.htm',
  'text/html',
  '.rtf',
  'application/rtf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  'image/png',
  'image/jpeg',
  'image/webp',
].join(',');

export const FORMAT_LABELS: Record<DocumentSourceFormat, string> = {
  pdf: 'PDF Document',
  docx: 'Word Document (.docx)',
  xlsx: 'Excel Spreadsheet',
  csv: 'CSV / TSV Table',
  md: 'Markdown Document',
  txt: 'Plain Text / JSON',
  html: 'HTML Web Document',
  rtf: 'Rich Text (.rtf)',
  image: 'Image Scan',
  unknown: 'Document',
};

export interface StructuredBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'bullet' | 'code' | 'table';
  text?: string;
  rows?: string[][];
}

export interface ConvertedPdfResult {
  pdfBytes: Uint8Array;
  suggestedPdfName: string;
  sourceFormat: DocumentSourceFormat;
  sourceFormatLabel: string;
}

export interface RedactionSafePageContent {
  pageNumber: number;
  pageId: string;
  lines: string[];
  blocks: StructuredBlock[];
  redactionCount: number;
  hasVisualBurnIn: boolean;
}

export interface PrimaryExportAction {
  primaryFormat: 'png' | 'pdf';
  buttonLabel: string;
  shortLabel: string;
  suggestedExportName: string;
  isImageMode: boolean;
}

/**
 * Resolves the primary toolbar export action based on what the user opened:
 * - Uploaded photos/screenshots (`sourceFormat === 'image'`) default to "Export Image" (.png)
 *   instead of forcing a PDF wrapper.
 * - PDFs, Word/Excel/Markdown/HTML/TXT documents, and merged PDFs stay "Export PDF" (.pdf).
 */
export function resolvePrimaryExportAction(params: {
  sourceFormat: DocumentSourceFormat;
  totalPages: number;
  activePageNumber: number;
  redactionCount: number;
  fileName: string;
}): PrimaryExportAction {
  const { sourceFormat, totalPages, activePageNumber, redactionCount, fileName } = params;
  const trimmed = fileName.trim();
  const cleanBase =
    trimmed.replace(/\.(pdf|png|jpe?g|webp|gif|bmp)$/i, '').trim() ||
    (sourceFormat === 'image' ? 'edited-image' : 'edited-document');

  if (sourceFormat === 'image') {
    const isMulti = totalPages > 1;
    const baseWithSuffix = cleanBase.toLowerCase().endsWith('-edited')
      ? cleanBase
      : `${cleanBase}-edited`;
    const suggestedExportName = isMulti
      ? `${cleanBase}-page-${Math.max(1, activePageNumber)}.png`
      : `${baseWithSuffix}.png`;

    return {
      primaryFormat: 'png',
      buttonLabel: redactionCount > 0 ? 'Burn & Export Image' : 'Export Image',
      shortLabel: redactionCount > 0 ? 'Burn' : 'Image',
      suggestedExportName,
      isImageMode: true,
    };
  }

  const suggestedExportName = trimmed.toLowerCase().endsWith('.pdf')
    ? trimmed
    : `${cleanBase}.pdf`;

  return {
    primaryFormat: 'pdf',
    buttonLabel: redactionCount > 0 ? 'Burn & Export PDF' : 'Export PDF',
    shortLabel: redactionCount > 0 ? 'Burn' : 'Export',
    suggestedExportName,
    isImageMode: false,
  };
}

/**
 * Computes the exact raster scale for PNG image export so uploaded screenshots/photos
 * export at their exact 1:1 native pixel resolution (e.g. 1920x1080 stays 1920x1080,
 * never downsampled to blurry 2.0x or artificially upscaled).
 */
export function computeNativeImageExportScale(params: {
  nativeImagePxPerPt?: number;
  fallbackScale?: number;
}): number {
  const fallback = params.fallbackScale ?? 2.0;
  const native = params.nativeImagePxPerPt;
  if (typeof native === 'number' && Number.isFinite(native) && native >= 0.35 && native <= 4.5) {
    return Math.round(native * 1000) / 1000;
  }
  return fallback;
}

/**
 * Computes exact integer pixel dimensions for exporting a raster-origin page (screenshot/photo)
 * at its true 1:1 native pixel resolution, accounting for user rotation and non-destructive crop/margins.
 */
export function computeNativeImageExportPixelSize(
  page: Pick<PdfPageItem, 'rotation' | 'canvasBox' | 'nativeImagePx'>
): { width: number; height: number } | undefined {
  const native = page.nativeImagePx;
  if (
    !native ||
    !Number.isFinite(native.width) ||
    !Number.isFinite(native.height) ||
    native.width < 16 ||
    native.height < 16
  ) {
    return undefined;
  }
  const isUserRotated = page.rotation === 90 || page.rotation === 270;
  const baseW = isUserRotated ? native.height : native.width;
  const baseH = isUserRotated ? native.width : native.height;
  const box = page.canvasBox;
  const hasCustomBox =
    box != null &&
    Number.isFinite(box.w) &&
    Number.isFinite(box.h) &&
    (Math.abs(box.w - 1) > 1e-4 || Math.abs(box.h - 1) > 1e-4);
  const width = Math.max(1, Math.round(hasCustomBox ? baseW * box!.w : baseW));
  const height = Math.max(1, Math.round(hasCustomBox ? baseH * box!.h : baseH));
  if (width > 12000 || height > 12000) {
    return undefined;
  }
  return { width, height };
}

export function detectDocumentFormat(fileName: string, mimeType = ''): DocumentSourceFormat {
  const lower = fileName.trim().toLowerCase();
  const mime = mimeType.trim().toLowerCase();

  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.ms-excel'
  ) {
    return 'xlsx';
  }
  if (
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values'
  ) {
    return 'csv';
  }
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || mime === 'text/markdown') {
    return 'md';
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm') || mime === 'text/html') {
    return 'html';
  }
  if (lower.endsWith('.rtf') || mime === 'application/rtf' || mime === 'text/rtf') {
    return 'rtf';
  }
  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.log') ||
    lower.endsWith('.json') ||
    lower.endsWith('.xml') ||
    mime === 'text/plain' ||
    mime === 'application/json'
  ) {
    return 'txt';
  }
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    mime.startsWith('image/')
  ) {
    return 'image';
  }
  return 'unknown';
}

export function sanitizeDownloadFilename(rawName: string, fallback = 'document.pdf'): string {
  // eslint-disable-next-line no-control-regex
  const stripped = rawName.replace(/[\x00-\x1F\x7F]/g, '').trim();
  // Take only the trailing path segment if a malicious filename includes slashes or traversal
  const baseSegment = stripped.split(/[\\/]/).pop() ?? '';
  const cleaned = baseSegment
    .replace(/^\.+/, '')
    .replace(/[<>:"|?*]+/g, '_')
    .trim()
    .slice(0, 180);
  return cleaned || fallback;
}

export function replaceFileExtension(fileName: string, nextExt: string): string {
  const cleanExt = nextExt.replace(/^\./, '').replace(/[^a-z0-9]/gi, '') || 'bin';
  const trimmed = sanitizeDownloadFilename(fileName, 'document');
  const stripped = trimmed.replace(/\.[a-z0-9]{1,8}$/i, '');
  return `${stripped || 'document'}.${cleanExt}`;
}

/**
 * Sanitize arbitrary Unicode text so StandardFonts WinAnsi encoding in pdf-lib never throws.
 */
export function sanitizeForPdfWinAnsi(input: string): string {
  const replaced = input
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '.')
    .replace(/[\u2713\u2714]/g, '[x]')
    .replace(/[\u2715\u2716\u2717]/g, '[ ]')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-');

  let out = '';
  for (let i = 0; i < replaced.length; i += 1) {
    const code = replaced.charCodeAt(i);
    if (
      code === 10 ||
      (code >= 32 && code <= 126) ||
      (code >= 160 && code <= 255) ||
      code === 0x20ac || // € (WinAnsi 0x80)
      code === 0x2122 // ™ (WinAnsi 0x99)
    ) {
      out += replaced[i];
    } else if (code > 255) {
      out += '?';
    }
  }
  return out;
}

/**
 * Returns true when `input` contains glyphs that pdf-lib StandardFonts (WinAnsi)
 * cannot encode faithfully (e.g. ₹, Hindi/Devanagari, Arabic, CJK, Cyrillic, Greek,
 * math symbols, or emoji) and therefore should be rendered via a crisp HiDPI canvas patch
 * on export instead of degrading to "?".
 */
export function needsUnicodePdfFallback(input: string): boolean {
  if (!input) return false;
  const normalized = input
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '.')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-');

  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (
      code === 10 ||
      (code >= 32 && code <= 126) ||
      (code >= 160 && code <= 255) ||
      code === 0x20ac ||
      code === 0x2122
    ) {
      continue;
    }
    if (code > 126) return true;
  }
  return false;
}

/**
 * Clean RTF control-word stripper (handles paragraphs, hex escapes, and font/color table skips).
 */
export function stripRtfToPlainText(rtf: string): string {
  const skipDestinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'footerl',
    'footerr',
    'listtable',
    'listoverridetable',
    'rsidtbl',
    'generator',
  ]);

  let result = '';
  const stack: Array<{ skip: boolean }> = [];
  let skipCurrent = false;
  let i = 0;

  while (i < rtf.length) {
    const ch = rtf[i];

    if (ch === '{') {
      stack.push({ skip: skipCurrent });
      i += 1;
      continue;
    }

    if (ch === '}') {
      const prev = stack.pop();
      skipCurrent = prev ? prev.skip : false;
      i += 1;
      continue;
    }

    if (ch === '\\') {
      const next = rtf[i + 1];
      if (!next) break;

      if (next === '*' && !skipCurrent) {
        skipCurrent = true;
        i += 2;
        continue;
      }

      if (next === '\\' || next === '{' || next === '}') {
        if (!skipCurrent) result += next;
        i += 2;
        continue;
      }

      if (next === '~') {
        if (!skipCurrent) result += ' ';
        i += 2;
        continue;
      }

      if (next === "'" && i + 3 < rtf.length) {
        const hex = rtf.slice(i + 2, i + 4);
        const code = Number.parseInt(hex, 16);
        if (!skipCurrent && !Number.isNaN(code)) {
          result += String.fromCharCode(code);
        }
        i += 4;
        continue;
      }

      if (next === '\n' || next === '\r') {
        if (!skipCurrent) result += '\n';
        i += 2;
        continue;
      }

      // Control word: \[a-z]+(-?\d+)?[ ]?
      const match = /^\\([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i));
      if (match) {
        const word = match[1].toLowerCase();
        if (skipDestinations.has(word)) {
          skipCurrent = true;
        } else if (!skipCurrent) {
          if (word === 'par' || word === 'line') result += '\n';
          else if (word === 'tab') result += '\t';
          else if (word === 'emdash') result += '--';
          else if (word === 'endash') result += '-';
          else if (word === 'bullet') result += '* ';
        }
        i += match[0].length;
        continue;
      }

      i += 2;
      continue;
    }

    if (ch !== '\r' && ch !== '\n') {
      if (!skipCurrent) result += ch;
    }
    i += 1;
  }

  return result
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * RFC-4180 compliant CSV / TSV row parser supporting quoted fields & embedded commas/newlines.
 */
const MAX_DELIMITED_ROWS = 3000;
const MAX_DELIMITED_COLS = 60;

export function parseDelimitedRows(input: string, delimiter?: string): string[][] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const firstLine = text.split('\n')[0] ?? '';
  const sep =
    delimiter ?? (firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',');

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    if (rows.length >= MAX_DELIMITED_ROWS) break;
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      if (row.length < MAX_DELIMITED_COLS) row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      if (row.length < MAX_DELIMITED_COLS) row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (rows.length < MAX_DELIMITED_ROWS) {
    if (row.length < MAX_DELIMITED_COLS) row.push(cell.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

export function parseMarkdownToBlocks(markdown: string): StructuredBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: StructuredBlock[] = [];
  let inCodeFence = false;
  let paragraphBuf: string[] = [];
  let tableBuf: string[][] = [];

  const flushParagraph = () => {
    if (paragraphBuf.length > 0) {
      blocks.push({ kind: 'p', text: paragraphBuf.join(' ').trim() });
      paragraphBuf = [];
    }
  };

  const flushTable = () => {
    if (tableBuf.length > 0) {
      blocks.push({ kind: 'table', rows: tableBuf });
      tableBuf = [];
    }
  };

  const stripInlineMarkdown = (raw: string) =>
    raw
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/_([^_]+)_/g, '$1');

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      flushParagraph();
      flushTable();
      inCodeFence = !inCodeFence;
      continue;
    }

    if (inCodeFence) {
      blocks.push({ kind: 'code', text: rawLine });
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      flushTable();
      continue;
    }

    // Markdown pipe table detection
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      flushParagraph();
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => stripInlineMarkdown(c.trim()));
      const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
      if (!isSeparator) {
        tableBuf.push(cells);
      }
      continue;
    }

    flushTable();

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length;
      const text = stripInlineMarkdown(headingMatch[2].trim());
      blocks.push({
        kind: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3',
        text,
      });
      continue;
    }

    const bulletMatch = /^([-*+]|\d+\.)\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      flushParagraph();
      blocks.push({
        kind: 'bullet',
        text: stripInlineMarkdown(bulletMatch[2].trim()),
      });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      continue;
    }

    paragraphBuf.push(stripInlineMarkdown(trimmed));
  }

  flushParagraph();
  flushTable();
  return blocks;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/**
 * Extract structured headings, paragraphs, lists, and tables from HTML safely without script execution.
 * Uses native DOMParser in the browser and a deterministic tag walker in Node tests.
 */
export function parseHtmlToBlocks(html: string): StructuredBlock[] {
  const blocks: StructuredBlock[] = [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const body = doc.body;
    if (body) {
      const walk = (node: Element) => {
        const tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'noscript') return;

        if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
          const txt = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (txt) {
            blocks.push({
              kind: tag === 'h1' ? 'h1' : tag === 'h2' ? 'h2' : 'h3',
              text: txt,
            });
          }
          return;
        }

        if (tag === 'table') {
          const rows: string[][] = [];
          node.querySelectorAll('tr').forEach((tr) => {
            const cells: string[] = [];
            tr.querySelectorAll('th, td').forEach((cell) => {
              cells.push((cell.textContent ?? '').replace(/\s+/g, ' ').trim());
            });
            if (cells.some((c) => c.length > 0)) rows.push(cells);
          });
          if (rows.length > 0) blocks.push({ kind: 'table', rows });
          return;
        }

        if (tag === 'li') {
          const txt = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (txt) blocks.push({ kind: 'bullet', text: txt });
          return;
        }

        if (tag === 'pre') {
          const lines = (node.textContent ?? '').replace(/\r\n?/g, '\n').split('\n');
          for (const line of lines) {
            blocks.push({ kind: 'code', text: line });
          }
          return;
        }

        if (tag === 'p' || tag === 'blockquote') {
          const txt = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (txt) blocks.push({ kind: 'p', text: txt });
          return;
        }

        const children = Array.from(node.children);
        if (children.length === 0) {
          const txt = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (txt) blocks.push({ kind: 'p', text: txt });
          return;
        }
        for (const child of children) {
          walk(child);
        }
      };

      walk(body);
      if (blocks.length > 0) return blocks;
    }
  }

  // Deterministic Node/fallback HTML block extraction (strips scripts/styles safely)
  const cleaned = html
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\r\n?/g, '\n');

  // Extract tables cleanly first using placeholders
  const tables: string[][][] = [];
  const withTableTokens = cleaned.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner) => {
    const rows: string[][] = [];
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(tableInner)) !== null) {
      const cells: string[] = [];
      const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(trMatch[1])) !== null) {
        const text = decodeHtmlEntities(cellMatch[1].replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim();
        cells.push(text);
      }
      if (cells.some((c) => c.length > 0)) rows.push(cells);
    }
    const idx = tables.length;
    tables.push(rows);
    return `\n__TABLE_TOKEN_${idx}__\n`;
  });

  const blockRegex =
    /<(h1|h2|h3|h4|p|li|pre|div|blockquote)[^>]*>([\s\S]*?)<\/\1>|__TABLE_TOKEN_(\d+)__/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(withTableTokens)) !== null) {
    if (match[3] !== undefined) {
      const rows = tables[Number(match[3])];
      if (rows && rows.length > 0) blocks.push({ kind: 'table', rows });
      continue;
    }
    const tag = match[1].toLowerCase();
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    if (tag === 'h1') blocks.push({ kind: 'h1', text });
    else if (tag === 'h2') blocks.push({ kind: 'h2', text });
    else if (tag === 'h3' || tag === 'h4') blocks.push({ kind: 'h3', text });
    else if (tag === 'li') blocks.push({ kind: 'bullet', text });
    else if (tag === 'pre') blocks.push({ kind: 'code', text });
    else blocks.push({ kind: 'p', text });
  }

  if (blocks.length === 0) {
    const plain = decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, '\n'))
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of plain) {
      blocks.push({ kind: 'p', text: line });
    }
  }

  return blocks;
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = sanitizeForPdfWinAnsi(text);
  if (!safe.trim()) return [''];

  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Hard-break super-long unbroken tokens (like URLs or hashes)
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Typeset structured document blocks (headings, paragraphs, bullets, code, tables)
 * into clean, paginated, selectable-text PDF pages using pdf-lib.
 */
export async function typesetBlocksToPdfBytes(
  blocks: StructuredBlock[],
  title?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (title) {
    doc.setTitle(sanitizeForPdfWinAnsi(title));
  }
  doc.setCreator('FolioPDF Local Engine');

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);

  const maxTableCols = blocks.reduce((max, b) => {
    if (b.kind !== 'table' || !b.rows) return max;
    const rowMax = b.rows.reduce((rm, r) => Math.max(rm, r.length), 0);
    return Math.max(max, rowMax);
  }, 0);

  // Automatically switch to Landscape Letter when wide spreadsheets/tables are imported
  const pageWidth = maxTableCols >= 6 ? 792 : 612;
  const pageHeight = maxTableCols >= 6 ? 612 : 792;
  const marginX = 48;
  const marginTop = 52;
  const marginBottom = 48;
  const contentWidth = pageWidth - marginX * 2;

  const MAX_TYPESET_PAGES = 250;
  let pageCount = 1;
  let reachedPageLimit = false;
  let page = doc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  const ensureSpace = (neededPt: number): boolean => {
    if (cursorY - neededPt < marginBottom) {
      if (pageCount >= MAX_TYPESET_PAGES) {
        reachedPageLimit = true;
        return false;
      }
      page = doc.addPage([pageWidth, pageHeight]);
      pageCount += 1;
      cursorY = pageHeight - marginTop;
    }
    return true;
  };

  const effectiveBlocks: StructuredBlock[] =
    blocks.length > 0 ? blocks : [{ kind: 'p', text: '(Empty document)' }];

  for (const block of effectiveBlocks) {
    if (block.kind === 'table' && block.rows && block.rows.length > 0) {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const clampedCols = Math.min(colCount, 10);
      const colWidth = contentWidth / clampedCols;
      const cellPadX = 5;
      const cellFontSize = clampedCols >= 7 ? 8 : 9;
      const cellLineHeight = cellFontSize * 1.32;

      cursorY -= 4;

      for (let rIdx = 0; rIdx < block.rows.length; rIdx += 1) {
        const rawRow = block.rows[rIdx];
        const isHeader = rIdx === 0;
        const cellFont = isHeader ? bold : regular;
        const wrappedCells: string[][] = [];
        let maxLines = 1;

        for (let cIdx = 0; cIdx < clampedCols; cIdx += 1) {
          const val =
            cIdx === clampedCols - 1 && rawRow.length > clampedCols
              ? rawRow.slice(cIdx).join(' | ')
              : rawRow[cIdx] ?? '';
          const wrapped = wrapTextToLines(
            val,
            cellFont,
            cellFontSize,
            Math.max(24, colWidth - cellPadX * 2)
          ).slice(0, 6);
          wrappedCells.push(wrapped);
          maxLines = Math.max(maxLines, wrapped.length);
        }

        const rowHeight = Math.max(20, maxLines * cellLineHeight + 10);
        if (!ensureSpace(rowHeight + 2)) break;

        const rowBottomY = cursorY - rowHeight;

        // Subtle header or zebra shading
        if (isHeader) {
          page.drawRectangle({
            x: marginX,
            y: rowBottomY,
            width: contentWidth,
            height: rowHeight,
            color: rgb(0.93, 0.95, 0.98),
          });
        } else if (rIdx % 2 === 0) {
          page.drawRectangle({
            x: marginX,
            y: rowBottomY,
            width: contentWidth,
            height: rowHeight,
            color: rgb(0.98, 0.985, 0.99),
          });
        }

        // Draw row borders & cell text
        page.drawRectangle({
          x: marginX,
          y: rowBottomY,
          width: contentWidth,
          height: rowHeight,
          borderColor: rgb(0.82, 0.85, 0.89),
          borderWidth: 0.6,
        });

        for (let cIdx = 0; cIdx < clampedCols; cIdx += 1) {
          const cellX = marginX + cIdx * colWidth;
          if (cIdx > 0) {
            page.drawLine({
              start: { x: cellX, y: rowBottomY },
              end: { x: cellX, y: cursorY },
              thickness: 0.5,
              color: rgb(0.84, 0.87, 0.9),
            });
          }
          const lines = wrappedCells[cIdx] ?? [];
          lines.forEach((line, lIdx) => {
            if (!line) return;
            page.drawText(line, {
              x: cellX + cellPadX,
              y: cursorY - 6 - cellFontSize - lIdx * cellLineHeight,
              size: cellFontSize,
              font: cellFont,
              color: isHeader ? rgb(0.08, 0.12, 0.2) : rgb(0.14, 0.17, 0.23),
            });
          });
        }

        cursorY = rowBottomY;
      }

      cursorY -= 12;
      continue;
    }

    const rawText = block.text ?? '';
    if (!rawText.trim() && block.kind !== 'code') {
      cursorY -= 8;
      continue;
    }

    let font = regular;
    let fontSize = 10.5;
    let lineHeight = 15.5;
    let spaceBefore = 0;
    let spaceAfter = 7;
    let indentX = 0;
    let textColor = rgb(0.11, 0.14, 0.2);

    if (block.kind === 'h1') {
      font = bold;
      fontSize = 18;
      lineHeight = 23;
      spaceBefore = 6;
      spaceAfter = 9;
      textColor = rgb(0.06, 0.09, 0.16);
    } else if (block.kind === 'h2') {
      font = bold;
      fontSize = 14;
      lineHeight = 19;
      spaceBefore = 8;
      spaceAfter = 7;
      textColor = rgb(0.08, 0.14, 0.28);
    } else if (block.kind === 'h3') {
      font = bold;
      fontSize = 11.5;
      lineHeight = 16.5;
      spaceBefore = 6;
      spaceAfter = 5;
    } else if (block.kind === 'bullet') {
      indentX = 14;
      spaceAfter = 4;
    } else if (block.kind === 'code') {
      font = mono;
      fontSize = 9;
      lineHeight = 13;
      indentX = 10;
      spaceAfter = 2;
      textColor = rgb(0.15, 0.2, 0.28);
    }

    cursorY -= spaceBefore;
    const lines = wrapTextToLines(rawText, font, fontSize, contentWidth - indentX);

    for (let idx = 0; idx < lines.length; idx += 1) {
      if (!ensureSpace(lineHeight + 2)) break;
      const line = lines[idx];
      if (block.kind === 'bullet' && idx === 0) {
        page.drawText('*', {
          x: marginX + 2,
          y: cursorY - fontSize,
          size: fontSize,
          font: bold,
          color: rgb(0.15, 0.35, 0.8),
        });
      }
      if (line) {
        page.drawText(line, {
          x: marginX + indentX,
          y: cursorY - fontSize,
          size: fontSize,
          font,
          color: textColor,
        });
      }
      cursorY -= lineHeight;
    }

    if (reachedPageLimit) break;
    cursorY -= spaceAfter;
  }

  if (reachedPageLimit) {
    page.drawText(
      `[Document truncated at ${MAX_TYPESET_PAGES} pages for browser memory safety.]`,
      {
        x: marginX,
        y: Math.max(20, marginBottom - 18),
        size: 8.5,
        font: bold,
        color: rgb(0.65, 0.15, 0.15),
      }
    );
  }

  return doc.save();
}

/**
 * Convert ANY supported local document (PDF, Word .docx, Excel .xlsx/.xls, CSV/TSV,
 * Markdown, Plain Text/JSON, HTML, RTF, PNG/JPG/WebP) into a clean, selectable-text PDF
 * 100% inside browser memory.
 */
export async function convertAnyFileToPdfBytes(params: {
  fileBytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  convertWebpToPng?: (bytes: Uint8Array) => Promise<Uint8Array>;
}): Promise<ConvertedPdfResult> {
  const { fileBytes, fileName, mimeType = '', convertWebpToPng } = params;
  const format = detectDocumentFormat(fileName, mimeType);
  const label = FORMAT_LABELS[format];
  const baseTitle = fileName.replace(/\.[a-z0-9]{1,8}$/i, '') || 'Document';

  if (format === 'pdf') {
    return {
      pdfBytes: fileBytes,
      suggestedPdfName: fileName,
      sourceFormat: 'pdf',
      sourceFormatLabel: label,
    };
  }

  if (format === 'image') {
    const lower = fileName.toLowerCase();
    const isWebp = lower.endsWith('.webp') || mimeType === 'image/webp';
    let imageBytes = fileBytes;
    let isPng = lower.endsWith('.png') || mimeType === 'image/png';

    if (isWebp) {
      if (!convertWebpToPng) {
        throw new Error('WebP rasterizer unavailable in this environment.');
      }
      imageBytes = await convertWebpToPng(fileBytes);
      isPng = true;
    }

    const pdfBytes = await buildPdfFromImages([{ bytes: imageBytes, isPng }]);
    if (isWebp && imageBytes !== fileBytes) {
      imageBytes.fill(0);
    }
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'image',
      sourceFormatLabel: label,
    };
  }

  if (format === 'docx') {
    const mammothMod = await import('mammoth');
    const mammoth = mammothMod.default ?? mammothMod;
    const inputArg =
      typeof window === 'undefined' && typeof Buffer !== 'undefined'
        ? { buffer: Buffer.from(fileBytes) }
        : {
            arrayBuffer: fileBytes.buffer.slice(
              fileBytes.byteOffset,
              fileBytes.byteOffset + fileBytes.byteLength
            ),
          };
    const result = await mammoth.convertToHtml(inputArg as never);
    const blocks = parseHtmlToBlocks(result.value);
    const pdfBytes = await typesetBlocksToPdfBytes(
      blocks.length > 0 ? blocks : [{ kind: 'p', text: '(Empty Word document)' }],
      baseTitle
    );
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'docx',
      sourceFormatLabel: label,
    };
  }

  if (format === 'xlsx') {
    const { readXlsxWorkbook } = await import('./ooxmlWorkbook');
    const sheets = await readXlsxWorkbook(fileBytes);
    const blocks: StructuredBlock[] = [{ kind: 'h1', text: baseTitle }];
    for (const sheet of sheets) {
      if (sheet.rows.length > 0) {
        blocks.push({ kind: 'h2', text: sheet.name });
        blocks.push({ kind: 'table', rows: sheet.rows });
        if (sheet.truncated) {
          blocks.push({
            kind: 'p',
            text: '(Large sheet truncated to protect browser memory.)',
          });
        }
      }
    }
    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'xlsx',
      sourceFormatLabel: label,
    };
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const rawText = decoder.decode(fileBytes);

  if (format === 'csv') {
    const isTsv = fileName.toLowerCase().endsWith('.tsv');
    const rows = parseDelimitedRows(rawText, isTsv ? '\t' : undefined);
    const blocks: StructuredBlock[] = [
      { kind: 'h1', text: baseTitle },
      rows.length > 0
        ? { kind: 'table', rows }
        : { kind: 'p', text: '(Empty spreadsheet table)' },
    ];
    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'csv',
      sourceFormatLabel: label,
    };
  }

  if (format === 'md') {
    const blocks = parseMarkdownToBlocks(rawText);
    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'md',
      sourceFormatLabel: label,
    };
  }

  if (format === 'html') {
    const blocks = parseHtmlToBlocks(rawText);
    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'html',
      sourceFormatLabel: label,
    };
  }

  if (format === 'rtf') {
    const plain = stripRtfToPlainText(rawText);
    const blocks: StructuredBlock[] = plain
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((text) => ({ kind: 'p' as const, text }));
    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'rtf',
      sourceFormatLabel: label,
    };
  }

  if (format === 'txt') {
    const isJson = fileName.toLowerCase().endsWith('.json');
    let content = rawText;
    if (isJson) {
      try {
        content = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        // keep raw text
      }
    }
    const blocks: StructuredBlock[] = isJson
      ? [{ kind: 'h1', text: baseTitle }, ...content.split('\n').map((line) => ({ kind: 'code' as const, text: line }))]
      : content
          .replace(/\r\n?/g, '\n')
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((text) => ({ kind: 'p' as const, text }));

    const pdfBytes = await typesetBlocksToPdfBytes(blocks, baseTitle);
    return {
      pdfBytes,
      suggestedPdfName: replaceFileExtension(fileName, 'pdf'),
      sourceFormat: 'txt',
      sourceFormatLabel: label,
    };
  }

  throw new Error(
    `Unsupported file format "${fileName}". Open PDF, Word (.docx), Excel (.xlsx/.csv), Markdown (.md), HTML, RTF, TXT/JSON, or PNG/JPG/WebP.`
  );
}

function rectsOverlap(a: NormalizedRect, b: NormalizedRect, pad = 0.002): boolean {
  const ax1 = a.x - pad;
  const ay1 = a.y - pad;
  const ax2 = a.x + a.w + pad;
  const ay2 = a.y + a.h + pad;

  const bx1 = b.x;
  const by1 = b.y;
  const bx2 = b.x + b.w;
  const by2 = b.y + b.h;

  const ix = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  const iy = Math.min(ay2, by2) - Math.max(ay1, by1);
  return ix > 0 && iy > 0;
}

function rectOverlapFractionOfTarget(cover: NormalizedRect, target: NormalizedRect): number {
  const targetArea = target.w * target.h;
  if (!Number.isFinite(targetArea) || targetArea <= 1e-8) return 0;
  const ix0 = Math.max(cover.x, target.x);
  const iy0 = Math.max(cover.y, target.y);
  const ix1 = Math.min(cover.x + cover.w, target.x + target.w);
  const iy1 = Math.min(cover.y + cover.h, target.y + target.h);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  return ((ix1 - ix0) * (iy1 - iy0)) / targetArea;
}

function isMagicEraseAnnotation(ann: PdfAnnotation): boolean {
  return Boolean(ann.isMagicErase || (ann.kind === 'image' && ann.id.startsWith('ann-erase-')));
}

function clampNorm01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Fail-closed redaction scrubbing for text-based exports (TXT, MD, HTML, CSV, XLSX, DOCX).
 * Proportional PDF fonts have variable glyph widths, kerning, and ligatures, so estimating
 * character indices from bounding-box fractions can leak trailing characters (e.g. SSN digits).
 * On ANY overlap with a redaction rectangle, replace the entire text run with '[REDACTED]'.
 */
export function applyRedactionsToRunText(
  run: ExtractedTextRun,
  redactions: PdfAnnotation[]
): { text: string; redacted: boolean } {
  const overlapsRedaction = redactions.some((r) => rectsOverlap(r.rect, run.rect, 0.002));
  if (!overlapsRedaction) {
    return { text: run.text, redacted: false };
  }
  return { text: '[REDACTED]', redacted: true };
}

/**
 * Build a reading-order, redaction-safe representation of every page in the active document:
 * - Replaces original text runs covered by 'edit-text' annotations (at rect OR originRect) with the user's new text.
 * - Strictly scrubs any text run overlapped by 'redact' annotations to '[REDACTED]' (fail-closed whole-run replacement).
 * - Suppresses text runs erased by 'whiteout' or 'magic-erase' patches.
 * - Repositions text runs lifted by 'move-region' from originRect to destination rect (and suppresses occluded runs at destination).
 * - Appends standalone 'text' annotations and filled AcroForm values (also checked against redactions & erasers).
 */
export function composeRedactionSafePages(params: {
  pages: PdfPageItem[];
  textRunsByPage: Record<string, ExtractedTextRun[]>;
  annotations: PdfAnnotation[];
  formFields: AcroFormFieldItem[];
  formValues: Record<string, string | boolean>;
}): RedactionSafePageContent[] {
  const { pages, textRunsByPage, annotations, formFields, formValues } = params;

  return pages.map((page, pageIdx) => {
    const pageAnns = annotations.filter((a) => a.pageId === page.id);
    const annOrderIndex = new Map<string, number>();
    pageAnns.forEach((a, idx) => annOrderIndex.set(a.id, idx));

    const redactions = pageAnns.filter((a) => a.kind === 'redact');
    const whiteouts = pageAnns.filter((a) => a.kind === 'whiteout');
    const magicErases = pageAnns.filter((a) => isMagicEraseAnnotation(a));
    const erasers = [...whiteouts, ...magicErases];
    const moveRegions = pageAnns.filter((a) => a.kind === 'move-region' && a.originRect != null);
    const editTexts = pageAnns.filter((a) => a.kind === 'edit-text');
    const addedTexts = pageAnns.filter((a) => a.kind === 'text' && a.text?.trim());
    const hasVisualBurnIn = pageAnns.some(
      (a) =>
        a.kind === 'signature' ||
        a.kind === 'image' ||
        a.kind === 'ink' ||
        a.kind === 'watermark'
    );

    const isErasedAfter = (targetRect: NormalizedRect, targetAnnId?: string): boolean => {
      const targetIdx = targetAnnId !== undefined ? (annOrderIndex.get(targetAnnId) ?? -1) : -1;
      return erasers.some((er) => {
        const erIdx = annOrderIndex.get(er.id) ?? 0;
        if (targetIdx >= 0 && erIdx <= targetIdx) return false;
        return rectsOverlap(er.rect, targetRect, 0.001);
      });
    };

    const runs =
      textRunsByPage[getPageTextRunsCacheKey(page)] ??
      textRunsByPage[`${page.id}:${page.rotation}`] ??
      [];

    interface PositionedChunk {
      y: number;
      x: number;
      right: number;
      text: string;
      fontSizePt: number;
      isBold: boolean;
    }

    const chunks: PositionedChunk[] = [];
    const consumedEditIds = new Set<string>();
    let redactionHits = 0;

    for (const run of runs) {
      // Check if an edit-text annotation replaces this run (at either its current rect OR its original originRect)
      const matchingEdit = editTexts.find(
        (e) =>
          rectsOverlap(e.rect, run.rect, 0.005) ||
          (e.originRect != null && rectsOverlap(e.originRect, run.rect, 0.005))
      );
      if (matchingEdit) {
        if (!consumedEditIds.has(matchingEdit.id)) {
          consumedEditIds.add(matchingEdit.id);
          const editRedacted = redactions.some((r) => rectsOverlap(r.rect, matchingEdit.rect, 0.002));
          if (editRedacted) {
            redactionHits += 1;
            chunks.push({
              y: matchingEdit.rect.y,
              x: matchingEdit.rect.x,
              right: matchingEdit.rect.x + matchingEdit.rect.w,
              text: '[REDACTED]',
              fontSizePt: matchingEdit.fontSize ?? run.fontSizePt,
              isBold: matchingEdit.fontWeight === 'bold',
            });
          } else if (!isErasedAfter(matchingEdit.rect, matchingEdit.id) && matchingEdit.text?.trim()) {
            chunks.push({
              y: matchingEdit.rect.y,
              x: matchingEdit.rect.x,
              right: matchingEdit.rect.x + matchingEdit.rect.w,
              text: matchingEdit.text.trim(),
              fontSizePt: matchingEdit.fontSize ?? run.fontSizePt,
              isBold: matchingEdit.fontWeight === 'bold',
            });
          }
        }
        continue;
      }

      // Check if a move-region lifted this run from its originRect to a new destination rect
      const liftingMove = moveRegions.find(
        (m) => m.originRect && rectOverlapFractionOfTarget(m.originRect, run.rect) >= 0.35
      );
      if (liftingMove && liftingMove.originRect) {
        const dx = liftingMove.rect.x - liftingMove.originRect.x;
        const dy = liftingMove.rect.y - liftingMove.originRect.y;
        const movedRect: NormalizedRect = {
          x: clampNorm01(run.rect.x + dx),
          y: clampNorm01(run.rect.y + dy),
          w: run.rect.w,
          h: run.rect.h,
        };
        const movedRun: ExtractedTextRun = { ...run, rect: movedRect };
        const scrubbedMoved = applyRedactionsToRunText(movedRun, redactions);
        if (scrubbedMoved.redacted) {
          redactionHits += 1;
          chunks.push({
            y: movedRect.y,
            x: movedRect.x,
            right: movedRect.x + movedRect.w,
            text: '[REDACTED]',
            fontSizePt: run.fontSizePt,
            isBold: run.fontWeight === 'bold',
          });
        } else if (!isErasedAfter(movedRect, liftingMove.id) && scrubbedMoved.text.trim()) {
          chunks.push({
            y: movedRect.y,
            x: movedRect.x,
            right: movedRect.x + movedRect.w,
            text: scrubbedMoved.text,
            fontSizePt: run.fontSizePt,
            isBold: run.fontWeight === 'bold',
          });
        }
        continue;
      }

      // Redaction always takes highest precedence (Pass 3) over native text runs
      const scrubbed = applyRedactionsToRunText(run, redactions);
      if (scrubbed.redacted) {
        redactionHits += 1;
        chunks.push({
          y: run.rect.y,
          x: run.rect.x,
          right: run.rect.x + run.rect.w,
          text: scrubbed.text,
          fontSizePt: run.fontSizePt,
          isBold: run.fontWeight === 'bold',
        });
        continue;
      }

      // Skip runs erased by whiteout, magic-erase, or covered by an opaque moved cutout landing on top
      if (isErasedAfter(run.rect)) {
        continue;
      }
      if (moveRegions.some((m) => rectOverlapFractionOfTarget(m.rect, run.rect) >= 0.35)) {
        continue;
      }

      if (scrubbed.text.trim()) {
        chunks.push({
          y: run.rect.y,
          x: run.rect.x,
          right: run.rect.x + run.rect.w,
          text: scrubbed.text,
          fontSizePt: run.fontSizePt,
          isBold: run.fontWeight === 'bold',
        });
      }
    }

    // Add any edit-text annotations that didn't overlap an indexed run
    for (const edit of editTexts) {
      if (consumedEditIds.has(edit.id)) continue;
      if (redactions.some((r) => rectsOverlap(r.rect, edit.rect, 0.002))) {
        redactionHits += 1;
        chunks.push({
          y: edit.rect.y,
          x: edit.rect.x,
          right: edit.rect.x + edit.rect.w,
          text: '[REDACTED]',
          fontSizePt: edit.fontSize ?? 11,
          isBold: edit.fontWeight === 'bold',
        });
      } else if (!isErasedAfter(edit.rect, edit.id) && edit.text?.trim()) {
        chunks.push({
          y: edit.rect.y,
          x: edit.rect.x,
          right: edit.rect.x + edit.rect.w,
          text: edit.text.trim(),
          fontSizePt: edit.fontSize ?? 11,
          isBold: edit.fontWeight === 'bold',
        });
      }
    }

    // Add standalone user text boxes (also checked against redactions & later erasers!)
    for (const note of addedTexts) {
      if (redactions.some((r) => rectsOverlap(r.rect, note.rect, 0.002))) {
        redactionHits += 1;
        chunks.push({
          y: note.rect.y,
          x: note.rect.x,
          right: note.rect.x + note.rect.w,
          text: '[REDACTED]',
          fontSizePt: note.fontSize ?? 11,
          isBold: note.fontWeight === 'bold',
        });
      } else if (!isErasedAfter(note.rect, note.id) && note.text?.trim()) {
        chunks.push({
          y: note.rect.y,
          x: note.rect.x,
          right: note.rect.x + note.rect.w,
          text: note.text.trim(),
          fontSizePt: note.fontSize ?? 11,
          isBold: note.fontWeight === 'bold',
        });
      }
    }

    // Include filled AcroForm fields belonging to this page
    const pageFields = formFields.filter(
      (f) => f.pageIndex === page.sourcePageIndex && page.sourcePageIndex !== -1
    );
    for (const field of pageFields) {
      const val = formValues[field.name];
      const strVal =
        typeof val === 'boolean' ? (val ? '[Checked]' : '[Unchecked]') : String(val ?? '').trim();
      if (!strVal) continue;
      const isFieldRedacted =
        field.rect && redactions.some((r) => rectsOverlap(r.rect, field.rect!, 0.002));
      if (!isFieldRedacted && field.rect && isErasedAfter(field.rect)) {
        continue;
      }
      chunks.push({
        y: field.rect?.y ?? 0.95,
        x: field.rect?.x ?? 0.05,
        right: (field.rect?.x ?? 0.05) + (field.rect?.w ?? 0.4),
        text: `${field.label}: ${isFieldRedacted ? '[REDACTED]' : strVal}`,
        fontSizePt: 11,
        isBold: false,
      });
    }

    // Group chunks into horizontal reading lines (within 1.4% page height tolerance)
    chunks.sort((a, b) => a.y - b.y || a.x - b.x);
    interface ComposedRow {
      y: number;
      cells: string[];
      maxFontSizePt: number;
      allBold: boolean;
      joinedLine: string;
    }
    const rows: ComposedRow[] = [];
    let currentLineY: number | null = null;
    let currentRowChunks: PositionedChunk[] = [];

    const flushLine = () => {
      if (currentRowChunks.length === 0) return;
      currentRowChunks.sort((a, b) => a.x - b.x);
      // Merge chunks within small word gap (< 3.5% width); split wider gutters into table columns
      const cells: string[] = [];
      let prevRight = -1;
      for (const ch of currentRowChunks) {
        if (cells.length === 0 || ch.x - prevRight >= 0.035) {
          cells.push(ch.text.trim());
        } else {
          cells[cells.length - 1] = `${cells[cells.length - 1]} ${ch.text.trim()}`.trim();
        }
        prevRight = Math.max(prevRight, ch.right);
      }
      const maxFontSizePt = currentRowChunks.reduce((m, c) => Math.max(m, c.fontSizePt), 10);
      const allBold = currentRowChunks.every((c) => c.isBold);
      rows.push({
        y: currentLineY ?? 0,
        cells,
        maxFontSizePt,
        allBold,
        joinedLine: cells.join('  ').trim(),
      });
      currentRowChunks = [];
    };

    for (const chunk of chunks) {
      if (currentLineY === null || Math.abs(chunk.y - currentLineY) <= 0.014) {
        if (currentLineY === null) currentLineY = chunk.y;
        currentRowChunks.push(chunk);
      } else {
        flushLine();
        currentLineY = chunk.y;
        currentRowChunks.push(chunk);
      }
    }
    flushLine();

    const lines = rows.map((r) => r.joinedLine).filter(Boolean);

    // Promote consecutive multi-column rows into real structured tables, and large/bold lines into headings
    const blocks: StructuredBlock[] = [];
    let tableAccumulator: string[][] = [];

    const flushTableAcc = () => {
      if (tableAccumulator.length >= 2) {
        blocks.push({ kind: 'table', rows: tableAccumulator });
      } else if (tableAccumulator.length === 1) {
        blocks.push({ kind: 'p', text: tableAccumulator[0].join('  ') });
      }
      tableAccumulator = [];
    };

    for (const row of rows) {
      if (row.cells.length >= 2) {
        tableAccumulator.push(row.cells);
        continue;
      }
      flushTableAcc();
      const single = row.cells[0] ?? '';
      if (!single) continue;
      if (row.maxFontSizePt >= 16 || (row.maxFontSizePt >= 14.5 && row.allBold)) {
        blocks.push({ kind: 'h1', text: single });
      } else if (row.maxFontSizePt >= 12.5 && row.allBold && single.length <= 96) {
        blocks.push({ kind: 'h2', text: single });
      } else {
        blocks.push({ kind: 'p', text: single });
      }
    }
    flushTableAcc();

    return {
      pageNumber: pageIdx + 1,
      pageId: page.id,
      lines,
      blocks,
      redactionCount: Math.max(redactions.length, redactionHits),
      hasVisualBurnIn: hasVisualBurnIn || (lines.length === 0 && page.sourcePageIndex !== -1),
    };
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(value: string): string {
  const safe = neutralizeSpreadsheetFormula(value);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function splitLineIntoTableCells(line: string): string[] {
  // Split columns separated by 2+ spaces or tabs
  const cols = line
    .split(/\s{2,}|\t+/)
    .map((c) => c.trim())
    .filter(Boolean);
  return cols.length > 0 ? cols : [line];
}

export interface ExportDocumentResult {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
}

/**
 * Release / Export the edited document into Word (.docx), Excel (.xlsx), HTML (.html),
 * Markdown (.md), Plain Text (.txt), CSV (.csv), or a ZIP archive of 2× PNG pages (.zip).
 * Strictly enforces redaction scrubbing across every single format!
 */
export async function exportDocumentAsFormat(params: {
  format: Exclude<ExportDocumentFormat, 'pdf' | 'png'>;
  baseFileName: string;
  pages: PdfPageItem[];
  textRunsByPage: Record<string, ExtractedTextRun[]>;
  annotations: PdfAnnotation[];
  formFields: AcroFormFieldItem[];
  formValues: Record<string, string | boolean>;
  metadata?: PdfMetadataInfo;
  scrubMetadata?: boolean;
  rasterizePagePng?: (
    page: PdfPageItem
  ) => Promise<{ bytes: Uint8Array; widthPx: number; heightPx: number }>;
}): Promise<ExportDocumentResult> {
  const {
    format,
    baseFileName,
    pages,
    textRunsByPage,
    annotations,
    formFields,
    formValues,
    metadata,
    scrubMetadata = true,
    rasterizePagePng,
  } = params;

  const encoder = new TextEncoder();
  const safePages = composeRedactionSafePages({
    pages,
    textRunsByPage,
    annotations,
    formFields,
    formValues,
  });

  if (format === 'txt') {
    const out = safePages
      .map((p) => {
        const header = safePages.length > 1 ? `=== Page ${p.pageNumber} ===\n` : '';
        const body = p.lines.length > 0 ? p.lines.join('\n') : '(Visual / blank page)';
        return `${header}${body}`;
      })
      .join('\n\n');
    return {
      bytes: encoder.encode(out),
      fileName: replaceFileExtension(baseFileName, 'txt'),
      mimeType: 'text/plain;charset=utf-8',
    };
  }

  if (format === 'md') {
    const docTitle = scrubMetadata
      ? baseFileName.replace(/\.[a-z0-9]{1,8}$/i, '')
      : metadata?.title || baseFileName.replace(/\.[a-z0-9]{1,8}$/i, '');
    const fmtMd = (s: string) => s.replace(/\[REDACTED\]/g, '**[REDACTED]**');
    const sections = safePages.map((p) => {
      const heading = safePages.length > 1 ? `## Page ${p.pageNumber}\n\n` : '';
      if (p.blocks.length === 0) return `${heading}_Visual or blank page_`;
      const body = p.blocks
        .map((blk) => {
          if (blk.kind === 'table' && blk.rows && blk.rows.length > 0) {
            const colCount = Math.max(1, ...blk.rows.map((r) => r.length));
            const headerRow = Array.from({ length: colCount }, (_, i) => fmtMd(blk.rows![0][i] ?? ''));
            const sepRow = Array.from({ length: colCount }, () => '---');
            const bodyRows = blk.rows.slice(1).map((r) =>
              Array.from({ length: colCount }, (_, i) => fmtMd(r[i] ?? ''))
            );
            return [
              `| ${headerRow.join(' | ')} |`,
              `| ${sepRow.join(' | ')} |`,
              ...bodyRows.map((r) => `| ${r.join(' | ')} |`),
            ].join('\n');
          }
          const txt = fmtMd(blk.text ?? '');
          if (blk.kind === 'h1') return `## ${txt}`;
          if (blk.kind === 'h2') return `### ${txt}`;
          return txt;
        })
        .join('\n\n');
      return `${heading}${body}`;
    });
    const out = `# ${docTitle}\n\n${sections.join('\n\n---\n\n')}\n`;
    return {
      bytes: encoder.encode(out),
      fileName: replaceFileExtension(baseFileName, 'md'),
      mimeType: 'text/markdown;charset=utf-8',
    };
  }

  if (format === 'csv') {
    const rows: string[][] = [];
    if (safePages.length > 1) {
      rows.push(['Page', 'Column 1', 'Column 2', 'Column 3', 'Column 4']);
    }
    for (const p of safePages) {
      for (const blk of p.blocks) {
        if (blk.kind === 'table' && blk.rows) {
          for (const r of blk.rows) {
            rows.push(safePages.length > 1 ? [String(p.pageNumber), ...r] : r);
          }
        } else if (blk.text) {
          const cols = splitLineIntoTableCells(blk.text);
          rows.push(safePages.length > 1 ? [String(p.pageNumber), ...cols] : cols);
        }
      }
    }
    const csvText = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    return {
      bytes: encoder.encode(csvText),
      fileName: replaceFileExtension(baseFileName, 'csv'),
      mimeType: 'text/csv;charset=utf-8',
    };
  }

  if (format === 'xlsx') {
    const { writeXlsxWorkbook } = await import('./ooxmlWorkbook');
    const sheets = safePages.map((p) => {
      const sheetRows: string[][] = [];
      for (const blk of p.blocks) {
        if (blk.kind === 'table' && blk.rows) {
          sheetRows.push(...blk.rows);
        } else if (blk.text) {
          sheetRows.push(splitLineIntoTableCells(blk.text));
        }
      }
      return {
        name: `Page_${p.pageNumber}`,
        rows: sheetRows.length > 0 ? sheetRows : [['(Visual or blank page)']],
      };
    });
    const xlsxBytes = await writeXlsxWorkbook({
      sheets,
      metadata: scrubMetadata ? undefined : metadata,
      scrubMetadata,
    });
    return {
      bytes: xlsxBytes,
      fileName: replaceFileExtension(baseFileName, 'xlsx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  if (format === 'html') {
    const title = escapeHtml(baseFileName.replace(/\.[a-z0-9]{1,8}$/i, ''));
    const fmtHtml = (s: string) =>
      escapeHtml(s).replace(/\[REDACTED\]/g, '<span class="redacted">[REDACTED]</span>');
    const renderedSections: string[] = [];

    for (let i = 0; i < safePages.length; i += 1) {
      const p = safePages[i];
      const blocksHtml = p.blocks
        .map((blk) => {
          if (blk.kind === 'table' && blk.rows && blk.rows.length > 0) {
            const colCount = Math.max(1, ...blk.rows.map((r) => r.length));
            const rowsHtml = blk.rows
              .map((r, rIdx) => {
                const tag = rIdx === 0 ? 'th' : 'td';
                const cells = Array.from({ length: colCount }, (_, cIdx) =>
                  `<${tag}>${fmtHtml(r[cIdx] ?? '')}</${tag}>`
                ).join('');
                return `<tr>${cells}</tr>`;
              })
              .join('');
            return `<table><tbody>${rowsHtml}</tbody></table>`;
          }
          const txt = fmtHtml(blk.text ?? '');
          if (blk.kind === 'h1') return `<h1>${txt}</h1>`;
          if (blk.kind === 'h2') return `<h3>${txt}</h3>`;
          return `<p>${txt}</p>`;
        })
        .join('\n');

      renderedSections.push(
        `<section class="sheet"><h2>Page ${p.pageNumber}</h2>${blocksHtml || '<p class="muted">(Visual or blank page)</p>'}</section>`
      );
    }

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f3f4f6; color: #111827; margin: 0; padding: 32px 16px; line-height: 1.6; }
  main { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
  .sheet { background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 36px 44px; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06); }
  h1 { font-size: 20px; font-weight: 700; margin: 0 0 12px; color: #0f172a; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; margin: 0 0 18px; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
  h3 { font-size: 15px; font-weight: 600; margin: 14px 0 8px; color: #1e293b; }
  p { margin: 0 0 10px; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0 16px; font-size: 13px; }
  th, td { border: 1px solid #d1d5db; padding: 7px 10px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  .muted { color: #6b7280; font-style: italic; }
  .redacted { display: inline-block; background: #09090b; color: #ffffff; font-family: monospace; font-size: 12px; padding: 0 5px; border-radius: 2px; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; box-shadow: none; page-break-after: always; } }
</style>
</head>
<body>
<main>
${renderedSections.join('\n')}
</main>
</body>
</html>`;

    return {
      bytes: encoder.encode(html),
      fileName: replaceFileExtension(baseFileName, 'html'),
      mimeType: 'text/html;charset=utf-8',
    };
  }

  if (format === 'docx') {
    const {
      Document,
      HeadingLevel,
      ImageRun,
      Packer,
      PageBreak,
      Paragraph,
      Table,
      TableCell,
      TableRow,
      TextRun,
      WidthType,
    } = await import('docx');

    const buildRedactionSafeRuns = (text: string, bold = false) =>
      text
        .split(/(\[REDACTED\])/g)
        .filter(Boolean)
        .map((segment) =>
          segment === '[REDACTED]'
            ? new TextRun({
                text: '[REDACTED]',
                bold: true,
                color: 'FFFFFF',
                shading: { fill: '111111' },
              })
            : new TextRun({ text: segment, bold })
        );

    const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

    for (let i = 0; i < safePages.length; i += 1) {
      const p = safePages[i];
      const pageItem = pages[i];

      if (i > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }

      if (safePages.length > 1) {
        children.push(
          new Paragraph({
            text: `Page ${p.pageNumber}`,
            heading: HeadingLevel.HEADING_3,
            spacing: { after: 120 },
          })
        );
      }

      // If scanned/image-only or signed/drawn page and rasterizer is provided, embed burned-in PNG
      if (p.hasVisualBurnIn && rasterizePagePng && pageItem) {
        try {
          const { bytes, widthPx, heightPx } = await rasterizePagePng(pageItem);
          const targetW = 560;
          const targetH = Math.max(120, Math.round((heightPx / Math.max(1, widthPx)) * targetW));
          children.push(
            new Paragraph({
              children: [
                new ImageRun({
                  data: bytes,
                  transformation: { width: targetW, height: targetH },
                  type: 'png',
                }),
              ],
              spacing: { after: 160 },
            })
          );
          bytes.fill(0);
        } catch {
          // fall back cleanly to extracted text lines
        }
      }

      if (p.blocks.length > 0) {
        for (const blk of p.blocks) {
          if (blk.kind === 'table' && blk.rows && blk.rows.length > 0) {
            const colCount = Math.max(1, ...blk.rows.map((r) => r.length));
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: blk.rows.map(
                  (r, rIdx) =>
                    new TableRow({
                      children: Array.from(
                        { length: colCount },
                        (_, cIdx) =>
                          new TableCell({
                            children: [
                              new Paragraph({
                                children: buildRedactionSafeRuns(r[cIdx] ?? '', rIdx === 0),
                              }),
                            ],
                          })
                      ),
                    })
                ),
              })
            );
            children.push(new Paragraph({ spacing: { after: 80 } }));
            continue;
          }

          const txt = blk.text ?? '';
          if (blk.kind === 'h1') {
            children.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_1,
                spacing: { after: 120 },
                children: buildRedactionSafeRuns(txt, true),
              })
            );
          } else if (blk.kind === 'h2') {
            children.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                spacing: { before: 100, after: 80 },
                children: buildRedactionSafeRuns(txt, true),
              })
            );
          } else {
            children.push(
              new Paragraph({
                spacing: { after: 100 },
                children: buildRedactionSafeRuns(txt),
              })
            );
          }
        }
      } else if (!p.hasVisualBurnIn) {
        children.push(new Paragraph({ text: '(Blank page)' }));
      }
    }

    const doc = new Document({
      creator: scrubMetadata ? '' : metadata?.author || '',
      title: scrubMetadata ? '' : metadata?.title || '',
      description: scrubMetadata ? '' : metadata?.subject || '',
      sections: [{ children }],
    });

    const blob = await Packer.toBlob(doc);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      bytes,
      fileName: replaceFileExtension(baseFileName, 'docx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  // format === 'png-zip'
  if (!rasterizePagePng) {
    throw new Error('Page rasterizer is required to build a PNG archive.');
  }
  const jszipMod = await import('jszip');
  const JSZip = jszipMod.default ?? jszipMod;
  const zip = new JSZip();
  const stem = sanitizeDownloadFilename(baseFileName, 'document').replace(/\.[a-z0-9]{1,8}$/i, '') || 'document';

  for (let i = 0; i < pages.length; i += 1) {
    const pageItem = pages[i];
    const { bytes } = await rasterizePagePng(pageItem);
    const padded = String(i + 1).padStart(2, '0');
    zip.file(`${stem}-page-${padded}.png`, new Uint8Array(bytes));
    bytes.fill(0);
  }

  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  return {
    bytes: zipBytes,
    fileName: `${stem}-pages-png.zip`,
    mimeType: 'application/zip',
  };
}
