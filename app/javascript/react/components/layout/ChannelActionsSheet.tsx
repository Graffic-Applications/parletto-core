import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  FolderInput,
  FolderMinus,
  Lock,
  LogOut,
  Star,
  StarOff,
  X,
  XCircle,
} from "lucide-react";
import { channelsService } from "../../lib/services/channels";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import {
  useLeaveChannel,
  useSetNotificationLevel,
} from "../../lib/hooks/useChannelMembershipMutations";
import { BACKDROP_CLICK_GUARD_MS } from "../messages/MessageBottomSheet";
import {
  LeaveChannelDialog,
  leaveNeedsConfirmation,
} from "../dialogs/LeaveChannelDialog";
import { ConvertToChannelDialog } from "../dialogs/ConvertToChannelDialog";
import {
  NOTIFICATION_LEVEL_OPTIONS,
  NOTIFICATION_SHEET_LEVELS,
} from "./channelHeaderParts";
import type { Channel, NotificationLevel } from "../../types";

const ANIMATION_MS = 300;

const rowClass =
  "flex items-center gap-3 w-full min-h-12 px-4 py-3 text-left text-gray-900 hover:bg-gray-50 active:bg-gray-100 transition-colors disabled:opacity-50 disabled:hover:bg-transparent";

interface ChannelActionsSheetProps {
  /** The channel or DM pressed; null when the sheet is closed */
  channel: Channel | null;
  /** Its unread messages: Mark as read is offered only with some */
  unreadCount: number;
  /** Listed under one of the user's own sidebar sections */
  inSection: boolean;
  onClose: () => void;
  onMarkRead: (channel: Channel) => void;
  onSetStarred: (channel: Channel, starred: boolean) => void;
  onMoveToSection: (channel: Channel) => void;
  onRemoveFromSection: (channel: Channel) => void;
  /** After leaving it, e.g. go home when it was open */
  onLeft: (channel: Channel) => void;
  /** "Close conversation" on a DM: off the sidebar until a message comes */
  onCloseConversation: (channel: Channel) => void;
  /** After a group DM became a private channel, e.g. open it */
  onConverted: (channel: Channel) => void;
}

/**
 * A long press on a channel or DM in the sidebar, on a phone, as in Slack:
 * Mark as read, Star, Mute, Notifications (All / Mentions / Nothing), the
 * user's sections and Leave channel (Close conversation on a DM), under the
 * conversation's name. Leaving a private channel asks first, after the sheet
 * has closed, as Slack does; so does a group DM's "Convert to a private
 * channel", for its name. The same
 * actions as the row's menu and the channel details, through the same
 * services, so the sidebar updates as it does from there.
 */
