import React, { useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { Bookmark, BookmarkMinus } from "lucide-react";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { SavedMessage } from "../../types";

const channelLabel = (channel: SavedMessage["channel"]) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

/**
 * The messages the user saved for later, newest save first (PCORE-206). Each
 * entry opens its message with the PCORE-127 message link, in its thread for
 * a reply. Refetched on open; there are no live updates.
 */
export const SavedMessagesPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const saved = useSavedMessages();
  const refresh = saved?.refresh;

  useEffect(() => {
    refresh?.();
  }, [refresh]);

  const entries = saved?.savedMessages ?? [];

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton
            onBack={() => {
              navigate(
                organizationId ? `/organizations/${organizationId}` : "/"
              );
            }}
          />
          <ChannelName icon={<Bookmark className="w-4 h-4" />} text="Saved" />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {!saved || saved.isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : entries.length > 0 ? (
          <ul aria-label="Saved messages">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-start border-b border-gray-200 hover:bg-gray-100 transition-colors"
              >
                <Link
                  // The saved route always has the organization
                  to={messagePath(
                    organizationId as string,
                    entry.channel_id,
                    entry.message_id,
                    entry.thread_root_id
                  )}
                  className="flex-1 min-w-0 p-4"
                >
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <strong className="text-gray-900 text-sm font-semibold">
                      {entry.message.user.name}
                    </strong>
                    <span className="text-gray-500 text-xs">in</span>
                    <span className="text-parletto-plum text-sm font-medium">
                      {channelLabel(entry.channel)}
                    </span>
                    {entry.thread_root_id && (
                      <span className="text-gray-500 text-xs">(thread)</span>
                    )}
                    <span className="text-gray-500 text-xs">·</span>
                    <span className="text-gray-500 text-xs">
                      Saved {formatRelativeTime(entry.saved_at)}
                    </span>
                  </div>
                  <div className="text-gray-800 text-sm line-clamp-2 break-words">
                    {entry.message.excerpt || "(attachment)"}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => saved.toggleSave({ id: entry.message_id })}
                  className="m-3 inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 rounded p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
                  title="Unsave message"
                  aria-label="Unsave message"
                >
                  <BookmarkMinus className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Bookmark className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                Nothing saved yet. Save a message from its menu to find it
                here.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
