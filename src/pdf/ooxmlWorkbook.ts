import type JSZipType from 'jszip';

export interface XlsxSheetData {
  name: string;
  rows: string[][];
  truncated?: boolean;
}

export interface WriteXlsxWorkbookParams {
  sheets: Array<{ name: string; rows: string[][] }>;
  metadata?: {
    title?: string;
    author?: string;
    subject?: string;
  };
  scrubMetadata?: boolean;
}

const MAX_XML_ENTRY_CHARS = 15 * 1024 * 1024; // 15 MB uncompressed XML cap (ZIP-bomb guard)
const MAX_SHEETS = 25;
const MAX_ROWS_PER_SHEET = 2000;
const MAX_COLS_PER_ROW = 50;

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX) for untrusted cell strings starting with
 * =, +, -, @, tab, or carriage return, while preserving ordinary negative numbers (e.g. -42.50, -$12).
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  if (!value) return value;
  const first = value[0];
  if (first === '=' || first === '@' || first === '\t' || first === '\r') {
    return `'${value}`;
  }
  if (first === '+' || first === '-') {
    // Allow plain signed numbers and currency values (e.g. -125.50, +14%, -$1,200.00)
    if (/^[+-]\s*[$€£¥₹]?\d[\d,.]*%?$/.test(value.trim())) {
      return value;
    }
    return `'${value}`;
  }
  return value;
}

function stripIllegalXmlChars(input: string): string {
  // XML 1.0 forbids C0 control characters except \t (0x09), \n (0x0A), \r (0x0D)
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function escapeXml(input: string): string {
  return stripIllegalXmlChars(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function columnIndexToLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function cellRefToColumnIndex(ref: string): number | null {
  let col = 0;
  let hasLetters = false;
  for (let i = 0; i < ref.length; i += 1) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      col = col * 26 + (code - 64);
      hasLetters = true;
    } else if (code >= 97 && code <= 122) {
      col = col * 26 + (code - 96);
      hasLetters = true;
    } else {
      break;
    }
  }
  return hasLetters && col > 0 ? col - 1 : null;
}

function sanitizeSheetName(raw: string, usedNames: Set<string>, fallbackIndex: number): string {
  const cleaned = stripIllegalXmlChars(raw)
    .replace(/[\\/?*[\]:]/g, '_')
    .trim()
    .slice(0, 31);
  let base = cleaned || `Sheet_${fallbackIndex + 1}`;
  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return `Sheet_${fallbackIndex + 1}`;
}

function parseAttributes(attrText: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let i = 0;
  const len = attrText.length;
  while (i < len) {
    while (i < len && attrText.charCodeAt(i) <= 32) i += 1;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && attrText[i] !== '=' && attrText.charCodeAt(i) > 32) i += 1;
    const name = attrText.slice(nameStart, i);
    while (i < len && attrText.charCodeAt(i) <= 32) i += 1;
    if (attrText[i] !== '=') {
      i += 1;
      continue;
    }
    i += 1; // skip '='
    while (i < len && attrText.charCodeAt(i) <= 32) i += 1;
    const quote = attrText[i];
    if (quote !== '"' && quote !== "'") break;
    i += 1;
    const valStart = i;
    while (i < len && attrText[i] !== quote) i += 1;
    const val = decodeXmlEntities(attrText.slice(valStart, i));
    if (name) attrs.set(name, val);
    i += 1;
  }
  return attrs;
}

/**
 * Extracts linear XML text inside all <t ...>...</t> elements within a small fragment.
 * Zero backtracking regexes — safe against ReDoS on untrusted files.
 */
function extractTextTags(fragment: string): string {
  let out = '';
  let pos = 0;
  while (pos < fragment.length) {
    const open = fragment.indexOf('<t', pos);
    if (open === -1) break;
    const afterName = fragment[open + 2];
    if (afterName !== '>' && afterName !== ' ' && afterName !== '/' && afterName !== ':') {
      pos = open + 2;
      continue;
    }
    const gt = fragment.indexOf('>', open + 2);
    if (gt === -1) break;
    if (fragment[gt - 1] === '/') {
      pos = gt + 1;
      continue;
    }
    const close = fragment.indexOf('</t>', gt + 1);
    if (close === -1) break;
    out += decodeXmlEntities(fragment.slice(gt + 1, close));
    pos = close + 4;
  }
  return out;
}

