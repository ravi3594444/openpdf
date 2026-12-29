import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAutoExpandedTextRect,
  computeFitWidthZoom,
  computeSafeCanvasDpr,
  computeSnapPosition,
  computeVisiblePageWindow,
  groupTextFragmentsIntoBlocks,
  inferFontStyleFromPdfName,
  pickDominantBackgroundRgb,
  pickReadableInkForBackground,
  resolvePdfFontCssMatch,
  rgbToHex,
  stripPdfFontSubsetPrefix,
  wrapAnnotationTextLines,
} from './textLayout';

test('groupTextFragmentsIntoBlocks merges broken words on same line while separating table columns', () => {
  const blocks = groupTextFragmentsIntoBlocks('p1', [
    // Fragmented phrase on left column
    { text: 'Total', rect: { x: 0.1, y: 0.5, w: 0.06, h: 0.02 }, fontSizePt: 11, fontName: 'Helvetica-Bold' },
    { text: 'Due:', rect: { x: 0.168, y: 0.501, w: 0.05, h: 0.02 }, fontSizePt: 11, fontName: 'Helvetica-Bold' },
    // Far right table column on same baseline -> MUST NOT merge across gutter!
    { text: '$16,', rect: { x: 0.78, y: 0.5, w: 0.04, h: 0.02 }, fontSizePt: 11, fontName: 'Courier' },
    { text: '920.00', rect: { x: 0.82, y: 0.5, w: 0.07, h: 0.02 }, fontSizePt: 11, fontName: 'Courier' },
  ]);

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].text, 'Total Due:');
  assert.equal(blocks[0].fontWeight, 'bold');
  assert.equal(blocks[1].text, '$16,920.00');
  assert.equal(blocks[1].fontFamily, 'mono');
});

test('groupTextFragmentsIntoBlocks preserves vector text color and avoids merging differently colored spans', () => {
  const blocks = groupTextFragmentsIntoBlocks('p1', [
    {
      text: 'Status:',
      rect: { x: 0.1, y: 0.3, w: 0.08, h: 0.02 },
      fontSizePt: 11,
      fontName: 'Helvetica-Bold',
      color: '#111827',
    },
    {
      text: 'APPROVED',
      rect: { x: 0.188, y: 0.3, w: 0.1, h: 0.02 },
      fontSizePt: 11,
      fontName: 'Helvetica-Bold',
      color: '#1C4FD9',
    },
    {
      text: 'TODAY',
      rect: { x: 0.296, y: 0.3, w: 0.08, h: 0.02 },
      fontSizePt: 11,
      fontName: 'Helvetica-Bold',
      color: '#1C4FD9',
    },
  ]);

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].text, 'Status:');
  assert.equal(blocks[0].color, '#111827');
  assert.equal(blocks[1].text, 'APPROVED TODAY');
  assert.equal(blocks[1].color, '#1C4FD9');
});

test('inferFontStyleFromPdfName detects serif, mono, sans, and bold weights accurately', () => {
  assert.deepEqual(inferFontStyleFromPdfName('ABCDE+Helvetica-Bold'), {
    fontFamily: 'sans',
    fontWeight: 'bold',
  });
  assert.deepEqual(inferFontStyleFromPdfName('g_d0_f1 sans-serif'), {
    fontFamily: 'sans',
    fontWeight: 'normal',
  });
  assert.deepEqual(inferFontStyleFromPdfName('TimesNewRomanPSMT'), {
    fontFamily: 'serif',
    fontWeight: 'normal',
  });
  assert.deepEqual(inferFontStyleFromPdfName('CourierNew-Bold'), {
    fontFamily: 'mono',
    fontWeight: 'bold',
  });
});

test('computeSafeCanvasDpr clamps giant architectural sheets below browser crash limits', () => {
  const normalDpr = computeSafeCanvasDpr({ cssWidth: 612, cssHeight: 792, requestedDpr: 2 });
  assert.equal(normalDpr, 2);

  const giantDpr = computeSafeCanvasDpr({ cssWidth: 4200, cssHeight: 3200, requestedDpr: 2 });
  assert.ok(4200 * giantDpr <= 4096.5);
  assert.ok(4200 * 3200 * giantDpr * giantDpr <= 10_005_000);
});

