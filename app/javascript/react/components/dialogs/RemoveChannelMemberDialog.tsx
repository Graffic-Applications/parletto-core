import React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserMinus } from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { channelsService } from "../../lib/services/channels";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

interface RemoveChannelMemberDialogProps {
  channelId: number;
  // For "Remove Bo from #design?"
  channelName?: string;
  // Open while set
  person: { id: number; name: string } | null;
  onClose: () => void;
}

/**
 * "Remove Bo from #design?": Remove from channel in the members list and
 * the composer's /remove (PCORE-933). The server refuses anyone without
 * can_remove_members; its error shows as a toast.
 */
export const RemoveChannelMemberDialog: React.FC<
  RemoveChannelMemberDialogProps
> = ({ channelId, channelName, person, onClose }) => {
  const queryClient = useQueryClient();

  const removeMutation = useMutation({
    mutationFn: ({ id }: { id: number; name: string }) =>
      channelsService.removeMember(channelId, id),
    onSuccess: (_data, { name }) => {
      onClose();
      queryClient.invalidateQueries({ queryKey: ["channelMembers", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      toast.success(
        channelName ? `Removed ${name} from #${channelName}` : `Removed ${name}`
      );
    },
    onError: (error) => {
      onClose();
      toast.error(extractErrorMessage(error, "Failed to remove from channel"));
    },
  });

  return (
    <ConfirmDialog
      isOpen={person !== null}
      onClose={onClose}
      variant="danger"
      icon={<UserMinus className="w-5 h-5" />}
      title={
        person
          ? `Remove ${person.name} from ${channelName ? `#${channelName}` : "this channel"}?`
          : "Remove from channel?"
      }
      description="They can't read or post in it anymore unless someone adds them back."
      confirmText="Remove"
      onConfirm={() => person && removeMutation.mutate(person)}
      isLoading={removeMutation.isPending}
    />
  );
};
