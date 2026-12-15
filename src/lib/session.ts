import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { SESSION_COOKIE_NAME, validateAdminSession } from '@/lib/auth';

export type SessionAdmin = NonNullable<Awaited<ReturnType<typeof validateAdminSession>>>;

export const getCurrentAdmin = cache(async (): Promise<SessionAdmin | null> => {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  return validateAdminSession(rawToken);
});

export async function getRequestClientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return h.get('x-real-ip')?.trim() || 'unknown';
}

export async function getRequestUserAgent(): Promise<string | null> {
  const h = await headers();
  return h.get('user-agent');
}

