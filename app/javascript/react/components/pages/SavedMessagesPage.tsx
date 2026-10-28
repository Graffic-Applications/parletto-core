import React, { useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { AlarmClock, Bookmark, BookmarkMinus } from "lucide-react";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { formatReminderTime } from "../../lib/utils/reminderPresets";
import { SavedMessage } from "../../types";

const channelLabel = (channel: SavedMessage["channel"]) =>
  channel.kind === "direct_message" ? channel.name : `#${channel.name}`;

/**
 * The messages the user saved for later, newest save first (PCORE-206). Each
 * entry opens its message with the PCORE-127 message link, in its thread for
 * a reply. Refetched on open; there are no live updates.
 *
 * Above them, Reminders lists the pending "Remind me" reminders, soonest
 * first, each with Cancel (PCORE-217).
 */
export const SavedMessagesPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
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

  const entries = saved?.savedMessages ?? [];
  const pendingReminders = reminders?.reminders ?? [];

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
