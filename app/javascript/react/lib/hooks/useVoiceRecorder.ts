import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_VOICE_CLIP_SECONDS,
  microphoneErrorMessage,
  preferredRecordingType,
  voiceClipFile,
} from "../utils/voiceClip";

export type VoiceRecorderStatus = "idle" | "starting" | "recording";

export interface UseVoiceRecorderOptions {
  /** The finished clip, when the recording is sent (not cancelled). */
  onRecorded: (file: File) => void;
  maxSeconds?: number;
}

export interface UseVoiceRecorderState {
  status: VoiceRecorderStatus;
  /** Seconds recorded so far. */
  elapsed: number;
  /** Why the last recording couldn't start, until the next try. */
  error: string | null;
  start: () => Promise<void>;
  /** Stops and hands over the clip. */
  finish: () => void;
  /** Stops and throws the clip away. */
  cancel: () => void;
  clearError: () => void;
}

/**
 * Records one voice clip at a time from the microphone. The recording stops
 * by itself, and is sent, at maxSeconds.
 */
export function useVoiceRecorder({
  onRecorded,
  maxSeconds = MAX_VOICE_CLIP_SECONDS,
}: UseVoiceRecorderOptions): UseVoiceRecorderState {
  const [status, setStatus] = useState<VoiceRecorderStatus>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const keepRef = useRef(false);
  // A start the user cancelled (or unmounted) while the permission prompt
  // was still up
  const startIdRef = useRef(0);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  const releaseMicrophone = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(
    (keep: boolean) => {
      startIdRef.current += 1;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      keepRef.current = keep;
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      } else {
        releaseMicrophone();
      }
      setStatus("idle");
    },
    [releaseMicrophone]
  );

  const finish = useCallback(() => stop(true), [stop]);
  const cancel = useCallback(() => stop(false), [stop]);

  const start = useCallback(async () => {
    if (recorderRef.current) return;
    const startId = ++startIdRef.current;
    setError(null);
    setElapsed(0);
    setStatus("starting");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      if (startId === startIdRef.current) {
        setError(microphoneErrorMessage(e));
        setStatus("idle");
      }
      return;
    }
    if (startId !== startIdRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    let recorder: MediaRecorder;
    try {
      const mimeType = preferredRecordingType();
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (e) {
      stream.getTracks().forEach((track) => track.stop());
      setError(microphoneErrorMessage(e));
      setStatus("idle");
      return;
    }

    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event: BlobEvent) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      releaseMicrophone();
      if (!keepRef.current || chunks.length === 0) return;
      const type = recorder.mimeType || chunks[0].type;
      onRecordedRef.current(voiceClipFile(new Blob(chunks, { type })));
    });

    streamRef.current = stream;
    recorderRef.current = recorder;
    recorder.start();
    setStatus("recording");

    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setElapsed(Math.min(seconds, maxSeconds));
      if (seconds >= maxSeconds) stop(true);
    }, 250);
  }, [maxSeconds, releaseMicrophone, stop]);

  // Leaving the conversation mid-recording throws the clip away
  useEffect(() => () => stop(false), [stop]);

  const clearError = useCallback(() => setError(null), []);

  return { status, elapsed, error, start, finish, cancel, clearError };
}