export const ChannelActionsSheet: React.FC<ChannelActionsSheetProps> = ({
  channel,
  unreadCount,
  inSection,
  onClose,
  onMarkRead,
  onSetStarred,
  onMoveToSection,
  onRemoveFromSection,
  onLeft,
  onCloseConversation,
  onConverted,
}) => {
  const isOpen = channel !== null;
  // The channel shown, kept while the sheet slides away
  const [shown, setShown] = useState<Channel | null>(channel);
  const [isAnimating, setIsAnimating] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const titleId = useId();
  // The private channel "Leave #name?" asks about, kept after the sheet is gone
  const [confirmingLeave, setConfirmingLeave] = useState<Channel | null>(null);
  const leaving = confirmingLeave ?? shown;
  // The group DM being converted and its people, kept after the sheet is gone
  const [converting, setConverting] = useState<{
    id: number;
    members: Array<{ id: number; name: string }>;
  } | null>(null);
  const channelId = shown?.id ?? 0;

  // The sidebar's list has no notification level: the channel's own JSON
  // does, under the key the channel page reads (and so warms)
  const { data } = useQuery({
    queryKey: ["channel", channelId],
    queryFn: () => channelsService.show(channelId),
    enabled: isOpen && channelId > 0,
  });
  const membership = data?.channel.membership;
  const level: NotificationLevel | undefined = membership
    ? membership.notification_level ?? (membership.muted ? "muted" : "all")
    : undefined;
  const setLevel = useSetNotificationLevel(channelId);
  const leave = useLeaveChannel(leaving?.id ?? 0, {
    onLeft: () => leaving && onLeft(leaving),
  });

  useCloseOnBack(isOpen, onClose);

  // Open: show it and slide it in. Closed: slide it out, then unmount.
  useEffect(() => {
    if (isOpen) {
      setShown(channel);
      openedAtRef.current = Date.now();
      const timer = setTimeout(() => setIsAnimating(true), 10);
      return () => clearTimeout(timer);
    }
    setIsAnimating(false);
    const timer = setTimeout(() => setShown(null), ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isOpen, channel]);

  const visible = shown !== null;
  useEffect(() => {
    if (visible) sheetRef.current?.focus();
  }, [visible]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onClose]);

  const leaveDialog = (
    <LeaveChannelDialog
      channel={confirmingLeave}
      onClose={() => setConfirmingLeave(null)}
      onConfirm={() =>
        leave.mutate(undefined, { onSettled: () => setConfirmingLeave(null) })
      }
      isLeaving={leave.isPending}
    />
  );

  const convertDialog = converting && (
    <ConvertToChannelDialog
      isOpen
      onClose={() => setConverting(null)}
      channelId={converting.id}
      members={converting.members}
      onConverted={(converted) => {
        setConverting(null);
        onConverted(converted);
      }}
    />
  );

  if (!shown)
    return (
      <>
        {leaveDialog}
        {convertDialog}
      </>
    );

  const slidIn = isAnimating && isOpen;
  const isDM = shown.kind === "direct_message";
  const muted = level === "muted";
  const act = (action: () => void) => () => {
    onClose();
    action();
  };

  const actions = [
    ...(unreadCount > 0
      ? [{ icon: CheckCheck, label: "Mark as read", onClick: act(() => onMarkRead(shown)) }]
      : []),
    shown.starred
      ? { icon: StarOff, label: "Unstar", onClick: act(() => onSetStarred(shown, false)) }
      : { icon: Star, label: "Star", onClick: act(() => onSetStarred(shown, true)) },
    {
      icon: muted ? Bell : BellOff,
      label: `${muted ? "Unmute" : "Mute"} ${isDM ? "conversation" : "channel"}`,
      // Unmuting is "all", as the details' switch does
      onClick: act(() => setLevel.mutate(muted ? "all" : "muted")),
      disabled: level === undefined,
    },
  ];
  const sectionActions = [
    { icon: FolderInput, label: "Move to section...", onClick: act(() => onMoveToSection(shown)) },
    ...(inSection
      ? [
          {
            icon: FolderMinus,
            label: "Remove from section",
            onClick: act(() => onRemoveFromSection(shown)),
          },
        ]
      : []),
    // As in the channel details: a private channel asks first, a public one
    // doesn't. A DM is closed instead: it leaves the sidebar until a message
    // arrives in it.
    // A group DM of three or more people, for anyone in it but a guest
    ...(isDM && data?.channel.can_convert_to_channel
      ? [
          {
            icon: Lock,
            label: "Convert to a private channel",
            onClick: act(() =>
              setConverting({ id: shown.id, members: data.channel.members ?? [] })
            ),
          },
        ]
      : []),
    isDM
      ? { icon: XCircle, label: "Close conversation", onClick: act(() => onCloseConversation(shown)) }
      : {
          icon: LogOut,
          label: "Leave channel",
          onClick: act(() =>
            leaveNeedsConfirmation(shown) ? setConfirmingLeave(shown) : leave.mutate()
          ),
        },
  ];

  const renderAction = ({
    icon: Icon,
    label,
    onClick,
    disabled,
  }: {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    onClick: () => void;
    disabled?: boolean;
  }) => (
    <button key={label} type="button" onClick={onClick} disabled={disabled} className={rowClass}>
      <Icon className="w-5 h-5 shrink-0" />
      <span className="text-base">{label}</span>
    </button>
  );

  const sheet = createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: slidIn ? 1 : 0 }}
        onClick={() => {
          // Not the click that follows the opening long press
          if (Date.now() - openedAtRef.current < BACKDROP_CLICK_GUARD_MS) return;
          onClose();
        }}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-channel-actions
        className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[85vh] pb-safe flex flex-col outline-none transition-transform duration-300 ease-out"
        style={{ transform: slidIn ? "translateY(0)" : "translateY(100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-12 h-1 bg-gray-300 rounded-full" />
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pb-2 border-b border-gray-200">
          <h3 id={titleId} className="min-w-0 truncate text-base font-semibold text-gray-900">
            {isDM ? shown.name : `#${shown.name}`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center min-h-11 min-w-11 -mr-3 text-gray-400 hover:text-gray-600"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 py-1">
          {actions.map(renderAction)}
          <div
            role="radiogroup"
            aria-labelledby={`${titleId}-notifications`}
            className="border-t border-gray-200 py-1"
          >
            <div
              id={`${titleId}-notifications`}
              className="px-4 pt-2 pb-1 text-xs font-semibold text-gray-500"
            >
              Notifications
              {muted && (
                <span className="font-normal"> · Muted: only mentions notify you</span>
              )}
            </div>
            {NOTIFICATION_SHEET_LEVELS.map((option) => {
              const { label, icon } =
                NOTIFICATION_LEVEL_OPTIONS.find((o) => o.level === option)!;
              const selected = level === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  // Muted notifies of mentions only, so no level while muted
                  disabled={level === undefined || muted}
                  onClick={act(() => {
                    if (!selected) setLevel.mutate(option);
                  })}
                  className={rowClass}
                >
                  <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                    {icon}
                  </span>
                  <span className="flex-1 text-base">{label}</span>
                  {selected && (
                    <Check className="w-4 h-4 text-parletto-plum" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
          <div className="border-t border-gray-200 py-1">{sectionActions.map(renderAction)}</div>
        </div>
      </div>
    </>,
    document.body
  );

  return (
    <>
      {sheet}
      {leaveDialog}
      {convertDialog}
    </>
  );
};
