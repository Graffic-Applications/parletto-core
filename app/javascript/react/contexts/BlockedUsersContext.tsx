import React, { createContext, useCallback, useContext, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BlockedUser } from "../types";
import { blocksService } from "../lib/services/blocks";
import { extractErrorMessage } from "../lib/utils/errorHandling";

/**
 * The people the current user blocked, shared by every message (a blocked
 * person's show collapsed), the Block/Unblock items in the message menu and
 * on the profile, and Settings → Blocked people. A block holds in every
 * organization, and is private, so there are no live updates: it refetches
 * after a block or unblock.
 */
interface BlockedUsersContextType {
  blocks: BlockedUser[];
  isLoading: boolean;
  isBlocked: (userId: number | null | undefined) => boolean;
  block: (user: { id: number; name: string }) => Promise<void>;
  unblock: (user: { id: number; name: string }) => Promise<void>;
}

const BlockedUsersContext = createContext<BlockedUsersContextType | undefined>(
  undefined
);

export const blockedUsersQueryKey = ["blockedUsers"];

export const BlockedUsersProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: blockedUsersQueryKey,
    queryFn: () => blocksService.list(),
  });

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: blockedUsersQueryKey }),
    [queryClient]
  );

  const blockedIds = useMemo(() => new Set(data?.user_ids ?? []), [data]);
  const isBlocked = useCallback(
    (userId: number | null | undefined) =>
      userId != null && blockedIds.has(userId),
    [blockedIds]
  );

  const unblock = useCallback(
    async (user: { id: number; name: string }) => {
      try {
        await blocksService.unblock(user.id);
        toast.success(`Unblocked ${user.name}`);
      } catch (error) {
        toast.error(extractErrorMessage(error, "Couldn't unblock them"));
      }
      await refresh();
    },
    [refresh]
  );

  const block = useCallback(
    async (user: { id: number; name: string }) => {
      try {
        await blocksService.block(user.id);
        toast.success(`Blocked ${user.name}`, {
          description:
            "Their messages are collapsed and their DMs no longer reach you. They aren't told.",
          action: { label: "Undo", onClick: () => void unblock(user) },
        });
      } catch (error) {
        toast.error(extractErrorMessage(error, "Couldn't block them"));
      }
      await refresh();
    },
    [refresh, unblock]
  );

  const value = useMemo(
    () => ({
      blocks: data?.blocks ?? [],
      isLoading,
      isBlocked,
      block,
      unblock,
    }),
    [data, isLoading, isBlocked, block, unblock]
  );

  return (
    <BlockedUsersContext.Provider value={value}>
      {children}
    </BlockedUsersContext.Provider>
  );
};

// Undefined outside the signed-in layout
export const useBlockedUsers = () => useContext(BlockedUsersContext);
