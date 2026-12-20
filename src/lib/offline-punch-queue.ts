'use client';

export interface QueuedOfflinePunch {
  id: string;
  mode: 'KIOSK' | 'PERSONAL';
  token: string;
  matchedEmployeeId: number;
  employeeName: string;
  matchConfidence: number;
  liveness: {
    realScore: number;
    liveScore: number;
    frameCount: number;
    captureDurationMs: number;
    motionDelta: number;
  };
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  clientTimestampIso: string;
  queuedAtIso: string;
}

const DB_NAME = 'attendance-offline-queue-v1';
const STORE_NAME = 'pendingPunches';
const DB_VERSION = 1;

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open offline queue DB'));
  });
}

export async function enqueueOfflinePunch(punch: QueuedOfflinePunch): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(punch);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to queue offline punch'));
    };
  });
}

export async function listOfflinePunches(mode?: 'KIOSK' | 'PERSONAL'): Promise<QueuedOfflinePunch[]> {
  try {
    const db = await openQueueDb();
    const rows = await new Promise<QueuedOfflinePunch[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as QueuedOfflinePunch[] | undefined) ?? []);
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
    });
    const filtered = mode ? rows.filter((r) => r.mode === mode) : rows;
    return filtered.sort((a, b) => a.clientTimestampIso.localeCompare(b.clientTimestampIso));
  } catch {
    return [];
  }
}

export async function removeOfflinePunch(id: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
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
    // Ignore IDB cleanup error
  }
}

