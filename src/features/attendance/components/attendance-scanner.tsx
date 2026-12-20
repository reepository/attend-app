'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import moment from 'moment';
import type Human from '@vladmandic/human';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  CloudUpload,
  Download,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { submitAttendancePunch } from '@/features/attendance/actions/attendance';
import { calculateHaversineDistanceMeters } from '@/features/attendance/services/geo';
import {
  getLocalMuteState,
  playAttendanceCue,
  setLocalMuteState,
  unlockAudio,
  type AudioCueType,
  type AudioMode,
} from '@/lib/audio';
import { formatFullDate, formatShortDate } from '@/lib/date';
import {
  matchFace1To1,
  matchFace1ToN,
  verifyMultiFrameEmbeddings,
  type CandidateEmployeeVectors,
} from '@/lib/face';
import {
  loadAndRefreshFaceCache,
  syncFaceCache,
  type FaceCachePayload,
} from '@/lib/face-cache-db';
import {
  enqueueOfflinePunch,
  listOfflinePunches,
  removeOfflinePunch,
} from '@/lib/offline-punch-queue';
import { loadHumanConstructor } from '@/lib/load-human';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Progress } from '@/components/ui/progress';

const AUTO_VERIFY_DURATION_MS = 900;
const SAMPLE_INTERVAL_MS = 220;
const REQUIRED_SAMPLES = 4;
const KIOSK_COOLDOWN_MS = 4500;

const MIN_PIXEL_DIFF = 0.15;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export interface AttendanceScannerInitialStatus {
  state: 'CLOCKED_IN' | 'CLOCKED_OUT' | 'NOT_CLOCKED_IN' | 'NO_ACTIVE_SHIFT';
  shiftName?: string;
  clockInTime?: string;
  clockOutTime?: string;
  shiftWindow?: string;
}

export interface AttendanceScannerProps {
  mode: 'KIOSK' | 'PERSONAL';
  token: string;
  title: string;
  subtitle: string;
  officeName: string;
  geofenceEnabled: boolean;
  officeLat: number | null;
  officeLng: number | null;
  officeRadiusMeters: number;
  allowOffsite?: boolean;
  audioMode: AudioMode;
  audioVolume: number;
  initialStatus?: AttendanceScannerInitialStatus;
}

interface RecentPunch {
  id: string;
  employeeName: string;
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'DEBOUNCED' | 'QUEUED_OFFLINE';
  time: string;
  shiftName?: string;
}

interface CapturedSample {
  timestamp: number;
  embedding: number[];
  realScore: number;
  liveScore: number;
  box: [number, number, number, number];
  yaw: number;
  pitch: number;
  pixelCrop: Uint8Array;
}

type AlignmentState =
  | { kind: 'idle'; message: string }
  | { kind: 'warn'; message: string }
  | { kind: 'cooldown'; message: string }
  | { kind: 'locking'; message: string }
  | { kind: 'verifying'; message: string }
  | { kind: 'ready'; message: string };

function captureFaceGrayscaleCrop(
  video: HTMLVideoElement,
  box: [number, number, number, number],
  cropCanvas: HTMLCanvasElement
): Uint8Array {
  const size = 24;
  if (cropCanvas.width !== size) cropCanvas.width = size;
  if (cropCanvas.height !== size) cropCanvas.height = size;
  const ctx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Uint8Array(size * size);

  const [x, y, w, h] = box;
  ctx.drawImage(
    video,
    Math.max(0, x),
    Math.max(0, y),
    Math.max(1, w),
    Math.max(1, h),
    0,
    0,
    size,
    size
  );
  const imgData = ctx.getImageData(0, 0, size, size).data;
  const gray = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i += 1) {
    const idx = i * 4;
    gray[i] = Math.round(
      imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114
    );
  }
  return gray;
}

function meanAbsPixelDiff(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < a.length; i += 1) {
    total += Math.abs(a[i] - b[i]);
  }
  return total / a.length;
}

function evaluateFaceQuality(
  faces: Human['result']['face'],
  videoWidth: number,
  videoHeight: number
):
  | { ok: true; face: Human['result']['face'][number] }
  | { ok: false; kind: 'idle' | 'warn'; reason: string } {
  if (!faces || faces.length === 0) {
    return { ok: false, kind: 'idle', reason: 'Look directly at the camera' };
  }

  if (faces.length > 1) {
    const sorted = [...faces].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
    const largestArea = sorted[0].box[2] * sorted[0].box[3];
    const secondArea = sorted[1].box[2] * sorted[1].box[3];
    if (secondArea > largestArea * 0.45) {
      return { ok: false, kind: 'warn', reason: 'One person at a time' };
    }
  }

  const face = faces[0];
  const score = face.boxScore ?? face.score ?? 0;
  if (score < 0.78) {
    return { ok: false, kind: 'idle', reason: 'Improve lighting and face camera' };
  }

  const [x, y, w, h] = face.box;
  if (videoWidth > 0 && w / videoWidth < 0.16) {
    return { ok: false, kind: 'warn', reason: 'Move closer to the camera' };
  }

  const cx = (x + w / 2) / Math.max(1, videoWidth);
  const cy = (y + h / 2) / Math.max(1, videoHeight);
  if (Math.abs(cx - 0.5) > 0.28 || Math.abs(cy - 0.5) > 0.28) {
    return { ok: false, kind: 'warn', reason: 'Center your face inside the oval' };
  }

  const yaw = Math.abs(face.rotation?.angle?.yaw ?? 0);
  const pitch = Math.abs(face.rotation?.angle?.pitch ?? 0);
  if (yaw > 0.42 || pitch > 0.36) {
    return { ok: false, kind: 'warn', reason: 'Face straight toward the camera' };
  }

  return { ok: true, face };
}

