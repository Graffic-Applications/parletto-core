import React, { useEffect, useRef } from "react";
import {
  Link,
  useParams,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlarmClock,
  Bookmark,
  BookmarkMinus,
  CircleCheck,
  Square,
  SquareCheckBig,
} from "lucide-react";
import {
  savedMessagesQueryKey,
  useSavedMessages,
} from "../../contexts/SavedMessagesContext";
import { savedMessagesService } from "../../lib/services/savedMessages";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { formatReminderTime } from "../../lib/utils/reminderPresets";
import { RemindMeMenuButton } from "../messages/RemindMeMenuButton";
import { MessageReminder, SavedMessage } from "../../types";

const channelLabel = (channel: SavedMessage["channel"]) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

// Change and Cancel on a row's reminder line: links in looks, 44px on a phone
const REMINDER_ACTION =
  "inline-flex items-center min-h-11 md:min-h-0 px-1 rounded text-parletto-plum hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum";

type SavedTab = "in_progress" | "completed";

// ?tab=completed, so Back from a completed message's channel returns to it
const TAB_PARAM = "tab";

const TABS: { tab: SavedTab; label: string; Icon: typeof Bookmark }[] = [
  { tab: "in_progress", label: "In progress", Icon: Bookmark },
  { tab: "completed", label: "Completed", Icon: CircleCheck },
];

/**
 * In progress | Completed, as Slack's "Later" (PCORE-817). In progress:
 * the messages the user saved for later, newest save first, each with a
 * checkbox to mark it complete. Completed: the ones checked off, with the
 * checkbox to move one back. Each entry opens its message with its message
 * link, in its thread for a reply, and Unsave removes it from either tab.
 * Refetched on open; there are no live updates.
 *
 * Each entry has Remind me, the message menu's times and a custom one
 * (PCORE-819). One with a pending reminder says when it is due instead,
 * with Change and Cancel. Above In progress, Reminders lists the other
 * pending reminders, on messages not listed below, soonest first, each with
 * Cancel.
 */
