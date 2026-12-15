'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type Human from '@vladmandic/human';
import { enrollEmployeeFace } from '@/features/employees/actions/employees';
import { loadHumanConstructor } from '@/lib/load-human';

const SAMPLE_STEPS = ['front', 'left', 'right'] as const;
const STEP_PROMPTS: Record<(typeof SAMPLE_STEPS)[number], string> = {
  front: 'Step 1/3: Look straight at the camera, then click Capture.',
  left: 'Step 2/3: Turn head slightly LEFT, then click Capture.',
  right: 'Step 3/3: Turn head slightly RIGHT, then click Capture.',
};

export function FaceEnrollModal() {
  const qc = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const humanRef = useRef<Human | null>(null);

  const [activeEmployee, setActiveEmployee] = useState<{ id: number; name: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [samples, setSamples] = useState<{ label: string; vector: number[] }[]>([]);
  const [prompt, setPrompt] = useState('Click "Start Camera" to begin.');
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
      const btn = target?.closest('.enroll-face-btn') as HTMLButtonElement | null;
      if (!btn) return;

      const empId = Number(btn.getAttribute('data-employee-id'));
      const empName = btn.getAttribute('data-employee-name') || 'Employee';
      if (!empId) return;

      setActiveEmployee({ id: empId, name: empName });
      setSamples([]);
      setConsent(false);
      setBanner(null);
      setPrompt('Click "Start Camera" to begin.');
      dialogRef.current?.showModal();
    };

    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
      stopCamera();
    };
  }, []);

  const handleClose = () => {
    stopCamera();
    dialogRef.current?.close();
  };

  const handleStartCamera = async () => {
    setBanner(null);
    setStartingCamera(true);
    setPrompt('Loading face model & starting camera...');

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
      setPrompt(STEP_PROMPTS[SAMPLE_STEPS[0]]);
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

      const stepLabel = SAMPLE_STEPS[samples.length];
      const nextSamples = [
        ...samples,
        { label: stepLabel, vector: Array.from(face.embedding) },
      ];
      setSamples(nextSamples);

      if (nextSamples.length < SAMPLE_STEPS.length) {
        setPrompt(STEP_PROMPTS[SAMPLE_STEPS[nextSamples.length]]);
      } else {
        setPrompt('All 3 samples captured! Ready to save.');
      }
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Face capture failed.',
        isError: true,
      });
    } finally {
      setCapturing(false);
    }
  };

  const handleSave = async () => {
    if (!activeEmployee || samples.length < 3 || !consent) return;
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
        setSaving(false);
        handleClose();
      }, 700);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Failed to save enrollment.',
        isError: true,
      });
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={stopCamera}
      className="m-auto w-full max-w-xl rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60"
    >
      <div className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Biometric Face Enrollment</h2>
            <p className="text-sm text-muted-foreground">
              {activeEmployee
                ? `Enrolling ${activeEmployee.name} — capture 3 face angles`
                : 'Capture 3 face angles (Front, Slight Left, Slight Right)'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted cursor-pointer"
          >
            ✕
          </button>
        </div>

        <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 p-3 text-xs text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 size-4 rounded border-input"
          />
          <span>
            I confirm the employee has given explicit consent to store encrypted facial embeddings
            (AES-256-GCM) for attendance verification. Raw photos are never uploaded or saved.
          </span>
        </label>

        <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950 flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover -scale-x-100"
          />
          <div className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-3 py-2 text-xs text-white flex items-center justify-between">
            <span>{prompt}</span>
            <span className="font-semibold text-indigo-300">
              {samples.length} / {SAMPLE_STEPS.length}
            </span>
          </div>
        </div>

        {banner && (
          <div
            className={
              banner.isError
                ? 'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700'
                : 'rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700'
            }
          >
            {banner.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={startingCamera}
              onClick={handleStartCamera}
              className="cursor-pointer rounded-lg border border-input bg-background px-3.5 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
            >
              Start Camera
            </button>
            <button
              type="button"
              disabled={!cameraReady || capturing || samples.length >= SAMPLE_STEPS.length}
              onClick={handleCapture}
              className="cursor-pointer rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Capture Sample
            </button>
          </div>

          <button
            type="button"
            disabled={samples.length < SAMPLE_STEPS.length || !consent || saving}
            onClick={handleSave}
            className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Encrypting & Saving...' : 'Save Encrypted Face Data'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
