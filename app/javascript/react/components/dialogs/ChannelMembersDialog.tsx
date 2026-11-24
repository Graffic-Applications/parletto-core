import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserMinus, UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { channelsService } from "../../lib/services/channels";
import { useAuth } from "../../contexts/AuthContext";
import { usePresence } from "../../contexts/PresenceContext";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import { GuestBadge } from "../ui/GuestBadge";
import { BotBadge } from "../ui/BotBadge";
import { CustomStatus } from "../../types";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

interface ChannelMembersDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  // Shown only where the server would accept PATCH member_ids
  onAddPeople?: () => void;
  // For the remove confirmation: "Remove Bo from #design?"
  channelName?: string;
  // The channel's can_remove_members: organization owners and its creator,
  // never in General or a DM (Channel#members_removable_by?)
  canRemoveMembers?: boolean;
}

interface MemberRowProps {
  name: string;
  // Organization owners only, besides the user's own
  email?: string;
  online?: boolean;
  status?: CustomStatus | null;
  guest?: boolean;
  // Added from Add people like a person
  bot?: boolean;
  // "Remove from channel", where the server would allow it
  onRemove?: () => void;
}

const MemberRow: React.FC<MemberRowProps> = ({
  name,
  email,
  online,
  status,
  guest,
  bot,
  onRemove,
}) => (
  <li className="flex items-center gap-3 py-2">
    <div className="relative w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-xs shrink-0">
      {name.charAt(0).toUpperCase()}
      {online && <OnlineDot className="absolute -bottom-0.5 -right-0.5" />}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5 text-sm font-medium text-gray-900">
        <span className="truncate">{name}</span>
        <StatusEmoji status={status ?? null} />
        {guest && <GuestBadge />}
        {bot && <BotBadge />}
      </div>
      {email && <div className="text-xs text-gray-500 truncate">{email}</div>}
    </div>
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${name} from channel`}
        title="Remove from channel"
        className="shrink-0 p-1.5 rounded text-gray-500 hover:text-error hover:bg-error/10"
      >
        <UserMinus className="w-4 h-4" />
      </button>
    )}
  </li>
);

export const ChannelMembersDialog: React.FC<ChannelMembersDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  onAddPeople,
  channelName,
  canRemoveMembers = false,
}) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<{ id: number; name: string } | null>(
    null
  );
  const { isOnline, statusFor } = usePresence();
  // The endpoint lists everyone but the current user
  const { data: members = [], isLoading } = useQuery({
    queryKey: ["channelMembers", channelId],
    queryFn: () => channelsService.members(channelId),
    enabled: isOpen,
  });

  const count = members.length + (user ? 1 : 0);

  const removeMutation = useMutation({
    mutationFn: (userId: number) =>
      channelsService.removeMember(channelId, userId),
    onSuccess: () => {
      const name = removing?.name;
      setRemoving(null);
      queryClient.invalidateQueries({ queryKey: ["channelMembers", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      toast.success(
        channelName ? `Removed ${name} from #${channelName}` : `Removed ${name}`
      );
    },
    onError: (error) => {
      setRemoving(null);
      toast.error(extractErrorMessage(error, "Failed to remove from channel"));
    },
  });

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
              onRemove={
                canRemoveMembers && member.id !== user?.id
                  ? () => setRemoving({ id: member.id, name: member.name })
                  : undefined
              }
            />
          ))}
        </ul>
      </DialogContent>
      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        variant="danger"
        icon={<UserMinus className="w-5 h-5" />}
        title={
          removing
            ? `Remove ${removing.name} from ${channelName ? `#${channelName}` : "this channel"}?`
            : "Remove from channel?"
        }
        description="They can't read or post in it anymore unless someone adds them back."
        confirmText="Remove"
        onConfirm={() => removing && removeMutation.mutate(removing.id)}
        isLoading={removeMutation.isPending}
      />
    </Dialog>
  );
};
