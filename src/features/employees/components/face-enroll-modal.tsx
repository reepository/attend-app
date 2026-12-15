'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type Human from '@vladmandic/human';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import { enrollEmployeeFace } from '@/features/employees/actions/employees';
import { loadHumanConstructor } from '@/lib/load-human';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const SAMPLE_STEPS = [
  { key: 'front', label: 'Front', prompt: 'Look straight at the camera, then click Capture.' },
  { key: 'left', label: 'Slight left', prompt: 'Turn head slightly LEFT, then click Capture.' },
  { key: 'right', label: 'Slight right', prompt: 'Turn head slightly RIGHT, then click Capture.' },
] as const;

export function FaceEnrollModal() {
  const qc = useQueryClient();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const humanRef = useRef<Human | null>(null);

  const [open, setOpen] = useState(false);
  const [activeEmployee, setActiveEmployee] = useState<{ id: number; name: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [samples, setSamples] = useState<{ label: string; vector: number[] }[]>([]);
  const [banner, setBanner] = useState<{ text: string; isError: boolean } | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const getHuman = async (): Promise<Human> => {
    if (!humanRef.current) {
      const HumanCtor = await loadHumanConstructor();
      humanRef.current = new HumanCtor({
        modelBasePath: '/models/',
        face: {
          enabled: true,
          detector: { enabled: true, maxDetected: 2, minConfidence: 0.7 },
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
    }
    return humanRef.current;
  };

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('.enroll-face-btn') as HTMLElement | null;
      if (!btn) return;

      const empId = Number(btn.getAttribute('data-employee-id'));
      const empName = btn.getAttribute('data-employee-name') || 'Employee';
      if (!empId) return;

      setActiveEmployee({ id: empId, name: empName });
      setSamples([]);
      setConsent(false);
      setBanner(null);
      setOpen(true);
    };

    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
      stopCamera();
    };
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      stopCamera();
      setSaving(false);
      setStartingCamera(false);
      setCapturing(false);
    }
    setOpen(nextOpen);
  };

  const handleStartCamera = async () => {
    setBanner(null);
    setStartingCamera(true);

    try {
      const [, stream] = await Promise.all([
        getHuman(),
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        }),
      ]);

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Unable to start camera or load face model.',
        isError: true,
      });
    } finally {
      setStartingCamera(false);
    }
  };

  const handleCapture = async () => {
    if (!videoRef.current || !streamRef.current) return;
    setBanner(null);
    setCapturing(true);

    try {
      const human = await getHuman();
      const result = await human.detect(videoRef.current);

      if (!result.face || result.face.length === 0) {
        setBanner({
          text: 'No face detected. Please center your face in good lighting and try again.',
          isError: true,
        });
        return;
      }

      if (result.face.length > 1) {
        setBanner({
          text: 'Multiple faces detected. Ensure only one person is in front of the camera.',
          isError: true,
        });
        return;
      }

      const face = result.face[0];
      if (!face.embedding || face.embedding.length === 0) {
        setBanner({
          text: 'Could not extract face embedding. Move slightly closer and retry.',
          isError: true,
        });
        return;
      }

      const currentStep = SAMPLE_STEPS[samples.length];
      if (!currentStep) return;

      setSamples((prev) => [
        ...prev,
        { label: currentStep.key, vector: Array.from(face.embedding!) },
      ]);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Face capture failed.',
        isError: true,
      });
    } finally {
      setCapturing(false);
    }
  };

  const handleResetSamples = () => {
    setSamples([]);
    setBanner(null);
  };

  const handleSave = async () => {
    if (!activeEmployee || samples.length < SAMPLE_STEPS.length || !consent) return;
    setSaving(true);
    setBanner(null);

    try {
      const { data, error } = await enrollEmployeeFace({
        employeeId: activeEmployee.id,
        consentAccepted: true,
        samples,
      });

      if (error || !data) {
        setBanner({ text: error?.message ?? 'Failed to save enrollment.', isError: true });
        setSaving(false);
        return;
      }

      setBanner({
        text: `Saved ${data.sampleCount} encrypted face samples for ${data.employeeName}.`,
        isError: false,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['employees-directory'] }),
        qc.invalidateQueries({ queryKey: ['employee-stats'] }),
      ]);
      setTimeout(() => {
        handleOpenChange(false);
      }, 700);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Failed to save enrollment.',
        isError: true,
      });
      setSaving(false);
    }
  };

  const allCaptured = samples.length >= SAMPLE_STEPS.length;
  const activeStep = SAMPLE_STEPS[samples.length];

  const livePrompt = startingCamera
    ? 'Loading face model & starting camera...'
    : !cameraReady
      ? 'Start camera to begin face capture.'
      : allCaptured
        ? 'All 3 angles captured. Confirm consent and save.'
        : `Step ${samples.length + 1}/3: ${activeStep.prompt}`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Biometric face enrollment</DialogTitle>
          <DialogDescription>
            {activeEmployee
              ? `Enrolling face data of ${activeEmployee.name}`
              : 'Capture 3 face angles (Front, Slight Left, Slight Right).'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* 3-Step Horizontal Connected Stepper */}
          <ol aria-label="Enrollment steps" className="flex items-center w-full">
            {SAMPLE_STEPS.map((step, idx) => {
              const isDone = idx < samples.length;
              const isCurrent = idx === samples.length && cameraReady;
              const isLast = idx === SAMPLE_STEPS.length - 1;

              return (
                <li key={step.key} className={cn('flex items-center', !isLast && 'flex-1')}>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={cn(
                        'flex size-6 items-center justify-center rounded-full border text-xs font-medium tabular-nums transition-colors',
                        isDone
                          ? 'border-primary bg-primary text-primary-foreground'
                          : isCurrent
                            ? 'border-primary bg-background text-foreground ring-2 ring-primary/20'
                            : 'border-border bg-muted/50 text-muted-foreground'
                      )}
                    >
                      {isDone ? <Check className="size-3.5" /> : idx + 1}
                    </span>
                    <span
                      className={cn(
                        'text-xs font-medium transition-colors',
                        isDone || isCurrent ? 'text-foreground' : 'text-muted-foreground'
                      )}
                    >
                      {step.label}
                    </span>
                  </div>

                  {!isLast && (
                    <div
                      aria-hidden="true"
                      className={cn(
                        'mx-3 h-px flex-1 transition-colors',
                        isDone ? 'bg-primary' : 'bg-border'
                      )}
                    />
                  )}
                </li>
              );
            })}
          </ol>

          {/* Camera Viewport */}
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-muted/40">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={cn(
                'h-full w-full object-cover -scale-x-100 transition-opacity duration-200',
                cameraReady ? 'opacity-100' : 'opacity-0'
              )}
            />

            {/* Idle / Loading Overlay */}
            {!cameraReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-6 text-center">
                <div className="flex size-12 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs">
                  {startingCamera ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <Camera className="size-5" />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {startingCamera ? 'Initializing camera & model…' : 'Camera preview is off'}
                  </p>
                  <p className="max-w-xs text-xs text-muted-foreground">
                    {startingCamera
                      ? 'This may take a few seconds the first time the biometric model loads.'
                      : 'Click "Start camera" below and ensure good front lighting.'}
                  </p>
                </div>
              </div>
            )}

            {/* Face Framing Guide when camera is live */}
            {cameraReady && !allCaptured && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-36 rounded-full border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]" />
              </div>
            )}

            {/* Live Prompt Pill */}
            <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-lg bg-black/75 px-3 py-2 text-xs text-white backdrop-blur-xs">
              <span className="truncate">{livePrompt}</span>
              <Badge variant="secondary" className="shrink-0 tabular-nums">
                {samples.length} / {SAMPLE_STEPS.length}
              </Badge>
            </div>
          </div>

          {/* Biometric Consent Box */}
          <label
            htmlFor="enrollConsentCheckbox"
            className={cn(
              'flex items-start gap-2.5 rounded-lg border p-3 text-xs leading-relaxed cursor-pointer select-none transition-colors',
              consent
                ? 'border-primary/40 bg-primary/5 text-foreground'
                : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
            )}
          >
            <Checkbox
              id="enrollConsentCheckbox"
              checked={consent}
              onCheckedChange={(checked) => setConsent(checked === true)}
              className="mt-0.5"
            />
            <span className="flex-1">
              I confirm the employee has given explicit consent to store encrypted facial embeddings
              (AES-256-GCM) for attendance verification. Raw photos are never uploaded or saved.
            </span>
          </label>

          {/* Status Banner */}
          {banner && (
            <Banner
              variant={banner.isError ? 'destructive' : 'default'}
              onClose={() => setBanner(null)}
            >
              {banner.isError ? (
                <AlertCircle className="size-4" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              <BannerTitle>{banner.isError ? 'Enrollment issue' : 'Success'}</BannerTitle>
              <BannerDescription>{banner.text}</BannerDescription>
            </Banner>
          )}
        </div>

        <DialogFooter className="sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {!cameraReady ? (
              <Button
                type="button"
                variant="outline"
                disabled={startingCamera}
                onClick={handleStartCamera}
              >
                {startingCamera ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Camera className="size-4" />
                )}
                <span>{startingCamera ? 'Starting…' : 'Start camera'}</span>
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant={allCaptured ? 'outline' : 'default'}
                  disabled={capturing || allCaptured}
                  onClick={handleCapture}
                >
                  {capturing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ScanFace className="size-4" />
                  )}
                  <span>
                    {capturing
                      ? 'Capturing…'
                      : allCaptured
                        ? 'Captured 3 / 3'
                        : `Capture ${activeStep.label}`}
                  </span>
                </Button>

                {samples.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={capturing || saving}
                    onClick={handleResetSamples}
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Retake</span>
                  </Button>
                )}
              </>
            )}
          </div>

          <Button type="button" disabled={!allCaptured || !consent || saving} onClick={handleSave}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            <span>{saving ? 'Encrypting & saving…' : 'Save face data'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
