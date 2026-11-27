import { adminSessionTable, adminTable } from '@/db/schema';
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

import { db } from '@/db';
import { eq } from 'drizzle-orm';

const scryptAsync = promisify(scrypt);

export const SESSION_COOKIE_NAME = 'admin_session';
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const TOKEN_LENGTH = 32; // 256-bit

/**
 * Hashes a password using scrypt.
 */
export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derivedKey.toString('hex')}`;
};

/**
 * Verifies a password against a hash using scrypt.
 */
export const verifyHash = async (password: string, hash: string): Promise<boolean> => {
  const [salt, key] = hash.split(':');
  if (!salt || !key) return false;

  const keyBuffer = Buffer.from(key, 'hex');
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;

  // prevent quitting because corrupted buffer
  if (keyBuffer.length !== derivedKey.length) return false;

  return timingSafeEqual(keyBuffer, derivedKey);
};

/**
 * Generates a cryptographically secure random hex token (default 32 bytes = 64 hex chars).
 */
export const generateToken = (byteLength: number = 32): string => {
  return randomBytes(byteLength).toString('hex');
};

/**
 * Secures a plain-text token using scrypt for secure storage.
 */
export const hashToken = (token: string): string => {
  return createHash('sha256').update(token).digest('hex');
};

/**
 * Verifies a token against a hash using SHA256 in constant time to prevent timing attacks.
 */
export const verifyTimingSafeToken = (input: string, expected: string): boolean => {
  if (!input || !expected) return false;

  const inputHash = createHash('sha256').update(input).digest();
  const expectedHash = createHash('sha256').update(expected).digest();

  return timingSafeEqual(inputHash, expectedHash);
};

/**
 * Creates a new admin session.
 */
export const createAdminSession = async (
  adminId: number,
  sessionVersion: number,
  userAgent: string | null
) => {
  const token = generateToken(TOKEN_LENGTH);
  const sessionId = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.insert(adminSessionTable).values({
    id: sessionId,
    adminId,
    sessionVersion,
    userAgent: userAgent ?? null,
    expiresAt,
  });

  return { token, expiresAt };
};

/**
 * Validates a raw token and returns the associated session if valid.
 */
export const validateAdminSession = async (rawToken: string) => {
  if (!rawToken) return null;

  const sessionId = hashToken(rawToken);

  const [record] = await db
    .select({
      session: adminSessionTable,
      admin: {
        id: adminTable.id,
        email: adminTable.email,
        name: adminTable.name,
        role: adminTable.role,
        isActive: adminTable.isActive,
        sessionVersion: adminTable.sessionVersion,
      },
    })
    .from(adminSessionTable)
    .innerJoin(adminTable, eq(adminSessionTable.adminId, adminTable.id))
    .where(eq(adminSessionTable.id, sessionId))
    .limit(1);

  if (!record) return null;

  const { session, admin } = record;
  const isExpired = session.expiresAt.getTime() <= Date.now();
  const isVersionMismatch = session.sessionVersion !== admin?.sessionVersion;

  if (isExpired || !admin?.isActive || isVersionMismatch) {
    await db.delete(adminSessionTable).where(eq(adminSessionTable.id, sessionId));
    return null;
  }

  return admin;
};

/**
 * Deletes a specific admin session.
 */
export const deleteAdminSession = async (rawToken: string) => {
  if (!rawToken) return;

  const sessionId = hashToken(rawToken);

  await db.delete(adminSessionTable).where(eq(adminSessionTable.id, sessionId));
};
