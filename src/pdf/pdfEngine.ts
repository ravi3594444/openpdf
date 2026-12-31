import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFStream,
  PDFString,
  PDFTextField,
  StandardFonts,
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFPage,
} from 'pdf-lib';
import type {
  AcroFormFieldItem,
  AcroFormOptionWidget,
  CompressionPreset,
  NormalizedRect,
  PageRotation,
  PdfAnnotation,
  PdfMetadataInfo,
  PdfPageItem,
} from './types';
import {
  normalizedPointToPdfPoint,
  normalizedRectToPdfPoints,
  parseHexColor,
} from './coordinates';
import {
  copyPdfOutlinesWithPageMap,
  scrubReplacedTextFromPdfPage,
} from './contentStreamScrubber';
import { needsUnicodePdfFallback, sanitizeForPdfWinAnsi } from './documentFormats';
import {
  computeContainedImageRect,
  isDetachedMovedOcrEdit,
  orderAnnotationsForTwoPassExport,
} from './moveRegion';
import {
  canvasBoxHasExpandedMargins,
  computeEmbeddedPagePlacementPdf,
  getEffectivePageDimensions,
  getEffectiveSourceClip,
  isIdentityCanvasBox,
  mapSourceRectToCanvasBox,
} from './pageCanvas';
import { wrapAnnotationTextLines } from './textLayout';

/**
 * Generates a realistic 3-page SaaS Service Agreement & Invoice PDF completely
 * in memory using pdf-lib so users can immediately test Inline Text Editing,
 * True Burn-In Redaction, Signing, Highlighting, Reordering, and Metadata Scrubbing.
 */
