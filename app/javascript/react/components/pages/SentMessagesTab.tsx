import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Send } from "lucide-react";
import { Button } from "../ui";
import { PHONE_TAP } from "../messages/SendLaterMenu";
import {
  SentMessage,
  sentMessagesService,
} from "../../lib/services/sentMessages";
import {
  formatLocaleString,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";

const channelLabel = (item: SentMessage) =>
  item.channel.kind === "direct_message"
    ? item.channel.name
    : `#${item.channel.name}`;

interface SentMessagesTabProps {
  organizationId: number;
}

/**
 * The Drafts page's Sent tab (PCORE-816), as in Slack's "Drafts & sent":
 * the current user's own messages in the organization's channels, DMs and
 * threads, newest first, 30 at a time. Each opens the message in its
 * channel or thread.
 */
export const SentMessagesTab: React.FC<SentMessagesTabProps> = ({
  organizationId,
}) => {
  const [messages, setMessages] = useState<SentMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    sentMessagesService
      .list()
      .then((response) => {
        if (cancelled) return;
        setMessages(response.messages);
        setNextBefore(response.has_more ? response.next_before : null);
      })
      .catch((error) => console.error("Failed to fetch sent messages:", error))
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const loadMore = async () => {
    if (!nextBefore || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await sentMessagesService.list(nextBefore);
      setMessages((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [
          ...current,
          ...response.messages.filter((item) => !seen.has(item.id)),
        ];
      });
      setNextBefore(response.has_more ? response.next_before : null);
    } catch (error) {
      console.error("Failed to fetch older sent messages:", error);
    } finally {
      setLoadingMore(false);
    }
  };

  if (!loaded) return null;

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center max-w-lg">
          <Send className="w-12 h-12 mx-auto mb-4 text-gray-300" />
          <p className="text-gray-600">
            No sent messages. Messages you send show up here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <ul aria-label="Sent messages">
        {messages.map((item) => (
          <li
            key={item.id}
            className="border-b border-gray-200 hover:bg-gray-100 transition-colors"
          >
            <Link
              to={messagePath(
                organizationId,
                item.channel.id,
                item.id,
                item.thread_root_id,
              )}
              className="block min-w-0 p-4"
            >
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-parletto-plum text-sm font-medium break-all">
                  {channelLabel(item)}
                </span>
                {item.thread_root_id && (
                  <span className="text-gray-500 text-xs">in thread</span>
                )}
                <span className="text-gray-500 text-xs">·</span>
                <time
                  dateTime={item.created_at}
                  title={formatLocaleString(item.created_at)}
                  className="text-gray-500 text-xs"
                >
                  {formatRelativeTime(item.created_at)}
                </time>
              </div>
              <div className="text-gray-800 text-sm line-clamp-2 break-words">
                {item.excerpt || "(attachment)"}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {nextBefore && (
        <div className="flex justify-center p-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={PHONE_TAP}
            onClick={loadMore}
            disabled={loadingMore}
          >
            {loadingMore ? "Loading..." : "Load more"}
          </Button>
        </div>
      )}
    </>
  );
};
