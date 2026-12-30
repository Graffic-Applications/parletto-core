import React from "react";
import { SendHorizontal, Square, SwitchCamera, Video } from "lucide-react";
import type { UseVideoRecorderState } from "../../lib/hooks/useVideoRecorder";
import { MAX_VIDEO_CLIP_SECONDS } from "../../lib/utils/videoClip";
import { formatClipTime } from "../../lib/utils/voiceClip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { cn } from "../../lib/utils/cn";

interface VideoRecordButtonProps {
  recorder: UseVideoRecorderState;
  disabled?: boolean;
}

/** The composer's camera button, next to the mic. */
export const VideoRecordButton = React.forwardRef<
  HTMLButtonElement,
  VideoRecordButtonProps
>(({ recorder, disabled }, ref) => {
  const busy = recorder.status !== "idle";
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => void recorder.open()}
      disabled={disabled || busy}
      className="composer-action-button"
      aria-label="Record video clip"
      title="Record video clip"
      aria-haspopup="dialog"
      data-video-record-button
    >
      <Video className="w-4 h-4" />
    </button>
  );
});
VideoRecordButton.displayName = "VideoRecordButton";

/** The video's current picture as a JPEG data URL, if it is showing one. */
function videoFrame(video: HTMLVideoElement | null): string | undefined {
  if (!video?.videoWidth || !video.videoHeight) return undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.drawImage(video, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return undefined;
  }
}

const BUTTON =
  "flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm rounded-md cursor-pointer min-h-11 md:min-h-9 disabled:opacity-50 disabled:cursor-not-allowed";

interface VideoRecorderDialogProps {
  recorder: UseVideoRecorderState;
  maxSeconds?: number;
  /** The sheet closed: the clip was sent, or not. */
  onClose?: (how: "sent" | "cancelled") => void;
}

/**
 * Slack's "Record video clip": the camera's picture, a red record button
 * and the time, then the clip played back with Send and Discard. Full
 * screen on a phone. When the camera can't be used, the reason.
 */
