import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  buildExportedPdf,
  humanizeFieldName,
  inspectPdfSource,
} from './pdfEngine';
import { resolvePdfFontCssMatch } from './textLayout';
import type { PdfAnnotation, PdfPageItem } from './types';

test('CropBox-offset PDFs report visible CropBox dimensions, align form widgets, and export text edits inside the visible CropBox', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  // Visible CropBox is 468x592 starting at (72, 100) inside 612x792 MediaBox
  page.setCropBox(72, 100, 468, 592);
  page.drawText('CROPBOX SECRET: 999-88-7777', { x: 110, y: 600, size: 14 });

  const form = doc.getForm();
  const tf = form.createTextField('topmostSubform[0].Page1[0].TaxpayerName[0]');
  tf.acroField.dict.set(PDFName.of('TU'), PDFString.of('Full Legal Name'));
  tf.addToPage(page, { x: 110, y: 500, width: 234, height: 24 });

  const srcBytes = await doc.save();
  const inspected = await inspectPdfSource(srcBytes);

  // 1. Dimensions must match visible CropBox (468 x 592), NOT MediaBox (612 x 792)
  assert.equal(inspected.pageDimensions[0].widthPt, 468);
  assert.equal(inspected.pageDimensions[0].heightPt, 592);

  // 2. AcroForm field label prefers /TU tooltip and widget rect is normalized against CropBox origin (72, 100)
  assert.equal(inspected.formFields.length, 1);
  assert.equal(inspected.formFields[0].label, 'Full Legal Name');
  const fRect = inspected.formFields[0].rect!;
  assert.ok(Math.abs(fRect.x - (110 - 72) / 468) < 0.01, `Expected CropBox-relative x, got ${fRect.x}`);
  assert.ok(Math.abs(fRect.w - 234 / 468) < 0.01, `Expected CropBox-relative w=0.5, got ${fRect.w}`);

  // 3. Edit-text export lands INSIDE the visible CropBox at the exact expected coordinates
  const pageItem: PdfPageItem = {
    id: 'crop-p0',
    sourceId: 'src-crop',
    sourcePageIndex: 0,
    rotation: 0,
    widthPt: inspected.pageDimensions[0].widthPt,
    heightPt: inspected.pageDimensions[0].heightPt,
  };
  const editAnn: PdfAnnotation = {
    id: 'crop-edit-1',
    pageId: pageItem.id,
    kind: 'edit-text',
    rect: { x: 0.08, y: 0.14, w: 0.6, h: 0.05 },
    originRect: { x: 0.08, y: 0.14, w: 0.6, h: 0.05 },
    text: 'CROPBOX_EDIT_VISIBLE_OK',
    originalText: 'CROPBOX SECRET: 999-88-7777',
    color: '#111827',
    fontSize: 14,
    backgroundColor: '#FFFFFF',
  };
  const exported = await buildExportedPdf({
    pages: [pageItem],
    sourceFiles: { 'src-crop': srcBytes },
    annotations: [editAnn],
    metadata: inspected.metadata,
    scrubMetadata: false,
  });

  const verifyDoc = await pdfjsLib.getDocument({
    data: new Uint8Array(exported),
    verbosity: 0,
  }).promise;
  const vp1 = await verifyDoc.getPage(1);
  const vp = vp1.getViewport({ scale: 1 });
  assert.equal(Math.round(vp.width), 468);
  assert.equal(Math.round(vp.height), 592);

  const tc = await vp1.getTextContent();
  const items = tc.items.filter((i: unknown) => typeof (i as { str?: string }).str === 'string') as Array<{
    str: string;
    transform: number[];
  }>;
  const newItem = items.find((i) => i.str.includes('CROPBOX_EDIT_VISIBLE_OK'));
  assert.ok(newItem, 'Edited text must appear inside the visible CropBox in exported PDF');
  const tx = pdfjsLib.Util.transform(vp.transform, newItem.transform);
  const expectedX = 0.08 * 468;
  assert.ok(
    Math.abs(tx[4] - expectedX) < 6,
    `Expected edited text x near ${expectedX.toFixed(1)}, got ${tx[4].toFixed(1)}`
  );
  const joined = items.map((i) => i.str).join(' ');
  assert.equal(joined.includes('999-88-7777'), false, 'Replaced text must be scrubbed');
});

test('humanizeFieldName strips ugly XFA/LiveCycle prefixes and prefers /TU tooltips', () => {
  assert.equal(
    humanizeFieldName('topmostSubform[0].Page1[0].f1_02[0]'),
    'F1 02'
  );
  assert.equal(
    humanizeFieldName('topmostSubform[0].Page1[0].Boxes3a-b_ReadOrder[0].BusinessName[0]'),
    'Business Name'
  );
  assert.equal(
    humanizeFieldName('topmostSubform[0].Page1[0].f1_01[0]', 'Name (as shown on your income tax return)'),
    'Name (as shown on your income tax return)'
  );
});

test('resolvePdfFontCssMatch detects LaTeX, PostScript, and academic serif/mono subset fonts', () => {
  const nimbusReg = resolvePdfFontCssMatch('KUYGUP+NimbusRomNo9L-Regu');
  assert.equal(nimbusReg.fontFamily, 'serif');
  assert.equal(nimbusReg.fontWeight, 'normal');
  assert.equal(nimbusReg.fontStyle, 'normal');

  const nimbusMedi = resolvePdfFontCssMatch('TACTGM+NimbusRomNo9L-Medi');
  assert.equal(nimbusMedi.fontFamily, 'serif');
  assert.equal(nimbusMedi.fontWeight, 'bold');

  const nimbusItal = resolvePdfFontCssMatch('FCXRUF+NimbusRomNo9L-ReguItal');
  assert.equal(nimbusItal.fontFamily, 'serif');
  assert.equal(nimbusItal.fontStyle, 'italic');

  const cmr = resolvePdfFontCssMatch('TLZTLU+CMR10');
  assert.equal(cmr.fontFamily, 'serif');

  const cmtt = resolvePdfFontCssMatch('RRLDLB+CMTT9');
  assert.equal(cmtt.fontFamily, 'mono');

  // Opaque subset ID with explicit serif fallback preserves serif
  const opaque = resolvePdfFontCssMatch('g_d0_f9', 'serif');
  assert.equal(opaque.fontFamily, 'serif');
});
