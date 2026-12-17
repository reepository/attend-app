'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import moment from 'moment';
import type Human from '@vladmandic/human';
import {
  Activity,
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlaskConical,
  Gauge,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type { FaceTestCandidateScore, FaceTestResult } from '@/features/attendance/actions/attendance';
import { cosineSimilarity, normalizeVector } from '@/lib/face';
import {
  loadAndRefreshFaceCache,
  syncFaceCache,
  type FaceCachePayload,
} from '@/lib/face-cache-db';
import { loadHumanConstructor } from '@/lib/load-human';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface LiveTelemetry {
  faceCount: number;
  inferenceMs: number;
  fps: number;
  numTensors: number;
  boxScore: number;
  realScore: number;
  rawRealScore: number;
  liveScore: number;
  rawLiveScore: number;
  faceSizePct: number;
  yawDeg: number;
  pitchDeg: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

interface TestRunRecord {
  id: string;
  time: string;
  wouldPass: boolean;
  verdict: string;
  matchedName: string | null;
  bestScore: number;
  realScore: number;
  liveScore: number;
  clientMs: number;
  serverMs: number;
}

const INITIAL_TELEMETRY: LiveTelemetry = {
  faceCount: 0,
  inferenceMs: 0,
  fps: 0,
  numTensors: 0,
  boxScore: 0,
  realScore: 0,
  rawRealScore: 0,
  liveScore: 0,
  rawLiveScore: 0,
  faceSizePct: 0,
  yawDeg: 0,
  pitchDeg: 0,
};

export function FaceTestBench() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const humanRef = useRef<Human | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTestingRef = useRef(false);
  const showMeshRef = useRef(true);
  const autoTestRef = useRef(false);
  const lastAutoTestAtRef = useRef(0);
  const lastFrameTsRef = useRef(0);
  const lastUiUpdateAtRef = useRef(0);
  const realWindowRef = useRef<number[]>([]);
  const liveWindowRef = useRef<number[]>([]);
  const thresholdsRef = useRef({ minAntispoof: 0.65, minLiveness: 0.55 });
  const faceCacheRef = useRef<FaceCachePayload | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingCache, setSyncingCache] = useState(false);
  const [cachedCount, setCachedCount] = useState<number | null>(null);
  const [modelLoadMs, setModelLoadMs] = useState<number | null>(null);
  const [showMesh, setShowMesh] = useState(true);
  const [autoTest, setAutoTest] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<LiveTelemetry>(INITIAL_TELEMETRY);
  const [lastResult, setLastResult] = useState<FaceTestResult | null>(null);
  const [history, setHistory] = useState<TestRunRecord[]>([]);

  useEffect(() => {
    showMeshRef.current = showMesh;
  }, [showMesh]);

  useEffect(() => {
    autoTestRef.current = autoTest;
  }, [autoTest]);

  // Load face catalog from IndexedDB immediately and refresh in background
  useEffect(() => {
    let active = true;
    setSyncingCache(true);
    void loadAndRefreshFaceCache({
      mode: 'ADMIN',
      onUpdate: (payload) => {
        if (!active) return;
        faceCacheRef.current = payload;
        setCachedCount(payload.employees.length);
        thresholdsRef.current = {
          minAntispoof: payload.thresholds.minAntispoof,
          minLiveness: payload.thresholds.minLiveness,
        };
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
  }, []);

  const handleSyncCache = async () => {
    setSyncingCache(true);
    setErrorMessage(null);
    try {
      const fresh = await syncFaceCache({ mode: 'ADMIN' });
      faceCacheRef.current = fresh;
      setCachedCount(fresh.employees.length);
      thresholdsRef.current = {
        minAntispoof: fresh.thresholds.minAntispoof,
        minLiveness: fresh.thresholds.minLiveness,
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sync face cache.');
    } finally {
      setSyncingCache(false);
    }
  };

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
    setCameraActive(false);
    setStarting(false);
    realWindowRef.current = [];
    liveWindowRef.current = [];
    setTelemetry(INITIAL_TELEMETRY);
  }, []);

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
      const loadStart = performance.now();
      const HumanCtor = await loadHumanConstructor();
      humanRef.current = new HumanCtor({
        modelBasePath: '/models/',
        cacheSensitivity: 0,
        filter: { enabled: false },
        face: {
          enabled: true,
          detector: { enabled: true, maxDetected: 3, minConfidence: 0.7 },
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
      setModelLoadMs(Math.round(performance.now() - loadStart));

      humanRef.current.draw.options.color = 'rgba(16, 185, 129, 0.85)';
      humanRef.current.draw.options.lineWidth = 1;
      humanRef.current.draw.options.pointSize = 1.5;
      humanRef.current.draw.options.drawBoxes = true;
      humanRef.current.draw.options.drawLabels = false;
      humanRef.current.draw.options.drawPoints = true;
      humanRef.current.draw.options.drawPolygons = true;
      humanRef.current.draw.options.fillPolygons = false;
      humanRef.current.draw.options.useCurves = false;
    }
    return humanRef.current;
  };

  const submitFaceMatch = useCallback(
    async (
      face: Human['result']['face'][number],
      clientMs: number
    ) => {
      if (isTestingRef.current) return;
      if (!face.embedding || face.embedding.length === 0) {
        setErrorMessage('No face embedding extracted. Center your face in good lighting and retry.');
        return;
      }

      isTestingRef.current = true;
      setTesting(true);
      setErrorMessage(null);

      try {
        let cache = faceCacheRef.current;
        if (!cache) {
          cache = await syncFaceCache({ mode: 'ADMIN' });
          faceCacheRef.current = cache;
          setCachedCount(cache.employees.length);
        }

        const rawReal = face.real ?? 0;
        const rawLive = face.live ?? 0;
        const realScore =
          realWindowRef.current.length > 0
            ? median([...realWindowRef.current, rawReal])
            : rawReal;
        const liveScore =
          liveWindowRef.current.length > 0
            ? median([...liveWindowRef.current, rawLive])
            : rawLive;

        // Instant local 1:N cosine similarity match against IndexedDB cache (< 1ms)
        const matchStart = performance.now();
        const liveVector = normalizeVector(Array.from(face.embedding));
        const { similarity, margin, minAntispoof, minLiveness } = cache.thresholds;

        let totalEmbeddingsCount = 0;
        const candidateScores: FaceTestCandidateScore[] = cache.employees
          .map((emp) => {
            totalEmbeddingsCount += emp.vectors.length;
            let bestScore = -1;
            for (const vec of emp.vectors) {
              const sim = cosineSimilarity(liveVector, vec);
              if (sim > bestScore) bestScore = sim;
            }
            return {
              employeeId: emp.id,
              employeeCode: emp.employeeCode,
              name: emp.name,
              bestScore,
              sampleCount: emp.vectors.length,
            };
          })
          .sort((a, b) => b.bestScore - a.bestScore);

        const best = candidateScores[0] ?? null;
        const second = candidateScores[1] ?? null;
        const bestScore = best?.bestScore ?? -1;
        const secondBestScore = second?.bestScore ?? -1;
        const marginDelta = best && second ? bestScore - secondBestScore : null;

        let blockReason: FaceTestResult['blockReason'] = 'NONE';
        let verdict = 'Would pass kiosk check-in';
        let matchedEmployee: FaceTestResult['matchedEmployee'] = null;

        if (realScore < minAntispoof) {
          blockReason = 'ANTISPOOF_FAILED';
          verdict = `Blocked: Anti-spoof (${Math.round(realScore * 100)}%) below ${Math.round(minAntispoof * 100)}%`;
        } else if (liveScore < minLiveness) {
          blockReason = 'LIVENESS_FAILED';
          verdict = `Blocked: Liveness (${Math.round(liveScore * 100)}%) below ${Math.round(minLiveness * 100)}%`;
        } else if (!best) {
          blockReason = 'NO_ENROLLED_FACES';
          verdict = 'No enrolled active employees found';
        } else if (bestScore < similarity) {
          blockReason = 'BELOW_THRESHOLD';
          verdict = `Blocked: Best similarity (${Math.round(bestScore * 100)}%) below ${Math.round(similarity * 100)}%`;
        } else if (marginDelta !== null && marginDelta < margin) {
          blockReason = 'AMBIGUOUS_MARGIN';
          verdict = `Blocked: Ambiguous margin (${Math.round(marginDelta * 100)}% < ${Math.round(margin * 100)}%)`;
        } else {
          matchedEmployee = {
            id: best.employeeId,
            employeeCode: best.employeeCode,
            name: best.name,
            score: best.bestScore,
          };
          verdict = `Matched ${best.name} (${Math.round(best.bestScore * 100)}%)`;
        }

        const localMatchMs = Math.max(0, Math.round((performance.now() - matchStart) * 10) / 10);

        const data: FaceTestResult = {
          wouldPassKiosk: blockReason === 'NONE',
          verdict,
          blockReason,
          matchedEmployee,
          topCandidates: candidateScores.slice(0, 5),
          thresholds: {
            similarity,
            margin,
            minAntispoof,
            minLiveness,
          },
          metrics: {
            realScore,
            liveScore,
            bestScore,
            secondBestScore,
            marginDelta,
            serverLatencyMs: localMatchMs,
            enrolledEmployeeCount: cache.employees.length,
            totalEmbeddingsCount,
          },
        };

        setLastResult(data);
        thresholdsRef.current = {
          minAntispoof: data.thresholds.minAntispoof,
          minLiveness: data.thresholds.minLiveness,
        };
        setHistory((prev) =>
          [
            {
              id: `${Date.now()}-${Math.random()}`,
              time: moment().format('HH:mm:ss'),
              wouldPass: data.wouldPassKiosk,
              verdict: data.verdict,
              matchedName: data.matchedEmployee?.name ?? null,
              bestScore: data.metrics.bestScore,
              realScore: data.metrics.realScore,
              liveScore: data.metrics.liveScore,
              clientMs,
              serverMs: localMatchMs,
            },
            ...prev,
          ].slice(0, 10)
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unexpected test error.');
      } finally {
        isTestingRef.current = false;
        setTesting(false);
      }
    },
    []
  );

  const runServerMatchTest = useCallback(async () => {
    if (isTestingRef.current || !videoRef.current || !mediaStreamRef.current) return;
    isTestingRef.current = true;
    setTesting(true);
    setErrorMessage(null);

    try {
      const human = await getHuman();
      // Stage 2: enable heavy faceres description model ONLY for this single match frame
      if (human.config.face.description) human.config.face.description.enabled = true;
      const t0 = performance.now();
      const res = await human.detect(videoRef.current);
      if (human.config.face.description) human.config.face.description.enabled = false;
      const clientMs = Math.round(performance.now() - t0);
      const face = res.face?.[0];

      isTestingRef.current = false;
      setTesting(false);

      if (!face) {
        setErrorMessage('No face detected. Center your face in good lighting and retry.');
        return;
      }

      await submitFaceMatch(face, clientMs);
    } catch (err) {
      if (humanRef.current?.config.face.description) {
        humanRef.current.config.face.description.enabled = false;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected test error.');
      isTestingRef.current = false;
      setTesting(false);
    }
  }, [submitFaceMatch]);

  const startLoop = useCallback(() => {
    if (loopTimerRef.current !== null) clearTimeout(loopTimerRef.current);

    const tick = async () => {
      const videoEl = videoRef.current;
      const canvasEl = overlayCanvasRef.current;
      if (!mediaStreamRef.current || !videoEl || !canvasEl) return;

      if (!isTestingRef.current && videoEl.readyState >= 2) {
        const vw = videoEl.videoWidth || 640;
        const vh = videoEl.videoHeight || 480;
        if (canvasEl.width !== vw || canvasEl.height !== vh) {
          canvasEl.width = vw;
          canvasEl.height = vh;
        }

        try {
          const human = await getHuman();
          // Stage 1: lightweight gate only (detector + mesh + antispoof + liveness; skip heavy faceres)
          if (human.config.face.description) human.config.face.description.enabled = false;
          const t0 = performance.now();
          const result = await human.detect(videoEl);
          const inferenceMs = Math.round(performance.now() - t0);
          const nowTs = performance.now();
          const delta = lastFrameTsRef.current ? nowTs - lastFrameTsRef.current : inferenceMs;
          lastFrameTsRef.current = nowTs;
          const fps = delta > 0 ? Math.min(60, Math.round(1000 / delta)) : 0;
          const numTensors = human.tf?.memory?.().numTensors ?? 0;

          const ctx = canvasEl.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
            if (showMeshRef.current && result.face && result.face.length > 0) {
              await human.draw.face(canvasEl, result.face);
            }
          }

          const face = result.face?.[0];
          if (face) {
            const rawReal = face.real ?? 0;
            const rawLive = face.live ?? 0;
            realWindowRef.current = [...realWindowRef.current, rawReal].slice(-8);
            liveWindowRef.current = [...liveWindowRef.current, rawLive].slice(-8);

            const smoothedReal = median(realWindowRef.current);
            const smoothedLive = median(liveWindowRef.current);

            if (nowTs - lastUiUpdateAtRef.current >= 200) {
              lastUiUpdateAtRef.current = nowTs;
              setTelemetry({
                faceCount: result.face.length,
                inferenceMs,
                fps,
                numTensors,
                boxScore: face.boxScore ?? face.score ?? 0,
                realScore: smoothedReal,
                rawRealScore: rawReal,
                liveScore: smoothedLive,
                rawLiveScore: rawLive,
                faceSizePct: vw > 0 ? Math.round((face.box[2] / vw) * 100) : 0,
                yawDeg: Math.round(((face.rotation?.angle?.yaw ?? 0) * 180) / Math.PI),
                pitchDeg: Math.round(((face.rotation?.angle?.pitch ?? 0) * 180) / Math.PI),
              });
            }

            // Threshold-gated Stage 2: only extract embedding & call server once anti-spoof + liveness pass
            const gatePassed =
              realWindowRef.current.length >= 3 &&
              smoothedReal >= thresholdsRef.current.minAntispoof &&
              smoothedLive >= thresholdsRef.current.minLiveness;

            if (
              autoTestRef.current &&
              gatePassed &&
              nowTs - lastAutoTestAtRef.current >= 2500
            ) {
              lastAutoTestAtRef.current = nowTs;
              await runServerMatchTest();
            }
          } else {
            realWindowRef.current = [];
            liveWindowRef.current = [];
            if (nowTs - lastUiUpdateAtRef.current >= 200) {
              lastUiUpdateAtRef.current = nowTs;
              setTelemetry({
                ...INITIAL_TELEMETRY,
                inferenceMs,
                fps,
                numTensors,
              });
            }
          }
        } catch {
          // Ignore transient frame errors
        }
      }

      if (mediaStreamRef.current) {
        loopTimerRef.current = setTimeout(() => {
          void tick();
        }, 80);
      }
    };

    void tick();
  }, [runServerMatchTest]);

  const handleStartCamera = async () => {
    setStarting(true);
    setErrorMessage(null);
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
      setCameraActive(true);
      setStarting(false);
      startLoop();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to access webcam.');
      setStarting(false);
    }
  };

  const realPct = Math.round(telemetry.realScore * 100);
  const rawRealPct = Math.round(telemetry.rawRealScore * 100);
  const livePct = Math.round(telemetry.liveScore * 100);
  const rawLivePct = Math.round(telemetry.rawLiveScore * 100);
  const boxPct = Math.round(telemetry.boxScore * 100);
  const antispoofThresholdPct = Math.round((lastResult?.thresholds.minAntispoof ?? 0.65) * 100);
  const livenessThresholdPct = Math.round((lastResult?.thresholds.minLiveness ?? 0.55) * 100);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Live Performance Stats Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Model inference</CardDescription>
            <CardAction>
              <Gauge className="size-4 text-muted-foreground" />
            </CardAction>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {cameraActive ? `${telemetry.inferenceMs} ms` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {cameraActive
              ? `${telemetry.fps} FPS · ${telemetry.numTensors} tensors${modelLoadMs !== null ? ` · Load ${modelLoadMs}ms` : ''}`
              : 'Start camera to measure FPS'}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>Anti-spoof score</CardDescription>
            <CardAction>
              <Badge
                variant={
                  !cameraActive || telemetry.faceCount === 0
                    ? 'outline'
                    : realPct >= antispoofThresholdPct
                      ? 'secondary'
                      : 'destructive'
                }
              >
                {!cameraActive || telemetry.faceCount === 0
                  ? 'Idle'
                  : realPct >= antispoofThresholdPct
                    ? 'Pass'
                    : 'Spoof'}
              </Badge>
            </CardAction>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {cameraActive && telemetry.faceCount > 0 ? `${realPct}%` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Progress value={cameraActive && telemetry.faceCount > 0 ? realPct : 0} className="gap-0" />
            <div className="text-xs text-muted-foreground tabular-nums">
              {cameraActive && telemetry.faceCount > 0
                ? `8-frame median · Raw ${rawRealPct}% · Min ${antispoofThresholdPct}%`
                : `Threshold: ${antispoofThresholdPct}% (blocks photos & screens)`}
            </div>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>Liveness score</CardDescription>
            <CardAction>
              <Badge
                variant={
                  !cameraActive || telemetry.faceCount === 0
                    ? 'outline'
                    : livePct >= livenessThresholdPct
                      ? 'secondary'
                      : 'destructive'
                }
              >
                {!cameraActive || telemetry.faceCount === 0
                  ? 'Idle'
                  : livePct >= livenessThresholdPct
                    ? 'Pass'
                    : 'Low'}
              </Badge>
            </CardAction>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {cameraActive && telemetry.faceCount > 0 ? `${livePct}%` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Progress value={cameraActive && telemetry.faceCount > 0 ? livePct : 0} className="gap-0" />
            <div className="text-xs text-muted-foreground tabular-nums">
              {cameraActive && telemetry.faceCount > 0
                ? `8-frame median · Raw ${rawLivePct}% · Min ${livenessThresholdPct}%`
                : `Threshold: ${livenessThresholdPct}% (live texture check)`}
            </div>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>Face quality & pose</CardDescription>
            <CardAction>
              <Activity className="size-4 text-muted-foreground" />
            </CardAction>
            <CardTitle className="text-2xl font-semibold tabular-nums">
              {cameraActive && telemetry.faceCount > 0 ? `${boxPct}%` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            {cameraActive && telemetry.faceCount > 0
              ? `Size ${telemetry.faceSizePct}% · Yaw ${telemetry.yawDeg}° · Pitch ${telemetry.pitchDeg}°`
              : 'Confidence, size & head angle'}
          </CardContent>
        </Card>
      </div>

      {errorMessage && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>Diagnostic notice</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      {/* Main Split: Camera + 1:N Match Results */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Live Camera Bench */}
        <Card className="lg:col-span-7">
          <CardHeader className="border-b">
            <CardTitle>Biometric model test bench</CardTitle>
            <CardDescription>
              Dry-run only — test real faces, photos, or lighting without recording attendance.
            </CardDescription>
            <CardAction className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
                <Checkbox
                  checked={showMesh}
                  onCheckedChange={(v) => setShowMesh(v === true)}
                />
                <span>Mesh</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
                <Checkbox
                  checked={autoTest}
                  onCheckedChange={(v) => setAutoTest(v === true)}
                />
                <span>Auto-match</span>
              </label>
            </CardAction>
          </CardHeader>

          <CardContent>
            <div
              className={cn(
                'relative aspect-video w-full overflow-hidden rounded-lg border border-border',
                cameraActive ? 'bg-zinc-950' : 'bg-muted/40'
              )}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={cn(
                  'h-full w-full object-cover -scale-x-100',
                  !cameraActive && 'opacity-0'
                )}
              />
              <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover -scale-x-100"
              />

              {!cameraActive && (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <Empty className="border-0 p-0">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        {starting ? <Loader2 className="animate-spin" /> : <FlaskConical />}
                      </EmptyMedia>
                      <EmptyTitle>
                        {starting ? 'Loading face & anti-spoof models...' : 'Test camera standby'}
                      </EmptyTitle>
                      <EmptyDescription>
                        Start the camera to inspect real-time anti-spoofing, liveness, inference
                        speed, and 1:N match scores.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </div>
              )}

              {cameraActive && (
                <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-xs font-medium text-white backdrop-blur-md tabular-nums">
                    <span
                      className={cn(
                        'size-2 rounded-full',
                        telemetry.faceCount === 1
                          ? 'bg-emerald-400'
                          : telemetry.faceCount > 1
                            ? 'bg-amber-400'
                            : 'bg-white/40'
                      )}
                    />
                    <span>
                      {telemetry.faceCount === 0
                        ? 'No face'
                        : telemetry.faceCount === 1
                          ? `1 face · Real ${realPct}% · Live ${livePct}%`
                          : `${telemetry.faceCount} faces detected`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </CardContent>

          <CardFooter className="flex-col gap-3 sm:flex-row sm:justify-between">
            <span className="text-xs text-muted-foreground">
              {cameraActive
                ? autoTest
                  ? `Auto-match armed: runs 1:N match only once anti-spoof ≥ ${antispoofThresholdPct}% & liveness ≥ ${livenessThresholdPct}%.`
                  : 'Click "Run 1:N match test" to evaluate the current frame on the server.'
                : 'Uses the exact same models and thresholds as Kiosk mode.'}
            </span>

            <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
              {!cameraActive ? (
                <Button
                  type="button"
                  disabled={starting}
                  onClick={handleStartCamera}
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
                      <span>Start test camera</span>
                    </>
                  )}
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" onClick={stopCamera} disabled={testing}>
                    <CameraOff className="size-4" />
                    <span>Stop</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void runServerMatchTest()}
                    disabled={testing || telemetry.faceCount === 0}
                  >
                    {testing ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        <span>Matching...</span>
                      </>
                    ) : (
                      <>
                        <ScanFace className="size-4" />
                        <span>Run 1:N match test</span>
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          </CardFooter>
        </Card>

        {/* Right: Local IndexedDB 1:N Match Breakdown */}
        <Card className="lg:col-span-5">
          <CardHeader className="border-b">
            <CardTitle>Local 1:N match breakdown</CardTitle>
            <CardDescription>
              Browser cosine similarity against IndexedDB-cached embeddings
              {cachedCount !== null ? ` (${cachedCount} employees)` : ''}.
            </CardDescription>
            <CardAction className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => void handleSyncCache()}
                disabled={syncingCache}
                aria-label="Sync local face cache"
                title="Sync local face cache"
              >
                <RefreshCw className={cn('size-4', syncingCache && 'animate-spin')} />
              </Button>
              {lastResult && (
                <Badge variant={lastResult.wouldPassKiosk ? 'default' : 'destructive'}>
                  {lastResult.wouldPassKiosk ? 'Would pass' : 'Blocked'}
                </Badge>
              )}
            </CardAction>
          </CardHeader>

          <CardContent className="space-y-4">
            {!lastResult ? (
              <Empty className="border-0 py-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Users />
                  </EmptyMedia>
                  <EmptyTitle>No test run yet</EmptyTitle>
                  <EmptyDescription>
                    Start the camera and run a 1:N match test to see top candidate similarity scores
                    and kiosk decision thresholds.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3">
                  {lastResult.wouldPassKiosk ? (
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-medium text-foreground">{lastResult.verdict}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      Local match {lastResult.metrics.serverLatencyMs}ms ·{' '}
                      {lastResult.metrics.enrolledEmployeeCount} employees (
                      {lastResult.metrics.totalEmbeddingsCount} samples)
                      {lastResult.metrics.marginDelta !== null
                        ? ` · Margin ${Math.round(lastResult.metrics.marginDelta * 100)}%`
                        : ''}
                    </div>
                  </div>
                </div>

                {/* Top Candidates */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Top candidates</span>
                    <span className="tabular-nums">
                      Threshold: {Math.round(lastResult.thresholds.similarity * 100)}% · Margin:{' '}
                      {Math.round(lastResult.thresholds.margin * 100)}%
                    </span>
                  </div>

                  {lastResult.topCandidates.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No active employees have face embeddings enrolled yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {lastResult.topCandidates.map((cand, idx) => {
                        const pct = Math.max(0, Math.min(100, Math.round(cand.bestScore * 100)));
                        const clearsThreshold = cand.bestScore >= lastResult.thresholds.similarity;
                        return (
                          <div key={cand.employeeId} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  #{idx + 1}
                                </span>
                                <span className="truncate font-medium text-foreground">
                                  {cand.name}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {cand.employeeCode}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Badge variant={clearsThreshold ? 'secondary' : 'outline'}>
                                  {pct}%
                                </Badge>
                              </div>
                            </div>
                            <Progress value={pct} className="gap-0" />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Test History Table */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle>Session test history</CardTitle>
          <CardDescription>
            Compare real face scans against photos, videos, or different lighting conditions.
          </CardDescription>
          {history.length > 0 && (
            <CardAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setHistory([])}
              >
                <Trash2 className="size-4" />
                <span>Clear</span>
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent>
          {history.length === 0 ? (
            <Empty className="border-0 py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FlaskConical />
                </EmptyMedia>
                <EmptyTitle>No test runs recorded</EmptyTitle>
                <EmptyDescription>
                  Run a 1:N match test above to log similarity, anti-spoof, liveness, and latency
                  metrics here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Time</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Matched</TableHead>
                    <TableHead>Similarity</TableHead>
                    <TableHead>Anti-spoof</TableHead>
                    <TableHead>Liveness</TableHead>
                    <TableHead className="text-right">Latency</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {row.time}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          {row.wouldPass ? (
                            <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <ShieldAlert className="size-4 shrink-0 text-destructive" />
                          )}
                          <span className="text-sm text-foreground">{row.verdict}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-foreground">
                        {row.matchedName ?? '—'}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {row.bestScore >= 0 ? `${Math.round(row.bestScore * 100)}%` : '—'}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {Math.round(row.realScore * 100)}%
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {Math.round(row.liveScore * 100)}%
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                        {row.clientMs}ms + {row.serverMs}ms
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

