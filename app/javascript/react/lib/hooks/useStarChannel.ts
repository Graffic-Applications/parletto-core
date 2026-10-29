import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../services/channels";
import { Channel, ChannelWithMembership } from "../../types";
import { useOrganization } from "../../contexts/OrganizationContext";

/**
 * Stars or unstars a channel or DM for the current user (PCORE-221). The
 * sidebar and the channel header change at once and are put back if the
 * server refuses.
 */
export const useStarChannel = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;

  const setStarred = useCallback(
    (channelId: number, starred: boolean) => {
      // A star takes it out of the user's sidebar section (PCORE-241)
      const mark = (list: Channel[] | undefined) =>
        list?.map((channel) =>
          channel.id === channelId
            ? { ...channel, starred, ...(starred && { sidebar_section_id: null }) }
            : channel
        );
      queryClient.setQueryData<Channel[]>(["channels", organizationId], mark);
      queryClient.setQueryData<Channel[]>(
        ["directMessages", organizationId],
        mark
      );
      queryClient.setQueryData<{ channel: ChannelWithMembership }>(
        ["channel", channelId],
        (current) =>
          current && { ...current, channel: { ...current.channel, starred } }
      );
    },
    [queryClient, organizationId]
  );

  return useCallback(
    async (channelId: number, starred: boolean) => {
      // A refetch already on its way (e.g. after the previous star) would
      // otherwise land after this change and undo it. Cancelling drops its
      // result at once, so the change needn't wait.
      for (const queryKey of [
        ["channels", organizationId],
        ["directMessages", organizationId],
      ]) {
        void queryClient.cancelQueries({ queryKey });
      }
      setStarred(channelId, starred);
      try {
        await channelsService.star(channelId, starred);
        // Only the 5 most recent unstarred DMs are listed, so an unstarred
        // older one leaves the sidebar
        queryClient.invalidateQueries({
          queryKey: ["directMessages", organizationId],
        });
      } catch {
        setStarred(channelId, !starred);
        // and puts back the section a failed star took it out of
        queryClient.invalidateQueries({ queryKey: ["channels", organizationId] });
        toast.error(starred ? "Couldn't star it. Try again." : "Couldn't unstar it. Try again.");
      }
    },
    [setStarred, queryClient, organizationId]
  );
};
