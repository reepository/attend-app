interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const store = new Map<string, RateLimitEntry>();

/**
 * Periodically clean up expired entries so the Map doesn't grow forever in memory.
 */
const cleanupExpired = (now: number) => {
  if (store.size < 1000) return;

  for (const [key, entry] of store.entries()) {
    if (now >= entry.resetAt) {
      store.delete(key);
    }
  }
};

/**
 * Checks and increments the rate limit counter for a given key (e.g. `login:${ip}`).
 *
 * @param key Unique identifier for the client + action (e.g. `login:127.0.0.1`)
 * @param maxAttempts Maximum allowed requests inside the window
 * @param windowMs Window duration in milliseconds
 */
export const checkRateLimit = (key: string, maxAttempts: number, windowMs: number) => {
  const now = Date.now();
  cleanupExpired(now);

  const existing = store.get(key);

  // First attempt or window has already expired -> start a new window
  if (!existing || now >= existing.resetAt) {
    store.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });

    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - 1),
      retryAfterSeconds: 0,
    };
  }

  if (existing.count >= maxAttempts) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  existing.count += 1;

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - existing.count),
    retryAfterSeconds: 0,
  };
};

/**
 * Resets a rate-limit key (useful after a successful login so legitimate users start clean).
 */
export const resetRateLimit = (key: string): void => {
  store.delete(key);
};
