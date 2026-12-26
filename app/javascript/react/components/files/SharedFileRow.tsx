import React, { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  File as FileIcon,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
} from "lucide-react";
import { SharedFile, SharedFileType } from "../../lib/services/files";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatFullDateTime, formatRelativeTime } from "../../lib/utils/dateFormatting";
import { ImageDialog } from "../dialogs/ImageDialog";
import { MediaDialog } from "./MediaDialog";
import { FileActionsSheet, shareOrDownload } from "./FileActionsSheet";
import { useLongPress } from "../../lib/hooks/useLongPress";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { PHONE_QUERY } from "../layout/AppToaster";

const channelLabel = (channel: SharedFile["channel"]) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

// 1023 B, 4.2 KB, 12 MB
export const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${units[unit]}`;
};

const kindOf = (file: SharedFile): SharedFileType => {
  const type = file.content_type ?? "";
  if (type.startsWith("image/")) return "images";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return "documents";
};

// What a <video> plays in the browsers we support, as in a message
// (MessagesHelper): a voice clip or song plays in the same player
const PLAYABLE_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/wave",
  "audio/aac",
  "audio/webm",
  "audio/mp4",
  "audio/x-m4a",
]);

const playable = (file: SharedFile) =>
  !!file.url &&
  PLAYABLE_TYPES.has((file.content_type ?? "").split(";")[0].trim().toLowerCase());

const FilePreview: React.FC<{ file: SharedFile }> = ({ file }) => {
  const kind = kindOf(file);
  if (kind === "images" && file.url) {
    return (
      <img
        src={file.url}
        alt=""
        loading="lazy"
        className="w-10 h-10 rounded object-cover bg-gray-100 shrink-0"
      />
    );
  }
  const Icon =
    kind === "images"
      ? FileImage
      : kind === "video"
        ? FileVideo
        : kind === "audio"
          ? FileAudio
          : file.content_type?.startsWith("text/") ||
              file.content_type === "application/pdf"
            ? FileText
            : FileIcon;
  return (
    <span className="w-10 h-10 rounded bg-gray-100 text-gray-500 flex items-center justify-center shrink-0">
      <Icon className="w-5 h-5" aria-hidden="true" />
    </span>
  );
};

interface SharedFileRowProps {
  file: SharedFile;
  organizationId: number | string;
  // Within one channel's list the link says "the message", not the channel
  channelKnown?: boolean;
  // Called before following the link to the message (closes a dialog)
  onOpenMessage?: () => void;
}

/**
 * A file on the Files page and in a channel's details: an image's thumbnail
 * or name opens it in the image viewer, a video's or audio file's in the
 * player; any other file's name downloads it, or on a phone hands it to the
 * share sheet. The link under it opens its message (in its thread for a
 * reply). On a phone a long press offers Share, Open message and Copy link.
 */
export const SharedFileRow: React.FC<SharedFileRowProps> = ({
  file,
  organizationId,
  channelKnown = false,
  onOpenMessage,
}) => {
  // In the app, not a new tab: on a phone that left the app (and the native
  // shell's browser tab can't read the assets CDN)
  const [viewing, setViewing] = useState(false);
  const viewable = kindOf(file) === "images" && !!file.url;
  const [playing, setPlaying] = useState(false);
  const plays = playable(file);
  const opens = viewable || plays;
  const open = () => (viewable ? setViewing(true) : setPlaying(true));

  const phone = useMediaQuery(PHONE_QUERY);
  const navigate = useNavigate();
  const rowRef = useRef<HTMLLIElement>(null);
  // The long-press sheet, and where it renders: inside the channel details
  // dialog, which would otherwise take its taps
  const [actions, setActions] = useState<{ container: Element | null } | null>(null);
  const longPress = useLongPress({
    // Not a press in the viewer, player or sheet, whose events bubble here
    // through their portals
    shouldStart: (e) => phone && !!rowRef.current?.contains(e.target as Node),
    onLongPress: () =>
      setActions({ container: rowRef.current?.closest("[role='dialog']") ?? null }),
  });

  const path = messagePath(
    organizationId,
    file.channel.id,
    file.message_id,
    file.thread_root_id
  );

  return (
    <li
      ref={rowRef}
      data-file-row={file.id}
      className="flex items-center gap-3 px-4 py-3 border-b border-gray-200 hover:bg-gray-100 transition-colors max-sm:select-none max-sm:[-webkit-touch-callout:none]"
      {...longPress}
    >
      {opens ? (
        <button
          type="button"
          onClick={open}
          className="shrink-0 rounded"
          aria-label={`${viewable ? "View" : "Play"} ${file.filename}`}
          tabIndex={-1}
        >
          <FilePreview file={file} />
        </button>
      ) : (
        <FilePreview file={file} />
      )}
      <div className="flex-1 min-w-0">
        {opens || (phone && file.url) ? (
          <button
            type="button"
            onClick={opens ? open : () => void shareOrDownload(file)}
            className="block max-w-full text-left text-sm font-semibold text-gray-900 truncate hover:underline"
          >
            {file.filename}
          </button>
        ) : file.url ? (
          <a
            href={file.url}
            target="_blank"
            rel="noopener noreferrer"
            download={file.filename}
            className="block text-sm font-semibold text-gray-900 truncate hover:underline"
          >
            {file.filename}
          </a>
        ) : (
          <span className="block text-sm font-semibold text-gray-900 truncate">
            {file.filename}
          </span>
        )}
        <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
          <span className="text-gray-700">{file.user.name}</span>
          {!channelKnown && <span>in</span>}
          <Link
            to={path}
            onClick={onOpenMessage}
            className="text-parletto-plum font-medium hover:underline"
            title="Open the message"
          >
            {channelKnown
              ? file.thread_root_id
                ? "in a thread"
                : "Open message"
              : `${channelLabel(file.channel)}${file.thread_root_id ? " (thread)" : ""}`}
          </Link>
          <span aria-hidden="true">·</span>
          <time dateTime={file.shared_at} title={formatFullDateTime(file.shared_at)}>
            {formatRelativeTime(file.shared_at)}
          </time>
          <span aria-hidden="true">·</span>
          <span>{formatFileSize(file.byte_size)}</span>
        </div>
      </div>
      {viewable && (
        <ImageDialog
          images={
            viewing
              ? [{ url: file.url as string, filename: file.filename }]
              : null
          }
          onClose={() => setViewing(false)}
        />
      )}
      {plays && (
        <MediaDialog
          media={playing ? { url: file.url as string, filename: file.filename } : null}
          onClose={() => setPlaying(false)}
        />
      )}
      {phone && (
        <FileActionsSheet
          file={actions ? file : null}
          container={actions?.container}
          onClose={() => setActions(null)}
          onOpenMessage={() => {
            onOpenMessage?.();
            navigate(path);
          }}
        />
      )}
    </li>
  );
};
