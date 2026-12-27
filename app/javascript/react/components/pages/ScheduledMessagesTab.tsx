import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { ScheduledMessage } from "../../types";
import { Button } from "../ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { ScheduledMessageEditForm } from "../dialogs/ScheduledMessagesDialog";
import { PHONE_TAP } from "../messages/SendLaterMenu";
import { useScheduledMessages } from "../../lib/hooks/useScheduledMessages";
import { scheduledMessagesService } from "../../lib/services/scheduledMessages";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { formatReminderTime } from "../../lib/utils/reminderPresets";

const channelLabel = (item: ScheduledMessage) => {
  if (!item.channel) return "A conversation";
  return item.channel.kind === "direct_message"
    ? item.channel.name
    : `#${item.channel.name}`;
};

interface ScheduledMessagesTabProps {
  organizationId: number;
}

/**
 * The Drafts page's Scheduled tab (PCORE-810): the current user's pending
 * "Send later" messages in every channel and DM of the organization,
 * soonest first. Each opens its channel, or its thread; Edit, Send now and
 * Cancel work as in a channel's Scheduled messages dialog.
 */
export const ScheduledMessagesTab: React.FC<ScheduledMessagesTabProps> = ({
  organizationId,
}) => {
  const { scheduled, refresh, loaded } = useScheduledMessages(null);
  const [editing, setEditing] = useState<ScheduledMessage | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const run = async (
    item: ScheduledMessage,
    action: () => Promise<unknown>,
    done: string,
    failed: string,
  ) => {
    setBusyId(item.id);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error(extractErrorMessage(error, failed));
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  const pathFor = (item: ScheduledMessage) => {
    const channelPath = `/organizations/${organizationId}/channels/${item.channel_id}`;
    return item.thread_root_id
      ? `${channelPath}/threads/${item.thread_root_id}`
      : channelPath;
  };

  if (!loaded) return null;

  if (scheduled.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center max-w-lg">
          <Clock className="w-12 h-12 mx-auto mb-4 text-gray-300" />
          <p className="text-gray-600">
            No scheduled messages. Use Send later next to the send button to
            post a message at a time you pick.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <ul aria-label="Scheduled messages">
        {scheduled.map((item) => {
          const label = channelLabel(item);
          return (
            <li
              key={item.id}
              className="flex flex-col md:flex-row md:items-start border-b border-gray-200 hover:bg-gray-100 transition-colors"
            >
              <Link
                to={pathFor(item)}
                className="flex-1 min-w-0 p-4 max-md:pb-1"
              >
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="text-parletto-plum text-sm font-medium break-all">
                    {label}
                  </span>
                  {item.thread_root_id && (
                    <span className="text-gray-500 text-xs">in thread</span>
                  )}
                  <span className="text-gray-500 text-xs">·</span>
                  <span className="text-gray-500 text-xs">
                    Sends {formatReminderTime(item.send_at)}
                  </span>
                </div>
                <div className="text-gray-800 text-sm line-clamp-2 break-words">
                  {item.excerpt || "(attachment)"}
                </div>
              </Link>
              <div className="flex gap-2 justify-end px-3 pb-3 md:p-3 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={PHONE_TAP}
                  disabled={busyId === item.id}
                  onClick={() =>
                    run(
                      item,
                      () => scheduledMessagesService.cancel(item.id),
                      "Scheduled message cancelled",
                      "Couldn't cancel the message",
                    )
                  }
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={PHONE_TAP}
                  disabled={busyId === item.id}
                  onClick={() => setEditing(item)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className={PHONE_TAP}
                  disabled={busyId === item.id}
                  onClick={() =>
                    run(
                      item,
                      () => scheduledMessagesService.sendNow(item.id),
                      "Message sent",
                      "Couldn't send the message",
                    )
                  }
                >
                  Send now
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent
          // As in the Scheduled messages dialog: on a phone the form
          // scrolls inside the dialog, so Save stays on screen
          className="max-w-2xl max-md:max-h-[calc(100dvh-2rem)] max-md:overflow-y-auto"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Edit scheduled message</DialogTitle>
          </DialogHeader>
          {editing && (
            <ScheduledMessageEditForm
              key={editing.id}
              item={editing}
              channelId={editing.channel_id}
              organizationId={organizationId}
              onDone={(saved) => {
                setEditing(null);
                if (saved) refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
