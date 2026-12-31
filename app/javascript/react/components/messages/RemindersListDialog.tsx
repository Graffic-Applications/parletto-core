import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { Button, LoadingSpinner } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatReminderTime } from "../../lib/utils/reminderPresets";
import { MessageReminder } from "../../types";
import { PHONE_TAP } from "./SendLaterMenu";

/** A /remind me note: the user's own message in their notes-to-self DM */
const isOwnNote = (reminder: MessageReminder, userId: number | undefined) =>
  reminder.message.user.id === userId &&
  reminder.channel.kind === "direct_message" &&
  reminder.channel.name.endsWith("(you)");

const whereLabel = (reminder: MessageReminder) => {
  const { channel } = reminder;
  const place =
    channel.kind === "direct_message" ? channel.name : `#${channel.name}`;
  return `${reminder.message.user.name}'s message in ${place}${
    reminder.thread_root_id ? " (thread)" : ""
  }`;
};

/**
 * "/remind list", as Slack's: the user's pending reminders, soonest first,
 * private to them and sending nothing. Each says what it is about (a
 * /remind me note's text, or whose message where) and when it fires, links
 * to its message and has Delete. Both kinds are MessageReminders, so the
 * one list holds them all.
 */
export const RemindersListDialog: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { user } = useAuth();
  const reminders = useMessageReminders();
  const refresh = reminders?.refresh;
  const [loaded, setLoaded] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // The list may be stale (set from another tab or device): refetch on open
  useEffect(() => {
    if (!open || !refresh) return;
    let current = true;
    setLoaded(false);
    void refresh().finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, [open, refresh]);

  const list = reminders?.reminders ?? [];

  const remove = async (reminder: MessageReminder) => {
    setDeletingId(reminder.id);
    try {
      await reminders?.cancel(reminder.id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        // On a phone a long list scrolls inside the dialog, so Close stays
        // on screen
        className="max-w-lg max-md:max-h-[calc(100dvh-2rem)] max-md:overflow-y-auto outline-none"
        // Focus the dialog, not the first Delete: it opens on the composer's
        // Enter, and a repeated Enter mustn't delete a reminder. Tab reaches
        // the rows, which show the ring
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Your reminders</DialogTitle>
          <DialogDescription>Only you can see these.</DialogDescription>
        </DialogHeader>
        {!loaded && list.length === 0 ? (
          <div className="flex justify-center py-4">
            <LoadingSpinner />
          </div>
        ) : list.length === 0 ? (
          <p className="text-sm text-gray-500">You have no reminders.</p>
        ) : (
          <ul
            aria-label="Your reminders"
            className="flex flex-col divide-y divide-gray-100 min-w-0"
          >
            {list.map((reminder) => {
              const note = isOwnNote(reminder, user?.id);
              const text = reminder.message.excerpt || "(attachment)";
              return (
                <li
                  key={reminder.id}
                  className="py-3 flex items-start gap-2 min-w-0"
                >
                  <Link
                    to={messagePath(
                      reminder.organization_id,
                      reminder.channel_id,
                      reminder.message_id,
                      reminder.thread_root_id
                    )}
                    onClick={onClose}
                    className="flex-1 min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum"
                  >
                    <div className="text-xs text-gray-500">
                      {formatReminderTime(reminder.remind_at)}
                      {!note && ` · ${whereLabel(reminder)}`}
                    </div>
                    <div className="text-sm text-gray-900 break-words line-clamp-2">
                      {text}
                    </div>
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={PHONE_TAP}
                    disabled={deletingId === reminder.id}
                    onClick={() => void remove(reminder)}
                    aria-label={`Delete reminder: ${text}`}
                  >
                    Delete
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
};
