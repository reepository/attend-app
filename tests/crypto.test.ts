import { beforeEach, describe, expect, it } from 'vitest';
import { decryptEmbedding, encryptEmbedding } from '@/lib/crypto';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limit';

describe('AES-256-GCM Biometric Embedding Encryption', () => {
  beforeEach(() => {
    process.env.BIOMETRIC_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  it('encrypts and decrypts a float vector round-trip', () => {
    const vector = [0.123456, -0.654321, 0.0012, 0.9999];
    const encrypted = encryptEmbedding(vector);

    expect(encrypted.ciphertext).toBeTruthy();
    expect(encrypted.iv).toBeTruthy();
    expect(encrypted.tag).toBeTruthy();

    const decrypted = decryptEmbedding(encrypted);
    expect(decrypted).toEqual(vector);
  });

  it('produces different ciphertexts for the same vector due to random IV', () => {
    const vector = [0.5, -0.5, 0.25];
    const first = encryptEmbedding(vector);
    const second = encryptEmbedding(vector);

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('throws when ciphertext or auth tag is tampered with', () => {
    const vector = [0.1, 0.2, 0.3];
    const encrypted = encryptEmbedding(vector);
    const tamperedTag = Buffer.from(encrypted.tag, 'base64');
    tamperedTag[0] ^= 0xff;

    expect(() =>
      decryptEmbedding({
        ...encrypted,
        tag: tamperedTag.toString('base64'),
      })
    ).toThrow();
  });
});

describe('In-Memory Rate Limiter', () => {
  it('blocks requests after maxAttempts and resets cleanly', () => {
    const key = 'test:rate:127.0.0.1';
    resetRateLimit(key);

    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);

    const third = checkRateLimit(key, 2, 60_000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);

    resetRateLimit(key);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
  });
});

