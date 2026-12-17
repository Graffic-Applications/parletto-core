import React, { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { messagesService } from "../../lib/services/messages";
import { messagePath, parseMessageUrl } from "../../lib/utils/messageLinks";
import { isNotFoundError } from "../../lib/utils/channelAccess";
import { formatFullDateTime } from "../../lib/utils/dateFormatting";

export const MESSAGE_UNFURL_DELETED_TEXT = "This message was deleted";

export const messageUnfurlQueryKey = (channelId: number, messageId: number) => [
  "messageUnfurl",
  channelId,
  messageId,
];

const channelLabel = (channel: { name: string; kind: string }) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

interface MessageUnfurlCardProps {
  // The message link in the message (message_unfurl_url)
  url: string;
  // The author's × (Slack's): removes the card for everyone
  onRemove?: () => void;
}

/**
 * The quoted message under a message that links to it, like Slack's message
 * unfurls: its author, channel, time, the start of its text and how many
 * files it has, linking to it (its thread for a reply). The viewer fetches
 * it under their own access, and only for a link to a message in the
 * organization they have open: when the server answers 404 (they can't read
 * the channel, or it is another organization's) the plain link is all
 * there is.
 */
export const MessageUnfurlCard: React.FC<MessageUnfurlCardProps> = ({
  url,
  onRemove,
}) => {
  const { organizationId } = useParams<{ organizationId?: string }>();
  const link = parseMessageUrl(url);
  const sameOrganization =
    !!link && !!organizationId && link.organizationId === Number(organizationId);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  const { data: unfurl } = useQuery({
    queryKey: messageUnfurlQueryKey(link?.channelId ?? 0, link?.messageId ?? 0),
    queryFn: async () =>
      (await messagesService.unfurl(link!.channelId, link!.messageId)).unfurl,
    enabled: sameOrganization,
    staleTime: 60_000,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  if (!sameOrganization || !organizationId || !unfurl) return null;

  let card: React.ReactNode;
  if (unfurl.deleted) {
    card = (
      <div
        className="mt-1.5 border-l-4 border-gray-200 pl-3 py-1 text-sm italic text-gray-500"
        data-testid="message-unfurl"
      >
        {MESSAGE_UNFURL_DELETED_TEXT}
      </div>
    );
  } else {
    const photoUrl =
      unfurl.user.photo_url && unfurl.user.photo_url !== failedPhotoUrl
        ? unfurl.user.photo_url
        : null;
    card = (
      <Link
        to={messagePath(
          organizationId,
          unfurl.channel_id,
          unfurl.id,
          unfurl.thread_root_id
        )}
        className="mt-1.5 flex flex-col gap-0.5 border-l-4 border-parletto-plum/40 pl-3 py-1 max-w-xl min-w-0 rounded-r hover:bg-gray-50 no-underline"
        data-testid="message-unfurl"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="w-5 h-5 shrink-0 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-xs overflow-hidden"
            aria-hidden="true"
          >
            {photoUrl ? (
              <img
                src={photoUrl}
                alt=""
                className="w-full h-full object-cover"
                onError={() => setFailedPhotoUrl(photoUrl)}
              />
            ) : (
              unfurl.user.name.charAt(0).toUpperCase()
            )}
          </span>
          <span className="font-semibold text-sm text-gray-900 truncate">
            {unfurl.user.name}
          </span>
          <span className="text-xs text-gray-500 truncate">
            in {channelLabel(unfurl.channel)}
          </span>
          <time
            dateTime={unfurl.created_at}
            className="text-xs text-gray-500 shrink-0"
          >
            {formatFullDateTime(unfurl.created_at)}
          </time>
        </span>
        {unfurl.excerpt && (
          <span className="block text-sm text-gray-700 whitespace-pre-wrap break-words [overflow-wrap:anywhere] line-clamp-4">
            {unfurl.excerpt}
          </span>
        )}
        {unfurl.file_count > 0 && (
          <span className="text-xs text-gray-500">
            {unfurl.file_count === 1 ? "1 file" : `${unfurl.file_count} files`}
          </span>
        )}
      </Link>
    );
  }

  if (!onRemove) return card;

  return (
    <div className="group/preview flex items-start gap-1">
      {card}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove link preview"
        title="Remove link preview"
        data-testid="message-unfurl-remove"
        className="mt-1.5 shrink-0 rounded p-0.5 text-gray-400 hover:text-gray-700 hover:bg-gray-200 opacity-0 group-hover/preview:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:p-2.5 pointer-coarse:-m-2 cursor-pointer"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
};
