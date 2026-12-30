import React from "react";
import { X } from "lucide-react";
import { Dialog, DialogContent } from "../ui/dialog";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { VideoSpeedPill } from "../messages/VideoAttachmentSpeeds";

export interface PlayableMedia {
  url: string;
  filename: string;
}

// The controls start below the status bar and notch
const BELOW_NOTCH = { top: "calc(env(safe-area-inset-top, 0px) + 16px)" };

interface MediaDialogProps {
  /** The video or audio file to play; null when the player is closed */
  media: PlayableMedia | null;
  onClose: () => void;
}

/**
 * A video (or audio file) from Files, played full screen in the app rather
 * than in a new tab: on a phone that left the app, and the native shells'
 * browser tab can't read the assets CDN. No crossorigin attribute, so the
 * request carries the assets cookie. It plays at this device's speed, with
 * the messages' speed button beside Close.
 */
export const MediaDialog: React.FC<MediaDialogProps> = ({ media, onClose }) => {
  const [video, setVideo] = React.useState<HTMLVideoElement | null>(null);
  useCloseOnBack(!!media, onClose);
  if (!media) return null;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        showClose={false}
        aria-describedby={undefined}
        className="inset-0 translate-x-0 translate-y-0 w-full h-full max-w-none overflow-hidden p-0 border-none bg-black shadow-none sm:rounded-none"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="fixed left-4 right-36 z-20 h-11 flex items-center text-white text-sm font-medium"
          style={BELOW_NOTCH}
        >
          <span className="truncate">{media.filename}</span>
        </div>
        <button
          onClick={onClose}
          style={BELOW_NOTCH}
          className="fixed right-4 z-20 text-white hover:text-gray-300 transition-colors flex items-center justify-center w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="fixed right-18 z-20 flex h-11 items-center" style={BELOW_NOTCH}>
          <VideoSpeedPill video={video} />
        </div>
        <div
          className="w-full h-full flex items-center justify-center sm:p-12"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <video
            ref={setVideo}
            src={media.url}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="max-w-full max-h-full"
            data-media-player
            aria-label={media.filename}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