export const SavedMessagesPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: SavedTab =
    searchParams.get(TAB_PARAM) === "completed" ? "completed" : "in_progress";
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectTab = (next: SavedTab) =>
    setSearchParams(next === "in_progress" ? {} : { [TAB_PARAM]: next }, {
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
  const saved = useSavedMessages();
  const refresh = saved?.refresh;
  const reminders = useMessageReminders();
  const refreshReminders = reminders?.refresh;

  useEffect(() => {
    refresh?.();
  }, [refresh]);

  useEffect(() => {
    refreshReminders?.();
  }, [refreshReminders]);

  // Under the context's key, so a save, unsave or completion refetches it
  const { data, isLoading } = useQuery({
    queryKey: [...savedMessagesQueryKey(organizationId ?? ""), tab],
    queryFn: () => savedMessagesService.list(tab),
    enabled: !!saved && !!organizationId,
  });
  const completedTab = tab === "completed";
  const entries = (data?.saved_messages ?? []).filter(
    (entry) => !!entry.completed_at === completedTab
  );
  // A message's soonest pending reminder; the list comes soonest first
  const reminderByMessage = new Map<number, MessageReminder>();
  for (const reminder of reminders?.reminders ?? []) {
    if (!reminderByMessage.has(reminder.message_id))
      reminderByMessage.set(reminder.message_id, reminder);
  }
  const listedMessageIds = new Set(entries.map((entry) => entry.message_id));
  const pendingReminders = completedTab
    ? []
    : (reminders?.reminders ?? []).filter(
        (reminder) => !listedMessageIds.has(reminder.message_id)
      );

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

      <div
        role="tablist"
        aria-label="Saved messages in progress and completed"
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
              id={`saved-tab-${tabName}`}
              aria-selected={selected}
              aria-controls={`saved-panel-${tabName}`}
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
        id={`saved-panel-${tab}`}
        aria-labelledby={`saved-tab-${tab}`}
        className="flex-1 overflow-y-auto bg-gray-50"
      >
        {pendingReminders.length > 0 && (
          <section aria-labelledby="reminders-heading">
            <h2
              id="reminders-heading"
              className="flex items-center gap-2 px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
            >
              <AlarmClock className="w-4 h-4" />
              Reminders
            </h2>
            <ul aria-label="Reminders">
              {pendingReminders.map((reminder) => (
                <li
                  key={reminder.id}
                  className="flex items-start border-b border-gray-200 hover:bg-gray-100 transition-colors"
                >
                  <Link
                    to={messagePath(
                      organizationId as string,
                      reminder.channel_id,
                      reminder.message_id,
                      reminder.thread_root_id
                    )}
                    className="flex-1 min-w-0 p-4"
                  >
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <strong className="text-gray-900 text-sm font-semibold">
                        {reminder.message.user.name}
                      </strong>
                      <span className="text-gray-500 text-xs">in</span>
                      <span className="text-parletto-plum text-sm font-medium">
                        {channelLabel(reminder.channel)}
                      </span>
                      {reminder.thread_root_id && (
                        <span className="text-gray-500 text-xs">(thread)</span>
                      )}
                      <span className="text-gray-500 text-xs">·</span>
                      <span className="text-gray-500 text-xs">
                        Reminds you {formatReminderTime(reminder.remind_at)}
                      </span>
                    </div>
                    <div className="text-gray-800 text-sm line-clamp-2 break-words">
                      {reminder.message.excerpt || "(attachment)"}
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => reminders?.cancel(reminder.id)}
                    className="m-3 inline-flex items-center justify-center min-h-11 md:min-h-0 rounded px-2 py-1.5 text-sm text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
                    aria-label={`Cancel reminder about ${reminder.message.user.name}'s message`}
                  >
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {pendingReminders.length > 0 && (
          <h2 className="flex items-center gap-2 px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            <Bookmark className="w-4 h-4" />
            Saved
          </h2>
        )}
        {!saved || isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : entries.length > 0 ? (
          <ul
            aria-label={
              completedTab ? "Completed saved messages" : "Saved messages"
            }
          >
            {entries.map((entry) => {
              const reminder = reminderByMessage.get(entry.message_id);
              return (
                <li
                  key={entry.id}
                  className="group flex items-start border-b border-gray-200 hover:bg-gray-100 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      saved.setCompleted({ id: entry.message_id }, !completedTab)
                    }
                    className="ml-1 mt-3 md:ml-3 md:mt-4 shrink-0 inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 rounded p-1 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
                    title={completedTab ? "Move to In progress" : "Mark complete"}
                    aria-label={
                      completedTab ? "Move to In progress" : "Mark complete"
                    }
                  >
                    {completedTab ? (
                      <SquareCheckBig
                        className="w-5 h-5 text-parletto-plum"
                        aria-hidden
                      />
                    ) : (
                      <Square className="w-5 h-5" aria-hidden />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <Link
                      // The saved route always has the organization
                      to={messagePath(
                        organizationId as string,
                        entry.channel_id,
                        entry.message_id,
                        entry.thread_root_id
                      )}
                      className={`block py-4 pr-4 pl-1 md:pl-3 ${reminder ? "pb-1" : ""}`}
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
                          {entry.completed_at
                            ? `Completed ${formatRelativeTime(entry.completed_at)}`
                            : `Saved ${formatRelativeTime(entry.saved_at)}`}
                        </span>
                      </div>
                      <div className="text-gray-800 text-sm line-clamp-2 break-words">
                        {entry.message.excerpt || "(attachment)"}
                      </div>
                    </Link>
                    {reminder && (
                      <div className="flex items-center gap-x-2 md:gap-x-1 flex-wrap pb-2 md:pb-3 md:pr-4 pl-1 md:pl-3 text-xs text-gray-600">
                        <AlarmClock
                          className="w-3.5 h-3.5 text-parletto-plum"
                          aria-hidden
                        />
                        <span>Due {formatReminderTime(reminder.remind_at)}</span>
                        <span className="hidden md:inline text-gray-400" aria-hidden>
                          ·
                        </span>
                        <RemindMeMenuButton
                          messageId={entry.message_id}
                          replacing={reminder}
                          label="Change reminder"
                          className={REMINDER_ACTION}
                        >
                          Change
                        </RemindMeMenuButton>
                        <span className="hidden md:inline text-gray-400" aria-hidden>
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => reminders?.cancel(reminder.id)}
                          className={REMINDER_ACTION}
                          aria-label="Cancel reminder"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  {!reminder && (
                    <RemindMeMenuButton
                      messageId={entry.message_id}
                      label="Remind me"
                      // On a phone always there; on desktop on hover or focus
                      className="mt-3 -mr-2 inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 rounded p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100"
                    >
                      <AlarmClock className="w-4 h-4" />
                    </RemindMeMenuButton>
                  )}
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
              );
            })}
          </ul>
        ) : completedTab ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <CircleCheck className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                Nothing completed yet. Mark a saved message complete to find
                it here.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Bookmark className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                {saved.completedCount > 0
                  ? "All done. Completed messages are under Completed."
                  : "Nothing saved yet. Save a message from its menu to find it here."}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
