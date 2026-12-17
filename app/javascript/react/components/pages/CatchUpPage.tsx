import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AtSign,
  CheckCheck,
  Hash,
  Layers,
  Lock,
  PartyPopper,
  Star,
  Undo2,
} from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { unreadsService, UnreadGroup } from "../../lib/services/unreads";
import { channelsService } from "../../lib/services/channels";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";

export const CAUGHT_UP = "You're all caught up";
// How far a card is dragged before letting go decides it
export const SWIPE_THRESHOLD = 80;

const groupLabel = (group: UnreadGroup) =>
  group.kind === "direct_message" ? group.name : `#${group.name}`;

const GroupIcon: React.FC<{ group: UnreadGroup }> = ({ group }) => {
  const Icon =
    group.kind === "direct_message"
      ? AtSign
      : group.kind === "private_channel"
        ? Lock
        : Hash;
  return <Icon className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />;
};

// Typing somewhere keeps its arrow keys
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * Catch up, as in Slack: the channels and DMs of the Unreads page one card
 * at a time, each with its unread messages. Mark as read moves the read
 * point to the newest message shown, so anything that arrives meanwhile
 * stays unread; a card past the 20-message cap marks the whole channel read,
 * as the sidebar does. Keep unread only moves on. Swipe right or → marks
 * read, swipe left or ← keeps unread. Muted channels have no badge, so they
 * aren't here (the unreads list leaves them out). The list is taken once,
 * so the cards don't change under the user; a channel read elsewhere
 * meanwhile is skipped.
 */