function extractFirstTagText(fragment: string, tagName: string): string {
  const openToken = `<${tagName}`;
  let pos = 0;
  while (pos < fragment.length) {
    const open = fragment.indexOf(openToken, pos);
    if (open === -1) return '';
    const nextCh = fragment[open + openToken.length];
    if (nextCh !== '>' && nextCh !== ' ' && nextCh !== '/') {
      pos = open + openToken.length;
      continue;
    }
    const gt = fragment.indexOf('>', open + openToken.length);
    if (gt === -1) return '';
    if (fragment[gt - 1] === '/') return '';
    const closeToken = `</${tagName}>`;
    const close = fragment.indexOf(closeToken, gt + 1);
    if (close === -1) return '';
    return decodeXmlEntities(fragment.slice(gt + 1, close));
  }
  return '';
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  let pos = 0;
  while (pos < xml.length) {
    const start = xml.indexOf('<si', pos);
    if (start === -1) break;
    const nextCh = xml[start + 3];
    if (nextCh !== '>' && nextCh !== ' ') {
      pos = start + 3;
      continue;
    }
    const gt = xml.indexOf('>', start + 3);
    if (gt === -1) break;
    const end = xml.indexOf('</si>', gt + 1);
    if (end === -1) break;
    strings.push(extractTextTags(xml.slice(gt + 1, end)));
    pos = end + 5;
  }
  return strings;
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: string[]
): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = [];
  let truncated = false;
  let pos = 0;

  while (pos < xml.length) {
    const rowStart = xml.indexOf('<row', pos);
    if (rowStart === -1) break;
    const afterRow = xml[rowStart + 4];
    if (afterRow !== '>' && afterRow !== ' ' && afterRow !== '/') {
      pos = rowStart + 4;
      continue;
    }
    const rowGt = xml.indexOf('>', rowStart + 4);
    if (rowGt === -1) break;
    if (xml[rowGt - 1] === '/') {
      pos = rowGt + 1;
      continue;
    }
    const rowEnd = xml.indexOf('</row>', rowGt + 1);
    if (rowEnd === -1) break;

    if (rows.length >= MAX_ROWS_PER_SHEET) {
      truncated = true;
      break;
    }

    const rowInner = xml.slice(rowGt + 1, rowEnd);
    const cells: string[] = [];
    let cPos = 0;
    let implicitCol = 0;

    while (cPos < rowInner.length) {
      const cStart = rowInner.indexOf('<c', cPos);
      if (cStart === -1) break;
      const afterC = rowInner[cStart + 2];
      if (afterC !== '>' && afterC !== ' ' && afterC !== '/') {
        cPos = cStart + 2;
        continue;
      }
      const cGt = rowInner.indexOf('>', cStart + 2);
      if (cGt === -1) break;
      const isSelfClosing = rowInner[cGt - 1] === '/';
      const attrText = rowInner.slice(cStart + 2, isSelfClosing ? cGt - 1 : cGt);
      const attrs = parseAttributes(attrText);

      let cInner = '';
      if (isSelfClosing) {
        cPos = cGt + 1;
      } else {
        const cEnd = rowInner.indexOf('</c>', cGt + 1);
        if (cEnd === -1) break;
        cInner = rowInner.slice(cGt + 1, cEnd);
        cPos = cEnd + 4;
      }

      const ref = attrs.get('r') ?? '';
      const parsedCol = ref ? cellRefToColumnIndex(ref) : null;
      const colIdx = parsedCol !== null ? parsedCol : implicitCol;
      implicitCol = colIdx + 1;

      if (colIdx >= MAX_COLS_PER_ROW) {
        truncated = true;
        continue;
      }

      const cellType = attrs.get('t') ?? '';
      let value = '';
      if (cellType === 's') {
        const idx = Number.parseInt(extractFirstTagText(cInner, 'v').trim(), 10);
        value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (cellType === 'inlineStr') {
        value = extractTextTags(cInner);
      } else if (cellType === 'b') {
        const raw = extractFirstTagText(cInner, 'v').trim();
        value = raw === '1' || raw.toLowerCase() === 'true' ? 'TRUE' : 'FALSE';
      } else {
        value = extractFirstTagText(cInner, 'v');
      }

      while (cells.length <= colIdx) {
        cells.push('');
      }
      cells[colIdx] = value.trim();
    }

    if (cells.some((cell) => cell.length > 0)) {
      rows.push(cells);
    }
    pos = rowEnd + 6;
  }

  return { rows, truncated };
}