export async function createSampleContractPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Northwind Systems — Master Services Agreement & Q4 Invoice');
  doc.setAuthor('Elena Rostova (Legal Ops)');
  doc.setSubject('Confidential Client Contract & Wire Instructions');
  doc.setCreator('FolioPDF Reference Generator');
  doc.setProducer('FolioPDF Client Engine');
  doc.setKeywords(['contract', 'invoice', 'confidential', 'redaction-demo']);

  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  // Page 1: Master Services Agreement
  const p1 = doc.addPage([612, 792]);
  p1.drawRectangle({ x: 0, y: 740, width: 612, height: 52, color: rgb(0.07, 0.1, 0.17) });
  p1.drawText('NORTHWIND SYSTEMS INC.', {
    x: 48,
    y: 760,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  p1.drawText('MASTER SERVICES AGREEMENT  |  REF: NW-2026-0842', {
    x: 300,
    y: 761,
    size: 9,
    font: fontMono,
    color: rgb(0.75, 0.8, 0.88),
  });

  p1.drawText('1. Scope of Consulting & Browser Tooling Delivery', {
    x: 48,
    y: 696,
    size: 15,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p1.drawText(
    'This Agreement is entered into as of December 21, 2026 between Northwind Systems Inc. ("Provider")',
    { x: 48, y: 668, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );
  p1.drawText(
    'and Meridian Digital Group LLC ("Client"). Provider shall deliver local-first document engineering',
    { x: 48, y: 652, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );
  p1.drawText(
    'services with zero third-party cloud uploads and deterministic PDF export verification.',
    { x: 48, y: 636, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );

  p1.drawText('2. Confidential Account & Tax Identifiers (Test Redaction Below)', {
    x: 48,
    y: 590,
    size: 12.5,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });

  p1.drawRectangle({
    x: 48,
    y: 492,
    width: 516,
    height: 84,
    color: rgb(0.97, 0.98, 0.99),
    borderColor: rgb(0.84, 0.86, 0.9),
    borderWidth: 1,
  });
  p1.drawText('Primary Federal EIN / Tax ID:      94-3829104', {
    x: 64,
    y: 552,
    size: 10.5,
    font: fontMono,
    color: rgb(0.1, 0.13, 0.2),
  });
  p1.drawText('Authorized Signatory SSN (Last 4): XXX-XX-4819', {
    x: 64,
    y: 530,
    size: 10.5,
    font: fontMono,
    color: rgb(0.1, 0.13, 0.2),
  });
  p1.drawText('Wire Routing / Account Number:     021000021 / 8849-2031-7742', {
    x: 64,
    y: 508,
    size: 10.5,
    font: fontMono,
    color: rgb(0.1, 0.13, 0.2),
  });

  p1.drawText('3. Commercial Milestones & Payment Terms', {
    x: 48,
    y: 446,
    size: 12.5,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p1.drawText(
    'Client agrees to remit payment within Net 15 days of deliverable acceptance. Late invoices incur',
    { x: 48, y: 420, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );
  p1.drawText(
    'a 1.5% monthly finance fee. All source files remain intellectual property of Client upon full',
    { x: 48, y: 404, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );
  p1.drawText(
    'settlement of Milestone 01 and Milestone 02 listed on Page 2 of this Agreement.',
    { x: 48, y: 388, size: 10.5, font: fontRegular, color: rgb(0.18, 0.21, 0.27) }
  );

  p1.drawText('Tip: Click "Edit Text" in the toolbar to fix any text directly in place, or use "Redact"', {
    x: 48,
    y: 332,
    size: 9.5,
    font: fontBold,
    color: rgb(0.11, 0.31, 0.85),
  });
  p1.drawText('to permanently burn out the confidential numbers above before exporting your PDF.', {
    x: 48,
    y: 317,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.32, 0.37, 0.45),
  });

  p1.drawLine({
    start: { x: 48, y: 80 },
    end: { x: 564, y: 80 },
    thickness: 0.75,
    color: rgb(0.84, 0.86, 0.9),
  });
  p1.drawText('Northwind Systems Inc. — Confidential', {
    x: 48,
    y: 62,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.45, 0.5, 0.57),
  });
  p1.drawText('Page 1 of 3', {
    x: 516,
    y: 62,
    size: 8.5,
    font: fontMono,
    color: rgb(0.45, 0.5, 0.57),
  });

  // Page 2: Itemized Invoice Schedule
  const p2 = doc.addPage([612, 792]);
  p2.drawText('STATEMENT OF WORK — Q4 INVOICE SCHEDULE', {
    x: 48,
    y: 734,
    size: 14,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p2.drawText('Invoice #INV-2026-119  |  Issued: Dec 21, 2026  |  Due: Jan 05, 2027', {
    x: 48,
    y: 712,
    size: 9.5,
    font: fontMono,
    color: rgb(0.38, 0.43, 0.5),
  });

  const rows = [
    ['01', 'Client-Side PDF Rendering & Text Layer Engine', '40 hrs', '$7,200.00'],
    ['02', 'True Raster Burn-In Redaction Pipeline', '24 hrs', '$4,320.00'],
    ['03', 'Multi-Page Reorder, Merge & Split Architecture', '18 hrs', '$3,240.00'],
    ['04', 'Signature Studio & Metadata Privacy Scrubber', '12 hrs', '$2,160.00'],
  ];

  p2.drawRectangle({ x: 48, y: 646, width: 516, height: 28, color: rgb(0.94, 0.95, 0.97) });
  p2.drawText('ITEM', { x: 58, y: 656, size: 9, font: fontBold, color: rgb(0.32, 0.37, 0.45) });
  p2.drawText('DELIVERABLE DESCRIPTION', { x: 108, y: 656, size: 9, font: fontBold, color: rgb(0.32, 0.37, 0.45) });
  p2.drawText('EFFORT', { x: 405, y: 656, size: 9, font: fontBold, color: rgb(0.32, 0.37, 0.45) });
  p2.drawText('AMOUNT', { x: 492, y: 656, size: 9, font: fontBold, color: rgb(0.32, 0.37, 0.45) });

  rows.forEach((row, idx) => {
    const y = 618 - idx * 38;
    p2.drawText(row[0], { x: 58, y, size: 10, font: fontMono, color: rgb(0.38, 0.43, 0.5) });
    p2.drawText(row[1], { x: 108, y, size: 10.5, font: fontRegular, color: rgb(0.1, 0.13, 0.2) });
    p2.drawText(row[2], { x: 405, y, size: 10, font: fontMono, color: rgb(0.28, 0.33, 0.4) });
    p2.drawText(row[3], { x: 488, y, size: 10, font: fontMono, color: rgb(0.08, 0.1, 0.15) });
    p2.drawLine({
      start: { x: 48, y: y - 14 },
      end: { x: 564, y: y - 14 },
      thickness: 0.5,
      color: rgb(0.88, 0.9, 0.93),
    });
  });

  p2.drawText('TOTAL DUE (USD):', {
    x: 360,
    y: 446,
    size: 11,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p2.drawText('$16,920.00', {
    x: 478,
    y: 446,
    size: 12,
    font: fontBold,
    color: rgb(0.11, 0.31, 0.85),
  });

  p2.drawText('Page 2 of 3', {
    x: 516,
    y: 62,
    size: 8.5,
    font: fontMono,
    color: rgb(0.45, 0.5, 0.57),
  });

  // Page 3: Execution & Signature Block
  const p3 = doc.addPage([612, 792]);
  p3.drawText('EXECUTION & AUTHORIZED SIGNATURES', {
    x: 48,
    y: 734,
    size: 14,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p3.drawText(
    'IN WITNESS WHEREOF, the parties have executed this Master Services Agreement as of the date written above.',
    { x: 48, y: 696, size: 10.5, font: fontRegular, color: rgb(0.2, 0.24, 0.31) }
  );

  // Left signature box
  p3.drawText('PROVIDER: NORTHWIND SYSTEMS INC.', {
    x: 48,
    y: 624,
    size: 10,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p3.drawRectangle({
    x: 48,
    y: 526,
    width: 236,
    height: 82,
    borderColor: rgb(0.8, 0.83, 0.88),
    borderWidth: 1,
    color: rgb(0.99, 0.99, 1),
  });
  p3.drawText('Elena Rostova', {
    x: 66,
    y: 560,
    size: 18,
    font: fontBold,
    color: rgb(0.14, 0.21, 0.35),
  });
  p3.drawText('Signed by: Elena Rostova, VP Operations', {
    x: 48,
    y: 506,
    size: 9,
    font: fontRegular,
    color: rgb(0.4, 0.45, 0.52),
  });

  // Right signature box (empty for user to sign!)
  p3.drawText('CLIENT: MERIDIAN DIGITAL GROUP LLC', {
    x: 324,
    y: 624,
    size: 10,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.15),
  });
  p3.drawRectangle({
    x: 324,
    y: 526,
    width: 240,
    height: 82,
    borderColor: rgb(0.11, 0.31, 0.85),
    borderWidth: 1,
    color: rgb(0.97, 0.98, 1),
  });
  p3.drawText('Place your e-Signature here using the Sign tool', {
    x: 344,
    y: 562,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.35, 0.45, 0.65),
  });
  p3.drawText('Date: ___________________________', {
    x: 324,
    y: 506,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.4, 0.45, 0.52),
  });

  // Real interactive AcroForm fields on Page 3 so form filling works out of the box
  const form = doc.getForm();
  p3.drawText('Authorized Client Representative (Interactive Form Field):', {
    x: 48,
    y: 448,
    size: 9.5,
    font: fontBold,
    color: rgb(0.14, 0.18, 0.24),
  });
  const repField = form.createTextField('client_representative');
  repField.setText('');
  repField.addToPage(p3, {
    x: 48,
    y: 416,
    width: 260,
    height: 24,
    borderColor: rgb(0.7, 0.75, 0.82),
    backgroundColor: rgb(0.98, 0.99, 1),
  });

  const confirmBox = form.createCheckBox('terms_accepted');
  confirmBox.addToPage(p3, {
    x: 48,
    y: 382,
    width: 15,
    height: 15,
    borderColor: rgb(0.35, 0.45, 0.65),
  });
  p3.drawText('I confirm all terms, milestones, and redactions are approved for execution.', {
    x: 72,
    y: 386,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.2, 0.24, 0.31),
  });

  p3.drawText('Page 3 of 3', {
    x: 516,
    y: 62,
    size: 8.5,
    font: fontMono,
    color: rgb(0.45, 0.5, 0.57),
  });

  return doc.save({ useObjectStreams: true });
}

export function humanizeFieldName(raw: string, tooltip?: string): string {
  const cleanTooltip = (tooltip ?? '').replace(/\s+/g, ' ').trim();
  if (cleanTooltip.length > 0 && cleanTooltip.length <= 80) {
    return cleanTooltip;
  }
  // Strip Adobe LiveCycle / XFA boilerplate prefixes such as topmostSubform[0].Page1[0]...
  const segments = raw
    .split('.')
    .map((seg) => seg.replace(/\[\d+\]/g, '').trim())
    .filter(
      (seg) =>
        seg.length > 0 &&
        !/^(topmostsubform|form\d*|subform\d*|page\d+|bodypage\d*|sf\d*|header|footer)$/i.test(seg)
    );
  const leaf = segments.length > 0 ? segments[segments.length - 1] : raw.replace(/\[\d+\]/g, '');
  const formatted = leaf
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase())
    .trim();
  return formatted || raw.trim() || 'Form Field';
}

function readPdfFieldTooltip(field: {
  acroField: { dict: PDFDict; getWidgets: () => Array<{ dict: PDFDict }> };
}): string | undefined {
  try {
    const fieldTu = field.acroField.dict.lookupMaybe(PDFName.of('TU'), PDFString, PDFHexString);
    const fieldText = fieldTu?.decodeText?.().trim();
    if (fieldText) return fieldText;
    const widgets = field.acroField.getWidgets();
    for (const w of widgets) {
      const widgetTu = w.dict.lookupMaybe(PDFName.of('TU'), PDFString, PDFHexString);
      const widgetText = widgetTu?.decodeText?.().trim();
      if (widgetText) return widgetText;
    }
  } catch {
    // Ignore malformed /TU entries
  }
  return undefined;
}

/**
 * Computes the effective visible PDF page box (CropBox intersected with MediaBox, matching
 * PDF 1.7 §14.11.2 and pdf.js `page.view`). Prevents shifted clicks, form fields, and
 * annotations on print-bleed, InDesign, and cropped-scan PDFs where CropBox != MediaBox.
 */
export function getEffectivePdfPageBox(page: PDFPage): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const mb = page.getMediaBox();
  const mbX1 = mb.x;
  const mbY1 = mb.y;
  const mbX2 = mb.x + mb.width;
  const mbY2 = mb.y + mb.height;

  try {
    const cb = page.getCropBox();
    const x1 = Math.max(mbX1, cb.x);
    const y1 = Math.max(mbY1, cb.y);
    const x2 = Math.min(mbX2, cb.x + cb.width);
    const y2 = Math.min(mbY2, cb.y + cb.height);
    if (x2 - x1 > 1 && y2 - y1 > 1) {
      return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    }
  } catch {
    // Fall back to MediaBox
  }
  return { x: mb.x, y: mb.y, width: mb.width, height: mb.height };
}

function normalizePdfPageRotation(rawAngle: number): PageRotation {
  const norm = ((Math.round(rawAngle / 90) * 90) % 360 + 360) % 360;
  if (norm === 90 || norm === 180 || norm === 270) return norm;
  return 0;
}

function rotateNormalizedRectClockwiseSteps(rect: NormalizedRect, steps90Cw: number): NormalizedRect {
  const steps = ((steps90Cw % 4) + 4) % 4;
  let r = { ...rect };
  for (let i = 0; i < steps; i++) {
    r = {
      x: Math.max(0, Math.min(1, 1 - (r.y + r.h))),
      y: Math.max(0, Math.min(1, r.x)),
      w: Math.max(0.01, Math.min(1, r.h)),
      h: Math.max(0.01, Math.min(1, r.w)),
    };
  }
  return r;
}

function pdfWidgetRectToDisplayedNormalized(
  r: { x: number; y: number; width: number; height: number },
  rawWidthPt: number,
  rawHeightPt: number,
  nativeRotation: PageRotation,
  originX = 0,
  originY = 0
): NormalizedRect {
  const safeW = Math.max(1, rawWidthPt);
  const safeH = Math.max(1, rawHeightPt);
  const relX = r.x - originX;
  const relY = r.y - originY;
  const base: NormalizedRect = {
    x: Math.max(0, Math.min(1, relX / safeW)),
    y: Math.max(0, Math.min(1, 1 - (relY + r.height) / safeH)),
    w: Math.max(0.01, Math.min(1, r.width / safeW)),
    h: Math.max(0.01, Math.min(1, r.height / safeH)),
  };
  return rotateNormalizedRectClockwiseSteps(base, nativeRotation / 90);
}

function extractLargestPageImageXObjectPx(
  doc: PDFDocument,
  page: PDFPage,
  nativeRotation: PageRotation
): { width: number; height: number } | undefined {
  try {
    const resources = page.node.lookupMaybe(PDFName.of('Resources'), PDFDict);
    const xObjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!xObjects) return undefined;
    let bestArea = 0;
    let bestW = 0;
    let bestH = 0;
    for (const key of xObjects.keys()) {
      const obj = doc.context.lookup(xObjects.get(key));
      if (!(obj instanceof PDFStream)) continue;
      const subtype = obj.dict.lookupMaybe(PDFName.of('Subtype'), PDFName);
      if (subtype?.decodeText() !== 'Image') continue;
      const wObj = obj.dict.lookupMaybe(PDFName.of('Width'), PDFNumber);
      const hObj = obj.dict.lookupMaybe(PDFName.of('Height'), PDFNumber);
      const w = wObj?.asNumber() ?? 0;
      const h = hObj?.asNumber() ?? 0;
      if (w >= 48 && h >= 48 && w * h > bestArea) {
        bestArea = w * h;
        bestW = Math.round(w);
        bestH = Math.round(h);
      }
    }
    if (bestW <= 0 || bestH <= 0) return undefined;
    const isSwapped = nativeRotation === 90 || nativeRotation === 270;
    return isSwapped ? { width: bestH, height: bestW } : { width: bestW, height: bestH };
  } catch {
    return undefined;
  }
}

export interface UnicodeFormFieldOverlay {
  sourcePageIndex: number;
  rect: NormalizedRect;
  text: string;
  fontSize: number;
  fieldName: string;
}

export async function inspectPdfSource(bytes: Uint8Array): Promise<{
  pageCount: number;
  pageDimensions: Array<{
    widthPt: number;
    heightPt: number;
    nativeRotation: PageRotation;
    nativeImagePx?: { width: number; height: number };
  }>;
  metadata: PdfMetadataInfo;
  formFields: AcroFormFieldItem[];
}> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const rawSizes = pages.map((page) => {
    const box = getEffectivePdfPageBox(page);
    const nativeRotation = normalizePdfPageRotation(page.getRotation().angle);
    return {
      originX: box.x,
      originY: box.y,
      rawWidth: box.width,
      rawHeight: box.height,
      nativeRotation,
    };
  });
  const pageDimensions = pages.map((page, idx) => {
    const { rawWidth, rawHeight, nativeRotation } = rawSizes[idx];
    const isSwapped = nativeRotation === 90 || nativeRotation === 270;
    const nativeImagePx = extractLargestPageImageXObjectPx(doc, page, nativeRotation);
    return {
      widthPt: Math.round(isSwapped ? rawHeight : rawWidth),
      heightPt: Math.round(isSwapped ? rawWidth : rawHeight),
      nativeRotation,
      ...(nativeImagePx ? { nativeImagePx } : {}),
    };
  });

  const formFields: AcroFormFieldItem[] = [];
  try {
    const form = doc.getForm();
    for (const field of form.getFields()) {
      const name = field.getName();
      const label = humanizeFieldName(name, readPdfFieldTooltip(field));
      let pageIndex: number | undefined;
      let rect: NormalizedRect | undefined;
      try {
        const widgets = field.acroField.getWidgets();
        if (widgets.length > 0) {
          const widget = widgets[0];
          const pRef = widget.P();
          if (pRef) {
            const foundIdx = pages.findIndex((p) => p.ref === pRef);
            if (foundIdx >= 0) pageIndex = foundIdx;
          }
          if (pageIndex === undefined && pages.length === 1) pageIndex = 0;
          if (pageIndex !== undefined) {
            const r = widget.getRectangle();
            const raw = rawSizes[pageIndex];
            if (raw && raw.rawWidth > 0 && raw.rawHeight > 0) {
              rect = pdfWidgetRectToDisplayedNormalized(
                r,
                raw.rawWidth,
                raw.rawHeight,
                raw.nativeRotation,
                raw.originX,
                raw.originY
              );
            }
          }
        }
      } catch {
        // Widget bounds unavailable
      }

      if (field instanceof PDFTextField) {
        formFields.push({
          name,
          label,
          type: 'text',
          value: field.getText() ?? '',
          pageIndex,
          rect,
        });
      } else if (field instanceof PDFCheckBox) {
        formFields.push({
          name,
          label,
          type: 'checkbox',
          value: field.isChecked(),
          pageIndex,
          rect,
        });
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        const opts = field.getOptions();
        const selected = field.getSelected();
        formFields.push({
          name,
          label,
          type: 'dropdown',
          value: selected[0] ?? '',
          options: opts,
          pageIndex,
          rect,
        });
      } else if (field instanceof PDFRadioGroup) {
        const opts = field.getOptions();
        const selected = field.getSelected() ?? '';
        const optionWidgets: AcroFormOptionWidget[] = [];
        try {
          const widgets = field.acroField.getWidgets();
          widgets.forEach((widget, wIdx) => {
            let wPageIdx: number | undefined;
            const pRef = widget.P();
            if (pRef) {
              const foundIdx = pages.findIndex((p) => p.ref === pRef);
              if (foundIdx >= 0) wPageIdx = foundIdx;
            }
            if (wPageIdx === undefined && pages.length === 1) wPageIdx = 0;
            if (wPageIdx === undefined) return;
            const r = widget.getRectangle();
            const raw = rawSizes[wPageIdx];
            if (!raw || raw.rawWidth <= 0 || raw.rawHeight <= 0) return;
            const onValue = opts[wIdx] || widget.getOnValue()?.decodeText?.() || `Option ${wIdx + 1}`;
            optionWidgets.push({
              value: onValue,
              pageIndex: wPageIdx,
              rect: pdfWidgetRectToDisplayedNormalized(
                r,
                raw.rawWidth,
                raw.rawHeight,
                raw.nativeRotation,
                raw.originX,
                raw.originY
              ),
            });
          });
        } catch {
          // Radio option widget bounds unavailable
        }
        formFields.push({
          name,
          label,
          type: 'radio',
          value: selected,
          options: opts.length > 0 ? opts : optionWidgets.map((w) => w.value),
          optionWidgets: optionWidgets.length > 0 ? optionWidgets : undefined,
          pageIndex: optionWidgets[0]?.pageIndex ?? pageIndex,
          rect: optionWidgets[0]?.rect ?? rect,
        });
      }
    }
  } catch {
    // Non-standard or absent AcroForm dictionary — skip safely
  }

  return {
    pageCount: pages.length,
    pageDimensions,
    metadata: {
      title: doc.getTitle() ?? '',
      author: doc.getAuthor() ?? '',
      subject: doc.getSubject() ?? '',
      creator: doc.getCreator() ?? '',
      producer: doc.getProducer() ?? '',
      keywords: doc.getKeywords() ?? '',
    },
    formFields,
  };
}

function applyFormValuesToPdfForm(
  srcDoc: PDFDocument,
  formValues: Record<string, string | boolean>
): { touched: boolean; unicodeOverlays: UnicodeFormFieldOverlay[] } {
  const form = srcDoc.getForm();
  const pages = srcDoc.getPages();
  let touched = false;
  const unicodeOverlays: UnicodeFormFieldOverlay[] = [];

  const recordUnicodeWidgetOverlays = (
    field: PDFTextField | PDFDropdown | PDFOptionList,
    fieldName: string,
    val: string
  ) => {
    try {
      const widgets = field.acroField.getWidgets();
      for (const widget of widgets) {
        let pIdx: number | undefined;
        const pRef = widget.P();
        if (pRef) {
          const idx = pages.findIndex((p) => p.ref === pRef);
          if (idx >= 0) pIdx = idx;
        }
        if (pIdx === undefined && pages.length === 1) pIdx = 0;
        if (pIdx === undefined) continue;
        const page = pages[pIdx];
        const pageBox = getEffectivePdfPageBox(page);
        const nativeRot = normalizePdfPageRotation(page.getRotation().angle);
        const r = widget.getRectangle();
        if (pageBox.width <= 0 || pageBox.height <= 0 || r.width <= 0 || r.height <= 0) continue;
        const rect = pdfWidgetRectToDisplayedNormalized(
          r,
          pageBox.width,
          pageBox.height,
          nativeRot,
          pageBox.x,
          pageBox.y
        );
        const fieldHeightPt = nativeRot === 90 || nativeRot === 270 ? r.width : r.height;
        const fontSize = Math.max(8, Math.min(15, Math.round(fieldHeightPt * 0.56 * 10) / 10));
        unicodeOverlays.push({
          sourcePageIndex: pIdx,
          rect,
          text: val,
          fontSize,
          fieldName,
        });
      }
    } catch {
      // Widget bounds unavailable
    }
  };

  for (const [name, val] of Object.entries(formValues)) {
    try {
      const field = form.getField(name);
      if (field instanceof PDFTextField && typeof val === 'string') {
        if (val.length > 0 && needsUnicodePdfFallback(val)) {
          // Clear WinAnsi text so StandardFonts never flattens "?" glyphs; draw crisp Unicode overlay instead
          field.setText('');
          recordUnicodeWidgetOverlays(field, name, val);
        } else {
          field.setText(sanitizeForPdfWinAnsi(val));
        }
        touched = true;
      } else if (field instanceof PDFCheckBox && typeof val === 'boolean') {
        if (val) field.check();
        else field.uncheck();
        touched = true;
      } else if (
        (field instanceof PDFDropdown || field instanceof PDFOptionList) &&
        typeof val === 'string'
      ) {
        if (val && needsUnicodePdfFallback(val)) {
          field.clear();
          recordUnicodeWidgetOverlays(field, name, val);
        } else if (val) {
          if (!field.getOptions().includes(val) && field instanceof PDFDropdown) {
            field.addOptions([val]);
          }
          field.select(val);
        } else {
          field.clear();
        }
        touched = true;
      } else if (field instanceof PDFRadioGroup && typeof val === 'string') {
        if (val && field.getOptions().includes(val)) {
          field.select(val);
          touched = true;
        } else if (!val) {
          field.clear();
          touched = true;
        }
      }
    } catch {
      // Field not in this source PDF or invalid option
    }
  }
  return { touched, unicodeOverlays };
}

export function buildUnicodeFormAnnotationsForPage(
  pageItem: PdfPageItem,
  overlays: UnicodeFormFieldOverlay[]
): PdfAnnotation[] {
  if (!overlays || overlays.length === 0) return [];
  const canvasBox = isIdentityCanvasBox(pageItem.canvasBox) ? undefined : pageItem.canvasBox;
  const result: PdfAnnotation[] = [];
  for (let i = 0; i < overlays.length; i++) {
    const ov = overlays[i];
    if (ov.sourcePageIndex !== pageItem.sourcePageIndex) continue;
    let rect = rotateNormalizedRectClockwiseSteps(ov.rect, pageItem.rotation / 90);
    if (canvasBox) {
      const mapped = mapSourceRectToCanvasBox(rect, canvasBox, 0.15);
      if (!mapped) continue;
      rect = mapped;
    }
    result.push({
      id: `__unicode-form-${pageItem.id}-${i}`,
      pageId: pageItem.id,
      kind: 'text',
      rect,
      text: ov.text,
      fontSize: ov.fontSize,
      fontFamily: 'sans',
      fontWeight: 'normal',
      color: '#111827',
      opacity: 1,
    });
  }
  return result;
}

export async function extractUnicodeFormOverlays(
  srcBytes: Uint8Array,
  formValues: Record<string, string | boolean>
): Promise<UnicodeFormFieldOverlay[]> {
  if (!formValues || Object.keys(formValues).length === 0) return [];
  try {
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const { unicodeOverlays } = applyFormValuesToPdfForm(srcDoc, formValues);
    return unicodeOverlays;
  } catch {
    return [];
  }
}

export async function flattenFormValuesIntoPdfBytes(
  srcBytes: Uint8Array,
  formValues: Record<string, string | boolean>
): Promise<Uint8Array> {
  if (!formValues || Object.keys(formValues).length === 0) return srcBytes;
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  try {
    const { touched } = applyFormValuesToPdfForm(srcDoc, formValues);
    if (!touched) return srcBytes;
    const form = srcDoc.getForm();
    form.updateFieldAppearances();
    form.flatten();
    return await srcDoc.save();
  } catch {
    return srcBytes;
  }
}

/**
 * Converts one or more local JPG/PNG scans or photos into a clean multi-page PDF
 * completely in browser RAM with zero server uploads.
 */
export async function buildPdfFromImages(
  images: Array<{ bytes: Uint8Array; isPng: boolean }>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();

  for (const item of images) {
    const embedded = item.isPng
      ? await doc.embedPng(item.bytes)
      : await doc.embedJpg(item.bytes);

    const imgW = Math.max(1, embedded.width);
    const imgH = Math.max(1, embedded.height);
    const isLandscape = imgW > imgH;
    // Full-bleed aspect-matched page: zero white bars & crisp native screenshot resolution
    const pageW = isLandscape ? 792 : 612;
    const pageH = Math.max(180, Math.min(1600, Math.round(pageW * (imgH / imgW))));
    const page = doc.addPage([pageW, pageH]);

    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
    });
  }

  return doc.save({ useObjectStreams: true });
}

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; isPng: boolean } {
  const isPng = dataUrl.startsWith('data:image/png');
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, isPng };
}

/**
 * Inspects a PDF page's XObject resources (including nested Form XObjects up to depth 2)
 * to measure total embedded raster image stream bytes. Used by vector-smart compression
 * so pure-vector text pages stay 100% crisp & selectable instead of being downgraded to JPEG.
 */
export function estimatePageRasterImageBytes(srcDoc: PDFDocument, pageIndex: number): number {
  if (pageIndex < 0 || pageIndex >= srcDoc.getPageCount()) return 0;
  try {
    const page = srcDoc.getPage(pageIndex);
    const context = srcDoc.context;
    const visited = new Set<unknown>();
    let totalBytes = 0;

    const inspectResources = (resources: PDFDict | undefined, depth: number) => {
      if (!resources || depth > 2) return;
      const xObjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
      if (!xObjects) return;

      for (const [, rawVal] of xObjects.entries()) {
        if (visited.has(rawVal)) continue;
        visited.add(rawVal);
        const obj = context.lookup(rawVal);
        if (!(obj instanceof PDFStream)) continue;

        const subtype = obj.dict.lookup(PDFName.of('Subtype'));
        if (subtype === PDFName.of('Image')) {
          totalBytes += obj.getContents().byteLength;
        } else if (subtype === PDFName.of('Form')) {
          const nestedRes = obj.dict.lookupMaybe(PDFName.of('Resources'), PDFDict);
          inspectResources(nestedRes, depth + 1);
        }
      }
    };

    const pageRes = page.node.Resources();
    inspectResources(pageRes, 0);
    return totalBytes;
  } catch {
    return 0;
  }
}

interface DocCrossPageRefIndex {
  allPageRefKeys: Set<string>;
  structuralForbiddenRefKeys: Set<string>;
}

const FORBIDDEN_STRUCTURAL_TYPES = new Set([
  'Catalog',
  'Pages',
  'Outlines',
  'StructTreeRoot',
  'Thread',
  'Bead',
]);

const FORBIDDEN_ACTION_SUBTYPES = new Set([
  'GoTo',
  'GoToR',
  'GoToE',
  'Thread',
  'JavaScript',
  'Launch',
  'Named',
  'Hide',
  'SetOCGState',
  'Rendition',
]);

function pdfRefKey(ref: PDFRef): string {
  return `${ref.objectNumber}:${ref.generationNumber}`;
}

function getPdfNameText(val: unknown): string | null {
  if (!(val instanceof PDFName)) return null;
  return val.decodeText();
}

function isSafeExternalUriAction(actionDict: PDFDict, context: PDFDocument['context']): boolean {
  const subtype = getPdfNameText(context.lookup(actionDict.get(PDFName.of('S'))));
  if (subtype !== 'URI') return false;
  const rawUri = context.lookup(actionDict.get(PDFName.of('URI')));
  let uriText = '';
  if (rawUri instanceof PDFString || rawUri instanceof PDFHexString) {
    uriText = rawUri.decodeText().trim();
  }
  return /^(https?:\/\/|mailto:)/i.test(uriText);
}

function buildDocCrossPageRefIndex(srcDoc: PDFDocument): DocCrossPageRefIndex {
  const allPageRefKeys = new Set<string>();
  const structuralForbiddenRefKeys = new Set<string>();

  for (const p of srcDoc.getPages()) {
    allPageRefKeys.add(pdfRefKey(p.ref));
  }

  const rootRef = srcDoc.context.trailerInfo.Root;
  if (rootRef instanceof PDFRef) {
    structuralForbiddenRefKeys.add(pdfRefKey(rootRef));
  }

  for (const [ref, obj] of srcDoc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : null;
    if (!dict) continue;
    const typeName = getPdfNameText(srcDoc.context.lookup(dict.get(PDFName.of('Type'))));
    if (typeName && FORBIDDEN_STRUCTURAL_TYPES.has(typeName)) {
      structuralForbiddenRefKeys.add(pdfRefKey(ref));
    }
  }

  return { allPageRefKeys, structuralForbiddenRefKeys };
}

/**
 * Strips all internal cross-page links (/Dest, /A /GoTo, /Next chains), page/annot additional
 * actions (/AA), article beads (/B), and any indirect PDFRef reachable from `pageIndex` that
 * targets another page, the /Pages tree, /Catalog, /Outlines, or /StructTreeRoot.
 *
 * Prevents `pdf-lib`'s `copyPages()` / `embedPage()` object copier from silently dragging
 * redacted pages or excluded split pages (and their original text streams) into the output PDF.
 */
export function sanitizeSourcePageForIsolatedCopy(
  srcDoc: PDFDocument,
  pageIndex: number,
  precomputedIndex?: DocCrossPageRefIndex
): void {
  if (pageIndex < 0 || pageIndex >= srcDoc.getPageCount()) return;
  const page = srcDoc.getPage(pageIndex);
  const context = srcDoc.context;
  const index = precomputedIndex ?? buildDocCrossPageRefIndex(srcDoc);
  const selfRefKey = pdfRefKey(page.ref);

  const isForbiddenRef = (val: unknown): boolean => {
    if (!(val instanceof PDFRef)) return false;
    const k = pdfRefKey(val);
    if (k === selfRefKey) return false;
    return index.allPageRefKeys.has(k) || index.structuralForbiddenRefKeys.has(k);
  };

  const isForbiddenDict = (dict: PDFDict, refOfDict?: PDFRef): boolean => {
    if (refOfDict && isForbiddenRef(refOfDict)) return true;
    const typeName = getPdfNameText(context.lookup(dict.get(PDFName.of('Type'))));
    if (typeName === 'Page' && (!refOfDict || pdfRefKey(refOfDict) !== selfRefKey)) {
      return true;
    }
    if (typeName && FORBIDDEN_STRUCTURAL_TYPES.has(typeName)) {
      return true;
    }
    const actionSubtype = getPdfNameText(context.lookup(dict.get(PDFName.of('S'))));
    if (actionSubtype && FORBIDDEN_ACTION_SUBTYPES.has(actionSubtype)) {
      return true;
    }
    return false;
  };

  // Layer A: Remove page-level cross-page structures (/AA, /B article beads, /StructParents)
  page.node.delete(PDFName.of('AA'));
  page.node.delete(PDFName.of('B'));
  page.node.delete(PDFName.of('StructParents'));

  // Sanitize /Annots: strip internal /Dest, /GoTo, /Next chains, /AA, and /P cross-page refs;
  // drop now-empty internal /Link annotations while preserving safe external https:// / mailto: links.
  const rawAnnots = page.node.get(PDFName.of('Annots'));
  const annotsArray = rawAnnots ? context.lookupMaybe(rawAnnots, PDFArray) : undefined;
  if (annotsArray) {
    const keptAnnots: ReturnType<PDFArray['get']>[] = [];
    for (let i = 0; i < annotsArray.size(); i++) {
      const entry = annotsArray.get(i);
      if (isForbiddenRef(entry)) continue;
      const resolved = context.lookup(entry);
      if (!(resolved instanceof PDFDict)) {
        keptAnnots.push(entry);
        continue;
      }

      resolved.delete(PDFName.of('Dest'));
      resolved.delete(PDFName.of('AA'));
      resolved.delete(PDFName.of('P'));

      const rawAction = resolved.get(PDFName.of('A'));
      if (rawAction) {
        const actionDict = context.lookupMaybe(rawAction, PDFDict);
        if (actionDict && isSafeExternalUriAction(actionDict, context)) {
          // Safe external URI link — strip any chained /Next actions so it cannot chain to /GoTo
          actionDict.delete(PDFName.of('Next'));
        } else {
          resolved.delete(PDFName.of('A'));
        }
      }

      const subtype = getPdfNameText(context.lookup(resolved.get(PDFName.of('Subtype'))));
      if (subtype === 'Link' && !resolved.has(PDFName.of('A')) && !resolved.has(PDFName.of('Dest'))) {
        continue;
      }
      keptAnnots.push(entry);
    }

    if (keptAnnots.length === 0) {
      page.node.delete(PDFName.of('Annots'));
    } else {
      const cleanAnnots = PDFArray.withContext(context);
      for (const item of keptAnnots) {
        cleanAnnots.push(item);
      }
      page.node.set(PDFName.of('Annots'), cleanAnnots);
    }
  }

  // Layer B: Universal graph firewall — recursively sever any remaining indirect ref reachable
  // from page.node (excluding its own /Parent pointer) that targets another page or structural root.
  const visited = new Set<unknown>();
  visited.add(page.node);
  visited.add(selfRefKey);

  const scrubDict = (dict: PDFDict, skipParentKey: boolean) => {
    const keysToDelete: PDFName[] = [];
    for (const [key, val] of dict.entries()) {
      const keyName = key.decodeText();
      if (skipParentKey && keyName === 'Parent') continue;
      if (
        keyName === 'Dest' ||
        keyName === 'AA' ||
        keyName === 'StructTreeRoot' ||
        keyName === 'Outlines' ||
        keyName === 'B'
      ) {
        keysToDelete.push(key);
        continue;
      }
      if (isForbiddenRef(val)) {
        keysToDelete.push(key);
        continue;
      }

      const ref = val instanceof PDFRef ? val : undefined;
      const resolved = context.lookup(val);
      if (resolved instanceof PDFDict) {
        if (isForbiddenDict(resolved, ref)) {
          keysToDelete.push(key);
          continue;
        }
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubDict(resolved, false);
        }
      } else if (resolved instanceof PDFArray) {
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubArray(resolved);
        }
      } else if (resolved instanceof PDFStream) {
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubDict(resolved.dict, false);
        }
      }
    }
    for (const k of keysToDelete) {
      dict.delete(k);
    }
  };

  const scrubArray = (arr: PDFArray) => {
    for (let i = arr.size() - 1; i >= 0; i--) {
      const item = arr.get(i);
      if (isForbiddenRef(item)) {
        arr.remove(i);
        continue;
      }
      const ref = item instanceof PDFRef ? item : undefined;
      const resolved = context.lookup(item);
      if (resolved instanceof PDFDict) {
        if (isForbiddenDict(resolved, ref)) {
          arr.remove(i);
          continue;
        }
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubDict(resolved, false);
        }
      } else if (resolved instanceof PDFArray) {
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubArray(resolved);
        }
      } else if (resolved instanceof PDFStream) {
        const visitToken = ref ? pdfRefKey(ref) : resolved;
        if (!visited.has(visitToken)) {
          visited.add(visitToken);
          scrubDict(resolved.dict, false);
        }
      }
    }
  };

  scrubDict(page.node, true);
}

