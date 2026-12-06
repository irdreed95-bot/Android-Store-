import test from 'node:test';
import assert from 'node:assert/strict';
import { generateActivationCode, hashActivationCode } from '../src/security.js';

test('activation codes have a fixed, non-sequential cryptographic format', () => {
  const code = generateActivationCode();
  assert.match(code, /^AST-(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/);
});

test('activation code generator produces unique values across a batch', () => {
  const codes = Array.from({ length: 500 }, () => generateActivationCode());
  assert.equal(new Set(codes).size, codes.length);
});

test('activation code hashes are normalized, fixed-length and not plaintext', () => {
  const code = 'AST-A1B2-C3D4-E5F6-7890-ABCD';
  const hash = hashActivationCode(code);
  assert.equal(hash, hashActivationCode('asta1b2c3d4e5f67890abcd'));
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, code);
});