export function AttendanceScanner(props: AttendanceScannerProps) {
  const isKiosk = props.mode === 'KIOSK';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const humanRef = useRef<Human | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSubmittingRef = useRef(false);
  const coordsRef = useRef<{ lat: number; lng: number; accuracy: number } | null>(null);

  // Auto-verification refs (kept in refs to avoid React re-render lag in rAF loop)
  const captureStartRef = useRef<number | null>(null);
  const lastSampleAtRef = useRef<number>(0);
  const samplesRef = useRef<CapturedSample[]>([]);
  const cooldownUntilRef = useRef<number>(0);
  const waitingForFaceExitRef = useRef<boolean>(false);
  const faceCacheRef = useRef<FaceCachePayload | null>(null);

  const [now, setNow] = useState<Date | null>(null);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cacheCount, setCacheCount] = useState<number | null>(null);
  const [syncingCache, setSyncingCache] = useState(true);
  const subscribeOnline = useCallback((cb: () => void) => {
    window.addEventListener('online', cb);
    window.addEventListener('offline', cb);
    return () => {
      window.removeEventListener('online', cb);
      window.removeEventListener('offline', cb);
    };
  }, []);
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const syncingQueueRef = useRef(false);
  const [installPrompt, setInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);
  const [status, setStatus] = useState<AttendanceScannerInitialStatus | undefined>(
    props.initialStatus
  );
  const [gpsText, setGpsText] = useState(() =>
    props.allowOffsite
      ? 'Offsite check-in is enabled for this shift.'
      : !props.geofenceEnabled
        ? 'Office geofencing is currently disabled.'
        : 'Checking location permissions...'
  );
  const [gpsBadge, setGpsBadge] = useState<{
    label: string;
    tone: 'neutral' | 'ok' | 'err';
  }>(() =>
    props.allowOffsite || !props.geofenceEnabled
      ? { label: 'Location exempt', tone: 'ok' }
      : { label: 'GPS pending', tone: 'neutral' }
  );
  const [alignment, setAlignment] = useState<AlignmentState>({
    kind: 'idle',
    message: 'Look directly at the camera',
  });
  const [verifyProgress, setVerifyProgress] = useState(0);
  const [scannerStarted, setScannerStarted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [recentPunches, setRecentPunches] = useState<RecentPunch[]>([]);
  const [resultBanner, setResultBanner] = useState<{
    variant: 'success' | 'warning' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  // Live clock
  useEffect(() => {
    const init = setTimeout(() => setNow(new Date()), 0);
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => {
      clearTimeout(init);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setMuted(getLocalMuteState()), 0);
    return () => clearTimeout(id);
  }, []);

  const flushOfflineQueue = useCallback(
    async (silent = false) => {
      if (syncingQueueRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const pending = await listOfflinePunches(props.mode);
      setQueuedCount(pending.length);
      if (pending.length === 0) return;

      syncingQueueRef.current = true;
      setSyncingQueue(true);
      let syncedCount = 0;

      try {
        for (const item of pending) {
          try {
            const { error } = await submitAttendancePunch({
              mode: item.mode,
              token: item.token,
              matchedEmployeeId: item.matchedEmployeeId,
              matchConfidence: item.matchConfidence,
              liveness: item.liveness,
              latitude: item.latitude,
              longitude: item.longitude,
              accuracyMeters: item.accuracyMeters,
              clientTimestampIso: item.clientTimestampIso,
            });
            // Remove on success or non-transient business response; keep only on network error
            if (!error || error.code !== 'TOO_MANY_REQUESTS') {
              await removeOfflinePunch(item.id);
              syncedCount += 1;
            }
          } catch {
            // Network still unavailable — stop draining and retry later
            break;
          }
        }
      } finally {
        const remaining = await listOfflinePunches(props.mode);
        setQueuedCount(remaining.length);
        syncingQueueRef.current = false;
        setSyncingQueue(false);
        if (!silent && syncedCount > 0) {
          setResultBanner({
            variant: 'success',
            title: `Synced ${syncedCount} offline ${syncedCount === 1 ? 'punch' : 'punches'}`,
            detail:
              remaining.length > 0
                ? `${remaining.length} still pending retry.`
                : 'All offline punches have been recorded on the server.',
          });
        }
      }
    },
    [props.mode]
  );

  // Auto-sync queued punches when connectivity returns
  useEffect(() => {
    if (typeof window === 'undefined') return;

    void listOfflinePunches(props.mode).then((items) => {
      setQueuedCount(items.length);
      if (items.length > 0 && navigator.onLine) {
        void flushOfflineQueue(true);
      }
    });

    const handleOnline = () => {
      void flushOfflineQueue(false);
    };

    window.addEventListener('online', handleOnline);

    const retryTimer = setInterval(() => {
      if (navigator.onLine) {
        void flushOfflineQueue(true);
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      clearInterval(retryTimer);
    };
  }, [props.mode, flushOfflineQueue]);

  // Load face embeddings from IndexedDB immediately and refresh in background
  useEffect(() => {
    let active = true;
    void loadAndRefreshFaceCache({
      mode: props.mode,
      token: props.token,
      onUpdate: (payload) => {
        if (!active) return;
        faceCacheRef.current = payload;
        setCacheCount(payload.employees.length);
      },
    })
      .catch(() => {
        // Keep existing cache if offline
      })
      .finally(() => {
        if (active) setSyncingCache(false);
      });

    return () => {
      active = false;
    };
  }, [props.mode, props.token]);

  const handleSyncFaceCache = async () => {
    setSyncingCache(true);
    try {
      const fresh = await syncFaceCache({ mode: props.mode, token: props.token });
      faceCacheRef.current = fresh;
      setCacheCount(fresh.employees.length);
    } catch (err) {
      setResultBanner({
        variant: 'error',
        title: 'Sync failed',
        detail: err instanceof Error ? err.message : 'Unable to sync enrolled faces.',
      });
    } finally {
      setSyncingCache(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Listen for browser PWA install prompt (Chrome/Edge/Android tablets)
  useEffect(() => {
    if (!isKiosk) return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        }
      );
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [isKiosk]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  useEffect(() => {
    if (!isKiosk || !resultBanner) return;
    const timer = setTimeout(() => setResultBanner(null), 7000);
    return () => clearTimeout(timer);
  }, [isKiosk, resultBanner]);

  useEffect(() => {
    if (props.allowOffsite || !props.geofenceEnabled) {
      return;
    }

    if (!('geolocation' in navigator)) {
      const id = setTimeout(() => {
        setGpsText('Geolocation is not supported in this browser.');
        setGpsBadge({ label: 'GPS error', tone: 'err' });
      }, 0);
      return () => clearTimeout(id);
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        coordsRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };

        if (props.officeLat !== null && props.officeLng !== null) {
          const dist = Math.round(
            calculateHaversineDistanceMeters(
              pos.coords.latitude,
              pos.coords.longitude,
              props.officeLat,
              props.officeLng
            )
          );
          const inside = dist <= props.officeRadiusMeters;
          setGpsText(
            inside
              ? `${dist}m from ${props.officeName} (accuracy ±${Math.round(pos.coords.accuracy)}m)`
              : `Outside office boundary (${dist}m away; max ${props.officeRadiusMeters}m)`
          );
          setGpsBadge({
            label: inside ? 'Inside zone' : 'Outside zone',
            tone: inside ? 'ok' : 'err',
          });
        }
      },
      (err) => {
        setGpsText(`Location unavailable: ${err.message}. Enable Location Services.`);
        setGpsBadge({ label: 'GPS error', tone: 'err' });
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    props.allowOffsite,
    props.geofenceEnabled,
    props.officeLat,
    props.officeLng,
    props.officeRadiusMeters,
    props.officeName,
  ]);

  const resetCaptureWindow = useCallback(() => {
    captureStartRef.current = null;
    lastSampleAtRef.current = 0;
    samplesRef.current = [];
    setVerifyProgress(0);
  }, []);

  const stopCamera = useCallback(() => {
    if (loopTimerRef.current !== null) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const ctx = overlayCanvasRef.current?.getContext('2d');
    if (ctx && overlayCanvasRef.current) {
      ctx.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
    }
    resetCaptureWindow();
    isSubmittingRef.current = false;
    cooldownUntilRef.current = 0;
    waitingForFaceExitRef.current = false;
    setScanning(false);
    setScannerStarted(false);
    setStarting(false);
    setAlignment({ kind: 'idle', message: 'Camera paused' });
  }, [resetCaptureWindow]);

  useEffect(() => {
    return () => {
      if (loopTimerRef.current !== null) clearTimeout(loopTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const getHuman = async (): Promise<Human> => {
    if (!humanRef.current) {
      const HumanCtor = await loadHumanConstructor();
      humanRef.current = new HumanCtor({
        modelBasePath: '/models/',
        cacheSensitivity: 0,
        filter: { enabled: false },
        face: {
          enabled: true,
          detector: { enabled: true, maxDetected: 3, minConfidence: 0.75 },
          mesh: { enabled: true },
          description: { enabled: true },
          antispoof: { enabled: true },
          liveness: { enabled: true },
          emotion: { enabled: false },
          iris: { enabled: false },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: false },
      });
      await humanRef.current.load();
      await humanRef.current.warmup();

      humanRef.current.draw.options.color = 'rgba(52, 211, 153, 0.35)';
      humanRef.current.draw.options.lineWidth = 0.75;
      humanRef.current.draw.options.pointSize = 1;
      humanRef.current.draw.options.drawBoxes = false;
      humanRef.current.draw.options.drawLabels = false;
      humanRef.current.draw.options.drawPoints = false;
      humanRef.current.draw.options.drawPolygons = true;
      humanRef.current.draw.options.fillPolygons = false;
      humanRef.current.draw.options.useCurves = false;
    }
    return humanRef.current;
  };

  const finalizeAndSubmitSamples = async (samples: CapturedSample[], captureDurationMs: number) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setScanning(true);
    setVerifyProgress(100);
    setAlignment({ kind: 'verifying', message: 'Verifying identity & liveness...' });

    try {
      if (samples.length < 2) {
        setResultBanner({
          variant: 'warning',
          title: 'Hold steady a moment longer',
          detail: 'Could not capture enough frames. Keep your face centered inside the oval.',
        });
        await playAttendanceCue('FACE_NOT_RECOGNIZED', {
          mode: props.audioMode,
          volume: props.audioVolume,
        });
        return;
      }

      const medianReal = median(samples.map((s) => s.realScore));
      const medianLive = median(samples.map((s) => s.liveScore));

      // Compute natural micro-motion across captured frames
      const videoW = Math.max(1, videoRef.current?.videoWidth ?? 640);
      const videoH = Math.max(1, videoRef.current?.videoHeight ?? 480);
      let motionDelta = 0;
      for (let i = 1; i < samples.length; i += 1) {
        const prev = samples[i - 1];
        const curr = samples[i];
        const dx = Math.abs(curr.box[0] - prev.box[0]) / videoW;
        const dy = Math.abs(curr.box[1] - prev.box[1]) / videoH;
        const dYaw = Math.abs(curr.yaw - prev.yaw);
        const dPitch = Math.abs(curr.pitch - prev.pitch);
        motionDelta += dx + dy + dYaw + dPitch;
      }

      // Pixel-level frozen-frame check (catches virtual cameras / static image injection)
      const pixelDiff = meanAbsPixelDiff(
        samples[0].pixelCrop,
        samples[samples.length - 1].pixelCrop
      );

      if (pixelDiff < MIN_PIXEL_DIFF) {
        setResultBanner({
          variant: 'error',
          title: 'Static image detected',
          detail: 'Frozen video or static photo detected. Please present a live face.',
        });
        await playAttendanceCue('LIVENESS_FAILED', {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: 'Static image detected. Please use your live face.',
        });
        return;
      }

      // Local multi-frame consistency check (< 1ms in browser)
      const multiFrame = verifyMultiFrameEmbeddings(samples.slice(0, 5).map((s) => s.embedding));
      if (!multiFrame.valid) {
        setResultBanner({
          variant: 'warning',
          title:
            multiFrame.reason === 'FROZEN_FRAMES'
              ? 'Static image detected'
              : 'Face changed during scan',
          detail:
            multiFrame.reason === 'FROZEN_FRAMES'
              ? 'Please present a live face to the camera.'
              : 'Hold steady inside the oval and try again.',
        });
        await playAttendanceCue('LIVENESS_FAILED', {
          mode: props.audioMode,
          volume: props.audioVolume,
        });
        return;
      }

      // Ensure local IndexedDB face cache is loaded
      let cache = faceCacheRef.current;
      if (!cache) {
        try {
          cache = await syncFaceCache({ mode: props.mode, token: props.token });
          faceCacheRef.current = cache;
          setCacheCount(cache.employees.length);
        } catch (err) {
          setResultBanner({
            variant: 'error',
            title: 'Face database unavailable',
            detail: err instanceof Error ? err.message : 'Unable to load enrolled faces.',
          });
          return;
        }
      }

      if (cache.employees.length === 0) {
        setResultBanner({
          variant: 'warning',
          title: 'No enrolled faces',
          detail: 'Enroll employee face data in the admin panel first.',
        });
        await playAttendanceCue('FACE_NOT_RECOGNIZED', {
          mode: props.audioMode,
          volume: props.audioVolume,
        });
        return;
      }

      const similarityThreshold = cache.thresholds.similarity;
      const marginThreshold = cache.thresholds.margin;
      const perFrameFloor = Math.max(0.5, similarityThreshold - 0.05);

      let matchedEmployeeId: number | null = null;
      let matchedEmployeeName = 'Employee';
      let bestScore = -1;

      if (props.mode === 'PERSONAL') {
        const emp = cache.employees[0];
        const m1 = matchFace1To1(multiFrame.averageVector, emp.vectors, similarityThreshold);
        const allMatch =
          m1.matched &&
          multiFrame.normalizedVectors.every(
            (vec) => matchFace1To1(vec, emp.vectors, perFrameFloor).matched
          );
        if (!allMatch) {
          setResultBanner({
            variant: 'error',
            title: 'Face not recognized',
            detail: 'Please look directly at the camera in good lighting and retry.',
          });
          await playAttendanceCue('FACE_NOT_RECOGNIZED', {
            mode: props.audioMode,
            volume: props.audioVolume,
            spokenMessage: 'Face not recognized, please try again.',
          });
          return;
        }
        matchedEmployeeId = emp.id;
        matchedEmployeeName = emp.name;
        bestScore = m1.bestScore;
      } else {
        const candidates: CandidateEmployeeVectors[] = cache.employees.map((e) => ({
          employeeId: e.id,
          vectors: e.vectors,
        }));
        const mN = matchFace1ToN(
          multiFrame.averageVector,
          candidates,
          similarityThreshold,
          marginThreshold
        );
        if (!mN.matched || mN.employeeId === null) {
          const isAmbiguous = mN.reason === 'AMBIGUOUS_MARGIN';
          setResultBanner({
            variant: 'warning',
            title: isAmbiguous ? 'Ambiguous face match' : 'Face not recognized',
            detail: isAmbiguous
              ? 'Please step forward alone and look directly at the camera.'
              : 'Face not recognized. Please try again or contact an admin.',
          });
          await playAttendanceCue(isAmbiguous ? 'AMBIGUOUS_FACE' : 'FACE_NOT_RECOGNIZED', {
            mode: props.audioMode,
            volume: props.audioVolume,
            spokenMessage: isAmbiguous
              ? 'Ambiguous match, please step forward alone.'
              : 'Face not recognized, please try again.',
          });
          return;
        }

        const matchedEmp = cache.employees.find((e) => e.id === mN.employeeId);
        const allFramesMatch =
          matchedEmp &&
          multiFrame.normalizedVectors.every(
            (vec) => matchFace1To1(vec, matchedEmp.vectors, perFrameFloor).matched
          );

        if (!allFramesMatch) {
          setResultBanner({
            variant: 'warning',
            title: 'Inconsistent scan',
            detail: 'Hold steady in front of the camera and try again.',
          });
          await playAttendanceCue('FACE_NOT_RECOGNIZED', {
            mode: props.audioMode,
            volume: props.audioVolume,
          });
          return;
        }

        matchedEmployeeId = mN.employeeId;
        matchedEmployeeName = matchedEmp.name;
        bestScore = mN.bestScore;
      }

      const punchPayload = {
        mode: props.mode,
        token: props.token,
        matchedEmployeeId,
        matchConfidence: Number(bestScore.toFixed(4)),
        liveness: {
          realScore: Number(medianReal.toFixed(4)),
          liveScore: Number(medianLive.toFixed(4)),
          frameCount: samples.length,
          captureDurationMs: Math.round(captureDurationMs),
          motionDelta: Number(motionDelta.toFixed(5)),
        },
        latitude: coordsRef.current?.lat ?? null,
        longitude: coordsRef.current?.lng ?? null,
        accuracyMeters: coordsRef.current?.accuracy ?? null,
      };

      const queueForOfflineSync = async () => {
        const nowIso = new Date().toISOString();
        const localTime = moment(nowIso).format('HH:mm');
        await enqueueOfflinePunch({
          id: `${Date.now()}-${matchedEmployeeId}`,
          ...punchPayload,
          employeeName: matchedEmployeeName,
          clientTimestampIso: nowIso,
          queuedAtIso: nowIso,
        });
        const pending = await listOfflinePunches(props.mode);
        setQueuedCount(pending.length);
        setResultBanner({
          variant: 'warning',
          title: `Saved offline — ${matchedEmployeeName} (${localTime})`,
          detail:
            'No internet connection. Your punch is queued locally and will sync automatically when back online.',
        });
        if (isKiosk) {
          setRecentPunches((prev) =>
            [
              {
                id: `${Date.now()}-${matchedEmployeeName}`,
                employeeName: matchedEmployeeName,
                action: 'QUEUED_OFFLINE' as const,
                time: localTime,
              },
              ...prev,
            ].slice(0, 4)
          );
        }
        await playAttendanceCue('CLOCK_IN_ON_TIME', {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: `Saved offline for ${matchedEmployeeName}.`,
        });
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueForOfflineSync();
        return;
      }

      let data;
      let error;
      try {
        const res = await submitAttendancePunch(punchPayload);
        data = res.data;
        error = res.error;
      } catch {
        // Network failure during submission — queue offline instead of losing the punch
        await queueForOfflineSync();
        return;
      }

      if (error || !data) {
        setResultBanner({
          variant: 'error',
          title: 'Verification error',
          detail: error?.message ?? 'Unknown error',
        });
        await playAttendanceCue('SYSTEM_ERROR', {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: 'System error, please try again.',
        });
        return;
      }

      const cue = data.cueType as AudioCueType;
      if (data.ok) {
        const empName = data.employeeName ?? 'Employee';
        const serverTime = data.timestamp
          ? new Date(data.timestamp).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';

        let title = empName;
        let variant: 'success' | 'warning' = 'success';

        if (data.action === 'CLOCK_IN') {
          title = `Clocked in — ${empName}${serverTime ? ` (${serverTime})` : ''}`;
        } else if (data.action === 'CLOCK_OUT') {
          title = `Clocked out — ${empName}${serverTime ? ` (${serverTime})` : ''}`;
        } else if (data.action === 'DEBOUNCED') {
          title = `Already recorded — ${empName}`;
          variant = 'warning';
        }

        const distText =
          data.distanceMeters !== null && data.distanceMeters !== undefined
            ? ` • ${data.distanceMeters}m from office`
            : '';
        setResultBanner({ variant, title, detail: `${data.message}${distText}` });

        if (
          isKiosk &&
          (data.action === 'CLOCK_IN' || data.action === 'CLOCK_OUT' || data.action === 'DEBOUNCED')
        ) {
          const action = data.action;
          setRecentPunches((prev) =>
            [
              {
                id: `${Date.now()}-${empName}`,
                employeeName: empName,
                action,
                time: serverTime || moment().format('HH:mm'),
                shiftName: data.shiftName,
              },
              ...prev,
            ].slice(0, 4)
          );
        }

        if (status) {
          if (data.action === 'CLOCK_IN') {
            setStatus({
              state: 'CLOCKED_IN',
              shiftName: data.shiftName ?? 'Active Shift',
              clockInTime: serverTime,
            });
          } else if (data.action === 'CLOCK_OUT') {
            setStatus({
              state: 'CLOCKED_OUT',
              shiftName: data.shiftName ?? 'Shift',
              clockInTime: status.clockInTime,
              clockOutTime: serverTime,
            });
          }
        }

        await playAttendanceCue(cue, {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: data.message,
        });
      } else {
        setResultBanner({
          variant: 'error',
          title: 'Verification failed',
          detail: data.message,
        });
        await playAttendanceCue(cue, {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: data.message,
        });
      }
    } finally {
      resetCaptureWindow();
      isSubmittingRef.current = false;
      setScanning(false);
      if (isKiosk) {
        cooldownUntilRef.current = performance.now() + KIOSK_COOLDOWN_MS;
        waitingForFaceExitRef.current = true;
        setAlignment({ kind: 'cooldown', message: 'Done · Ready for next person shortly' });
      } else {
        setAlignment({ kind: 'idle', message: 'Ready for next scan' });
      }
    }
  };

  const startMeshOverlayLoop = () => {
    if (loopTimerRef.current !== null) clearTimeout(loopTimerRef.current);
    if (!cropCanvasRef.current) {
      cropCanvasRef.current = document.createElement('canvas');
    }

    const scheduleNext = () => {
      if (mediaStreamRef.current) {
        loopTimerRef.current = setTimeout(() => {
          void renderFrame();
        }, 70);
      }
    };

    const renderFrame = async () => {
      const videoEl = videoRef.current;
      const overlayCanvas = overlayCanvasRef.current;
      if (!mediaStreamRef.current || !videoEl || !overlayCanvas) return;

      if (!isSubmittingRef.current && videoEl.readyState >= 2) {
        const vw = videoEl.videoWidth || 640;
        const vh = videoEl.videoHeight || 480;
        if (overlayCanvas.width !== vw || overlayCanvas.height !== vh) {
          overlayCanvas.width = vw;
          overlayCanvas.height = vh;
        }

        try {
          const human = await getHuman();
          const nowTs = performance.now();

          const inCaptureWindow = isKiosk && captureStartRef.current !== null;
          const needSample =
            inCaptureWindow &&
            samplesRef.current.length < REQUIRED_SAMPLES &&
            nowTs - lastSampleAtRef.current >= SAMPLE_INTERVAL_MS;

          // Avoid per-frame config mutation in Human (prevents TFJS WebGL shader/tensor churn)
          const result = await human.detect(videoEl);

          const ctx = overlayCanvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
            if (result.face && result.face.length > 0) {
              await human.draw.face(overlayCanvas, result.face);
            }
          }

          const quality = evaluateFaceQuality(result.face, vw, vh);

          // Kiosk cooldown handling so the same person isn't re-scanned immediately
          if (isKiosk) {
            if (!quality.ok && quality.kind === 'idle') {
              waitingForFaceExitRef.current = false;
            }
            if (nowTs < cooldownUntilRef.current) {
              resetCaptureWindow();
              setAlignment({
                kind: 'cooldown',
                message: 'Please step back · Ready shortly',
              });
              scheduleNext();
              return;
            }
            if (waitingForFaceExitRef.current) {
              resetCaptureWindow();
              setAlignment({
                kind: 'cooldown',
                message: 'Step away to reset for next check-in',
              });
              scheduleNext();
              return;
            }
          }

          if (!quality.ok) {
            resetCaptureWindow();
            setAlignment({ kind: quality.kind, message: quality.reason });
          } else if (!isKiosk) {
            setAlignment({ kind: 'ready', message: 'Face aligned · Ready' });
          } else {
            // Kiosk hands-free 1.5s auto-verification
            if (captureStartRef.current === null) {
              captureStartRef.current = nowTs;
              lastSampleAtRef.current = 0;
              samplesRef.current = [];
            }

            const elapsed = nowTs - captureStartRef.current;
            const pct = Math.min(100, Math.round((elapsed / AUTO_VERIFY_DURATION_MS) * 100));
            setVerifyProgress(pct);
            setAlignment({
              kind: 'locking',
              message: 'Hold steady · Verifying automatically...',
            });

            if (
              needSample &&
              quality.face.embedding &&
              quality.face.embedding.length > 0 &&
              cropCanvasRef.current
            ) {
              // Capture against the first sample's fixed box so natural micro-motion isn't canceled out
              const fixedBox = samplesRef.current[0]?.box ?? quality.face.box;
              lastSampleAtRef.current = nowTs;
              samplesRef.current.push({
                timestamp: nowTs,
                embedding: Array.from(quality.face.embedding),
                realScore: quality.face.real ?? 0,
                liveScore: quality.face.live ?? 0,
                box: quality.face.box,
                yaw: quality.face.rotation?.angle?.yaw ?? 0,
                pitch: quality.face.rotation?.angle?.pitch ?? 0,
                pixelCrop: captureFaceGrayscaleCrop(videoEl, fixedBox, cropCanvasRef.current),
              });
            }

            if (elapsed >= AUTO_VERIFY_DURATION_MS && samplesRef.current.length >= 2) {
              const captured = [...samplesRef.current];
              await finalizeAndSubmitSamples(captured, elapsed);
            }
          }
        } catch {
          // Ignore transient frame errors
        }
      }

      scheduleNext();
    };

    void renderFrame();
  };

  const handleToggleMute = async () => {
    const nextMuted = !muted;
    setLocalMuteState(nextMuted);
    setMuted(nextMuted);
    if (!nextMuted) await unlockAudio();
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (containerRef.current ?? document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by browser policy
    }
  };

  const handleStartScanner = async () => {
    await unlockAudio();
    setStarting(true);
    setResultBanner(null);

    try {
      const [, stream] = await Promise.all([
        getHuman(),
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        }),
      ]);

      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      startMeshOverlayLoop();
      setScannerStarted(true);
      setStarting(false);
      setAlignment({
        kind: 'idle',
        message: isKiosk
          ? 'Look directly at the camera to check in automatically'
          : 'Look directly at the camera, then tap Verify',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access webcam.';
      setResultBanner({ variant: 'error', title: 'Camera error', detail: msg });
      await playAttendanceCue('SYSTEM_ERROR', {
        mode: props.audioMode,
        volume: props.audioVolume,
        spokenMessage: 'Camera error, please check permissions.',
      });
      setStarting(false);
    }
  };

  // Manual trigger for Personal Check-In mode (uses the exact same strict 1.5s 3-sample pipeline)
  const handleManualScan = async () => {
    if (isSubmittingRef.current || !videoRef.current || !mediaStreamRef.current) return;
    isSubmittingRef.current = true;
    setScanning(true);
    await unlockAudio();

    if (!cropCanvasRef.current) {
      cropCanvasRef.current = document.createElement('canvas');
    }

    try {
      const human = await getHuman();
      const videoEl = videoRef.current;
      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 480;
      const startedAt = performance.now();
      const collected: CapturedSample[] = [];

      setAlignment({ kind: 'locking', message: 'Hold steady & blink slightly...' });

      for (let i = 0; i < REQUIRED_SAMPLES; i += 1) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, SAMPLE_INTERVAL_MS));
        }
        setVerifyProgress(Math.round(((i + 1) / REQUIRED_SAMPLES) * 90));

        const res = await human.detect(videoEl);
        const quality = evaluateFaceQuality(res.face, vw, vh);
        if (!quality.ok) {
          setResultBanner({
            variant: 'warning',
            title: 'Verification interrupted',
            detail: quality.reason,
          });
          await playAttendanceCue('FACE_NOT_RECOGNIZED', {
            mode: props.audioMode,
            volume: props.audioVolume,
          });
          isSubmittingRef.current = false;
          setScanning(false);
          setVerifyProgress(0);
          return;
        }
        if (quality.face.embedding && quality.face.embedding.length > 0) {
          const fixedBox = collected[0]?.box ?? quality.face.box;
          collected.push({
            timestamp: performance.now(),
            embedding: Array.from(quality.face.embedding),
            realScore: quality.face.real ?? 0,
            liveScore: quality.face.live ?? 0,
            box: quality.face.box,
            yaw: quality.face.rotation?.angle?.yaw ?? 0,
            pitch: quality.face.rotation?.angle?.pitch ?? 0,
            pixelCrop: captureFaceGrayscaleCrop(videoEl, fixedBox, cropCanvasRef.current),
          });
        }
      }

      isSubmittingRef.current = false;
      await finalizeAndSubmitSamples(collected, performance.now() - startedAt);
    } catch {
      isSubmittingRef.current = false;
      setScanning(false);
      setVerifyProgress(0);
    }
  };

  const initState = status?.state;
  const scanButtonLabel =
    initState === 'CLOCKED_IN'
      ? 'Verify face & clock out'
      : initState === 'NOT_CLOCKED_IN'
        ? 'Verify face & clock in'
        : 'Verify face & clock in / out';

  return (
    <div
      ref={containerRef}
      className={cn(
        'mx-auto w-full max-w-2xl space-y-4',
        isFullscreen && 'flex min-h-svh max-w-3xl flex-col justify-center bg-background p-6'
      )}
    >
      <Card>
        <CardHeader className="block space-y-3 border-b">
          {/* Top Utility Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1">
                <ShieldCheck className="size-3.5" />
                <span>{isKiosk ? 'Shared kiosk' : 'Personal'}</span>
              </Badge>
              <Badge variant="outline" className="gap-1 text-muted-foreground">
                <MapPin className="size-3.5" />
                <span className="truncate">{props.officeName}</span>
              </Badge>
              {!isOnline && (
                <Badge variant="destructive" className="gap-1">
                  <WifiOff className="size-3.5" />
                  <span>Offline</span>
                </Badge>
              )}
              {queuedCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!isOnline || syncingQueue}
                  onClick={() => void flushOfflineQueue(false)}
                  className="gap-1 tabular-nums"
                >
                  <CloudUpload className="size-3.5" />
                  <span>
                    {syncingQueue ? 'Syncing...' : `${queuedCount} queued`}
                  </span>
                </Button>
              )}
            </div>

            <ButtonGroup className="shrink-0">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute audio feedback' : 'Mute audio feedback'}
                title={muted ? 'Muted' : 'Sound on'}
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </Button>

              {isKiosk && (
                <>
                  {installPrompt && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => void handleInstallPwa()}
                      aria-label="Install kiosk app"
                      title="Install kiosk app"
                    >
                      <Download className="size-4" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => void handleSyncFaceCache()}
                    disabled={syncingCache}
                    aria-label="Sync enrolled faces"
                    title={
                      cacheCount !== null
                        ? `Sync faces (${cacheCount} cached locally)`
                        : 'Sync enrolled faces'
                    }
                  >
                    <RefreshCw className={cn('size-4', syncingCache && 'animate-spin')} />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleToggleFullscreen}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="size-4" />
                    ) : (
                      <Maximize2 className="size-4" />
                    )}
                  </Button>
                </>
              )}
            </ButtonGroup>
          </div>

          {/* Identity + Live Clock Row */}
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="truncate text-lg font-semibold tracking-tight">
                {props.title}
              </CardTitle>
              <CardDescription className="truncate text-xs">{props.subtitle}</CardDescription>
            </div>

            <div className="shrink-0 text-right">
              <div className="text-lg font-semibold tracking-tight text-foreground tabular-nums sm:text-xl">
                {now ? moment(now).format('HH:mm:ss') : '--:--:--'}
              </div>
              <div className="text-xs text-muted-foreground">
                <span className="sm:hidden">{now ? formatShortDate(now) : '\u00A0'}</span>
                <span className="hidden sm:inline">{now ? formatFullDate(now) : '\u00A0'}</span>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {/* Compact Single-Line Status Strip */}
          <div className="divide-y divide-border rounded-lg border border-border bg-muted/40">
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm">
              <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <MapPin className="size-3.5 shrink-0 sm:size-4" />
                <span className="truncate">{gpsText}</span>
              </div>
              <Badge
                variant={
                  gpsBadge.tone === 'ok'
                    ? 'secondary'
                    : gpsBadge.tone === 'err'
                      ? 'destructive'
                      : 'outline'
                }
                className="shrink-0"
              >
                {gpsBadge.label}
              </Badge>
            </div>

            {status && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm">
                <div className="flex min-w-0 items-center gap-2 text-foreground">
                  <Clock className="size-3.5 shrink-0 text-muted-foreground sm:size-4" />
                  <span className="truncate font-medium">
                    {initState === 'CLOCKED_IN' &&
                      `${status.shiftName} · In ${status.clockInTime}`}
                    {initState === 'CLOCKED_OUT' &&
                      `${status.shiftName} · ${status.clockInTime ?? '—'}–${status.clockOutTime ?? '—'}`}
                    {initState === 'NOT_CLOCKED_IN' &&
                      `${status.shiftName} (${status.shiftWindow})`}
                    {initState === 'NO_ACTIVE_SHIFT' && 'No active shift right now'}
                  </span>
                </div>
                <Badge
                  variant={
                    initState === 'CLOCKED_OUT' || initState === 'CLOCKED_IN'
                      ? 'default'
                      : 'outline'
                  }
                  className="shrink-0"
                >
                  {initState === 'CLOCKED_IN' && 'Clocked in'}
                  {initState === 'CLOCKED_OUT' && 'Completed'}
                  {initState === 'NOT_CLOCKED_IN' && 'Not checked in'}
                  {initState === 'NO_ACTIVE_SHIFT' && 'No shift'}
                </Badge>
              </div>
            )}
          </div>

          {/* Feedback Banner */}
          {resultBanner && (
            <Banner
              variant={resultBanner.variant === 'error' ? 'destructive' : 'default'}
              onClose={() => setResultBanner(null)}
            >
              {resultBanner.variant === 'success' ? (
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
              ) : resultBanner.variant === 'warning' ? (
                <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <AlertCircle className="size-4" />
              )}
              <BannerTitle>{resultBanner.title}</BannerTitle>
              <BannerDescription>{resultBanner.detail}</BannerDescription>
            </Banner>
          )}

          {/* Camera Viewport */}
          <div
            className={cn(
              'relative aspect-4/3 w-full overflow-hidden rounded-lg border border-border sm:aspect-video',
              scannerStarted ? 'bg-zinc-950' : 'bg-muted/40'
            )}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={cn(
                'h-full w-full object-cover -scale-x-100',
                !scannerStarted && 'opacity-0'
              )}
            />

            <canvas
              ref={overlayCanvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover -scale-x-100"
            />

            {/* Standby State */}
            {!scannerStarted && (
              <div className="absolute inset-0 flex items-center justify-center p-6">
                <Empty className="border-0 p-0">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      {starting ? <Loader2 className="animate-spin" /> : <ScanFace />}
                    </EmptyMedia>
                    <EmptyTitle>
                      {starting ? 'Loading anti-spoof & face models...' : 'Camera on standby'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {isKiosk
                        ? 'Activate the camera once. Employees only need to look at the camera to verify automatically.'
                        : 'Start your camera to verify your live face and record attendance.'}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            )}

            {/* Live Framing Guide */}
            {scannerStarted && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-5">
                  <div
                    className={cn(
                      'h-[62%] aspect-3/4 rounded-[50%] border-2 transition-colors duration-200',
                      alignment.kind === 'verifying'
                        ? 'border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]'
                        : alignment.kind === 'locking' || alignment.kind === 'ready'
                          ? 'border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]'
                          : alignment.kind === 'warn'
                            ? 'border-amber-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]'
                            : 'border-white/40 border-dashed shadow-[0_0_0_9999px_rgba(0,0,0,0.34)]'
                    )}
                  />
                </div>

                {/* Top Live Status Pill */}
                <div className="pointer-events-none absolute top-2.5 inset-x-3 flex justify-center">
                  <div
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap backdrop-blur-md',
                      alignment.kind === 'locking' || alignment.kind === 'ready'
                        ? 'border-emerald-400/40 bg-emerald-950/80 text-emerald-100'
                        : alignment.kind === 'warn'
                          ? 'border-amber-400/40 bg-amber-950/80 text-amber-100'
                          : alignment.kind === 'verifying'
                            ? 'border-white/30 bg-black/80 text-white'
                            : 'border-white/15 bg-black/70 text-white/90'
                    )}
                  >
                    {alignment.kind === 'verifying' || alignment.kind === 'locking' ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin" />
                    ) : alignment.kind === 'warn' ? (
                      <Users className="size-3.5 shrink-0" />
                    ) : (
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          alignment.kind === 'ready' ? 'bg-emerald-400' : 'bg-white/50'
                        )}
                      />
                    )}
                    <span className="truncate">{alignment.message}</span>
                  </div>
                </div>

                {/* Bottom Auto-Verify Progress HUD */}
                {(verifyProgress > 0 || scanning) && (
                  <div className="absolute inset-x-3 bottom-3 space-y-1.5 rounded-md border border-white/10 bg-black/75 px-3 py-2 text-white backdrop-blur-md">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white/90">
                        {scanning
                          ? 'Verifying live face & anti-spoofing...'
                          : 'Hold still · Auto-verifying'}
                      </span>
                      <span className="text-white/75 tabular-nums">{verifyProgress}%</span>
                    </div>
                    <Progress value={verifyProgress} className="gap-0" />
                  </div>
                )}
              </>
            )}
          </div>
        </CardContent>

        <CardFooter className="flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0" />
            <span>
              {isKiosk && scannerStarted
                ? 'Auto-verify active · Anti-spoofing & liveness on'
                : 'Anti-spoofing & liveness active'}
            </span>
          </div>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            {!scannerStarted ? (
              <Button
                type="button"
                disabled={starting}
                onClick={handleStartScanner}
                className="w-full sm:w-auto"
              >
                {starting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Starting...</span>
                  </>
                ) : (
                  <>
                    <Camera className="size-4" />
                    <span>{isKiosk ? 'Activate kiosk camera' : 'Start camera'}</span>
                  </>
                )}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={stopCamera} disabled={scanning}>
                  <CameraOff className="size-4" />
                  <span>Stop</span>
                </Button>

                {!isKiosk && (
                  <Button
                    type="button"
                    disabled={scanning}
                    onClick={handleManualScan}
                    className="flex-1 sm:flex-none"
                  >
                    {scanning ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <>
                        <ScanFace className="size-4" />
                        <span>{scanButtonLabel}</span>
                      </>
                    )}
                  </Button>
                )}
              </>
            )}
          </div>
        </CardFooter>
      </Card>

      {/* Kiosk Recent Activity (session-only) */}
      {isKiosk && recentPunches.length > 0 && (
        <Card size="sm">
          <CardHeader className="border-b">
            <CardTitle>Recent punches</CardTitle>
            <CardAction>
              <Badge variant="outline" className="tabular-nums">
                {recentPunches.length} recorded
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {recentPunches.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0 text-sm"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate font-medium text-foreground">{item.employeeName}</span>
                  {item.shiftName && (
                    <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                      · {item.shiftName}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge
                    variant={
                      item.action === 'DEBOUNCED' || item.action === 'QUEUED_OFFLINE'
                        ? 'outline'
                        : 'secondary'
                    }
                  >
                    {item.action === 'CLOCK_IN'
                      ? 'Clocked in'
                      : item.action === 'CLOCK_OUT'
                        ? 'Clocked out'
                        : item.action === 'QUEUED_OFFLINE'
                          ? 'Queued offline'
                          : 'Already recorded'}
                  </Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">{item.time}</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