export const RASTER_COMPRESSION_THRESHOLD_BYTES = 20_480; // 20 KB

/**
 * Pure decision rule for whether a page should be rasterized during PDF export.
 * - Redacted pages and rotated-annotated pages ALWAYS rasterize (security / geometry guarantee).
 * - Original preset NEVER rasterizes non-redacted pages.
 * - Balanced & Compact presets ONLY rasterize pages containing significant raster image data
 *   (scans, photos, screenshots, or heavy pasted images), keeping pure-vector text pages crisp!
 */
export function shouldRasterizePageForCompression(params: {
  preset: CompressionPreset;
  hasRedactions: boolean;
  needsRotatedFlatten: boolean;
  rasterImageBytes: number;
  hasHeavyImageAnnotations: boolean;
}): boolean {
  if (params.hasRedactions || params.needsRotatedFlatten) {
    return true;
  }
  if (params.preset === 'original') {
    return false;
  }
  return (
    params.rasterImageBytes >= RASTER_COMPRESSION_THRESHOLD_BYTES ||
    params.hasHeavyImageAnnotations
  );
}

export interface ExportPdfOptions {
  pages: PdfPageItem[];
  sourceFiles: Record<string, Uint8Array>;
  annotations: PdfAnnotation[];
  metadata: PdfMetadataInfo;
  scrubMetadata: boolean;
  compressionPreset?: CompressionPreset;
  /** Optional AES-256 user password to encrypt the exported PDF locally via QPDF WASM */
  encryptPassword?: string;
  formValues?: Record<string, string | boolean>;
  /**
   * Optional callback that rasterizes pages for True Burn-In Redaction,
   * Rotated-Edit Flattening, or Local JPEG Compression.
   */
  rasterizeRedactedPage?: (
    page: PdfPageItem,
    pageAnnotations: PdfAnnotation[],
    opts?: { format: 'png' | 'jpeg'; scale: number; quality: number },
    overrideSourceBytes?: Uint8Array
  ) => Promise<{ bytes: Uint8Array; isPng: boolean }>;
  /**
   * Optional browser-side HiDPI canvas text patch renderer used ONLY when a text
   * annotation contains non-WinAnsi Unicode glyphs (e.g. ₹, Hindi, Arabic, CJK)
   * so StandardFonts never degrade international text into "???".
   */
  renderUnicodeTextPatch?: (params: {
    annotation: PdfAnnotation;
    boxWidthPt: number;
    boxHeightPt: number;
  }) => Promise<{ bytes: Uint8Array; isPng: boolean } | null>;
}

