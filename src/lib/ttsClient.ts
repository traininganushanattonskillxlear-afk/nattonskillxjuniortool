export type TtsSpeaker = 'Chiku' | 'Anaya' | 'Ajji';

export interface SceneVoiceover {
  audioBase64: string;
  mimeType: 'audio/wav';
  durationSeconds: number;
  envelope: number[];
  mouthStates: number[];
  fps: number;
  source?: 'gemini' | 'standard';
}

export class TtsRateLimitError extends Error {
  readonly code = 'RATE_LIMITED' as const;
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds = 900) {
    super(message);
    this.name = 'TtsRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const memoryVoiceCache = new Map<string, SceneVoiceover>();
let clientRateLimitedUntil = 0;

export function isTtsRateLimited(): boolean {
  return Date.now() < clientRateLimitedUntil;
}

export function buildVoiceCacheKey(speaker: TtsSpeaker, text: string): string {
  return `${speaker}::${text.trim()}`;
}

export async function fetchSceneVoiceover(
  speaker: TtsSpeaker,
  text: string,
): Promise<SceneVoiceover> {
  const key = buildVoiceCacheKey(speaker, text);
  const hit = memoryVoiceCache.get(key);
  if (hit) return hit;

  // Short-circuit cleanly only if server itself returned 429
  if (isTtsRateLimited()) {
    throw new TtsRateLimitError(
      'Using built-in device voiceover while voice service resets.',
      Math.max(1, Math.ceil((clientRateLimitedUntil - Date.now()) / 1000)),
    );
  }

  const res = await fetch('/api/videos/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ speaker, text: text.trim().slice(0, 1200) }),
  });

  const payload = await res.json().catch(() => ({}));
  if (res.status === 429) {
    const retryAfter = Math.max(30, Number(payload?.retryAfterSeconds) || 120);
    clientRateLimitedUntil = Date.now() + retryAfter * 1000;
    throw new TtsRateLimitError(
      payload?.error || 'Voiceover service is temporarily busy.',
      retryAfter,
    );
  }

  if (!res.ok) {
    throw new Error(
      payload?.error || `Voiceover generation failed (HTTP ${res.status}).`,
    );
  }
  if (!payload?.audioBase64) {
    throw new Error('Voiceover service returned empty audio.');
  }

  const entry: SceneVoiceover = {
    audioBase64: payload.audioBase64,
    mimeType: 'audio/wav',
    durationSeconds: Number(payload.durationSeconds) || 5,
    envelope: Array.isArray(payload.envelope) ? payload.envelope : [0],
    mouthStates: Array.isArray(payload.mouthStates) ? payload.mouthStates : [0],
    fps: Number(payload.fps) || 12,
    source: payload.source === 'gemini' ? 'gemini' : 'standard',
  };
  memoryVoiceCache.set(key, entry);
  return entry;
}

export function wavBase64ToObjectUrl(base64: string): string {
  const clean = base64.replace(/^data:audio\/(wav|x-wav);base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

/**
 * Picks a friendly browser voice for each character so lessons keep speaking
 * smoothly when Gemini TTS hits its free-tier daily quota.
 */
function pickBrowserVoice(speaker: TtsSpeaker): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const english = voices.filter((v) => /^en/i.test(v.lang));
  const pool = english.length > 0 ? english : voices;
  const indian = pool.find((v) => /en-IN/i.test(v.lang));
  const female = pool.find((v) =>
    /female|samantha|karen|moira|tessa|veena|heera|zira|google uk english female/i.test(
      v.name,
    ),
  );
  const male = pool.find((v) =>
    /male|daniel|rishi|david|alex|fred|google uk english male/i.test(v.name),
  );

  if (speaker === 'Anaya') return female || indian || pool[0];
  if (speaker === 'Ajji') return indian || female || pool[0];
  return male || pool[0];
}

export function stopBrowserFallback() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export interface BrowserSpeechHandle {
  cancel: () => void;
}

/**
 * Speaks dialogue aloud using the browser's built-in SpeechSynthesis engine
 * with distinct pitch/rate tuning per character and gentle speaking pulse callbacks.
 */
export function speakWithBrowserFallback(
  speaker: TtsSpeaker,
  text: string,
  callbacks: {
    onEnergy?: (energy: number) => void;
    onEnd?: () => void;
  },
): BrowserSpeechHandle | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }

  stopBrowserFallback();

  let cancelled = false;
  let pulseTimer: number | null = null;
  let phase = 0;

  const startPulse = () => {
    if (pulseTimer) window.clearInterval(pulseTimer);
    pulseTimer = window.setInterval(() => {
      if (cancelled) return;
      phase += 0.65;
      const e = 0.25 + Math.abs(Math.sin(phase)) * 0.55;
      callbacks.onEnergy?.(e);
    }, 95);
  };

  const stopPulse = () => {
    if (pulseTimer) {
      window.clearInterval(pulseTimer);
      pulseTimer = null;
    }
    callbacks.onEnergy?.(0);
  };

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickBrowserVoice(speaker);
  if (voice) utterance.voice = voice;

  if (speaker === 'Chiku') {
    utterance.pitch = 1.12;
    utterance.rate = 1.02;
  } else if (speaker === 'Anaya') {
    utterance.pitch = 1.18;
    utterance.rate = 1.0;
  } else {
    // Ajji: warm, calm storytelling pace
    utterance.pitch = 0.94;
    utterance.rate = 0.92;
  }

  utterance.onstart = () => {
    if (!cancelled) startPulse();
  };
  utterance.onboundary = () => {
    if (!cancelled) callbacks.onEnergy?.(0.85);
  };
  utterance.onend = () => {
    stopPulse();
    if (!cancelled) callbacks.onEnd?.();
  };
  utterance.onerror = () => {
    stopPulse();
    if (!cancelled) callbacks.onEnd?.();
  };

  try {
    startPulse();
    window.setTimeout(() => {
      if (!cancelled) {
        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          stopPulse();
        }
      }
    }, 40);
  } catch {
    stopPulse();
    return null;
  }

  return {
    cancel: () => {
      cancelled = true;
      stopPulse();
      stopBrowserFallback();
    },
  };
}
