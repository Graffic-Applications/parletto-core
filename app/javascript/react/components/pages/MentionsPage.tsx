import React, { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { mentionsService, Mention } from "../../lib/services/mentions";
import { Button, LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { MessageCircle } from "lucide-react";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";
import { highlightKeywords } from "../../lib/utils/keywordHighlight";
import { useAuth } from "../../contexts/AuthContext";

export const MentionsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  // Notification keywords are marked, as in the channel (PCORE-253)
  const keywords = useAuth().user?.notification_keywords;
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [loading, setLoading] = useState(true);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => {
    const fetchMentions = async () => {
      try {
        const response = await mentionsService.list();
        setMentions(response.mentions || []);
        setNextBefore(response.has_more ? response.next_before : null);
      } catch (error) {
        console.error("Failed to fetch mentions:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchMentions();
  }, []);

  const loadOlder = async () => {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await mentionsService.list(nextBefore);
      setMentions((current) => {
        const seen = new Set(current.map((m) => m.id));
        return [...current, ...(response.mentions || []).filter((m) => !seen.has(m.id))];
      });
      setNextBefore(response.has_more ? response.next_before : null);
    } catch (error) {
      console.error("Failed to fetch older mentions:", error);
    } finally {
      setLoadingOlder(false);
    }
  };

  const getChannelDisplayName = (channel: { name: string; kind?: string }) => {
    if (channel.kind === "dm") {
      return `@${channel.name}`;
    } else if (channel.kind === "private_channel") {
      return `🔒${channel.name}`;
    } else {
      return `#${channel.name}`;
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col overflow-hidden">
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
        <LoadingSpinner text="Loading..." fullScreen />
      </div>
    );
  }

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
          <ChannelName
            icon={<MessageCircle className="w-4 h-4" />}
            text="Your Mentions"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {mentions.length > 0 ? (
          <div>
            {mentions.map((mention) => {
              const message = mention.message;
              if (!message) return null;

              const channel = message.channel;

              return (
                <Link
                  key={mention.id}
                  // The mentions route always has the organization
                  to={messagePath(
                    organizationId as string,
                    channel.id,
                    message.id,
                    message.thread_root_id
                  )}
                  className="flex gap-3 p-4 hover:bg-gray-100 transition-colors border-b border-gray-200"
                >
                  <div className="flex-shrink-0">
                    <div className="w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm">
                      {message.user.name.charAt(0).toUpperCase()}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <strong className="text-gray-900 text-sm font-semibold">
                        {message.user.name}
                      </strong>
                      <span className="text-gray-500 text-xs">in</span>
                      <span className="text-parletto-plum text-sm font-medium">
                        {getChannelDisplayName(channel)}
                      </span>
                      <span className="text-gray-500 text-xs">·</span>
                      <span className="text-gray-500 text-xs">
                        {formatLocaleString(message.created_at)}
                      </span>
                    </div>
                    <div
                      className="text-gray-800 text-sm line-clamp-2"
                      dangerouslySetInnerHTML={{
                        __html: highlightKeywords(message.content, keywords),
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
                No mentions yet
              </h2>
              <p className="text-gray-600">
                You'll see messages here when someone mentions you.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