async function readZipTextBounded(zip: JSZipType, entryPath: string): Promise<string | null> {
  const file = zip.file(entryPath);
  if (!file) return null;
  const text = await file.async('string');
  if (text.length > MAX_XML_ENTRY_CHARS) {
    throw new Error(
      `Spreadsheet XML entry "${entryPath}" exceeds browser safety limits (${Math.round(MAX_XML_ENTRY_CHARS / (1024 * 1024))} MB max).`
    );
  }
  return text;
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/^\/+/, '');
  if (target.startsWith('/')) return cleanTarget;
  const parts = [...baseDir.split('/').filter(Boolean), ...cleanTarget.split('/').filter(Boolean)];
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

/**
 * Safely parses modern OOXML Excel workbooks (.xlsx) using JSZip with strict
 * ZIP-bomb / row / column bounds and zero prototype pollution or ReDoS risks.
 */
export async function readXlsxWorkbook(bytes: Uint8Array): Promise<XlsxSheetData[]> {
  if (bytes.byteLength < 4) {
    throw new Error('The spreadsheet file is empty or truncated.');
  }

  // Detect legacy binary Excel 97–2003 (.xls OLE2 Compound Document: D0 CF 11 E0)
  if (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'Legacy binary .xls (Excel 97–2003) files are not supported in browser memory. Please save the workbook as .xlsx or .csv and open it again.'
    );
  }

  // Standard ZIP local file header check (PK\x03\x04)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('This file is not a valid .xlsx Excel workbook.');
  }

  let zip: JSZipType;
  try {
    const jszipMod = await import('jszip');
    const JSZip = jszipMod.default ?? jszipMod;
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('Unable to unpack this .xlsx file. It may be corrupted or password-encrypted.');
  }

  const sharedStringsXml = await readZipTextBounded(zip, 'xl/sharedStrings.xml');
  const sharedStrings = sharedStringsXml ? parseSharedStringsXml(sharedStringsXml) : [];

  const relMap = new Map<string, string>();
  const relsXml = await readZipTextBounded(zip, 'xl/_rels/workbook.xml.rels');
  if (relsXml) {
    let pos = 0;
    while (pos < relsXml.length) {
      const start = relsXml.indexOf('<Relationship', pos);
      if (start === -1) break;
      const gt = relsXml.indexOf('>', start + 13);
      if (gt === -1) break;
      const attrs = parseAttributes(relsXml.slice(start + 13, gt));
      const id = attrs.get('Id');
      const target = attrs.get('Target');
      if (id && target) {
        relMap.set(id, resolveZipRelativePath('xl', target));
      }
      pos = gt + 1;
    }
  }

  const sheetSpecs: Array<{ name: string; path: string }> = [];
  const workbookXml = await readZipTextBounded(zip, 'xl/workbook.xml');
  if (workbookXml) {
    let pos = 0;
    while (pos < workbookXml.length && sheetSpecs.length < MAX_SHEETS) {
      const start = workbookXml.indexOf('<sheet', pos);
      if (start === -1) break;
      const after = workbookXml[start + 6];
      if (after !== ' ' && after !== '\t' && after !== '\n' && after !== '\r') {
        pos = start + 6;
        continue;
      }
      const gt = workbookXml.indexOf('>', start + 6);
      if (gt === -1) break;
      const attrs = parseAttributes(workbookXml.slice(start + 6, gt));
      const name = attrs.get('name') || `Sheet ${sheetSpecs.length + 1}`;
      const rId = attrs.get('r:id') || attrs.get('id') || '';
      const mappedPath = rId ? relMap.get(rId) : undefined;
      if (mappedPath) {
        sheetSpecs.push({ name, path: mappedPath });
      }
      pos = gt + 1;
    }
  }

  // Fallback if workbook.xml omitted relationships: discover xl/worksheets/sheet*.xml directly
  if (sheetSpecs.length === 0) {
    const discovered = Object.keys(zip.files)
      .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .slice(0, MAX_SHEETS);
    discovered.forEach((p, idx) => {
      sheetSpecs.push({ name: `Sheet ${idx + 1}`, path: p });
    });
  }

  const sheets: XlsxSheetData[] = [];
  for (const spec of sheetSpecs) {
    const sheetXml = await readZipTextBounded(zip, spec.path);
    if (!sheetXml) continue;
    const parsed = parseWorksheetXml(sheetXml, sharedStrings);
    sheets.push({
      name: spec.name,
      rows: parsed.rows,
      truncated: parsed.truncated,
    });
  }

  return sheets;
}

