import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LOCAL_AI_MODELS,
  computeSha256Hex,
  verifyBytesSha256,
} from './modelRegistry';

const PINNED_HF_COMMIT_RE =
  /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[a-f0-9]{40}\/.+/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

test('all AI models and charsets are pinned to immutable 40-char Hugging Face commits with valid SHA-256 checksums', () => {
  const entries = Object.values(LOCAL_AI_MODELS);
  assert.ok(entries.length >= 9);

  for (const spec of entries) {
    assert.doesNotMatch(
      spec.url,
      /\/resolve\/(main|master)\//i,
      `${spec.id} must not point to mutable branch`
    );
    assert.match(
      spec.url,
      PINNED_HF_COMMIT_RE,
      `${spec.id} URL must pin an immutable 40-char commit hash`
    );
    assert.match(
      spec.sha256,
      SHA256_HEX_RE,
      `${spec.id} must specify a 64-char SHA-256 hex digest`
    );

    if (spec.charsetUrl) {
      assert.doesNotMatch(
        spec.charsetUrl,
        /\/resolve\/(main|master)\//i,
        `${spec.id} charset must not point to mutable branch`
      );
      assert.match(
        spec.charsetUrl,
        PINNED_HF_COMMIT_RE,
        `${spec.id} charset URL must pin an immutable 40-char commit hash`
      );
      assert.ok(spec.charsetSha256, `${spec.id} charset must declare charsetSha256`);
      assert.match(
        spec.charsetSha256,
        SHA256_HEX_RE,
        `${spec.id} charsetSha256 must be a 64-char SHA-256 hex digest`
      );
    }
  }
});

test('verifyBytesSha256 accepts intact bytes and fails closed on 1-bit tampering or malformed digests', async () => {
  const payload = new TextEncoder().encode('FolioPDF deterministic ONNX integrity check');
  const expected = await computeSha256Hex(payload);
  assert.match(expected, SHA256_HEX_RE);
  assert.equal(await verifyBytesSha256(payload, expected), true);
  assert.equal(await verifyBytesSha256(payload, expected.toUpperCase()), true);

  // Flip a single bit
  const tampered = payload.slice();
  tampered[0] ^= 0x01;
  assert.equal(await verifyBytesSha256(tampered, expected), false);

  // Malformed digest fails closed
  assert.equal(await verifyBytesSha256(payload, 'not-a-valid-sha256'), false);
  assert.equal(await verifyBytesSha256(payload, ''), false);
});
