import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAspectFitNormalizedRect,
  computeSafeEditTextBoxWidth,
  getActiveToolHudMeta,
  resolveColorForToolSwitch,
} from './toolState';

test('resolveColorForToolSwitch defaults Highlight to yellow and prevents yellow bleed into Text/Draw/Box', () => {
  assert.equal(resolveColorForToolSwitch('select', 'highlight', '#111827'), '#FACC15');
  assert.equal(resolveColorForToolSwitch('text', 'highlight', '#1D4ED8'), '#FACC15');
  assert.equal(resolveColorForToolSwitch('highlight', 'text', '#FACC15'), '#111827');
  assert.equal(resolveColorForToolSwitch('highlight', 'draw', '#FACC15'), '#111827');
  assert.equal(resolveColorForToolSwitch('highlight', 'rect', '#FACC15'), '#111827');
  // Multi-hop mixed-tool switches (Highlight -> Select -> Text, Highlight -> Redact -> Text)
  assert.equal(resolveColorForToolSwitch('highlight', 'select', '#FACC15'), '#111827');
  assert.equal(resolveColorForToolSwitch('highlight', 'redact', '#FACC15'), '#111827');
  // Deliberately chosen custom color inside Highlight or switching away with non-yellow is preserved
  assert.equal(resolveColorForToolSwitch('highlight', 'draw', '#1D4ED8'), '#1D4ED8');
  assert.equal(resolveColorForToolSwitch('highlight', 'highlight', '#DC2626'), '#DC2626');
});

test('computeSafeEditTextBoxWidth prevents single-line edit expansion from wiping adjacent right-hand columns', () => {
  const originRect = { x: 0.17, y: 0.15, w: 0.48, h: 0.03 };
  const rightColumnRun = { id: 'views-46k', rect: { x: 0.71, y: 0.15, w: 0.08, h: 0.03 } };

  // Slightly longer text fits inside the gap without crossing x=0.71
  const tightW = computeSafeEditTextBoxWidth({
    originRect,
    currentRect: originRect,
    measuredTextWidthPt: 298,
    pageWidthPt: 600,
    textRuns: [rightColumnRun],
  });
  assert.ok(originRect.x + tightW < rightColumnRun.rect.x, 'Must not overlap right neighbor 4.6K');
  assert.ok(tightW >= originRect.w, 'Must remain at least originRect.w to cover original ink');

  // Very long text clamps right before the adjacent column (0.71 - 0.008 - 0.17 = 0.532)
  const clampedW = computeSafeEditTextBoxWidth({
    originRect,
    currentRect: originRect,
    measuredTextWidthPt: 500,
    pageWidthPt: 600,
    textRuns: [rightColumnRun],
  });
  assert.ok(
    originRect.x + clampedW <= rightColumnRun.rect.x - 0.007,
    `Expected clamped right edge < ${rightColumnRun.rect.x - 0.007}, got ${originRect.x + clampedW}`
  );

  // Without any right neighbor on the same row, it expands cleanly up to the right page margin
  const freeW = computeSafeEditTextBoxWidth({
    originRect,
    currentRect: originRect,
    measuredTextWidthPt: 420,
    pageWidthPt: 600,
    textRuns: [{ id: 'other-row', rect: { x: 0.71, y: 0.5, w: 0.08, h: 0.03 } }],
  });
  assert.ok(freeW > 0.7, `Expected free expansion > 0.7, got ${freeW}`);
});

test('computeAspectFitNormalizedRect preserves natural aspect ratio for portrait and wide images without overflowing page', () => {
  const square = computeAspectFitNormalizedRect({
    centerX: 0.5,
    centerY: 0.5,
    targetWidthRatio: 0.28,
    maxHeightRatio: 0.35,
    imageAspectRatio: 1,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  const pixelRatio = (square.w * 612) / (square.h * 792);
  assert.ok(Math.abs(pixelRatio - 1) < 0.02, `Expected ~1:1 aspect ratio, got ${pixelRatio}`);

  const tall = computeAspectFitNormalizedRect({
    centerX: 0.95,
    centerY: 0.95,
    targetWidthRatio: 0.4,
    maxHeightRatio: 0.3,
    imageAspectRatio: 0.5,
    pageWidthPt: 612,
    pageHeightPt: 792,
  });
  assert.ok(tall.h <= 0.3001);
  assert.ok(tall.x + tall.w <= 1.0001);
  assert.ok(tall.y + tall.h <= 1.0001);
});

test('getActiveToolHudMeta gives clear editing mode cues and flags unscanned images in Edit Text mode', () => {
  const selectHud = getActiveToolHudMeta('select');
  assert.equal(selectHud.isEditingMode, false);

  const ocrNeeded = getActiveToolHudMeta('edit-text', { hasTextRuns: false, isBlankPage: false });
  assert.equal(ocrNeeded.isEditingMode, true);
  assert.match(ocrNeeded.hint, /Scan this image first/i);

  const imageWaiting = getActiveToolHudMeta('image', { hasPendingImage: false });
  assert.match(imageWaiting.hint, /Choose a PNG or JPG/i);

  const imageReady = getActiveToolHudMeta('image', { hasPendingImage: true });
  assert.match(imageReady.hint, /Click anywhere on the page/i);

  const moveRegionHud = getActiveToolHudMeta('move-region');
  assert.equal(moveRegionHud.label, 'Move Region');
  assert.equal(moveRegionHud.isEditingMode, true);
  assert.equal(moveRegionHud.tone, 'blue');
  assert.match(moveRegionHud.hint, /auto-heals background/i);
});