export const CatchUpPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { unreadCounts, markAsRead, releaseUnreadHold, applyUnreadCounts } =
    useNotifications();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["catchUp", organizationId],
    queryFn: async () => {
      const response = await unreadsService.list();
      if (response.unread_counts) applyUnreadCounts(response.unread_counts);
      return response;
    },
    enabled: !!organizationId,
    // A fresh list each time Catch up opens, and never again while on it
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const [groups, setGroups] = useState<UnreadGroup[] | null>(null);
  const [index, setIndex] = useState(0);
  const [markedCount, setMarkedCount] = useState(0);
  const [dragX, setDragX] = useState(0);
  const dragStart = useRef<{ x: number; y: number; id: number } | null>(null);

  useEffect(() => {
    if (data && groups === null) setGroups(data.groups);
  }, [data, groups]);

  const unreadCountsRef = useRef(unreadCounts);
  unreadCountsRef.current = unreadCounts;

  const current = groups?.[index];
  const base = `/organizations/${organizationId}`;

  // The next card whose channel still has unreads
  const advance = useCallback(() => {
    if (!groups) return;
    let next = index + 1;
    while (
      next < groups.length &&
      unreadCountsRef.current[groups[next].id] === 0
    ) {
      next += 1;
    }
    setIndex(next);
    setDragX(0);
  }, [groups, index]);

  const markRead = useCallback(() => {
    if (!current) return;
    const group = current;
    releaseUnreadHold(group.id);
    const newest = group.messages[group.messages.length - 1];
    if (newest && group.more_count === 0) {
      channelsService
        .markReadUpTo(group.id, newest.id)
        .catch(() => markAsRead(group.id));
    } else {
      markAsRead(group.id);
    }
    // The Unreads page fetches again when it opens
    queryClient.invalidateQueries({ queryKey: ["unreads", organizationId] });
    setMarkedCount((count) => count + 1);
    advance();
  }, [
    current,
    advance,
    markAsRead,
    releaseUnreadHold,
    queryClient,
    organizationId,
  ]);

  const keepUnread = useCallback(() => {
    if (current) advance();
  }, [current, advance]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      if (isTyping(event.target)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        markRead();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        keepUnread();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [markRead, keepUnread]);

  // A horizontal drag moves the card; the message list still scrolls
  // vertically (touch-action: pan-y)
  const onPointerDown = (event: React.PointerEvent) => {
    if (event.pointerType === "mouse") return;
    dragStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    setDragX(event.clientX - start.x);
  };
  const onPointerEnd = (event: React.PointerEvent) => {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    dragStart.current = null;
    const dx = event.clientX - start.x;
    if (event.type === "pointerup" && dx >= SWIPE_THRESHOLD) markRead();
    else if (event.type === "pointerup" && dx <= -SWIPE_THRESHOLD) keepUnread();
    else setDragX(0);
  };

  const total = groups?.length ?? 0;
  const done = groups !== null && !current;
  const swipeHint =
    dragX >= SWIPE_THRESHOLD / 2
      ? "read"
      : dragX <= -SWIPE_THRESHOLD / 2
        ? "unread"
        : null;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton
            onBack={() => navigate(organizationId ? `${base}/unreads` : "/")}
          />
          <ChannelName icon={<Layers className="w-4 h-4" />} text="Catch up" />
          {current && (
            <span className="ml-auto text-sm text-gray-500" data-catch-up-progress>
              {index + 1} of {total}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden bg-gray-50">
        {isLoading || (groups === null && !isError) ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">
            Unread messages could not be loaded.
          </p>
        ) : done ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <PartyPopper className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <h2 className="text-lg font-semibold text-gray-900">{CAUGHT_UP}</h2>
              {total > 0 && (
                <p className="mt-1 text-sm text-gray-600">
                  {markedCount} marked as read, {total - markedCount} kept unread
                </p>
              )}
              <Link
                to={`${base}/unreads`}
                className="inline-block mt-4 text-sm font-medium text-parletto-plum hover:underline"
              >
                Back to Unreads
              </Link>
            </div>
          </div>
        ) : current ? (
          <>
            <div className="flex-1 overflow-hidden p-4">
              <section
                key={current.id}
                aria-labelledby={`catch-up-card-${current.id}`}
                data-catch-up-card={current.id}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                style={{
                  transform: dragX
                    ? `translateX(${dragX}px) rotate(${dragX / 40}deg)`
                    : undefined,
                  touchAction: "pan-y",
                }}
                className={`relative h-full max-w-2xl mx-auto flex flex-col rounded-lg border bg-white shadow-sm select-none ${
                  dragStart.current ? "" : "transition-transform"
                } ${
                  swipeHint === "read"
                    ? "border-green-400"
                    : swipeHint === "unread"
                      ? "border-gray-400"
                      : "border-gray-200"
                }`}
              >
                <div className="flex items-center gap-2 px-4 pt-4 pb-2 border-b border-gray-100">
                  <GroupIcon group={current} />
                  <h3
                    id={`catch-up-card-${current.id}`}
                    className="flex-1 min-w-0 truncate text-sm font-semibold text-gray-900"
                  >
                    {groupLabel(current)}
                  </h3>
                  {current.starred && (
                    <Star
                      className="w-3.5 h-3.5 text-gray-400 shrink-0"
                      aria-label="Starred"
                    />
                  )}
                  <span className="text-xs text-gray-500 shrink-0">
                    {current.unread_count} unread
                  </span>
                </div>
                <ul
                  aria-label={`Unread in ${groupLabel(current)}`}
                  className="flex-1 overflow-y-auto"
                >
                  {current.messages.map((message) => (
                    <li key={message.id}>
                      <Link
                        to={messagePath(
                          organizationId as number,
                          current.id,
                          message.id,
                          message.thread_root_id
                        )}
                        draggable={false}
                        className="block px-4 py-2 hover:bg-gray-100 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <strong className="text-gray-900 text-sm font-semibold">
                            {message.user.name}
                          </strong>
                          <span className="text-gray-500 text-xs">
                            {formatRelativeTime(message.created_at)}
                          </span>
                          {message.in_thread_only && (
                            <span className="text-gray-500 text-xs">
                              Replied in a thread
                            </span>
                          )}
                        </div>
                        <div className="text-gray-800 text-sm line-clamp-3 break-words">
                          {message.excerpt || "(attachment)"}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link
                  to={`${base}/channels/${current.id}`}
                  className="block px-4 py-3 border-t border-gray-100 text-sm font-medium text-parletto-plum hover:underline"
                >
                  {current.more_count > 0
                    ? `Open ${groupLabel(current)} for ${current.more_count} more`
                    : `Open ${groupLabel(current)}`}
                </Link>
              </section>
            </div>
            <div className="flex gap-3 justify-center px-4 pb-4 pt-1">
              <button
                type="button"
                onClick={keepUnread}
                className="flex-1 max-w-56 inline-flex items-center justify-center gap-2 min-h-11 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 cursor-pointer"
                aria-keyshortcuts="ArrowLeft"
                title="Keep unread (←)"
              >
                <Undo2 className="w-4 h-4" aria-hidden="true" />
                Keep unread
              </button>
              <button
                type="button"
                onClick={markRead}
                className="flex-1 max-w-56 inline-flex items-center justify-center gap-2 min-h-11 rounded-md bg-parletto-plum px-4 py-2 text-sm font-medium text-white hover:bg-parletto-plum/90 cursor-pointer"
                aria-keyshortcuts="ArrowRight"
                title="Mark as read (→)"
              >
                <CheckCheck className="w-4 h-4" aria-hidden="true" />
                Mark as read
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};
