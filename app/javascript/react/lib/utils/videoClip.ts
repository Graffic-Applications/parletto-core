// Video clips (PCORE-893): recorded in the composer from the camera with
// MediaRecorder and sent as an ordinary video attachment, in whatever
// container the browser records (WebM/VP9 or VP8 in Chrome and Firefox,
// MP4 in Safari). Nothing is transcoded.

/**
 * A clip stops at two minutes. Recorded at VIDEO_BITS_PER_SECOND and
 * AUDIO_BITS_PER_SECOND, that is 120 s × 2.628 Mbit/s ≈ 39.4 MB, under the
 * 50 MB attachment limit.
 */
export const MAX_VIDEO_CLIP_SECONDS = 2 * 60;

/** Chrome's default; asked for so Safari doesn't pick a higher one. */
export const VIDEO_BITS_PER_SECOND = 2_500_000;
export const AUDIO_BITS_PER_SECOND = 128_000;

/** What to ask the camera for: 720p is plenty at that bitrate. */
export const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
};

// The first one the browser can record, in order of preference
const RECORDING_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

/** The type to ask MediaRecorder for, or "" when it can't record video. */
export function preferredVideoRecordingType(): string {
  if (typeof window === "undefined") return "";
  const isTypeSupported = window.MediaRecorder?.isTypeSupported;
  if (typeof isTypeSupported !== "function") return "";
  return (
    RECORDING_TYPES.find((type) =>
      isTypeSupported.call(window.MediaRecorder, type)
    ) ?? ""
  );
}

/** Whether this browser can record video from the camera. */
export function videoRecordingSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder === "function" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    preferredVideoRecordingType() !== ""
  );
}

const EXTENSIONS: Record<string, string> = {
  "video/webm": "webm",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/**
 * The recording as a file to attach, like a picked video. Its type drops
 * the codecs parameter ("video/webm;codecs=vp9,opus" is stored as
 * "video/webm").
 */
export function videoClipFile(blob: Blob, recordedAt: Date = new Date()): File {
  const container = (blob.type.split(";")[0] || "video/webm")
    .trim()
    .toLowerCase();
  const extension = EXTENSIONS[container] ?? "webm";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${recordedAt.getFullYear()}-${pad(recordedAt.getMonth() + 1)}-${pad(recordedAt.getDate())}` +
    ` at ${pad(recordedAt.getHours())}.${pad(recordedAt.getMinutes())}.${pad(recordedAt.getSeconds())}`;
  return new File([blob], `Video clip ${stamp}.${extension}`, {
    type: container,
  });
}

/** What to tell someone whose camera couldn't start. */
export function cameraErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera access is blocked. Allow the camera and microphone in your browser or app settings, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found.";
  }
  if (name === "NotReadableError") {
    return "The camera is in use by another app.";
  }
  return "Couldn't start the camera. Try again.";
}
