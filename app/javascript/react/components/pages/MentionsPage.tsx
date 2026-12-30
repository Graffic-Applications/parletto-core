import React, { useEffect, useRef, useState } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { activityService, ActivityItem, ActivityType } from "../../lib/services/activity";
import { Button, LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { ReactionEmoji } from "../ui/ReactionEmoji";
import { MessageCircle } from "lucide-react";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";
import { highlightKeywords } from "../../lib/utils/keywordHighlight";
import {
  hasGroupMention,
  markOwnMentions,
  useOwnMentionGroups,
} from "../../lib/utils/ownMentions";
import { useAuth } from "../../contexts/AuthContext";

// The Activity filters, like Slack's Activity tab. Mentions is the default,
// so the page (and its sidebar badge) still opens on your mentions.
const FILTERS: { type: ActivityType; label: string }[] = [
  { type: "all", label: "All" },
  { type: "mentions", label: "Mentions" },
  { type: "reactions", label: "Reactions" },
];

const EMPTY: Record<ActivityType, { title: string; text: string }> = {
  all: { title: "No activity yet", text: "You'll see mentions of you and reactions to your messages here." },
  mentions: { title: "No mentions yet", text: "You'll see messages here when someone mentions you." },
  reactions: { title: "No reactions yet", text: "You'll see who reacted to your messages here." },
};

const parseFilter = (value: string | null): ActivityType =>
  FILTERS.some((filter) => filter.type === value) ? (value as ActivityType) : "mentions";

export const MentionsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  // The filter is in the URL, so Back from a message returns to it
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = parseFilter(searchParams.get("filter"));
  // Notification keywords are marked, as in the channel
  const { user } = useAuth();
  const keywords = user?.notification_keywords;
  const [items, setItems] = useState<ActivityItem[]>([]);
  // Mentions of the viewer get the highlighted chip, as in the channel
  const ownGroups = useOwnMentionGroups(
    user?.id,
    items.some((item) => hasGroupMention(item.message.content))
  );
  const [loading, setLoading] = useState(true);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // An older page that arrives after the filter changed is dropped
  const currentFilter = useRef(filter);
  currentFilter.current = filter;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setItems([]);
    setNextBefore(null);
    const fetchItems = async () => {
      try {
        const response = await activityService.list(filter);
        if (cancelled) return;
        setItems(response.items || []);
        setNextBefore(response.has_more ? response.next_before : null);
      } catch (error) {
        console.error("Failed to fetch activity:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchItems();
    return () => {
      cancelled = true;
    };
  }, [filter]);

  const loadOlder = async () => {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await activityService.list(filter, nextBefore);
      if (currentFilter.current !== filter) return;
      setItems((current) => {
        const seen = new Set(current.map((item) => `${item.kind}-${item.id}`));
        return [...current, ...(response.items || []).filter((item) => !seen.has(`${item.kind}-${item.id}`))];
      });
      setNextBefore(response.has_more ? response.next_before : null);
    } catch (error) {
      console.error("Failed to fetch older activity:", error);
    } finally {
      setLoadingOlder(false);
    }
  };

  const selectFilter = (type: ActivityType) => {
    if (type === filter) return;
    // Mentions, the default, keeps the plain URL
    setSearchParams(type === "mentions" ? {} : { filter: type }, { replace: true });
  };

  const getChannelDisplayName = (channel: { name: string; kind?: string }) => {
    if (channel.kind === "direct_message" || channel.kind === "dm") {
      return `@${channel.name}`;
    } else if (channel.kind === "private_channel") {
      return `🔒${channel.name}`;
    } else {
      return `#${channel.name}`;
    }
  };

  const header = (
    <div className="p-6 border-b border-gray-200 bg-white">
      <div className="flex flex-row items-center gap-2">
        <BackButton
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}` : "/"
            );
          }}
        />
        <ChannelName
          icon={<MessageCircle className="w-4 h-4" />}
          text="Your Mentions"
        />
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2 mt-4">
        {FILTERS.map(({ type, label }) => (
          <button
            key={type}
            type="button"
            aria-pressed={type === filter}
            onClick={() => selectFilter(type)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
              type === filter
                ? "bg-parletto-plum text-off-white border-parletto-plum"
                : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="flex-1 flex flex-col overflow-hidden">
        {header}
        <LoadingSpinner text="Loading..." fullScreen />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {header}

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {items.length > 0 ? (
          <div>
            {items.map((item) => {
              const message = item.message;
              const channel = message.channel;
              const reaction = item.kind === "reaction";

              return (
                <Link
                  key={`${item.kind}-${item.id}`}
                  // The mentions route always has the organization
                  to={messagePath(
                    organizationId as string,
                    channel.id,
                    message.id,
                    message.thread_root_id
                  )}
                  data-activity-kind={item.kind}
                  className="flex gap-3 p-4 hover:bg-gray-100 transition-colors border-b border-gray-200"
                >
                  <div className="flex-shrink-0">
                    {reaction ? (
                      <div className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center text-2xl">
                        <ReactionEmoji emoji={item.emoji as string} />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm">
                        {item.user.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 mb-1">
                      <strong className="text-gray-900 text-sm font-semibold">
                        {item.user.name}
                      </strong>
                      <span className="text-gray-500 text-xs">
                        {reaction ? "reacted to your message in" : "in"}
                      </span>
                      <span className="text-parletto-plum text-sm font-medium">
                        {getChannelDisplayName(channel)}
                      </span>
                      <span className="text-gray-500 text-xs">·</span>
                      <span className="text-gray-500 text-xs">
                        {formatLocaleString(item.created_at)}
                      </span>
                    </div>
                    <div
                      className={`text-sm line-clamp-2 ${reaction ? "text-gray-600" : "text-gray-800"}`}
                      dangerouslySetInnerHTML={{
                        __html: reaction
                          ? message.content
                          : highlightKeywords(
                              markOwnMentions(message.content, {
                                name: user?.name,
                                groups: ownGroups,
                              }),
                              keywords
                            ),
                      }}
                    />
                  </div>
                </Link>
              );
            })}
            {nextBefore && (
              <div className="flex justify-center p-4">
                <Button variant="outline" size="sm" onClick={loadOlder} disabled={loadingOlder}>
                  {loadingOlder ? "Loading..." : "Load older"}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <div className="text-6xl mb-4">💭</div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">
                {EMPTY[filter].title}
              </h2>
              <p className="text-gray-600">{EMPTY[filter].text}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
