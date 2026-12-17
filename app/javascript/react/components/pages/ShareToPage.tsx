import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FileIcon, Hash, Lock, Search, Share2, User } from "lucide-react";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { focusPopsKeyboard } from "../../lib/utils/browser_detection";
import {
  SharedItems,
  clearSharedItems,
  hasSharedContent,
  pickSharedItemsChannel,
  readSharedItems,
  sharedText,
} from "../../lib/utils/sharedItems";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { Channel } from "../../types";

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const channelIcon = (channel: Channel) => {
  if (channel.kind === "direct_message") {
    return <User className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
  if (channel.kind === "private_channel") {
    return <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
  return <Hash className="w-4 h-4 shrink-0" aria-hidden="true" />;
};

/**
 * "Share to…": what another app shared (the PWA's share target, see
 * SharesController), and the channels and DMs to send it to, like Slack's
 * share sheet. Picking one opens it with the items in its composer, unsent.
 */
export const ShareToPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { data: channels = [] } = useChannels();
  const { data: directMessages = [] } = useDirectMessages();

  // Read once: the items stay in storage until a conversation takes them
  const [items] = useState<SharedItems | null>(() => {
    const stored = readSharedItems();
    // Files are stored in one organization; another one's can't be sent here
    if (
      stored?.organization_id &&
      String(stored.organization_id) !== organizationId
    ) {
      return { ...stored, files: [] };
    }
    return stored;
  });

  const conversations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...channels, ...directMessages].filter(
      (channel) =>
        !channel.archived &&
        !channel.deleted &&
        !channel.system_dm &&
        (!needle || channel.name.toLowerCase().includes(needle))
    );
  }, [channels, directMessages, query]);

  const leave = () => {
    clearSharedItems();
    navigate(organizationId ? `/organizations/${organizationId}` : "/");
  };

  const pick = (channel: Channel) => {
    pickSharedItemsChannel(channel.id);
    navigate(`/organizations/${organizationId}/channels/${channel.id}`);
  };

  const text = items ? sharedText(items) : "";

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-4 md:p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton onBack={leave} />
          <ChannelName icon={<Share2 className="w-4 h-4" />} text="Share to…" />
        </div>
      </div>

      {!hasSharedContent(items) ? (
        <div className="flex-1 flex items-center justify-center p-8 bg-gray-50">
          <div className="text-center max-w-lg">
            <Share2 className="w-12 h-12 mx-auto mb-4 text-gray-300" />
            <p className="text-gray-600">
              Nothing to share. Share a photo, file or link to Parletto from
              another app.
            </p>
            {!!items?.dropped_files && (
              <p className="mt-2 text-sm text-gray-500">
                Files shared before you signed in weren't kept. Share them
                again.
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          <section
            aria-label="Shared items"
            className="px-4 py-3 border-b border-gray-200 bg-gray-50 space-y-2"
          >
            {items!.files.length > 0 && (
              <ul className="space-y-1">
                {items!.files.map((file) => (
                  <li
                    key={file.blob_id}
                    className="flex items-center gap-2 text-sm text-gray-800 min-w-0"
                  >
                    <FileIcon
                      className="w-4 h-4 shrink-0 text-gray-500"
                      aria-hidden="true"
                    />
                    <span className="truncate">{file.filename}</span>
                    <span className="text-xs text-gray-500 shrink-0">
                      {formatSize(file.byte_size)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {text && (
              <p
                data-testid="shared-text"
                className="text-sm text-gray-800 whitespace-pre-line line-clamp-4 break-words"
              >
                {text}
              </p>
            )}
            {items!.errors.map((error) => (
              <p key={error} role="alert" className="text-sm text-red-700">
                {error}
              </p>
            ))}
            {!!items!.dropped_files && (
              <p className="text-sm text-gray-500">
                Files shared before you signed in weren't kept. Share them
                again.
              </p>
            )}
          </section>

          <div className="px-4 py-3 border-b border-gray-200 bg-white">
            <label className="relative block">
              <span className="sr-only">Search channels and people</span>
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search channels and people"
                // Not on phones, where focus pops the keyboard over the list
                autoFocus={!focusPopsKeyboard()}
                className="w-full pl-9 pr-3 py-2 min-h-11 md:min-h-0 rounded border border-gray-300 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-parletto-plum"
              />
            </label>
          </div>

          <div className="flex-1 overflow-y-auto bg-white">
            {conversations.length > 0 ? (
              <ul aria-label="Conversations">
                {conversations.map((channel) => (
                  <li key={channel.id}>
                    <button
                      type="button"
                      onClick={() => pick(channel)}
                      className="w-full flex items-center gap-3 px-4 py-3 min-h-11 text-left text-gray-800 border-b border-gray-100 hover:bg-gray-100 cursor-pointer"
                    >
                      {channelIcon(channel)}
                      <span className="truncate">{channel.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-8 text-center text-gray-600">
                No channels or people match "{query.trim()}".
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
