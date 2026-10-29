import React from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { Pencil, Trash2 } from "lucide-react";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { useDrafts } from "../../lib/hooks/useDrafts";
import { useAuth } from "../../contexts/AuthContext";
import { Draft, discardDraft, draftText } from "../../lib/utils/drafts";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { Channel } from "../../types";

const channelLabel = (channel: Channel | undefined) => {
  if (!channel) return "A conversation you left";
  return channel.kind === "direct_message" ? channel.name : `#${channel.name}`;
};

/**
 * The unsent composer drafts of the organization on this device, newest
 * first (PCORE-227). Each opens its channel, or its thread, where the
 * composer restores it; Discard deletes it.
 */
export const DraftsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const drafts = useDrafts(
    user?.id,
    organizationId ? Number(organizationId) : undefined
  );
  const { data: channels = [] } = useChannels();
  const { data: directMessages = [] } = useDirectMessages();
  const channelsById = new Map(
    [...channels, ...directMessages].map((channel) => [channel.id, channel])
  );

  // A thread draft from before PCORE-227 doesn't know its channel
  const pathFor = (draft: Draft) => {
    if (draft.channelId === null) return null;
    const channelPath = `/organizations/${organizationId}/channels/${draft.channelId}`;
    return draft.scope === "thread"
      ? `${channelPath}/threads/${draft.id}`
      : channelPath;
  };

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
          <ChannelName icon={<Pencil className="w-4 h-4" />} text="Drafts" />
        </div>
        <p className="mt-2 text-xs text-gray-500">
          Drafts are kept in this browser only, not on your other devices.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {drafts.length > 0 ? (
          <ul aria-label="Drafts">
            {drafts.map((draft) => {
              const channel =
                draft.channelId !== null
                  ? channelsById.get(draft.channelId)
                  : undefined;
              const path = pathFor(draft);
              const label =
                draft.scope === "thread" && !channel
                  ? "A thread"
                  : channelLabel(channel);
              const body = (
                <>
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-parletto-plum text-sm font-medium">
                      {label}
                    </span>
                    {draft.scope === "thread" && channel && (
                      <span className="text-gray-500 text-xs">(thread)</span>
                    )}
                    {draft.savedAt && (
                      <>
                        <span className="text-gray-500 text-xs">·</span>
                        <span className="text-gray-500 text-xs">
                          {formatRelativeTime(draft.savedAt)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-gray-800 text-sm line-clamp-2 break-words">
                    {draftText(draft.html)}
                  </div>
                </>
              );

              return (
                <li
                  key={draft.key}
                  className="flex items-start border-b border-gray-200 hover:bg-gray-100 transition-colors"
                >
                  {path ? (
                    <Link to={path} className="flex-1 min-w-0 p-4">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex-1 min-w-0 p-4">{body}</div>
                  )}
                  <button
                    type="button"
                    onClick={() => discardDraft(draft.key)}
                    className="m-3 inline-flex items-center gap-1 justify-center min-h-11 md:min-h-0 rounded px-2 py-1.5 text-sm text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
                    aria-label={`Discard draft in ${label}${
                      draft.scope === "thread" && channel ? " thread" : ""
                    }`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Discard
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Pencil className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                No drafts. Anything you type and don't send shows up here.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
