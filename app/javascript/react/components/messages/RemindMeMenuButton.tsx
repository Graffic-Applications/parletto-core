import React, { useState } from "react";
import { addDays, addHours, startOfHour } from "date-fns";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { REMINDER_PRESETS } from "../../lib/utils/reminderPresets";
import { CustomTimeDialog } from "../dialogs/CustomTimeDialog";
import {
  SidebarMenuButton,
  SidebarRowMenuItem,
} from "../layout/SidebarRowMenu";
import { MessageReminder } from "../../types";

// The server takes a reminder up to a week out (MessageReminder::MAX_LEAD_TIME)
const MAX_LEAD_DAYS = 7;

interface RemindMeMenuButtonProps {
  messageId: number;
  // Change: the pending reminder the new time replaces
  replacing?: MessageReminder;
  // Accessible name of the button and its menu
  label: string;
  className?: string;
  children: React.ReactNode;
}

// "Remind me" on a Saved row (PCORE-819): the message menu's times
// and a custom one, from a button that opens them below itself. With
// replacing it is the row's Change, and the new time replaces that reminder.
export const RemindMeMenuButton: React.FC<RemindMeMenuButtonProps> = ({
  messageId,
  replacing,
  label,
  className,
  children,
}) => {
  const reminders = useMessageReminders();
  const [customOpen, setCustomOpen] = useState(false);
  if (!reminders) return null;

  const remind = (when: Parameters<typeof reminders.remind>[1]) =>
    void reminders.remind({ id: messageId }, when, {
      replacing: replacing?.id,
    });

  const items: SidebarRowMenuItem[] = [
    ...REMINDER_PRESETS.map((preset) => ({
      label: preset.label,
      onSelect: () => remind(preset),
    })),
    { label: "Custom time…", onSelect: () => setCustomOpen(true) },
  ];

  return (
    <>
      <SidebarMenuButton label={label} items={items} className={className}>
        {children}
      </SidebarMenuButton>
      <CustomTimeDialog
        open={customOpen}
        onOpenChange={setCustomOpen}
        title="Remind me"
        // The pending time, else the next whole hour after an hour from now
        initial={
          replacing
            ? new Date(replacing.remind_at)
            : startOfHour(addHours(new Date(), 2))
        }
        max={addDays(new Date(), MAX_LEAD_DAYS)}
        maxDescription="within a week"
        onPick={remind}
        fullScreenOnPhone
      />
    </>
  );
};
