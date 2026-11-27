import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTE_LENGTH = 12; // 96-bit IV recommended by NIST for AES-GCM

export interface EncryptedEmbedding {
  ciphertext: string;
  iv: string;
  tag: string;
}

const getEncryptionKey = (): Buffer => {
  const rawKey = import.meta.env?.BIOMETRIC_ENCRYPTION_KEY ?? process.env.BIOMETRIC_ENCRYPTION_KEY;

  if (!rawKey) {
    throw new Error('Missing BIOMETRIC_ENCRYPTION_KEY environment variable');
  }

  // If the user provided a 64-character hex string (32 bytes)
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }

  // Fallback: if they provided a 32-character UTF-8 string
  const buf = Buffer.from(rawKey, 'utf8');
  if (buf.length === 32) {
    return buf;
  }

  throw new Error('BIOMETRIC_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
};

/**
 * Encrypts a numeric face embedding array (e.g. 128D or 512D floats) using AES-256-GCM.
 */
export const encryptEmbedding = (vector: number[]): EncryptedEmbedding => {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new Error('Cannot encrypt an empty or invalid embedding vector');
  }

  const key = getEncryptionKey();
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const plaintext = JSON.stringify(vector);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
  };
};

/**
 * Decrypts an AES-256-GCM encrypted face embedding back into a number[] array in server memory.
 */
export const decryptEmbedding = (payload: EncryptedEmbedding): number[] => {
  const key = getEncryptionKey();
  const iv = Buffer.from(payload.iv, 'base64');
  const tag = Buffer.from(payload.tag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  const parsed = JSON.parse(decrypted.toString('utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error('Decrypted payload is not a valid embedding array');
  }

  return parsed;
};
