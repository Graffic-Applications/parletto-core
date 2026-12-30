import React, { useEffect, useState } from "react";
import { addDays, addHours, startOfHour } from "date-fns";
import { useAuth } from "../../contexts/AuthContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { channelsService } from "../../lib/services/channels";
import { messagesService } from "../../lib/services/messages";
import { handleApiError } from "../../lib/utils/errorHandling";
import { CustomTimeDialog } from "../dialogs/CustomTimeDialog";

// The server takes a reminder up to a week out (MessageReminder::MAX_LEAD_TIME)
const MAX_LEAD_DAYS = 7;

export interface SlashReminder {
  text: string;
  /** null when /remind had no time it understood */
  at: Date | null;
}

const textHtml = (text: string) => {
  const block = document.createElement("div");
  block.textContent = text;
  return block.outerHTML;
};

/**
 * "/remind me in 20 minutes to call Bo": the Remind me dialog, filled in.
 * A reminder is always on a message, so Set reminder posts the text to the
 * user's notes-to-self DM and sets the reminder on that message; it comes
 * back as "Reminder: <you>: call Bo" linking there.
 */
export const SlashRemindDialog: React.FC<{
  reminder: SlashReminder | null;
  onClose: () => void;
}> = ({ reminder, onClose }) => {
  const { user } = useAuth();
  const reminders = useMessageReminders();
  const [text, setText] = useState("");

  useEffect(() => {
    if (reminder) setText(reminder.text);
  }, [reminder]);

  const remind = async (at: Date) => {
    if (!user || !reminders) return;
    try {
      const existing = await channelsService.checkExistingDM([user.id]);
      const channelId =
        existing.exists && existing.channel_id
          ? existing.channel_id
          : (await channelsService.createDM({ member_ids: [user.id] }))
              .channel_id;
      const { message } = await messagesService.create(channelId, {
        content: textHtml(text.trim()),
      });
      await reminders.remind(message, at);
    } catch (error) {
      handleApiError(error, "Couldn't set the reminder");
    }
  };

  return (
    <CustomTimeDialog
      open={reminder !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Remind me"
      initial={reminder?.at ?? startOfHour(addHours(new Date(), 2))}
      max={addDays(new Date(), MAX_LEAD_DAYS)}
      maxDescription="within a week"
      onPick={(at) => void remind(at)}
      submitText="Set reminder"
      canSubmit={text.trim() !== ""}
      fullScreenOnPhone
    >
      <label className="flex flex-col gap-1 text-sm text-gray-700">
        Remind me to
        <input
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="border border-gray-300 rounded-md px-3 py-2 text-base md:text-sm"
          required
        />
      </label>
    </CustomTimeDialog>
  );
};
