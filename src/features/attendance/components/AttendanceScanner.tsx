'use client';

import { useEffect, useRef, useState } from 'react';
import type Human from '@vladmandic/human';
import { submitAttendancePunch } from '@/features/attendance/actions/attendance';
import {
  getLocalMuteState,
  playAttendanceCue,
  setLocalMuteState,
  unlockAudio,
  type AudioCueType,
  type AudioMode,
} from '@/lib/audio';
import { calculateHaversineDistanceMeters } from '@/features/attendance/services/geo';
import { loadHumanConstructor } from '@/lib/load-human';
import { cn } from '@/lib/utils';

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

export function AttendanceScanner(props: AttendanceScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const humanRef = useRef<Human | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const overlayRafRef = useRef<number | null>(null);
  const isScanningRef = useRef(false);
  const coordsRef = useRef<{ lat: number; lng: number; accuracy: number } | null>(null);

  const [muted, setMuted] = useState(false);
  const [status, setStatus] = useState<AttendanceScannerInitialStatus | undefined>(
    props.initialStatus
  );
  const [gpsText, setGpsText] = useState('Checking location permissions...');
  const [gpsBadge, setGpsBadge] = useState<{
    label: string;
    tone: 'neutral' | 'ok' | 'err';
  }>({ label: 'GPS Pending', tone: 'neutral' });
  const [prompt, setPrompt] = useState('Tap "Start Scanner" to activate camera & audio.');
  const [livenessVisible, setLivenessVisible] = useState(false);
  const [scannerStarted, setScannerStarted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [resultBanner, setResultBanner] = useState<{
    variant: 'success' | 'warning' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  useEffect(() => {
    setMuted(getLocalMuteState());
  }, []);

  useEffect(() => {
    if (props.allowOffsite || !props.geofenceEnabled) {
      setGpsText(
        props.allowOffsite
          ? 'Offsite check-in enabled for your account.'
          : 'Office geofencing is currently disabled.'
      );
      setGpsBadge({ label: 'Location Exempt', tone: 'ok' });
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsText('Geolocation is not supported in this browser.');
      setGpsBadge({ label: 'GPS Error', tone: 'err' });
      return;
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
              ? `You are ${dist}m from Office (Inside Zone, ±${Math.round(pos.coords.accuracy)}m)`
              : `Outside Office Area (${dist}m away; max ${props.officeRadiusMeters}m)`
          );
          setGpsBadge({
            label: inside ? 'Inside Zone' : 'Outside Zone',
            tone: inside ? 'ok' : 'err',
          });
        }
      },
      (err) => {
        setGpsText(`Location unavailable: ${err.message}. Enable Location Services.`);
        setGpsBadge({ label: 'GPS Error', tone: 'err' });
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [props.allowOffsite, props.geofenceEnabled, props.officeLat, props.officeLng, props.officeRadiusMeters]);

  useEffect(() => {
    return () => {
      if (overlayRafRef.current !== null) cancelAnimationFrame(overlayRafRef.current);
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
        face: {
          enabled: true,
          detector: { enabled: true, maxDetected: 3, minConfidence: 0.75 },
          mesh: { enabled: true },
          description: { enabled: true },
          emotion: { enabled: false },
          iris: { enabled: false },
          antispoof: { enabled: false },
          liveness: { enabled: false },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: false },
      });
      await humanRef.current.load();

      humanRef.current.draw.options.color = 'rgba(99, 102, 241, 0.85)';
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

  const startMeshOverlayLoop = () => {
    if (overlayRafRef.current !== null) cancelAnimationFrame(overlayRafRef.current);

    const renderFrame = async () => {
      const videoEl = videoRef.current;
      const overlayCanvas = overlayCanvasRef.current;
      if (!mediaStreamRef.current || !videoEl || !overlayCanvas) return;

      if (!isScanningRef.current && videoEl.readyState >= 2) {
        if (
          overlayCanvas.width !== videoEl.videoWidth ||
          overlayCanvas.height !== videoEl.videoHeight
        ) {
          overlayCanvas.width = videoEl.videoWidth || 640;
          overlayCanvas.height = videoEl.videoHeight || 480;
        }

        try {
          const human = await getHuman();
          const result = await human.detect(videoEl, {
            face: { description: { enabled: false } },
          });
          const ctx = overlayCanvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
            if (result.face && result.face.length > 0) {
              await human.draw.face(overlayCanvas, result.face);
            }
          }
        } catch {
          // Ignore transient frame errors
        }
      }

      overlayRafRef.current = requestAnimationFrame(renderFrame);
    };

    overlayRafRef.current = requestAnimationFrame(renderFrame);
  };

  const handleToggleMute = async () => {
    const nextMuted = !muted;
    setLocalMuteState(nextMuted);
    setMuted(nextMuted);
    if (!nextMuted) await unlockAudio();
  };

  const handleStartScanner = async () => {
    await unlockAudio();
    setStarting(true);
    setPrompt('Starting camera & loading face model...');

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
      setPrompt('Camera ready. Click "Verify Face & Clock In / Out".');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access webcam.';
      setResultBanner({ variant: 'error', title: 'Camera Error', detail: msg });
      await playAttendanceCue('SYSTEM_ERROR', {
        mode: props.audioMode,
        volume: props.audioVolume,
        spokenMessage: 'Camera error, please check permissions.',
      });
      setStarting(false);
    }
  };

  const handleScan = async () => {
    if (isScanningRef.current || !videoRef.current || !mediaStreamRef.current) return;
    isScanningRef.current = true;
    setScanning(true);
    await unlockAudio();

    try {
      const human = await getHuman();
      setLivenessVisible(true);
      setPrompt('Hold steady & blink or turn slightly...');

      const frame1 = await human.detect(videoRef.current, {
        face: { description: { enabled: false } },
      });
      await new Promise((r) => setTimeout(r, 450));
      const frame2 = await human.detect(videoRef.current, {
        face: { description: { enabled: true } },
      });

      if (!frame2.face || frame2.face.length === 0) {
        setResultBanner({
          variant: 'warning',
          title: 'No Face Detected',
          detail: 'Please center your face in front of the camera in good lighting.',
        });
        await playAttendanceCue('FACE_NOT_RECOGNIZED', {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: 'Face not recognized, please look at the camera.',
        });
        return;
      }

      if (frame2.face.length > 1) {
        const sorted = [...frame2.face].sort(
          (a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]
        );
        const largestArea = sorted[0].box[2] * sorted[0].box[3];
        const secondArea = sorted[1].box[2] * sorted[1].box[3];
        if (secondArea > largestArea * 0.55) {
          setResultBanner({
            variant: 'warning',
            title: 'Multiple Faces Detected',
            detail: 'Please step forward alone in front of the camera.',
          });
          await playAttendanceCue('AMBIGUOUS_FACE', {
            mode: props.audioMode,
            volume: props.audioVolume,
            spokenMessage: 'Please step forward alone and try again.',
          });
          return;
        }
      }

      const primaryFace1 = frame1.face?.[0];
      const primaryFace2 = frame2.face[0];

      if (!primaryFace2.embedding || primaryFace2.embedding.length === 0) {
        setResultBanner({
          variant: 'warning',
          title: 'Low Quality Scan',
          detail: 'Move slightly closer to the camera and try again.',
        });
        await playAttendanceCue('FACE_NOT_RECOGNIZED', {
          mode: props.audioMode,
          volume: props.audioVolume,
        });
        return;
      }

      if (primaryFace1?.box && primaryFace2.box) {
        const dx = Math.abs(primaryFace1.box[0] - primaryFace2.box[0]);
        const dy = Math.abs(primaryFace1.box[1] - primaryFace2.box[1]);
        const yaw1 = primaryFace1.rotation?.angle?.yaw ?? 0;
        const yaw2 = primaryFace2.rotation?.angle?.yaw ?? 0;
        const dYaw = Math.abs(yaw1 - yaw2);

        if (dx === 0 && dy === 0 && dYaw === 0) {
          setResultBanner({
            variant: 'warning',
            title: 'Liveness Check Needed',
            detail: 'Please blink or move your head slightly while scanning.',
          });
          await playAttendanceCue('LIVENESS_FAILED', {
            mode: props.audioMode,
            volume: props.audioVolume,
            spokenMessage: 'Please blink or turn your head slightly.',
          });
          return;
        }
      }

      setPrompt('Verifying with server...');

      const { data, error } = await submitAttendancePunch({
        mode: props.mode,
        token: props.token,
        vector: Array.from(primaryFace2.embedding),
        latitude: coordsRef.current?.lat ?? null,
        longitude: coordsRef.current?.lng ?? null,
        accuracyMeters: coordsRef.current?.accuracy ?? null,
      });

      if (error || !data) {
        setResultBanner({
          variant: 'error',
          title: 'Verification Error',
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
          title = `Clock-In Successful — ${empName}${serverTime ? ` (${serverTime})` : ''}`;
        } else if (data.action === 'CLOCK_OUT') {
          title = `Clock-Out Successful — ${empName}${serverTime ? ` (${serverTime})` : ''}`;
        } else if (data.action === 'DEBOUNCED') {
          title = `Already Recorded — ${empName}`;
          variant = 'warning';
        }

        const distText =
          data.distanceMeters !== null && data.distanceMeters !== undefined
            ? ` • ${data.distanceMeters}m from office`
            : '';
        setResultBanner({ variant, title, detail: `${data.message}${distText}` });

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
          title: 'Check-In / Check-Out Failed',
          detail: data.message,
        });
        await playAttendanceCue(cue, {
          mode: props.audioMode,
          volume: props.audioVolume,
          spokenMessage: data.message,
        });
      }
    } finally {
      isScanningRef.current = false;
      setScanning(false);
      setLivenessVisible(false);
      setPrompt('Ready for next scan.');
    }
  };

  const initState = status?.state;
  const scanButtonLabel =
    initState === 'CLOCKED_IN'
      ? 'Verify Face & Clock Out'
      : initState === 'NOT_CLOCKED_IN'
        ? 'Verify Face & Clock In'
        : 'Verify Face & Clock In / Out';

  return (
    <div className="w-full max-w-2xl mx-auto space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-block rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
            {props.mode === 'KIOSK' ? 'Shared Kiosk' : 'Personal Check-In'} • {props.officeName}
          </span>
          <h1 className="mt-1.5 text-xl font-bold text-foreground">{props.title}</h1>
          <p className="text-sm text-muted-foreground">{props.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleMute}
            className="cursor-pointer rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
          >
            {muted ? 'Sound: Muted' : 'Sound: On'}
          </button>
        </div>
      </div>

      {status && (
        <div
          className={cn(
            'rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3',
            initState === 'CLOCKED_IN'
              ? 'border-indigo-200 bg-indigo-50 text-indigo-900'
              : initState === 'CLOCKED_OUT'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : initState === 'NOT_CLOCKED_IN'
                  ? 'border-border bg-card text-foreground'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
          )}
        >
          <span className="font-medium">
            {initState === 'CLOCKED_IN' &&
              `Already Clocked In • ${status.shiftName} (at ${status.clockInTime})`}
            {initState === 'CLOCKED_OUT' &&
              `Already Clocked Out • ${status.shiftName} (In: ${status.clockInTime ?? '—'} • Out: ${status.clockOutTime ?? '—'})`}
            {initState === 'NOT_CLOCKED_IN' &&
              `Not Clocked In Yet • ${status.shiftName} (${status.shiftWindow})`}
            {initState === 'NO_ACTIVE_SHIFT' && 'No active shift assigned right now.'}
          </span>
          <span
            className={cn(
              'rounded-full px-2.5 py-0.5 text-xs font-semibold shrink-0',
              initState === 'CLOCKED_IN'
                ? 'bg-indigo-600 text-white'
                : initState === 'CLOCKED_OUT'
                  ? 'bg-emerald-600 text-white'
                  : initState === 'NOT_CLOCKED_IN'
                    ? 'bg-slate-200 text-slate-800'
                    : 'bg-amber-200 text-amber-900'
            )}
          >
            {initState === 'CLOCKED_IN' && 'Clocked In'}
            {initState === 'CLOCKED_OUT' && 'Completed'}
            {initState === 'NOT_CLOCKED_IN' && 'Not Checked In'}
            {initState === 'NO_ACTIVE_SHIFT' && 'No Shift'}
          </span>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm flex items-center justify-between gap-3">
        <span className="text-muted-foreground">{gpsText}</span>
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-xs font-medium',
            gpsBadge.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-700'
              : gpsBadge.tone === 'err'
                ? 'bg-red-50 text-red-700'
                : 'bg-slate-100 text-slate-700'
          )}
        >
          {gpsBadge.label}
        </span>
      </div>

      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-slate-950 shadow-sm">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full object-cover -scale-x-100"
        />

        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover -scale-x-100"
        />

        <div className="absolute inset-x-4 bottom-4 flex items-center justify-between gap-3 rounded-xl bg-black/75 px-4 py-2.5 text-white backdrop-blur-sm">
          <span className="text-sm font-medium">{prompt}</span>
          {livenessVisible && (
            <span className="rounded-full bg-indigo-500/30 px-2.5 py-0.5 text-xs font-semibold text-indigo-200">
              Liveness
            </span>
          )}
        </div>
      </div>

      {resultBanner && (
        <div
          className={cn(
            'rounded-2xl border p-4 shadow-sm',
            resultBanner.variant === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : resultBanner.variant === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-red-200 bg-red-50 text-red-900'
          )}
        >
          <div className="text-base font-bold">{resultBanner.title}</div>
          <div className="mt-1 text-sm">{resultBanner.detail}</div>
        </div>
      )}

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          disabled={starting || scannerStarted}
          onClick={handleStartScanner}
          className="cursor-pointer rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
        >
          Start Scanner
        </button>

        <button
          type="button"
          disabled={!scannerStarted || scanning}
          onClick={handleScan}
          className="cursor-pointer rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {scanButtonLabel}
        </button>
      </div>
    </div>
  );
}
