import React, { createContext, useCallback, useContext, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Message, SavedMessage } from "../types";
import { savedMessagesService } from "../lib/services/savedMessages";
import { extractErrorMessage } from "../lib/utils/errorHandling";

/**
 * The current user's saved messages in the organization (PCORE-206), shared
 * by the sidebar's Saved count, the Saved page, the Save/Unsave action in each
 * message's menu and the bookmark on saved messages. Private to the user, so
 * there are no live updates: it refetches after a save or unsave and when the
 * Saved page opens.
 */
interface SavedMessagesContextType {
  savedMessages: SavedMessage[];
  count: number;
  isLoading: boolean;
  isSaved: (messageId: number) => boolean;
  toggleSave: (message: Pick<Message, "id">) => Promise<void>;
  refresh: () => Promise<void>;
}

const SavedMessagesContext = createContext<
  SavedMessagesContextType | undefined
>(undefined);

export const savedMessagesQueryKey = (organizationId: number | string) => [
  "savedMessages",
  String(organizationId),
];

export const SavedMessagesProvider: React.FC<{
  organizationId: number | string;
  children: React.ReactNode;
}> = ({ organizationId, children }) => {
  const queryClient = useQueryClient();
  const queryKey = savedMessagesQueryKey(organizationId);

  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: () => savedMessagesService.list(),
    enabled: !!organizationId,
  });

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: savedMessagesQueryKey(organizationId),
      }),
    [queryClient, organizationId]
  );

  const savedIds = useMemo(
    () => new Set(data?.message_ids ?? []),
    [data]
  );
  const isSaved = useCallback(
    (messageId: number) => savedIds.has(messageId),
    [savedIds]
  );

  const toggleSave = useCallback(
    async (message: Pick<Message, "id">) => {
      const wasSaved = savedIds.has(message.id);
      try {
        if (wasSaved) {
          await savedMessagesService.unsave(message.id);
          toast.success("Removed from Saved");
        } else {
          await savedMessagesService.save(message.id);
          toast.success("Message saved");
        }
      } catch (error) {
        toast.error(
          extractErrorMessage(
            error,
            wasSaved
              ? "Couldn't unsave the message"
              : "Couldn't save the message"
          )
        );
      }
      await refresh();
    },
    [savedIds, refresh]
  );

  const value = useMemo(
    () => ({
      savedMessages: data?.saved_messages ?? [],
      count: savedIds.size,
      isLoading,
      isSaved,
      toggleSave,
      refresh,
    }),
    [data, savedIds, isLoading, isSaved, toggleSave, refresh]
  );

  return (
    <SavedMessagesContext.Provider value={value}>
      {children}
    </SavedMessagesContext.Provider>
  );
};

// Undefined outside the organization layout, where messages can't be saved
export const useSavedMessages = () => useContext(SavedMessagesContext);
