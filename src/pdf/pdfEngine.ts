import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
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
} from 'pdf-lib';
import type {
  AcroFormFieldItem,
  AcroFormOptionWidget,
  CompressionPreset,
  NormalizedRect,
  PdfAnnotation,
  PdfMetadataInfo,
  PdfPageItem,
} from './types';
import {
  normalizedPointToPdfPoint,
  normalizedRectToPdfPoints,
  parseHexColor,
} from './coordinates';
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

function humanizeFieldName(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (m) => m.toUpperCase())
    .trim();
}

export async function inspectPdfSource(bytes: Uint8Array): Promise<{
  pageCount: number;
  pageDimensions: Array<{ widthPt: number; heightPt: number }>;
  metadata: PdfMetadataInfo;
  formFields: AcroFormFieldItem[];
}> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const pageDimensions = pages.map((page) => {
    const { width, height } = page.getSize();
    return { widthPt: Math.round(width), heightPt: Math.round(height) };
  });

  const formFields: AcroFormFieldItem[] = [];
  try {
    const form = doc.getForm();
    for (const field of form.getFields()) {
      const name = field.getName();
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
            const dim = pageDimensions[pageIndex];
            if (dim && dim.widthPt > 0 && dim.heightPt > 0) {
              rect = {
                x: Math.max(0, Math.min(1, r.x / dim.widthPt)),
                y: Math.max(0, Math.min(1, 1 - (r.y + r.height) / dim.heightPt)),
                w: Math.max(0.01, Math.min(1, r.width / dim.widthPt)),
                h: Math.max(0.01, Math.min(1, r.height / dim.heightPt)),
              };
            }
          }
        }
      } catch {
        // Widget bounds unavailable
      }

      if (field instanceof PDFTextField) {
        formFields.push({
          name,
          label: humanizeFieldName(name),
          type: 'text',
          value: field.getText() ?? '',
          pageIndex,
          rect,
        });
      } else if (field instanceof PDFCheckBox) {
        formFields.push({
          name,
          label: humanizeFieldName(name),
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
          label: humanizeFieldName(name),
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
            const dim = pageDimensions[wPageIdx];
            if (!dim || dim.widthPt <= 0 || dim.heightPt <= 0) return;
            const onValue = opts[wIdx] || widget.getOnValue()?.decodeText?.() || `Option ${wIdx + 1}`;
            optionWidgets.push({
              value: onValue,
              pageIndex: wPageIdx,
              rect: {
                x: Math.max(0, Math.min(1, r.x / dim.widthPt)),
                y: Math.max(0, Math.min(1, 1 - (r.y + r.height) / dim.heightPt)),
                w: Math.max(0.01, Math.min(1, r.width / dim.widthPt)),
                h: Math.max(0.01, Math.min(1, r.height / dim.heightPt)),
              },
            });
          });
        } catch {
          // Radio option widget bounds unavailable
        }
        formFields.push({
          name,
          label: humanizeFieldName(name),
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
): boolean {
  const form = srcDoc.getForm();
  let touched = false;
  for (const [name, val] of Object.entries(formValues)) {
    try {
      const field = form.getField(name);
      if (field instanceof PDFTextField && typeof val === 'string') {
        field.setText(sanitizeForPdfWinAnsi(val));
        touched = true;
      } else if (field instanceof PDFCheckBox && typeof val === 'boolean') {
        if (val) field.check();
        else field.uncheck();
        touched = true;
      } else if (
        (field instanceof PDFDropdown || field instanceof PDFOptionList) &&
        typeof val === 'string'
      ) {
        if (val) {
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
  return touched;
}

export async function flattenFormValuesIntoPdfBytes(
  srcBytes: Uint8Array,
  formValues: Record<string, string | boolean>
): Promise<Uint8Array> {
  if (!formValues || Object.keys(formValues).length === 0) return srcBytes;
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  try {
    const touched = applyFormValuesToPdfForm(srcDoc, formValues);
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
  const preset: CompressionPreset = options.compressionPreset ?? 'original';

  const getFilledSourceDoc = async (sourceId: string): Promise<PDFDocument | null> => {
    const existing = loadedSources.get(sourceId);
    if (existing) return existing;
    const srcBytes = options.sourceFiles[sourceId];
    if (!srcBytes) return null;
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    if (options.formValues && Object.keys(options.formValues).length > 0) {
      try {
        const touched = applyFormValuesToPdfForm(srcDoc, options.formValues);
        if (touched) {
          const form = srcDoc.getForm();
          form.updateFieldAppearances();
          form.flatten();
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

  for (const pageItem of options.pages) {
    const pageAnnotations = options.annotations.filter((a) => a.pageId === pageItem.id);
    const hasRedactions = pageAnnotations.some((a) => a.kind === 'redact');
    const activeCanvasBox = isIdentityCanvasBox(pageItem.canvasBox) ? undefined : pageItem.canvasBox;
    const needsRotatedFlatten =
      pageItem.rotation !== 0 && (pageAnnotations.length > 0 || Boolean(activeCanvasBox));
    const isCompressedMode = preset === 'balanced' || preset === 'compact';

    let rasterImageBytes = 0;
    if (isCompressedMode && !hasRedactions && !needsRotatedFlatten && pageItem.sourcePageIndex !== -1) {
      const srcDocForProbe = await getFilledSourceDoc(pageItem.sourceId);
      if (srcDocForProbe) {
        rasterImageBytes = estimatePageRasterImageBytes(srcDocForProbe, pageItem.sourcePageIndex);
      }
    }
    const hasHeavyImageAnnotations = pageAnnotations.some(
      (a) =>
        (a.kind === 'image' || a.kind === 'move-region') &&
        Boolean(a.imageDataUrl && a.imageDataUrl.length > 28_000)
    );
    const shouldRasterize = shouldRasterizePageForCompression({
      preset,
      hasRedactions,
      needsRotatedFlatten,
      rasterImageBytes,
      hasHeavyImageAnnotations,
    });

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
        pageAnnotations,
        renderOpts,
        overrideBytes
      );
      const embeddedImg = encoded.isPng
        ? await outDoc.embedPng(encoded.bytes)
        : await outDoc.embedJpg(encoded.bytes);
      const effDims = getEffectivePageDimensions(pageItem);
      const burnedPage = outDoc.addPage([effDims.width, effDims.height]);
      burnedPage.drawImage(embeddedImg, { x: 0, y: 0, width: effDims.width, height: effDims.height });
      continue;
    }

    let targetPage;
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
    } else {
      const srcDoc = await getFilledSourceDoc(pageItem.sourceId);
      if (!srcDoc) {
        const effDims = getEffectivePageDimensions(pageItem);
        targetPage = outDoc.addPage([effDims.width || 612, effDims.height || 792]);
      } else if (activeCanvasBox) {
        const srcPage = srcDoc.getPage(pageItem.sourcePageIndex);
        const nativeRot = ((srcPage.getRotation().angle % 360) + 360) % 360;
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
            pageAnnotations,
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
        const srcSize = srcPage.getSize();
        const placement = computeEmbeddedPagePlacementPdf(
          srcSize.width,
          srcSize.height,
          activeCanvasBox
        );
        targetPage = outDoc.addPage([placement.outWidthPt, placement.outHeightPt]);
        const srcClip = getEffectiveSourceClip(activeCanvasBox);
        const pdfClipX = placement.drawX + srcClip.x * srcSize.width;
        const pdfClipY = placement.drawY + (1 - (srcClip.y + srcClip.h)) * srcSize.height;
        const pdfClipW = srcClip.w * srcSize.width;
        const pdfClipH = srcClip.h * srcSize.height;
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
        const embeddedPage = await outDoc.embedPage(srcPage);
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
          width: srcSize.width,
          height: srcSize.height,
        });
        targetPage.pushOperators(popGraphicsState());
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

    if (pageItem.rotation !== 0) {
      const existingAngle = targetPage.getRotation().angle;
      targetPage.setRotation(degrees((existingAngle + pageItem.rotation) % 360));
    }

    const { width: pageW, height: pageH } = targetPage.getSize();
    const { repairLayers, solidRepairLayers, foregroundLayers, redactionLayers } =
      orderAnnotationsForTwoPassExport(pageAnnotations);

    // Pass 1: Draw all healed background origin patches FIRST so swapped/overlapping cutouts sit cleanly on top
    for (const repair of repairLayers) {
      try {
        const originBox = normalizedRectToPdfPoints(repair.originRect, pageW, pageH);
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
      const originBox = normalizedRectToPdfPoints(solid.originRect, pageW, pageH);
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
      const box = normalizedRectToPdfPoints(ann.rect, pageW, pageH);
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
              ? normalizedRectToPdfPoints(ann.originRect, pageW, pageH)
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
              y: Math.max(4, lineY),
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
          const prev = normalizedPointToPdfPoint(ann.points[i - 1], pageW, pageH);
          const curr = normalizedPointToPdfPoint(ann.points[i], pageW, pageH);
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
      const box = normalizedRectToPdfPoints(ann.rect, pageW, pageH);
      targetPage.drawRectangle({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        color: rgb(0, 0, 0),
      });
    }
  }

  if (options.scrubMetadata) {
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
