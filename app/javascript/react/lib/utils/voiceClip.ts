// Voice clips: recorded in the composer with MediaRecorder and sent as an
// ordinary attachment, in whatever container the browser records (WebM/Opus
// in Chrome and Firefox, MP4/AAC in Safari). Nothing is transcoded.

/** A clip stops, and is sent, at five minutes: a few MB, far below 50 MB. */
export const MAX_VOICE_CLIP_SECONDS = 5 * 60;

/** Bars in a voice clip's waveform. */
export const WAVEFORM_BARS = 40;

// The first one the browser can record, in order of preference
const RECORDING_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

/** Whether this browser can record from the microphone at all. */
export function voiceRecordingSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder === "function" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/** The type to ask MediaRecorder for, or "" for the browser's default. */
export function preferredRecordingType(): string {
  const isTypeSupported = window.MediaRecorder?.isTypeSupported;
  if (typeof isTypeSupported !== "function") return "";
  return (
    RECORDING_TYPES.find((type) =>
      isTypeSupported.call(window.MediaRecorder, type)
    ) ?? ""
  );
}

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/mp4": "m4a",
  "video/mp4": "m4a",
  "audio/ogg": "ogg",
};

/**
 * The recording as a file to attach. Its type drops the codecs parameter
 * ("audio/webm;codecs=opus" is stored as "audio/webm") and a video/ container
 * type becomes audio/, so the message shows a player rather than a video.
 */
export function voiceClipFile(blob: Blob, recordedAt: Date = new Date()): File {
  const container = (blob.type.split(";")[0] || "audio/webm")
    .trim()
    .toLowerCase()
    .replace(/^video\//, "audio/");
  const extension = EXTENSIONS[container] ?? "webm";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${recordedAt.getFullYear()}-${pad(recordedAt.getMonth() + 1)}-${pad(recordedAt.getDate())}` +
    ` at ${pad(recordedAt.getHours())}.${pad(recordedAt.getMinutes())}.${pad(recordedAt.getSeconds())}`;
  return new File([blob], `Voice clip ${stamp}.${extension}`, {
    type: container,
  });
}

/** Whether a file name is one voiceClipFile gave a recording. */
export function isVoiceClipName(name: string): boolean {
  return /^Voice clip \d{4}-\d{2}-\d{2} at [\d.]+\.(webm|m4a|ogg)$/.test(name);
}

/** 75 seconds as "1:15". */
export function formatClipTime(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * The loudest sample in each of `bars` equal slices of the audio, scaled so
 * the loudest bar is 1. Silence gives all zeros.
 */
export function computePeaks(samples: Float32Array, bars: number): number[] {
  const peaks = new Array<number>(bars).fill(0);
  if (samples.length === 0) return peaks;
  const size = samples.length / bars;
  for (let bar = 0; bar < bars; bar++) {
    const start = Math.floor(bar * size);
    const end = Math.max(start + 1, Math.floor((bar + 1) * size));
    let peak = 0;
    for (let i = start; i < end && i < samples.length; i++) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
    }
    peaks[bar] = peak;
  }
  const loudest = Math.max(...peaks);
  return loudest > 0 ? peaks.map((peak) => peak / loudest) : peaks;
}

/** What to tell someone whose recording couldn't start. */
export function microphoneErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow it in your browser or app settings, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No microphone was found.";
  }
  if (name === "NotReadableError") {
    return "The microphone is in use by another app.";
  }
  return "Couldn't start recording. Try again.";
}

export interface DecodedClip {
  duration: number;
  peaks: number[];
  /** The clip's bytes, to play from without downloading it again. */
  blob: Blob;
}

const MAX_DECODED_CLIPS = 50;
const decodedClips = new Map<string, Promise<DecodedClip | null>>();

/**
 * Downloads a clip from its (authorized) attachment URL once and decodes it
 * for its true duration and waveform. MediaRecorder's WebM has no duration
 * in its header, so <audio> alone reports Infinity. Null when the browser
 * can't fetch or decode it; the player then makes do without.
 */
export function decodeClip(url: string): Promise<DecodedClip | null> {
  let decoded = decodedClips.get(url);
  if (!decoded) {
    decoded = fetchAndDecode(url);
    decodedClips.set(url, decoded);
    // Holds the bytes, so only the most recent clips
    if (decodedClips.size > MAX_DECODED_CLIPS) {
      decodedClips.delete(decodedClips.keys().next().value!);
    }
  }
  return decoded;
}

/** Tests only: forget decoded clips. */
export function clearDecodedClips() {
  decodedClips.clear();
}

async function fetchAndDecode(url: string): Promise<DecodedClip | null> {
  const AudioContextClass =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextClass || typeof fetch !== "function") return null;
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const context = new AudioContextClass();
    try {
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      return {
        duration: buffer.duration,
        peaks: computePeaks(buffer.getChannelData(0), WAVEFORM_BARS),
        blob,
      };
    } finally {
      void context.close?.();
    }
  } catch {
    return null;
  }
}
