import React from "react";
import { createPortal } from "react-dom";
import { formatAudioSpeed, nextAudioSpeed } from "../../lib/utils/audioSpeed";
import { useAudioSpeed } from "../../lib/hooks/useAudioSpeed";

interface VideoSpeedPillProps {
  /** The video to set the rate on; null until it's there */
  video: HTMLVideoElement | null;
  className?: string;
}

/**
 * The 1× → 1.5× → 2× button for a video, the voice clips' speed
 * (useAudioSpeed): one speed on this device for every player. Sets
 * defaultPlaybackRate too, so the rate holds when playback starts later and
 * when the source loads again (that resets playbackRate to it).
 */
export const VideoSpeedPill: React.FC<VideoSpeedPillProps> = ({
  video,
  className = "video-speed-pill",
}) => {
  const [speed, setSpeed] = useAudioSpeed();

  React.useEffect(() => {
    if (!video) return;
    video.defaultPlaybackRate = speed;
    video.playbackRate = speed;
  }, [video, speed]);

  return (
    <button
      type="button"
      onClick={(event) => {
        // Not a click on the message (image viewer, thread)
        event.stopPropagation();
        setSpeed(nextAudioSpeed(speed));
      }}
      className={className}
      aria-label={`Playback speed, ${formatAudioSpeed(speed)}`}
      title={`Playback speed, ${formatAudioSpeed(speed)}`}
      data-video-speed
    >
      {formatAudioSpeed(speed)}
    </button>
  );
};

interface VideoAttachment {
  host: HTMLElement;
  video: HTMLVideoElement;
}

/**
 * Puts a VideoSpeedPill over the top-right corner of each video attachment
 * in a message's rendered HTML (see MessagesHelper#highlight_mentions). The
 * video moves into a box as wide as it is, for the pill to sit on; its native
 * controls stay. A fullscreen video is shown without the pill.
 */
export function useVideoAttachmentSpeeds(
  containerRef: React.RefObject<HTMLElement | null>,
  contentHtml: string
): React.ReactNode {
  const [attachments, setAttachments] = React.useState<VideoAttachment[]>([]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      setAttachments([]);
      return;
    }
    const found: VideoAttachment[] = [];
    container
      .querySelectorAll<HTMLVideoElement>("figure.attachment video")
      .forEach((video) => {
        let frame = video.parentElement;
        if (!frame?.hasAttribute("data-video-frame")) {
          frame = document.createElement("div");
          frame.setAttribute("data-video-frame", "");
          frame.className = "video-frame";
          video.before(frame);
          frame.append(video);
        }
        let host = frame.querySelector<HTMLElement>("[data-video-speed-host]");
        if (!host) {
          host = document.createElement("div");
          host.setAttribute("data-video-speed-host", "");
          host.className = "video-frame__speed";
          frame.append(host);
        }
        found.push({ host, video });
      });
    setAttachments(found);
  }, [containerRef, contentHtml]);

  return attachments.map(({ host, video }, index) =>
    createPortal(<VideoSpeedPill video={video} />, host, `video:${index}`)
  );
}
