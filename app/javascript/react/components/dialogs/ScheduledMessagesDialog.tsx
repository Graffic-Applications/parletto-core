import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { ScheduledMessage } from "../../types";
import { Button } from "../ui";
import { TrixEditor } from "../editor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "../../lib/utils/messageSubmission";
import { scheduledMessagesService } from "../../lib/services/scheduledMessages";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { formatReminderTime } from "../../lib/utils/reminderPresets";
import {
  fromDateTimeLocal,
  toDateTimeLocal,
} from "../../lib/utils/sendLaterPresets";
import { PHONE_TAP } from "../messages/SendLaterMenu";

interface ScheduledMessagesDialogProps {
  channelId: number;
  organizationId: number;
  scheduled: ScheduledMessage[];
  isOpen: boolean;
  onClose: () => void;
  // Called after any change, to reload the list
  onChanged: () => void;
}

// The author's pending "Send later" messages in a channel: edit
// the text and time, send now, or cancel each one
export const ScheduledMessagesDialog: React.FC<
  ScheduledMessagesDialogProps
> = ({ channelId, organizationId, scheduled, isOpen, onClose, onChanged }) => {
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
      onChanged();
    }
  };

  const close = () => {
    setEditing(null);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent
        // On a phone a long list scrolls inside the dialog, so Close stays
        // on screen
        className="max-w-2xl max-md:max-h-[calc(100dvh-2rem)] max-md:overflow-y-auto"
        onOpenAutoFocus={editing ? (e) => e.preventDefault() : undefined}
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit scheduled message" : "Scheduled messages"}
          </DialogTitle>
        </DialogHeader>
        {editing ? (
          <ScheduledMessageEditForm
            key={editing.id}
            item={editing}
            channelId={channelId}
            organizationId={organizationId}
            onDone={(saved) => {
              setEditing(null);
              if (saved) onChanged();
            }}
          />
        ) : scheduled.length === 0 ? (
          <p className="text-sm text-gray-500">No scheduled messages.</p>
        ) : (
          <ul
            aria-label="Scheduled messages"
            className="flex flex-col divide-y divide-gray-100 min-w-0"
          >
            {scheduled.map((item) => (
              <li key={item.id} className="py-3 flex flex-col gap-2">
                <div className="text-xs text-gray-500">
                  Sends {formatReminderTime(item.send_at)}
                </div>
                {/* One line on a phone; Edit shows the whole message */}
                <div className="text-sm text-gray-900 break-words max-md:truncate">
                  {item.excerpt || "(attachment)"}
                </div>
                <div className="flex gap-2 justify-end">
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
                    Cancel message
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
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
};

interface ScheduledMessageEditFormProps {
  item: ScheduledMessage;
  channelId: number;
  organizationId: number;
  onDone: (saved: boolean) => void;
}

// Also the Drafts page's Scheduled tab's Edit (PCORE-810)
export const ScheduledMessageEditForm: React.FC<ScheduledMessageEditFormProps> = ({
  item,
  channelId,
  organizationId,
  onDone,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sendAtValue, setSendAtValue] = useState(() =>
    toDateTimeLocal(new Date(item.send_at)),
  );
  const [saving, setSaving] = useState(false);
  const sendAt = fromDateTimeLocal(sendAtValue);
  const sendAtInFuture = !!sendAt && sendAt.getTime() > Date.now();

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!sendAt || !sendAtInFuture) return;

    const form = e.currentTarget;
    // The last keystrokes reach Trix's hidden input on the next frame
    await waitForEditorSync();
    const trixEditor = containerRef.current?.querySelector("trix-editor");
    const { content, formData, isBlank, hasPendingUploads } =
      buildTrimmedSubmission({
        form,
        contentElement: trixEditor as HTMLElement,
      });
    if (hasPendingUploads) {
      toast.info(PENDING_UPLOAD_MESSAGE, { id: "pending-upload" });
      return;
    }
    if (isBlank || !content || !content.trim()) {
      toast.error("Message content cannot be empty");
      return;
    }

    setSaving(true);
    try {
      await scheduledMessagesService.update(item.id, {
        content: formData.get("message[content]") as string,
        sendAt,
      });
      toast.success(`Scheduled for ${formatReminderTime(sendAt)}`);
      onDone(true);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Couldn't save the message"));
      setSaving(false);
    }
  };

  return (
    // In a fullScreenOnPhone dialog the editor and time scroll and Back and
    // Save stay at the bottom
    <div
      ref={containerRef}
      className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
    >
      <form
        className="flex flex-col gap-4 max-md:flex-1 max-md:min-h-0"
        onSubmit={handleSubmit}
      >
        <div className={`flex flex-col gap-4 ${PHONE_DIALOG_BODY}`}>
          <TrixEditor
            inputId={`scheduled_message_content_${item.id}`}
            inputName="message[content]"
            placeholder="Edit your message…"
            ariaLabel="Edit scheduled message"
            initialContent={item.content}
            autoFocus
            channelId={channelId}
            uploadUrl={`/organizations/${organizationId}/files`}
            deleteUrl={`/organizations/${organizationId}/files/__BLOB_ID__`}
            showSendButton={false}
            className="chat-trix-editor"
          />
          <label className="flex flex-col gap-1 text-sm text-gray-700">
            Send at
            <input
              type="datetime-local"
              value={sendAtValue}
              min={toDateTimeLocal(new Date())}
              onChange={(e) => setSendAtValue(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2"
              required
            />
          </label>
          {sendAt && !sendAtInFuture && (
            <p className="text-sm text-error">Pick a time in the future.</p>
          )}
        </div>
        <div className="flex gap-2 justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={PHONE_TAP}
            onClick={() => onDone(false)}
          >
            Back
          </Button>
          <Button
            type="submit"
            size="sm"
            className={PHONE_TAP}
            disabled={saving || !sendAtInFuture}
          >
            Save
          </Button>
        </div>
      </form>
    </div>
  );
};
