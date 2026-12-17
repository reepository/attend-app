'use client';

export interface CachedFaceEmployee {
  id: number;
  employeeCode: string;
  name: string;
  vectors: number[][];
}

export interface CachedFaceThresholds {
  similarity: number;
  margin: number;
  minAntispoof: number;
  minLiveness: number;
  spoofPolicy: 'STRICT_BLOCK' | 'ALLOW_AND_FLAG';
}

export interface FaceCachePayload {
  modelVersion: string;
  syncedAt: string;
  thresholds: CachedFaceThresholds;
  employees: CachedFaceEmployee[];
}

const DB_NAME = 'attendance-face-cache-v1';
const STORE_NAME = 'catalogs';
const DB_VERSION = 1;

function openFaceCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function readFaceCache(cacheKey: string): Promise<FaceCachePayload | null> {
  try {
    const db = await openFaceCacheDb();
    return await new Promise<FaceCachePayload | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => resolve((req.result as FaceCachePayload | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function writeFaceCache(
  cacheKey: string,
  payload: FaceCachePayload
): Promise<void> {
  try {
    const db = await openFaceCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, cacheKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore IndexedDB quota/private-mode errors; caller still has in-memory payload
  }
}

export async function syncFaceCache(params: {
  mode: 'ADMIN' | 'KIOSK' | 'PERSONAL';
  token?: string;
}): Promise<FaceCachePayload> {
  const qs = new URLSearchParams({ mode: params.mode });
  if (params.token) qs.set('token', params.token);

  const res = await fetch(`/api/attendance/face-cache?${qs.toString()}`, {
    method: 'GET',
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to sync face catalog (${res.status})`);
  }

  const payload = (await res.json()) as FaceCachePayload;
  const cacheKey =
    params.mode === 'PERSONAL'
      ? `personal:${params.token ?? ''}`
      : params.mode.toLowerCase();

  await writeFaceCache(cacheKey, payload);
  return payload;
}

export async function loadAndRefreshFaceCache(params: {
  mode: 'ADMIN' | 'KIOSK' | 'PERSONAL';
  token?: string;
  onUpdate: (payload: FaceCachePayload, fromNetwork: boolean) => void;
}): Promise<FaceCachePayload> {
  const cacheKey =
    params.mode === 'PERSONAL'
      ? `personal:${params.token ?? ''}`
      : params.mode.toLowerCase();

  const cached = await readFaceCache(cacheKey);
  if (cached) {
    params.onUpdate(cached, false);
  }

  try {
    const fresh = await syncFaceCache(params);
    params.onUpdate(fresh, true);
    return fresh;
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
}

