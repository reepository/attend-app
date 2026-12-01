export type AudioMode =
  | 'CHIMES_ONLY'
  | 'CHIMES_AND_VOICE'
  | 'CUSTOM_AUDIO_FILES'
  | 'SILENT_VISUAL_ONLY';

export type AudioCueType =
  | 'CLOCK_IN_ON_TIME'
  | 'CLOCK_IN_GRACE'
  | 'CLOCK_IN_LATE'
  | 'CLOCK_OUT'
  | 'CLOCK_OUT_EARLY'
  | 'FACE_NOT_RECOGNIZED'
  | 'AMBIGUOUS_FACE'
  | 'LIVENESS_FAILED'
  | 'GEOFENCE_FAIL'
  | 'GPS_ERROR'
  | 'NO_ACTIVE_SHIFT'
  | 'DEBOUNCED'
  | 'SYSTEM_ERROR';

const MUTE_STORAGE_KEY = 'attend_audio_muted';

let audioCtx: AudioContext | null = null;
let lastCueTimestamp = 0;

interface ToneStep {
  freq: number;
  duration: number;
  delay: number;
  type?: OscillatorType;
}

const CUE_PATTERNS: Record<AudioCueType, ToneStep[]> = {
  CLOCK_IN_ON_TIME: [
    { freq: 523.25, duration: 0.14, delay: 0, type: 'sine' }, // C5
    { freq: 783.99, duration: 0.24, delay: 0.13, type: 'sine' }, // G5
  ],
  CLOCK_IN_GRACE: [
    { freq: 523.25, duration: 0.14, delay: 0, type: 'sine' }, // C5
    { freq: 659.25, duration: 0.22, delay: 0.13, type: 'sine' }, // E5
  ],
  CLOCK_IN_LATE: [
    { freq: 440, duration: 0.15, delay: 0, type: 'triangle' }, // A4
    { freq: 523.25, duration: 0.22, delay: 0.15, type: 'triangle' }, // C5
  ],
  CLOCK_OUT: [
    { freq: 783.99, duration: 0.14, delay: 0, type: 'sine' }, // G5
    { freq: 523.25, duration: 0.26, delay: 0.14, type: 'sine' }, // C5
  ],
  CLOCK_OUT_EARLY: [
    { freq: 659.25, duration: 0.14, delay: 0, type: 'triangle' }, // E5
    { freq: 523.25, duration: 0.22, delay: 0.14, type: 'triangle' }, // C5
  ],
  FACE_NOT_RECOGNIZED: [
    { freq: 220, duration: 0.12, delay: 0, type: 'triangle' },
    { freq: 185, duration: 0.18, delay: 0.14, type: 'triangle' },
  ],
  AMBIGUOUS_FACE: [
    { freq: 330, duration: 0.12, delay: 0, type: 'sine' },
    { freq: 294, duration: 0.16, delay: 0.14, type: 'sine' },
  ],
  LIVENESS_FAILED: [
    { freq: 330, duration: 0.09, delay: 0, type: 'sine' },
    { freq: 330, duration: 0.09, delay: 0.13, type: 'sine' },
  ],
  GEOFENCE_FAIL: [
    { freq: 165, duration: 0.16, delay: 0, type: 'sawtooth' },
    { freq: 140, duration: 0.24, delay: 0.18, type: 'sawtooth' },
  ],
  GPS_ERROR: [
    { freq: 200, duration: 0.15, delay: 0, type: 'triangle' },
    { freq: 160, duration: 0.2, delay: 0.16, type: 'triangle' },
  ],
  NO_ACTIVE_SHIFT: [
    { freq: 240, duration: 0.14, delay: 0, type: 'sine' },
    { freq: 190, duration: 0.2, delay: 0.15, type: 'sine' },
  ],
  DEBOUNCED: [{ freq: 440, duration: 0.15, delay: 0, type: 'sine' }],
  SYSTEM_ERROR: [
    { freq: 200, duration: 0.15, delay: 0, type: 'sawtooth' },
    { freq: 130, duration: 0.25, delay: 0.16, type: 'sawtooth' },
  ],
};

const CUSTOM_AUDIO_FILES: Partial<Record<AudioCueType, string>> = {
  CLOCK_IN_ON_TIME: '/audio/clock-in.mp3',
  CLOCK_OUT: '/audio/clock-out.mp3',
  GEOFENCE_FAIL: '/audio/geofence-fail.mp3',
};

const getAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  return audioCtx;
};

/**
 * Unlocks/resumes Web AudioContext on a user gesture (tap/click).
 */
export const unlockAudio = async (): Promise<boolean> => {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
};

export const isAudioSuspended = (): boolean => {
  try {
    const ctx = getAudioContext();
    return !ctx || ctx.state === 'suspended';
  } catch {
    return true;
  }
};

export const getLocalMuteState = (): boolean => {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
};

export const setLocalMuteState = (muted: boolean): void => {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
};

const playSynthPattern = (cue: AudioCueType, volume: number): void => {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const steps = CUE_PATTERNS[cue];
  const now = ctx.currentTime;
  const clampedVol = Math.max(0.05, Math.min(1, volume));

  for (const step of steps) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = step.type ?? 'sine';
    osc.frequency.setValueAtTime(step.freq, now + step.delay);

    const start = now + step.delay;
    const end = start + step.duration;

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(clampedVol * 0.3, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, end);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(end + 0.02);
  }
};

const speakPhrase = (text: string, volume: number): void => {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.volume = Math.max(0, Math.min(1, volume));
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Gracefully ignore missing TTS voices or browser restrictions
  }
};

export interface PlayCueOptions {
  mode: AudioMode;
  volume?: number;
  spokenMessage?: string;
}

/**
 * Plays a distinct audio cue (with debounce/overlap protection and TTS support).
 */
export const playAttendanceCue = async (
  cue: AudioCueType,
  options: PlayCueOptions
): Promise<void> => {
  try {
    if (options.mode === 'SILENT_VISUAL_ONLY' || getLocalMuteState()) {
      return;
    }

    const nowMs = Date.now();
    if (nowMs - lastCueTimestamp < 220) {
      return;
    }
    lastCueTimestamp = nowMs;

    const volume = options.volume ?? 0.8;

    if (options.mode === 'CUSTOM_AUDIO_FILES' && CUSTOM_AUDIO_FILES[cue]) {
      try {
        const audio = new Audio(CUSTOM_AUDIO_FILES[cue]);
        audio.volume = Math.max(0, Math.min(1, volume));
        await audio.play();
        return;
      } catch {
        // Fallback to synthesized chime if custom file is missing
      }
    }

    await unlockAudio();
    playSynthPattern(cue, volume);

    if (options.mode === 'CHIMES_AND_VOICE' && options.spokenMessage) {
      setTimeout(() => {
        speakPhrase(options.spokenMessage!, volume);
      }, 280);
    }
  } catch {
    // Never let audio playback block attendance UI
  }
};

