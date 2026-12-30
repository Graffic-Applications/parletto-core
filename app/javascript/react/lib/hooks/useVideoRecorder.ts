import { useCallback, useEffect, useRef, useState } from "react";
import {
  AUDIO_BITS_PER_SECOND,
  MAX_VIDEO_CLIP_SECONDS,
  VIDEO_BITS_PER_SECOND,
  VIDEO_CONSTRAINTS,
  cameraErrorMessage,
  preferredVideoRecordingType,
  videoClipFile,
} from "../utils/videoClip";
import { withWebmDuration } from "../utils/webmDuration";

/**
 * idle: closed. starting: waiting for the camera (the permission prompt).
 * previewing: the camera is on, not recording. recording. review: the clip
 * is recorded, the camera off, waiting for Send or Discard.
 */
export type VideoRecorderStatus =
  | "idle"
  | "starting"
  | "previewing"
  | "recording"
  | "review";

export interface RecordedVideoClip {
  file: File;
  /** An object URL of the file, to play it back before sending. */
  url: string;
}

export interface UseVideoRecorderOptions {
  /** The clip, when it is sent (not discarded). */
  onRecorded: (file: File) => void;
  maxSeconds?: number;
}

export interface UseVideoRecorderState {
  status: VideoRecorderStatus;
  /** The camera's live stream, while previewing or recording. */
  stream: MediaStream | null;
  /** Seconds recorded so far. */
  elapsed: number;
  /** The recorded clip, in review. */
  clip: RecordedVideoClip | null;
  /** Why the camera couldn't start, until the next try. */
  error: string | null;
  /** More than one camera: the flip button switches between them. */
  canFlip: boolean;
  /** Turns the camera on, the front one where there is a choice. */
  open: () => Promise<void>;
  record: () => void;
  /** Stops recording, turns the camera off and shows the clip. */
  stop: () => void;
  flip: () => Promise<void>;
  /** Hands over the clip and closes. */
  send: () => void;
  /** Throws away whatever there is, turns the camera off and closes. */
  close: () => void;
}

/**
 * Records one video clip at a time from the camera and microphone. The
 * recording stops by itself at maxSeconds, for review. Every track is
 * stopped when recording stops, on close and on unmount, so the camera's
 * in-use light goes out.
 */
export function useVideoRecorder({
  onRecorded,
  maxSeconds = MAX_VIDEO_CLIP_SECONDS,
}: UseVideoRecorderOptions): UseVideoRecorderState {
  const [status, setStatus] = useState<VideoRecorderStatus>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState<RecordedVideoClip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<string[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clipRef = useRef<RecordedVideoClip | null>(null);
  // Bumped by close: a camera granted, or a recording stopped, after it is
  // thrown away
  const sessionRef = useRef(0);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  const releaseCamera = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  const forgetClip = useCallback(() => {
    if (clipRef.current) URL.revokeObjectURL?.(clipRef.current.url);
    clipRef.current = null;
    setClip(null);
  }, []);

  const close = useCallback(() => {
    sessionRef.current += 1;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    releaseCamera();
    forgetClip();
    setError(null);
    setElapsed(0);
    setStatus("idle");
  }, [forgetClip, releaseCamera]);

  // The camera, front-facing unless a camera is named
  const getCamera = useCallback(
    (deviceId?: string) =>
      navigator.mediaDevices.getUserMedia({
        video: deviceId
          ? { ...VIDEO_CONSTRAINTS, deviceId: { exact: deviceId } }
          : { ...VIDEO_CONSTRAINTS, facingMode: "user" },
        audio: true,
      }),
    []
  );

  const showStream = useCallback((next: MediaStream) => {
    streamRef.current = next;
    setStream(next);
    setStatus("previewing");
  }, []);

  const open = useCallback(async () => {
    if (streamRef.current || recorderRef.current) return;
    const session = ++sessionRef.current;
    forgetClip();
    setError(null);
    setElapsed(0);
    setStatus("starting");

    let next: MediaStream;
    try {
      next = await getCamera();
    } catch (e) {
      if (session === sessionRef.current) {
        setError(cameraErrorMessage(e));
        setStatus("idle");
      }
      return;
    }
    if (session !== sessionRef.current) {
      next.getTracks().forEach((track) => track.stop());
      return;
    }
    showStream(next);

    // Labels and ids are only listed once the camera is allowed
    try {
      const devices =
        (await navigator.mediaDevices.enumerateDevices?.()) ?? [];
      if (session !== sessionRef.current) return;
      setCameras(
        devices
          .filter((device) => device.kind === "videoinput" && device.deviceId)
          .map((device) => device.deviceId)
      );
    } catch {
      setCameras([]);
    }
  }, [forgetClip, getCamera, showStream]);

  const flip = useCallback(async () => {
    const current = streamRef.current;
    if (!current || recorderRef.current || cameras.length < 2) return;
    const session = sessionRef.current;
    const currentId = current.getVideoTracks?.()[0]?.getSettings?.().deviceId;
    const index = currentId ? cameras.indexOf(currentId) : -1;
    const nextId = cameras[(index + 1) % cameras.length];
    // Phones can't hold two cameras open at once
    releaseCamera();
    setStatus("starting");
    try {
      const next = await getCamera(nextId);
      if (session !== sessionRef.current) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }
      showStream(next);
    } catch (e) {
      if (session !== sessionRef.current) return;
      setError(cameraErrorMessage(e));
      setStatus("idle");
    }
  }, [cameras, getCamera, releaseCamera, showStream]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    if (recorder.state !== "inactive") recorder.stop();
    else releaseCamera();
  }, [releaseCamera]);

  const record = useCallback(() => {
    const current = streamRef.current;
    if (!current || recorderRef.current) return;
    const session = sessionRef.current;

    let recorder: MediaRecorder;
    try {
      const mimeType = preferredVideoRecordingType();
      recorder = new MediaRecorder(current, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
        audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
      });
    } catch (e) {
      releaseCamera();
      setError(cameraErrorMessage(e));
      setStatus("idle");
      return;
    }

    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event: BlobEvent) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      releaseCamera();
      if (session !== sessionRef.current) return;
      if (chunks.length === 0) {
        setError("Nothing was recorded. Try again.");
        setStatus("idle");
        return;
      }
      const type = recorder.mimeType || chunks[0].type;
      // Chrome's WebM says nothing of its length: without it there is no
      // total time and no seeking until the clip has played through
      const durationMs = Date.now() - startedAt;
      void withWebmDuration(new Blob(chunks, { type }), durationMs).then(
        (blob) => {
          if (session !== sessionRef.current) return;
          const file = videoClipFile(blob);
          const recorded = { file, url: URL.createObjectURL(file) };
          clipRef.current = recorded;
          setClip(recorded);
          setStatus("review");
        }
      );
    });

    recorderRef.current = recorder;
    recorder.start();
    const startedAt = Date.now();
    setElapsed(0);
    setStatus("recording");

    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setElapsed(Math.min(seconds, maxSeconds));
      if (seconds >= maxSeconds) stop();
    }, 250);
  }, [maxSeconds, releaseCamera, stop]);

  const send = useCallback(() => {
    const recorded = clipRef.current;
    // The upload holds the file; the URL was only for the review
    close();
    if (recorded) onRecordedRef.current(recorded.file);
  }, [close]);

  // Leaving the conversation with the recorder open throws the clip away
  useEffect(() => () => close(), [close]);

  return {
    status,
    stream,
    elapsed,
    clip,
    error,
    canFlip: cameras.length > 1,
    open,
    record,
    stop,
    flip,
    send,
    close,
  };
}
