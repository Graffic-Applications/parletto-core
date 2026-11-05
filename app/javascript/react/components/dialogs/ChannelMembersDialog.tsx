import React from "react";
import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { channelsService } from "../../lib/services/channels";
import { useAuth } from "../../contexts/AuthContext";
import { usePresence } from "../../contexts/PresenceContext";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import { GuestBadge } from "../ui/GuestBadge";
import { BotBadge } from "../ui/BotBadge";
import { CustomStatus } from "../../types";

interface ChannelMembersDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  // Shown only where the server would accept PATCH member_ids
  onAddPeople?: () => void;
}

interface MemberRowProps {
  name: string;
  // Organization owners only, besides the user's own (PCORE-257)
  email?: string;
  online?: boolean;
  status?: CustomStatus | null;
  // PCORE-252
  guest?: boolean;
  // PCORE-347: added from Add people like a person
  bot?: boolean;
}

const MemberRow: React.FC<MemberRowProps> = ({
  name,
  email,
  online,
  status,
  guest,
  bot,
}) => (
  <li className="flex items-center gap-3 py-2">
    <div className="relative w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-xs shrink-0">
      {name.charAt(0).toUpperCase()}
      {online && <OnlineDot className="absolute -bottom-0.5 -right-0.5" />}
    </div>
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-sm font-medium text-gray-900">
        <span className="truncate">{name}</span>
        <StatusEmoji status={status ?? null} />
        {guest && <GuestBadge />}
        {bot && <BotBadge />}
      </div>
      {email && <div className="text-xs text-gray-500 truncate">{email}</div>}
    </div>
  </li>
);

export const ChannelMembersDialog: React.FC<ChannelMembersDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  onAddPeople,
}) => {
  const { user } = useAuth();
  const { isOnline, statusFor } = usePresence();
  // The endpoint lists everyone but the current user
  const { data: members = [], isLoading } = useQuery({
    queryKey: ["channelMembers", channelId],
    queryFn: () => channelsService.members(channelId),
    enabled: isOpen,
  });

  const count = members.length + (user ? 1 : 0);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Members</DialogTitle>
          <DialogDescription>
            {isLoading
              ? "Loading members…"
              : `${count} ${count === 1 ? "member" : "members"}`}
          </DialogDescription>
        </DialogHeader>

        {onAddPeople && (
          <Button variant="outline" onClick={onAddPeople} className="w-full">
            <UserPlus className="w-4 h-4 mr-2" />
            Add people
          </Button>
        )}

        <ul
          aria-label="Channel members"
          className="max-h-80 overflow-y-auto divide-y divide-gray-100"
        >
          {user && (
            <MemberRow
              name={`${user.name} (you)`}
              email={user.email}
              online={isOnline(user.id)}
              status={statusFor(user.id)}
            />
          )}
          {members.map((member) => (
            <MemberRow
              key={member.id}
              name={member.name}
              email={member.email}
              guest={member.guest}
              bot={member.bot}
              online={isOnline(member.id)}
              status={statusFor(member.id)}
            />
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
};