test('computeFitWidthZoom scales wide landscape and standard letter pages smoothly', () => {
  const wideZoom = computeFitWidthZoom(1190, 900);
  assert.ok(wideZoom >= 0.65 && wideZoom <= 0.75);

  const letterZoom = computeFitWidthZoom(612, 900);
  assert.ok(letterZoom >= 1.2 && letterZoom <= 1.45);
});

test('computeSnapPosition snaps moving box to page center and sibling edges', () => {
  const res = computeSnapPosition(
    { x: 0.402, y: 0.252, w: 0.2, h: 0.06 },
    [{ x: 0.1, y: 0.25, w: 0.2, h: 0.06 }]
  );
  // Center of 0.402 + 0.1 = 0.502 snaps to 0.5 -> x = 0.4
  assert.ok(Math.abs(res.x - 0.4) < 0.0001);
  // Top edge 0.252 snaps to sibling y = 0.25
  assert.ok(Math.abs(res.y - 0.25) < 0.0001);
  assert.equal(res.guides.length, 2);
});

test('rgbToHex and pickReadableInkForBackground handle dark banners and light cells', () => {
  assert.equal(rgbToHex(18, 26, 43), '#121A2B');
  assert.equal(pickReadableInkForBackground(18, 26, 43), '#FFFFFF');
  assert.equal(pickReadableInkForBackground(247, 249, 252), '#111827');
});