export async function buildExportedPdf(options: ExportPdfOptions): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const loadedSources = new Map<string, PDFDocument>();
  const sourceRefIndexes = new Map<string, DocCrossPageRefIndex>();
  const flattenedSourceBytes = new Map<string, Uint8Array>();
  const sourceUnicodeOverlays = new Map<string, UnicodeFormFieldOverlay[]>();
  const preset: CompressionPreset = options.compressionPreset ?? 'original';
  const anyRedactionsInDoc = options.annotations.some((a) => a.kind === 'redact');

  const getFilledSourceDoc = async (sourceId: string): Promise<PDFDocument | null> => {
    const existing = loadedSources.get(sourceId);
    if (existing) return existing;
    const srcBytes = options.sourceFiles[sourceId];
    if (!srcBytes) return null;
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    if (options.formValues && Object.keys(options.formValues).length > 0) {
      try {
        const { touched, unicodeOverlays } = applyFormValuesToPdfForm(srcDoc, options.formValues);
        if (unicodeOverlays.length > 0) {
          sourceUnicodeOverlays.set(sourceId, unicodeOverlays);
        }
        if (touched) {
          const form = srcDoc.getForm();
          try {
            form.updateFieldAppearances();
          } catch {
            // One malformed widget in a real-world PDF must not abort flattening all valid fields
          }
          try {
            form.flatten();
          } catch {
            // Keep updated field values intact even if flatten encounters a corrupt widget
          }
        }
      } catch {
        // No AcroForm dictionary
      }
    }
    loadedSources.set(sourceId, srcDoc);
    return srcDoc;
  };

  const fontSans = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSansItalic = await outDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontSansBoldItalic = await outDoc.embedFont(StandardFonts.HelveticaBoldOblique);
  const fontSerif = await outDoc.embedFont(StandardFonts.TimesRoman);
  const fontSerifBold = await outDoc.embedFont(StandardFonts.TimesRomanBold);
  const fontSerifItalic = await outDoc.embedFont(StandardFonts.TimesRomanItalic);
  const fontSerifBoldItalic = await outDoc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const fontMono = await outDoc.embedFont(StandardFonts.Courier);
  const fontMonoBold = await outDoc.embedFont(StandardFonts.CourierBold);
  const fontMonoItalic = await outDoc.embedFont(StandardFonts.CourierOblique);
  const fontMonoBoldItalic = await outDoc.embedFont(StandardFonts.CourierBoldOblique);

  const pickFont = (ann: PdfAnnotation) => {
    const bold = ann.fontWeight === 'bold';
    const italic = ann.fontStyle === 'italic';
    if (ann.fontFamily === 'serif') {
      if (bold && italic) return fontSerifBoldItalic;
      if (bold) return fontSerifBold;
      if (italic) return fontSerifItalic;
      return fontSerif;
    }
    if (ann.fontFamily === 'mono') {
      if (bold && italic) return fontMonoBoldItalic;
      if (bold) return fontMonoBold;
      if (italic) return fontMonoItalic;
      return fontMono;
    }
    if (bold && italic) return fontSansBoldItalic;
    if (bold) return fontSansBold;
    if (italic) return fontSansItalic;
    return fontSans;
  };

  // Pre-load sources and decide per-page vector vs raster mode so plain full-document exports
  // can preserve internal links & bookmarks (/Outlines) while redacted/split exports stay strictly isolated.
  interface PreparedPagePlan {
    pageItem: PdfPageItem;
    pageAnnotations: PdfAnnotation[];
    unicodeFormAnns: PdfAnnotation[];
    activeCanvasBox?: PdfPageItem['canvasBox'];
    nativeRot: PageRotation;
    shouldRasterize: boolean;
    replacedOriginals: string[];
    srcDoc: PDFDocument | null;
  }

  const pagePlans: PreparedPagePlan[] = [];
  for (const pageItem of options.pages) {
    const pageAnnotations = options.annotations.filter((a) => a.pageId === pageItem.id);
    const hasRedactions = pageAnnotations.some((a) => a.kind === 'redact');
    const activeCanvasBox = isIdentityCanvasBox(pageItem.canvasBox) ? undefined : pageItem.canvasBox;
    const isCompressedMode = preset === 'balanced' || preset === 'compact';

    const srcDoc =
      pageItem.sourcePageIndex !== -1 ? await getFilledSourceDoc(pageItem.sourceId) : null;
    const srcPage =
      srcDoc && pageItem.sourcePageIndex >= 0 && pageItem.sourcePageIndex < srcDoc.getPageCount()
        ? srcDoc.getPage(pageItem.sourcePageIndex)
        : null;
    const nativeRot: PageRotation = srcPage
      ? normalizePdfPageRotation(srcPage.getRotation().angle)
      : (pageItem.nativeRotation ?? 0);
    const unicodeFormAnns = buildUnicodeFormAnnotationsForPage(
      pageItem,
      sourceUnicodeOverlays.get(pageItem.sourceId) ?? []
    );

    const effectivePageAnnotations =
      unicodeFormAnns.length > 0 ? [...unicodeFormAnns, ...pageAnnotations] : pageAnnotations;
    const totalRot = ((nativeRot + pageItem.rotation) % 360 + 360) % 360;
    const needsRotatedFlatten =
      totalRot !== 0 && (effectivePageAnnotations.length > 0 || Boolean(activeCanvasBox));

    let rasterImageBytes = 0;
    if (isCompressedMode && !hasRedactions && !needsRotatedFlatten && srcDoc) {
      rasterImageBytes = estimatePageRasterImageBytes(srcDoc, pageItem.sourcePageIndex);
    }
    const hasHeavyImageAnnotations = pageAnnotations.some(
      (a) =>
        (a.kind === 'image' || a.kind === 'move-region') &&
        Boolean(a.imageDataUrl && a.imageDataUrl.length > 28_000)
    );
    const replacedOriginals = pageAnnotations
      .filter(
        (a) =>
          a.kind === 'edit-text' &&
          typeof a.originalText === 'string' &&
          a.originalText.trim().length > 0 &&
          a.originalText.trim() !== (a.text ?? '').trim()
      )
      .map((a) => a.originalText!.trim());

    let shouldRasterize = shouldRasterizePageForCompression({
      preset,
      hasRedactions,
      needsRotatedFlatten,
      rasterImageBytes,
      hasHeavyImageAnnotations,
    });

    // Hybrid text removal for Edit Text / Replace All:
    // Probe whether replaced text operators can be cleanly stripped from the vector content stream.
    // If any original text cannot be cleanly matched (e.g. CID subset font CMap), fail closed
    // to 2x PNG rasterization so old text is NEVER recoverable from the exported PDF!
    if (!shouldRasterize && replacedOriginals.length > 0 && srcPage && srcDoc) {
      const probeRes = scrubReplacedTextFromPdfPage(srcPage, srcDoc, replacedOriginals, {
        dryRun: true,
      });
      if (!probeRes.allMatched && options.rasterizeRedactedPage) {
        shouldRasterize = true;
      }
    }

    pagePlans.push({
      pageItem,
      pageAnnotations,
      unicodeFormAnns,
      activeCanvasBox,
      nativeRot,
      shouldRasterize,
      replacedOriginals,
      srcDoc,
    });
  }

  // Identify sources eligible for plain full-document batched copying (preserves internal /Dest, /GoTo, and /Outlines)
  const plainBatchedPagesByPlanIdx = new Map<number, PDFPage>();
  const plainOutlineSources: Array<{ srcDoc: PDFDocument; pageRefMap: Map<string, PDFRef> }> = [];

  if (!anyRedactionsInDoc) {
    const planIndicesBySource = new Map<string, number[]>();
    pagePlans.forEach((plan, idx) => {
      if (plan.pageItem.sourcePageIndex === -1 || !plan.srcDoc) return;
      const list = planIndicesBySource.get(plan.pageItem.sourceId);
      if (list) list.push(idx);
      else planIndicesBySource.set(plan.pageItem.sourceId, [idx]);
    });

    for (const [, planIdxs] of planIndicesBySource) {
      const firstPlan = pagePlans[planIdxs[0]];
      const srcDoc = firstPlan.srcDoc;
      if (!srcDoc) continue;
      const srcCount = srcDoc.getPageCount();
      const includedSrcIndices = new Set<number>();
      let allVectorPlain = true;

      for (const pIdx of planIdxs) {
        const p = pagePlans[pIdx];
        if (p.shouldRasterize || p.activeCanvasBox) {
          allVectorPlain = false;
          break;
        }
        includedSrcIndices.add(p.pageItem.sourcePageIndex);
      }

      // Require every source page to be present (no excluded/split pages) so internal links/outlines never leak excluded pages
      if (allVectorPlain && includedSrcIndices.size === srcCount) {
        const orderedSrcIndices = planIdxs.map((pIdx) => pagePlans[pIdx].pageItem.sourcePageIndex);
        const copiedBatch = await outDoc.copyPages(srcDoc, orderedSrcIndices);
        const pageRefMap = new Map<string, PDFRef>();
        for (let i = 0; i < planIdxs.length; i++) {
          const planIdx = planIdxs[i];
          const srcPageIdx = orderedSrcIndices[i];
          const copiedPage = copiedBatch[i];
          plainBatchedPagesByPlanIdx.set(planIdx, copiedPage);
          const origRef = srcDoc.getPage(srcPageIdx).ref;
          if (!pageRefMap.has(origRef.toString())) {
            pageRefMap.set(origRef.toString(), copiedPage.ref);
          }
        }
        plainOutlineSources.push({ srcDoc, pageRefMap });
      }
    }
  }

  for (let planIdx = 0; planIdx < pagePlans.length; planIdx++) {
    const {
      pageItem,
      pageAnnotations,
      unicodeFormAnns,
      activeCanvasBox,
      nativeRot,
      shouldRasterize,
      replacedOriginals,
      srcDoc,
    } = pagePlans[planIdx];
    const effectiveAnnotations =
      unicodeFormAnns.length > 0 ? [...unicodeFormAnns, ...pageAnnotations] : pageAnnotations;

    if (shouldRasterize && options.rasterizeRedactedPage) {
      const renderOpts =
        preset === 'compact'
          ? { format: 'jpeg' as const, scale: 1.15, quality: 0.54 }
          : preset === 'balanced'
            ? { format: 'jpeg' as const, scale: 1.5, quality: 0.72 }
            : { format: 'png' as const, scale: 2.0, quality: 1.0 };

      let overrideBytes: Uint8Array | undefined;
      if (
        pageItem.sourcePageIndex !== -1 &&
        options.formValues &&
        Object.keys(options.formValues).length > 0
      ) {
        let cached = flattenedSourceBytes.get(pageItem.sourceId);
        if (!cached) {
          const filledDoc = await getFilledSourceDoc(pageItem.sourceId);
          if (filledDoc) {
            cached = await filledDoc.save();
            flattenedSourceBytes.set(pageItem.sourceId, cached);
          }
        }
        overrideBytes = cached;
      }

      const encoded = await options.rasterizeRedactedPage(
        pageItem,
        effectiveAnnotations,
        renderOpts,
        overrideBytes
      );
      const embeddedImg = encoded.isPng
        ? await outDoc.embedPng(encoded.bytes)
        : await outDoc.embedJpg(encoded.bytes);
      let effDims = getEffectivePageDimensions(pageItem);
      // Guard legacy callers that passed raw unswapped MediaBox dims for a native-rotated (/Rotate 90/270) page
      if (
        (nativeRot === 90 || nativeRot === 270) &&
        pageItem.nativeRotation === undefined &&
        embeddedImg.width > 0 &&
        embeddedImg.height > 0
      ) {
        const imgLandscape = embeddedImg.width > embeddedImg.height * 1.05;
        const dimsPortrait = effDims.height > effDims.width * 1.05;
        const imgPortrait = embeddedImg.height > embeddedImg.width * 1.05;
        const dimsLandscape = effDims.width > effDims.height * 1.05;
        if ((imgLandscape && dimsPortrait) || (imgPortrait && dimsLandscape)) {
          effDims = { width: effDims.height, height: effDims.width };
        }
      }
      const burnedPage = outDoc.addPage([effDims.width, effDims.height]);
      burnedPage.drawImage(embeddedImg, { x: 0, y: 0, width: effDims.width, height: effDims.height });
      continue;
    }

    let targetPage: PDFPage | undefined;
    if (pageItem.sourcePageIndex === -1) {
      if (activeCanvasBox) {
        const baseW = pageItem.widthPt || 612;
        const baseH = pageItem.heightPt || 792;
        const placement = computeEmbeddedPagePlacementPdf(baseW, baseH, activeCanvasBox);
        targetPage = outDoc.addPage([placement.outWidthPt, placement.outHeightPt]);
        if (canvasBoxHasExpandedMargins(activeCanvasBox)) {
          const srcClip = getEffectiveSourceClip(activeCanvasBox);
          const bg = parseHexColor(activeCanvasBox.fillColor || '#FFFFFF');
          targetPage.drawRectangle({
            x: 0,
            y: 0,
            width: placement.outWidthPt,
            height: placement.outHeightPt,
            color: rgb(bg.r, bg.g, bg.b),
          });
          targetPage.drawRectangle({
            x: placement.drawX + srcClip.x * baseW,
            y: placement.drawY + (1 - (srcClip.y + srcClip.h)) * baseH,
            width: srcClip.w * baseW,
            height: srcClip.h * baseH,
            color: rgb(1, 1, 1),
          });
        }
      } else {
        targetPage = outDoc.addPage([pageItem.widthPt || 612, pageItem.heightPt || 792]);
      }
    } else if (!srcDoc) {
      const effDims = getEffectivePageDimensions(pageItem);
      targetPage = outDoc.addPage([effDims.width || 612, effDims.height || 792]);
    } else if (activeCanvasBox) {
      const srcPage = srcDoc.getPage(pageItem.sourcePageIndex);
      if (nativeRot !== 0 && options.rasterizeRedactedPage) {
        let overrideBytes: Uint8Array | undefined;
        if (options.formValues && Object.keys(options.formValues).length > 0) {
          let cached = flattenedSourceBytes.get(pageItem.sourceId);
          if (!cached) {
            cached = await srcDoc.save();
            flattenedSourceBytes.set(pageItem.sourceId, cached);
          }
          overrideBytes = cached;
        }
        const encoded = await options.rasterizeRedactedPage(
          pageItem,
          effectiveAnnotations,
          {
            format: 'png',
            scale: 2.0,
            quality: 1.0,
          },
          overrideBytes
        );
        const embeddedImg = encoded.isPng
          ? await outDoc.embedPng(encoded.bytes)
          : await outDoc.embedJpg(encoded.bytes);
        const effDims = getEffectivePageDimensions(pageItem);
        const burnedPage = outDoc.addPage([effDims.width, effDims.height]);
        burnedPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: effDims.width,
          height: effDims.height,
        });
        continue;
      }
      const srcBox = getEffectivePdfPageBox(srcPage);
      const placement = computeEmbeddedPagePlacementPdf(
        srcBox.width,
        srcBox.height,
        activeCanvasBox
      );
      targetPage = outDoc.addPage([placement.outWidthPt, placement.outHeightPt]);
      const srcClip = getEffectiveSourceClip(activeCanvasBox);
      const pdfClipX = placement.drawX + srcClip.x * srcBox.width;
      const pdfClipY = placement.drawY + (1 - (srcClip.y + srcClip.h)) * srcBox.height;
      const pdfClipW = srcClip.w * srcBox.width;
      const pdfClipH = srcClip.h * srcBox.height;
      const hasExpanded = canvasBoxHasExpandedMargins(activeCanvasBox);
      const fillHex = (activeCanvasBox.fillColor || '#FFFFFF').toUpperCase();
      if (hasExpanded && fillHex !== '#FFFFFF') {
        const bg = parseHexColor(fillHex);
        targetPage.drawRectangle({
          x: 0,
          y: 0,
          width: placement.outWidthPt,
          height: placement.outHeightPt,
          color: rgb(bg.r, bg.g, bg.b),
        });
      }
      let refIndex = sourceRefIndexes.get(pageItem.sourceId);
      if (!refIndex) {
        refIndex = buildDocCrossPageRefIndex(srcDoc);
        sourceRefIndexes.set(pageItem.sourceId, refIndex);
      }
      sanitizeSourcePageForIsolatedCopy(srcDoc, pageItem.sourcePageIndex, refIndex);
      const embeddedPage = await outDoc.embedPage(srcPage, {
        left: srcBox.x,
        bottom: srcBox.y,
        right: srcBox.x + srcBox.width,
        top: srcBox.y + srcBox.height,
      });
      targetPage.pushOperators(
        pushGraphicsState(),
        rectangle(pdfClipX, pdfClipY, pdfClipW, pdfClipH),
        clip(),
        endPath()
      );
      if (hasExpanded && fillHex !== '#FFFFFF' && pdfClipW > 2 && pdfClipH > 2) {
        // Keep transparent-paper vector PDFs white inside retained clip while avoiding 1px dark-edge halo
        targetPage.drawRectangle({
          x: pdfClipX + 0.5,
          y: pdfClipY + 0.5,
          width: pdfClipW - 1,
          height: pdfClipH - 1,
          color: rgb(1, 1, 1),
        });
      }
      targetPage.drawPage(embeddedPage, {
        x: placement.drawX,
        y: placement.drawY,
        width: srcBox.width,
        height: srcBox.height,
      });
      targetPage.pushOperators(popGraphicsState());
    } else {
      const preCopied = plainBatchedPagesByPlanIdx.get(planIdx);
      if (preCopied) {
        targetPage = outDoc.addPage(preCopied);
      } else {
        let refIndex = sourceRefIndexes.get(pageItem.sourceId);
        if (!refIndex) {
          refIndex = buildDocCrossPageRefIndex(srcDoc);
          sourceRefIndexes.set(pageItem.sourceId, refIndex);
        }
        sanitizeSourcePageForIsolatedCopy(srcDoc, pageItem.sourcePageIndex, refIndex);
        const [copied] = await outDoc.copyPages(srcDoc, [pageItem.sourcePageIndex]);
        targetPage = outDoc.addPage(copied);
      }
    }

    if (!targetPage) continue;

    if (replacedOriginals.length > 0 && pageItem.sourcePageIndex !== -1 && !activeCanvasBox) {
      scrubReplacedTextFromPdfPage(targetPage, outDoc, replacedOriginals);
    }

    if (pageItem.rotation !== 0) {
      const existingAngle = targetPage.getRotation().angle;
      targetPage.setRotation(degrees((existingAngle + pageItem.rotation) % 360));
    }

    const pageBox = getEffectivePdfPageBox(targetPage);
    const { x: pageOriginX, y: pageOriginY, width: pageW, height: pageH } = pageBox;
    const { repairLayers, solidRepairLayers, foregroundLayers, redactionLayers } =
      orderAnnotationsForTwoPassExport(effectiveAnnotations);

    // Pass 1: Draw all healed background origin patches FIRST so swapped/overlapping cutouts sit cleanly on top
    for (const repair of repairLayers) {
      try {
        const originBox = normalizedRectToPdfPoints(
          repair.originRect,
          pageW,
          pageH,
          pageOriginX,
          pageOriginY
        );
        const { bytes, isPng } = dataUrlToUint8Array(repair.backdropDataUrl);
        const embeddedRepair = isPng
          ? await outDoc.embedPng(bytes)
          : await outDoc.embedJpg(bytes);
        targetPage.drawImage(embeddedRepair, {
          x: originBox.x,
          y: originBox.y,
          width: originBox.width,
          height: originBox.height,
        });
      } catch {
        // Continue with remaining layers gracefully
      }
    }
    for (const solid of solidRepairLayers) {
      const originBox = normalizedRectToPdfPoints(
        solid.originRect,
        pageW,
        pageH,
        pageOriginX,
        pageOriginY
      );
      const bg = parseHexColor(solid.backgroundColor);
      targetPage.drawRectangle({
        x: originBox.x - 0.5,
        y: originBox.y - 0.5,
        width: originBox.width + 1,
        height: originBox.height + 1,
        color: rgb(bg.r, bg.g, bg.b),
      });
    }

    // Pass 2: Draw all non-redaction foreground annotations in stable user stacking order
    for (const ann of foregroundLayers) {
      const box = normalizedRectToPdfPoints(ann.rect, pageW, pageH, pageOriginX, pageOriginY);
      const c = parseHexColor(ann.color);

      if (ann.kind === 'whiteout') {
        const bg = parseHexColor(ann.backgroundColor || '#FFFFFF');
        targetPage.drawRectangle({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          color: rgb(bg.r, bg.g, bg.b),
        });
      } else if (ann.kind === 'highlight') {
        targetPage.drawRectangle({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          color: rgb(c.r, c.g, c.b),
          opacity: ann.opacity ?? 0.34,
        });
      } else if (ann.kind === 'rect') {
        targetPage.drawRectangle({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          borderColor: rgb(c.r, c.g, c.b),
          borderWidth: ann.strokeWidth ?? 2,
          ...(ann.backgroundColor ? { color: rgb(1, 1, 1), opacity: 0.25 } : {}),
        });
      } else if (ann.kind === 'text' || ann.kind === 'edit-text') {
        const isMovedOcrEdit = isDetachedMovedOcrEdit(ann);

        if (ann.kind === 'edit-text' && ann.renderedPatchDataUrl) {
          try {
            const { bytes, isPng } = dataUrlToUint8Array(ann.renderedPatchDataUrl);
            const embeddedPatch = isPng
              ? await outDoc.embedPng(bytes)
              : await outDoc.embedJpg(bytes);
            targetPage.drawImage(embeddedPatch, {
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
            });
            continue;
          } catch {
            // Fall through to backdrop + vector text draw
          }
        }
        let drewBackdrop = isMovedOcrEdit;
        if (ann.kind === 'edit-text' && ann.backdropDataUrl && !isMovedOcrEdit) {
          try {
            const { bytes, isPng } = dataUrlToUint8Array(ann.backdropDataUrl);
            const embeddedBackdrop = isPng
              ? await outDoc.embedPng(bytes)
              : await outDoc.embedJpg(bytes);
            targetPage.drawImage(embeddedBackdrop, {
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
            });
            drewBackdrop = true;
          } catch {
            drewBackdrop = false;
          }
        }
        if (!drewBackdrop && (ann.kind === 'edit-text' || ann.backgroundColor)) {
          const isInPlaceParagraph = Boolean(
            ann.kind === 'edit-text' &&
              ann.nativeTextGeometry?.isParagraph &&
              ann.originRect &&
              Math.abs(ann.rect.x - ann.originRect.x) < 0.004 &&
              Math.abs(ann.rect.y - ann.originRect.y) < 0.004
          );
          const maskBox =
            isInPlaceParagraph && ann.originRect
              ? normalizedRectToPdfPoints(ann.originRect, pageW, pageH, pageOriginX, pageOriginY)
              : box;
          const bg = parseHexColor(ann.backgroundColor || '#FFFFFF');
          const bleed = ann.kind === 'edit-text' ? 0.5 : 1.5;
          targetPage.drawRectangle({
            x: maskBox.x - bleed,
            y: maskBox.y - bleed,
            width: maskBox.width + bleed * 2,
            height: maskBox.height + bleed * 2,
            color: rgb(bg.r, bg.g, bg.b),
          });
        }
        const rawText = ann.text || '';
        const rotDeg = ((ann.rotationDeg ?? 0) % 360 + 360) % 360;
        if (
          rawText.length > 0 &&
          options.renderUnicodeTextPatch &&
          (needsUnicodePdfFallback(rawText) || rotDeg !== 0)
        ) {
          try {
            const patch = await options.renderUnicodeTextPatch({
              annotation: ann,
              boxWidthPt: box.width,
              boxHeightPt: box.height,
            });
            if (patch) {
              const embeddedUnicode = patch.isPng
                ? await outDoc.embedPng(patch.bytes)
                : await outDoc.embedJpg(patch.bytes);
              targetPage.drawImage(embeddedUnicode, {
                x: box.x,
                y: box.y,
                width: box.width,
                height: box.height,
              });
              continue;
            }
          } catch {
            // Fall through to StandardFont vector draw
          }
        }
        const fontSize = Math.max(4, Math.min(144, ann.fontSize ?? 12));
        const font = pickFont(ann);
        const safeText = sanitizeForPdfWinAnsi(rawText);
        const textOffsetXPt =
          ann.nativeTextGeometry?.textOffsetXPt ?? (ann.kind === 'edit-text' ? 1 : 2);
        const horizPad = ann.kind === 'edit-text' ? textOffsetXPt + 1 : 6;
        const innerMaxW = Math.max(24, box.width - horizPad);
        const lines = wrapAnnotationTextLines(safeText, innerMaxW, (seg) =>
          font.widthOfTextAtSize(seg, fontSize)
        );
        const lineHeightRatio =
          ann.nativeTextGeometry?.lineHeightRatio ?? (ann.kind === 'edit-text' ? 1.16 : 1.28);
        const lineHeightPt = fontSize * lineHeightRatio;
        const firstBaselineOffsetPt =
          ann.nativeTextGeometry?.baselineOffsetPt ?? fontSize * 0.92;
        const align = ann.textAlign ?? 'left';
        lines.forEach((line, idx) => {
          const lineY = box.y + box.height - firstBaselineOffsetPt - idx * lineHeightPt;
          if (line.length > 0) {
            let lineX = box.x + textOffsetXPt;
            if (align === 'center' || align === 'right') {
              const lineW = font.widthOfTextAtSize(line, fontSize);
              const availW = Math.max(0, box.width - textOffsetXPt * 2);
              if (align === 'center') {
                lineX = box.x + textOffsetXPt + Math.max(0, (availW - lineW) / 2);
              } else {
                lineX = box.x + textOffsetXPt + Math.max(0, availW - lineW);
              }
            }
            targetPage.drawText(line, {
              x: lineX,
              y: Math.max(pageOriginY + 4, lineY),
              size: fontSize,
              font,
              color: rgb(c.r, c.g, c.b),
              ...(rotDeg !== 0 ? { rotate: degrees(-rotDeg) } : {}),
            });
          }
        });
      } else if (ann.kind === 'ink' && ann.points && ann.points.length > 1) {
        const thickness = ann.strokeWidth ?? 2.2;
        for (let i = 1; i < ann.points.length; i++) {
          const prev = normalizedPointToPdfPoint(
            ann.points[i - 1],
            pageW,
            pageH,
            pageOriginX,
            pageOriginY
          );
          const curr = normalizedPointToPdfPoint(
            ann.points[i],
            pageW,
            pageH,
            pageOriginX,
            pageOriginY
          );
          targetPage.drawLine({
            start: prev,
            end: curr,
            thickness,
            color: rgb(c.r, c.g, c.b),
            opacity: ann.opacity ?? 1,
          });
        }
      } else if (ann.kind === 'check') {
        const thickness = Math.max(2, Math.min(4.5, box.height * 0.14));
        const pA = { x: box.x + box.width * 0.16, y: box.y + box.height * 0.48 };
        const pB = { x: box.x + box.width * 0.42, y: box.y + box.height * 0.2 };
        const pC = { x: box.x + box.width * 0.86, y: box.y + box.height * 0.82 };
        targetPage.drawLine({ start: pA, end: pB, thickness, color: rgb(c.r, c.g, c.b) });
        targetPage.drawLine({ start: pB, end: pC, thickness, color: rgb(c.r, c.g, c.b) });
      } else if (ann.kind === 'cross') {
        const thickness = Math.max(2, Math.min(4.5, box.height * 0.14));
        targetPage.drawLine({
          start: { x: box.x + box.width * 0.2, y: box.y + box.height * 0.8 },
          end: { x: box.x + box.width * 0.8, y: box.y + box.height * 0.2 },
          thickness,
          color: rgb(c.r, c.g, c.b),
        });
        targetPage.drawLine({
          start: { x: box.x + box.width * 0.2, y: box.y + box.height * 0.2 },
          end: { x: box.x + box.width * 0.8, y: box.y + box.height * 0.8 },
          thickness,
          color: rgb(c.r, c.g, c.b),
        });
      } else if (ann.kind === 'watermark' && ann.text) {
        const fontSize = Math.max(18, Math.min(84, ann.fontSize ?? 52));
        const font = fontSansBold;
        const textWidth = font.widthOfTextAtSize(ann.text, fontSize);
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const angleDeg = -(ann.rotationDeg ?? -32);
        const rad = (angleDeg * Math.PI) / 180;
        const drawX = cx - (textWidth / 2) * Math.cos(rad);
        const drawY = cy - (textWidth / 2) * Math.sin(rad) - fontSize * 0.25;
        targetPage.drawText(ann.text, {
          x: drawX,
          y: drawY,
          size: fontSize,
          font,
          color: rgb(c.r, c.g, c.b),
          opacity: ann.opacity ?? 0.16,
          rotate: degrees(angleDeg),
        });
      } else if (
        (ann.kind === 'signature' || ann.kind === 'image' || ann.kind === 'move-region') &&
        ann.imageDataUrl
      ) {
        try {
          const { bytes, isPng } = dataUrlToUint8Array(ann.imageDataUrl);
          const embeddedImg = isPng ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
          const shouldContain =
            ann.kind === 'signature' || (ann.kind === 'image' && !ann.id.startsWith('ann-erase-'));
          const drawRect = shouldContain
            ? computeContainedImageRect(
                box.x,
                box.y,
                box.width,
                box.height,
                embeddedImg.width,
                embeddedImg.height
              )
            : { x: box.x, y: box.y, width: box.width, height: box.height };
          targetPage.drawImage(embeddedImg, drawRect);
        } catch {
          // Skip invalid embedded image gracefully
        }
      }
    }

    // Pass 3: Fallback solid black redaction blocks LAST on top of everything when rasterizeRedactedPage is omitted
    for (const ann of redactionLayers) {
      const box = normalizedRectToPdfPoints(ann.rect, pageW, pageH, pageOriginX, pageOriginY);
      targetPage.drawRectangle({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        color: rgb(0, 0, 0),
      });
    }
  }

  // Preserve /Outlines (bookmarks) on plain full-document exports (never when redacted or split)
  if (!anyRedactionsInDoc && plainOutlineSources.length === 1) {
    try {
      copyPdfOutlinesWithPageMap(
        plainOutlineSources[0].srcDoc,
        outDoc,
        plainOutlineSources[0].pageRefMap
      );
    } catch {
      // Skip malformed outline trees gracefully
    }
  }

  // Always scrub metadata when redactions are present so author/title/subject never leak
  const effectiveScrubMetadata = options.scrubMetadata || anyRedactionsInDoc;
  if (effectiveScrubMetadata) {
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setCreator('');
    outDoc.setProducer('');
    outDoc.setKeywords([]);
  } else {
    if (options.metadata.title) outDoc.setTitle(options.metadata.title);
    if (options.metadata.author) outDoc.setAuthor(options.metadata.author);
    if (options.metadata.subject) outDoc.setSubject(options.metadata.subject);
    if (options.metadata.creator) outDoc.setCreator(options.metadata.creator);
    if (options.metadata.producer) outDoc.setProducer(options.metadata.producer);
    if (options.metadata.keywords) {
      outDoc.setKeywords(
        options.metadata.keywords
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      );
    }
  }

  let finalPdfBytes = await outDoc.save({ useObjectStreams: true });
  try {
    const { optimizePdfLosslessWithQpdfWasm } = await import('../wasm/qpdfEngine');
    const opt = await optimizePdfLosslessWithQpdfWasm(finalPdfBytes);
    if (opt.optimized && opt.bytes !== finalPdfBytes) {
      finalPdfBytes.fill(0);
      finalPdfBytes = opt.bytes;
    }
  } catch {
    // Keep pdf-lib output if QPDF WASM is unavailable
  }

  const pwd = options.encryptPassword?.trim();
  if (pwd) {
    const { encryptPdfWithQpdfWasm } = await import('../wasm/qpdfEngine');
    const encrypted = await encryptPdfWithQpdfWasm({
      bytes: finalPdfBytes,
      userPassword: pwd,
      ownerPassword: pwd,
    });
    if (!encrypted || encrypted.byteLength < 64) {
      finalPdfBytes.fill(0);
      throw new Error(
        'Could not encrypt PDF with AES-256 locally. Export aborted so your file is never saved unencrypted.'
      );
    }
    finalPdfBytes.fill(0);
    return encrypted;
  }

  return finalPdfBytes;
}
