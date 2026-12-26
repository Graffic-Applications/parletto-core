import React from "react";
import { AtSign, Bell, BellOff } from "lucide-react";
import type { NotificationLevel } from "../../types";

// Shared by the channel header and the channel details
export const NOTIFICATION_LEVEL_OPTIONS: Array<{
  level: NotificationLevel;
  label: string;
  icon: React.ReactNode;
}> = [
  { level: "all", label: "All messages", icon: <Bell className="w-4 h-4" /> },
  {
    level: "mentions",
    label: "Only mentions",
    icon: <AtSign className="w-4 h-4" />,
  },
  { level: "muted", label: "Muted", icon: <BellOff className="w-4 h-4" /> },
];

// A DM with yourself (+selfDm+) is "<Name> (you)", as in the sidebar
export const formatDMRecipients = (
  members: Array<{ id: number; name: string }>,
  selfDm = false
): string => {
  if (members.length === 0) {
    return "Direct message";
  }

  if (selfDm) {
    return `${members[0].name} (you)`;
  }

  if (members.length === 1) {
    return `DM with ${members[0].name}`;
  }

  if (members.length === 2) {
    return `DM with ${members[0].name} and ${members[1].name}`;
  }

  // More than 2 people
  const allButLast = members
    .slice(0, -1)
    .map((m) => m.name)
    .join(", ");
  const last = members[members.length - 1].name;
  return `DM with ${allButLast}, and ${last}`;
};