test('wrapAnnotationTextLines wraps long sentences at word boundaries and hard-breaks giant tokens', () => {
  const measure = (s: string) => s.length * 6;
  const wrapped = wrapAnnotationTextLines(
    'Northwind Holdings hereby agrees to deliver the updated milestone schedule.',
    120,
    measure
  );
  assert.ok(wrapped.length >= 4, `expected >= 4 wrapped lines, got ${wrapped.length}`);
  for (const line of wrapped) {
    assert.ok(measure(line) <= 120, `line exceeded width: "${line}"`);
  }

  const withExplicitNewline = wrapAnnotationTextLines('Line A\nLine B', 200, measure);
  assert.deepEqual(withExplicitNewline, ['Line A', 'Line B']);

  const unbroken = wrapAnnotationTextLines('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 60, measure);
  assert.ok(unbroken.length >= 3);
});

test('computeAutoExpandedTextRect expands box height cleanly as wrapped lines grow', () => {
  const initial = { x: 0.1, y: 0.2, w: 0.25, h: 0.03 };
  const expanded = computeAutoExpandedTextRect({
    rect: initial,
    text: 'This is a much longer multi-line replacement paragraph that should automatically grow the box height without clipping.',
    fontSizePt: 12,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  assert.ok(expanded.h > initial.h * 2, 'Expected rect height to expand for wrapped lines');
  assert.ok(expanded.y + expanded.h <= 1.0001, 'Rect must stay clamped inside page bounds');
});

test('computeVisiblePageWindow virtualizes distant pages on large PDFs cleanly', () => {
  assert.deepEqual(computeVisiblePageWindow(0, 100, 2), { start: 0, end: 2 });
  assert.deepEqual(computeVisiblePageWindow(50, 100, 2), { start: 48, end: 52 });
  assert.deepEqual(computeVisiblePageWindow(99, 100, 2), { start: 97, end: 99 });
  assert.deepEqual(computeVisiblePageWindow(0, 0, 2), { start: 0, end: -1 });
});

test('stripPdfFontSubsetPrefix and resolvePdfFontCssMatch preserve exact PDF font family, weight, and italic style', () => {
  assert.equal(stripPdfFontSubsetPrefix('BCDEFG+Calibri-BoldItalic'), 'Calibri-BoldItalic');
  assert.equal(stripPdfFontSubsetPrefix('Helvetica-Bold'), 'Helvetica-Bold');

  const helvReg = resolvePdfFontCssMatch('Helvetica', 'sans', 'normal', 'normal');
  assert.equal(helvReg.fontWeightNumeric, 400);
  assert.equal(helvReg.fontStyle, 'normal');
  assert.ok(helvReg.cssFamily.includes('Helvetica'));

  const calibriItalic = resolvePdfFontCssMatch('BCDEFG+Calibri-Italic', 'sans', 'normal', 'normal');
  assert.equal(calibriItalic.fontWeightNumeric, 400);
  assert.equal(calibriItalic.fontStyle, 'italic');
  assert.ok(calibriItalic.cssFamily.includes('Calibri'));

  const garamondBoldItalic = resolvePdfFontCssMatch('ABCDEF+Garamond-BoldItalic', 'serif', 'normal', 'normal');
  assert.equal(garamondBoldItalic.fontWeightNumeric, 700);
  assert.equal(garamondBoldItalic.fontStyle, 'italic');
  assert.ok(garamondBoldItalic.cssFamily.includes('Garamond'));

  const times = resolvePdfFontCssMatch('TimesNewRomanPSMT', 'serif', 'normal', 'normal');
  assert.equal(times.fontWeightNumeric, 400);
  assert.equal(times.fontStyle, 'normal');
  assert.ok(times.cssFamily.includes('Times New Roman'));
});

test('groupTextFragmentsIntoBlocks preserves exact fractional font sizes and separates bold prefixes from regular body', () => {
  const blocks = groupTextFragmentsIntoBlocks('p1', [
    {
      text: 'Tip:',
      rect: { x: 0.1, y: 0.4, w: 0.04, h: 0.015 },
      fontSizePt: 9.5,
      fontName: 'Helvetica-Bold',
      isBoldHint: true,
      ascentRatio: 0.75,
    },
    {
      text: 'Click any paragraph to edit directly.',
      rect: { x: 0.146, y: 0.4, w: 0.35, h: 0.015 },
      fontSizePt: 9.5,
      fontName: 'Helvetica',
      isBoldHint: false,
      ascentRatio: 0.75,
    },
    {
      text: 'Fine print disclaimer',
      rect: { x: 0.1, y: 0.92, w: 0.2, h: 0.01 },
      fontSizePt: 6.5,
      fontName: 'Helvetica',
      isBoldHint: false,
    },
  ]);

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].text, 'Tip:');
  assert.equal(blocks[0].fontSizePt, 9.5);
  assert.equal(blocks[0].fontWeight, 'bold');
  assert.equal(blocks[0].rawFontName, 'Helvetica-Bold');
  assert.equal(blocks[0].ascentRatio, 0.75);

  assert.equal(blocks[1].text, 'Click any paragraph to edit directly.');
  assert.equal(blocks[1].fontSizePt, 9.5);
  assert.equal(blocks[1].fontWeight, 'normal');

  assert.equal(blocks[2].text, 'Fine print disclaimer');
  assert.equal(blocks[2].fontSizePt, 6.5);
});

test('pickDominantBackgroundRgb resists minority text ink and border hits on dark banners and white paper', () => {
  // 20 dark navy banner samples + 8 white logo/anti-aliased text hits -> MUST pick exact navy!
  const darkBannerSamples: Array<[number, number, number]> = [
    ...Array.from({ length: 20 }, (): [number, number, number] => [18, 26, 43]),
    [255, 255, 255],
    [255, 255, 255],
    [248, 250, 252],
    [180, 190, 205],
    [255, 255, 255],
    [255, 255, 255],
    [130, 140, 155],
    [255, 255, 255],
  ];
  assert.deepEqual(pickDominantBackgroundRgb(darkBannerSamples), [18, 26, 43]);

  // 19 white paper samples + 9 dark heading ink & border hits -> MUST pick pure white!
  const whitePaperSamples: Array<[number, number, number]> = [
    ...Array.from({ length: 19 }, (): [number, number, number] => [255, 255, 255]),
    [17, 24, 39],
    [17, 24, 39],
    [17, 24, 39],
    [120, 128, 140],
    [17, 24, 39],
    [18, 26, 43],
    [18, 26, 43],
    [140, 148, 160],
    [17, 24, 39],
  ];
  assert.deepEqual(pickDominantBackgroundRgb(whitePaperSamples), [255, 255, 255]);
});