/**
 * Writes a standards-compliant ECMA-376 OOXML Excel (.xlsx) workbook using JSZip.
 * Neutralizes spreadsheet formula injection on string cells and respects metadata scrubbing.
 */
export async function writeXlsxWorkbook(params: WriteXlsxWorkbookParams): Promise<Uint8Array> {
  const { sheets, metadata, scrubMetadata = true } = params;
  const jszipMod = await import('jszip');
  const JSZip = jszipMod.default ?? jszipMod;
  const zip = new JSZip();

  const usedNames = new Set<string>();
  const normalizedSheets = (sheets.length > 0 ? sheets : [{ name: 'Page_1', rows: [['(Empty)']] }])
    .slice(0, MAX_SHEETS)
    .map((sheet, idx) => ({
      name: sanitizeSheetName(sheet.name, usedNames, idx),
      rows: sheet.rows.slice(0, MAX_ROWS_PER_SHEET),
      index: idx + 1,
    }));

  const sheetContentTypes = normalizedSheets
    .map(
      (s) =>
        `<Override PartName="/xl/worksheets/sheet${s.index}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const includeCoreProps = Boolean(
    !scrubMetadata && metadata && (metadata.title || metadata.author || metadata.subject)
  );

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      (includeCoreProps
        ? `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`
        : '') +
      sheetContentTypes +
      `</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      (includeCoreProps
        ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`
        : '') +
      `</Relationships>`
  );

  if (includeCoreProps && metadata) {
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
        (metadata.title ? `<dc:title>${escapeXml(metadata.title)}</dc:title>` : '') +
        (metadata.author ? `<dc:creator>${escapeXml(metadata.author)}</dc:creator>` : '') +
        (metadata.subject ? `<dc:subject>${escapeXml(metadata.subject)}</dc:subject>` : '') +
        `</cp:coreProperties>`
    );
  }

  const workbookSheetEntries = normalizedSheets
    .map(
      (s) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${s.index}" r:id="rId${s.index}"/>`
    )
    .join('');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${workbookSheetEntries}</sheets>` +
      `</workbook>`
  );

  const wbRels = normalizedSheets
    .map(
      (s) =>
        `<Relationship Id="rId${s.index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.index}.xml"/>`
    )
    .join('');
  const stylesRelId = normalizedSheets.length + 1;

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      wbRels +
      `<Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
      `</styleSheet>`
  );

  for (const sheet of normalizedSheets) {
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .slice(0, MAX_COLS_PER_ROW)
          .map((rawVal, cIdx) => {
            const safeVal = neutralizeSpreadsheetFormula(String(rawVal ?? ''));
            if (!safeVal) return '';
            const ref = `${columnIndexToLetters(cIdx)}${rowNum}`;
            return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeVal)}</t></is></c>`;
          })
          .filter(Boolean)
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    zip.file(
      `xl/worksheets/sheet${sheet.index}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetData>${rowsXml}</sheetData>` +
        `</worksheet>`
    );
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