export const VideoRecorderDialog: React.FC<VideoRecorderDialogProps> = ({
  recorder,
  maxSeconds = MAX_VIDEO_CLIP_SECONDS,
  onClose,
}) => {
  const { status, stream, clip, error } = recorder;
  const open = status !== "idle" || !!error;
  const sentRef = React.useRef(false);
  const liveRef = React.useRef<HTMLVideoElement | null>(null);
  const recordRef = React.useRef<HTMLButtonElement | null>(null);
  const stopRef = React.useRef<HTMLButtonElement | null>(null);
  const sendRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    const video = liveRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) void video.play?.()?.catch?.(() => {});
  }, [stream]);

  // The review's poster: the camera's picture as recording starts. Without
  // one, Android's WebView shows its grey play icon over the whole video
  // instead of the first frame (PCORE-900).
  const [poster, setPoster] = React.useState<string | undefined>();
  React.useEffect(() => {
    if (status === "recording") setPoster(videoFrame(liveRef.current));
    else if (status !== "review") setPoster(undefined);
  }, [status]);

  // Focus follows the next step, for the keyboard
  React.useEffect(() => {
    if (status === "previewing") recordRef.current?.focus();
    else if (status === "recording") stopRef.current?.focus();
    else if (status === "review") sendRef.current?.focus();
  }, [status]);

  // The front camera is shown as a mirror, as every camera app does
  const facing = stream?.getVideoTracks?.()[0]?.getSettings?.().facingMode;
  const mirrored = facing !== "environment";
  const recording = status === "recording";
  const live = status === "previewing" || recording;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          sentRef.current = false;
          recorder.close();
          onClose?.("cancelled");
        }
      }}
    >
      <DialogContent
        fullScreenOnPhone
        className="sm:max-w-xl"
        data-video-recorder
        onCloseAutoFocus={(event) => {
          // Sent: the composer focuses its editor itself
          if (sentRef.current) event.preventDefault();
          sentRef.current = false;
        }}
      >
        <div className="flex flex-col gap-1.5 text-left pr-8">
          <DialogTitle className="text-lg font-semibold text-gray-900">
            Record video clip
          </DialogTitle>
          <DialogDescription className="sr-only">
            Record up to {formatClipTime(maxSeconds)} from your camera, then
            send it or discard it.
          </DialogDescription>
        </div>

        <div className={cn("flex flex-col gap-3", PHONE_DIALOG_BODY)}>
          {error ? (
            <p
              role="alert"
              className="text-sm text-red-600"
              data-video-recorder-error
            >
              {error}
            </p>
          ) : (
            <div className="relative overflow-hidden rounded-md bg-black aspect-video max-md:aspect-auto max-md:flex-1 max-md:min-h-48">
              {status === "review" && clip ? (
                <video
                  key={clip.url}
                  src={clip.url}
                  poster={poster}
                  controls
                  playsInline
                  className="absolute inset-0 w-full h-full object-contain"
                  data-video-recorder-review
                  aria-label="Recorded video clip"
                />
              ) : (
                <video
                  ref={liveRef}
                  muted
                  playsInline
                  autoPlay
                  className={cn(
                    "absolute inset-0 w-full h-full object-cover",
                    mirrored && "-scale-x-100",
                    !live && "invisible"
                  )}
                  data-video-recorder-preview
                  aria-label="Camera preview"
                />
              )}
              {status === "starting" && (
                <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
                  Waiting for the camera…
                </p>
              )}
              {recording && (
                <div className="absolute top-2 left-2 flex items-center gap-2 rounded-full bg-black/60 px-2.5 py-1 text-sm text-white tabular-nums">
                  <span
                    className="w-2.5 h-2.5 rounded-full bg-red-600 motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                  <span className="sr-only">Recording, </span>
                  <time data-video-recording-time>
                    {formatClipTime(recorder.elapsed)}
                  </time>
                  <span className="text-white/70">
                    {" "}
                    / {formatClipTime(maxSeconds)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 min-h-14">
          {status === "previewing" && (
            <>
              {recorder.canFlip && (
                <button
                  type="button"
                  onClick={() => void recorder.flip()}
                  className={cn(BUTTON, "text-gray-700 hover:bg-gray-100")}
                  aria-label="Switch camera"
                  title="Switch camera"
                >
                  <SwitchCamera className="w-5 h-5" aria-hidden="true" />
                </button>
              )}
              <button
                ref={recordRef}
                type="button"
                onClick={recorder.record}
                className="flex items-center justify-center w-14 h-14 rounded-full border-4 border-gray-300 cursor-pointer hover:border-gray-400"
                aria-label="Start recording"
                title="Start recording"
                data-video-record-start
              >
                <span
                  className="w-10 h-10 rounded-full bg-red-600"
                  aria-hidden="true"
                />
              </button>
            </>
          )}
          {recording && (
            <button
              ref={stopRef}
              type="button"
              onClick={recorder.stop}
              className="flex items-center justify-center w-14 h-14 rounded-full border-4 border-gray-300 cursor-pointer hover:border-gray-400"
              aria-label="Stop recording"
              title="Stop recording"
              data-video-record-stop
            >
              <Square
                className="w-6 h-6 fill-red-600 text-red-600"
                aria-hidden="true"
              />
            </button>
          )}
          {status === "review" && (
            <>
              <button
                type="button"
                onClick={() => {
                  sentRef.current = false;
                  recorder.close();
                  onClose?.("cancelled");
                }}
                className={cn(BUTTON, "text-gray-700 hover:bg-gray-100")}
              >
                Discard
              </button>
              <button
                ref={sendRef}
                type="button"
                onClick={() => {
                  sentRef.current = true;
                  recorder.send();
                  onClose?.("sent");
                }}
                className={cn(
                  BUTTON,
                  "bg-parletto-plum text-white hover:bg-parletto-plum/90"
                )}
                aria-label="Send video clip"
              >
                <SendHorizontal className="w-4 h-4" aria-hidden="true" />
                Send
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
