import React, { useRef } from "react";
import {
  Link,
  useParams,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { Clock, Pencil, Send, Trash2 } from "lucide-react";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { useDrafts } from "../../lib/hooks/useDrafts";
import { useAuth } from "../../contexts/AuthContext";
import { Draft, discardDraft, draftText } from "../../lib/utils/drafts";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { Channel } from "../../types";
import { ScheduledMessagesTab } from "./ScheduledMessagesTab";
import { SentMessagesTab } from "./SentMessagesTab";

type DraftsTab = "drafts" | "scheduled" | "sent";

// ?tab=scheduled or sent, so Back from a message's channel returns to it
const TAB_PARAM = "tab";

const TABS: { tab: DraftsTab; label: string; Icon: typeof Pencil }[] = [
  { tab: "drafts", label: "Drafts", Icon: Pencil },
  { tab: "scheduled", label: "Scheduled", Icon: Clock },
  { tab: "sent", label: "Sent", Icon: Send },
];

const channelLabel = (channel: Channel | undefined) => {
  if (!channel) return "A conversation you left";
  return channel.kind === "direct_message" ? channel.name : `#${channel.name}`;
};

/**
 * Drafts | Scheduled | Sent, as Slack's "Drafts & sent". Drafts: the unsent
 * composer drafts of the organization on this device, newest first. Each
 * opens its channel, or its thread, where the composer restores it; Discard
 * deletes it. Scheduled: the user's pending Send later messages
 * (PCORE-810). Sent: the user's own messages, newest first (PCORE-816).
 */
export const DraftsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: DraftsTab =
    TABS.find(({ tab: name }) => name === searchParams.get(TAB_PARAM))?.tab ??
    "drafts";
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectTab = (next: DraftsTab) =>
    setSearchParams(next === "drafts" ? {} : { [TAB_PARAM]: next }, {
      replace: true,
    });
  // Tabs in the WAI-ARIA way: one tab stop, the arrow keys, Home and End
  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = TABS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    selectTab(TABS[next].tab);
    tabRefs.current[next]?.focus();
  };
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

  // An older thread draft doesn't know its channel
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
          {tab === "drafts"
            ? "Drafts are kept in this browser only, not on your other devices."
            : tab === "scheduled"
              ? "Messages you scheduled with Send later, soonest first."
              : "Messages you sent, newest first."}
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Drafts, scheduled and sent messages"
        className="flex items-center gap-1 px-2 md:px-4 border-b border-gray-200 bg-white shrink-0"
      >
        {TABS.map(({ tab: tabName, label, Icon }, index) => {
          const selected = tab === tabName;
          return (
            <button
              key={tabName}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`drafts-tab-${tabName}`}
              aria-selected={selected}
              aria-controls={`drafts-panel-${tabName}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(tabName)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={`flex items-center gap-1.5 px-3 min-h-11 md:min-h-9 text-sm border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum rounded-t ${
                selected
                  ? "border-parletto-plum text-parletto-plum font-medium"
                  : "border-transparent text-gray-600 hover:text-gray-900"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden />
              {label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`drafts-panel-${tab}`}
        aria-labelledby={`drafts-tab-${tab}`}
        className="flex-1 overflow-y-auto bg-gray-50"
      >
        {tab === "scheduled" ? (
          <ScheduledMessagesTab organizationId={Number(organizationId)} />
        ) : tab === "sent" ? (
          <SentMessagesTab organizationId={Number(organizationId)} />
        ) : drafts.length > 0 ? (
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
