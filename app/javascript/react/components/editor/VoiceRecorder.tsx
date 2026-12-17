import React from "react";
import { Mic, SendHorizontal, X } from "lucide-react";
import type { UseVoiceRecorderState } from "../../lib/hooks/useVoiceRecorder";
import {
  MAX_VOICE_CLIP_SECONDS,
  formatClipTime,
} from "../../lib/utils/voiceClip";

interface VoiceRecordButtonProps {
  recorder: UseVoiceRecorderState;
  disabled?: boolean;
}

/** The composer's mic button, in its toolbar row. */
export const VoiceRecordButton = React.forwardRef<
  HTMLButtonElement,
  VoiceRecordButtonProps
>(({ recorder, disabled }, ref) => {
  const busy = recorder.status !== "idle";
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => void recorder.start()}
      disabled={disabled || busy}
      className="composer-action-button"
      aria-label="Record voice clip"
      title="Record voice clip"
      aria-pressed={busy}
      data-voice-record-button
    >
      <Mic className="w-4 h-4" />
    </button>
  );
});
VoiceRecordButton.displayName = "VoiceRecordButton";

interface VoiceRecordingBarProps {
  recorder: UseVoiceRecorderState;
  maxSeconds?: number;
  /** The bar closed: the clip was sent or cancelled, or the error dismissed. */
  onClose?: (how: "sent" | "cancelled" | "dismissed") => void;
}

/**
 * While recording: the time, Cancel and Send, as in Slack. Escape cancels.
 * When the microphone can't be used, the reason, in its place.
 */
export const VoiceRecordingBar: React.FC<VoiceRecordingBarProps> = ({
  recorder,
  maxSeconds = MAX_VOICE_CLIP_SECONDS,
  onClose,
}) => {
  const sendRef = React.useRef<HTMLButtonElement | null>(null);
  const recording = recorder.status === "recording";

  React.useEffect(() => {
    if (recording) sendRef.current?.focus();
  }, [recording]);

  if (recorder.error) {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 bg-gray-50 border-t border-gray-200"
        data-voice-recorder-error
      >
        <span className="flex-1">{recorder.error}</span>
        <button
          type="button"
          onClick={() => {
            recorder.clearError();
            onClose?.("dismissed");
          }}
          className="p-1 rounded text-gray-600 hover:bg-gray-200 cursor-pointer min-h-11 min-w-11 md:min-h-0 md:min-w-0 flex items-center justify-center"
          aria-label="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (recorder.status === "idle") return null;

  const close = (keep: boolean) => {
    if (keep) recorder.finish();
    else recorder.cancel();
    onClose?.(keep ? "sent" : "cancelled");
  };

  return (
    <div
      className="flex items-center gap-3 px-3 py-2 border-t border-gray-200 bg-gray-50"
      data-voice-recording-bar
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close(false);
        }
      }}
    >
      <span
        className={`w-2.5 h-2.5 rounded-full shrink-0 ${recording ? "bg-red-600 animate-pulse" : "bg-gray-400"}`}
        aria-hidden="true"
      />
      <span className="flex-1 text-sm text-gray-700 tabular-nums">
        {recording ? (
          <>
            <span className="sr-only">Recording, </span>
            <time data-voice-recording-time>
              {formatClipTime(recorder.elapsed)}
            </time>
            <span className="text-gray-400"> / {formatClipTime(maxSeconds)}</span>
          </>
        ) : (
          "Waiting for the microphone…"
        )}
      </span>
      <button
        type="button"
        onClick={() => close(false)}
        className="px-3 py-1.5 text-sm rounded-md text-gray-700 hover:bg-gray-200 cursor-pointer min-h-11 md:min-h-0"
      >
        Cancel
      </button>
      <button
        ref={sendRef}
        type="button"
        onClick={() => close(true)}
        disabled={!recording}
        className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md bg-parletto-plum text-white hover:bg-parletto-plum/90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-11 md:min-h-0"
        aria-label="Send voice clip"
      >
        <SendHorizontal className="w-4 h-4" aria-hidden="true" />
        Send
      </button>
    </div>
  );
};
