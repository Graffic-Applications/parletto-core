import React, { createContext, useCallback, useContext, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Message } from "../types";
import { savedMessagesService } from "../lib/services/savedMessages";
import { extractErrorMessage } from "../lib/utils/errorHandling";

/**
 * The current user's saved messages in the organization, shared
 * by the sidebar's Saved count, the Saved page, the Save/Unsave and Mark
 * complete actions in each message's menu and the bookmark on saved
 * messages. Private to the user, so there are no live updates: it refetches
 * after a save, unsave or completion and when the Saved page opens. The
 * Saved page's tabs list their entries under the same query key, so they
 * refetch with it.
 */
interface SavedMessagesContextType {
  // In progress only, as Slack's Later count (PCORE-817)
  count: number;
  completedCount: number;
  isLoading: boolean;
  isSaved: (messageId: number) => boolean;
  isCompleted: (messageId: number) => boolean;
  toggleSave: (message: Pick<Message, "id">) => Promise<void>;
  setCompleted: (
    message: Pick<Message, "id">,
    completed: boolean
  ) => Promise<void>;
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
  const completedIds = useMemo(
    () => new Set(data?.completed_message_ids ?? []),
    [data]
  );
  const isCompleted = useCallback(
    (messageId: number) => completedIds.has(messageId),
    [completedIds]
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

  const setCompleted = useCallback(
    async (message: Pick<Message, "id">, completed: boolean) => {
      try {
        await savedMessagesService.setCompleted(message.id, completed);
        toast.success(completed ? "Marked complete" : "Moved to In progress");
      } catch (error) {
        toast.error(
          extractErrorMessage(
            error,
            completed
              ? "Couldn't mark the message complete"
              : "Couldn't move the message to In progress"
          )
        );
      }
      await refresh();
    },
    [refresh]
  );

  const value = useMemo(
    () => ({
      count: [...savedIds].filter((id) => !completedIds.has(id)).length,
      completedCount: completedIds.size,
      isLoading,
      isSaved,
      isCompleted,
      toggleSave,
      setCompleted,
      refresh,
    }),
    [
      savedIds,
      completedIds,
      isLoading,
      isSaved,
      isCompleted,
      toggleSave,
      setCompleted,
      refresh,
    ]
  );

  return (
    <SavedMessagesContext.Provider value={value}>
      {children}
    </SavedMessagesContext.Provider>
  );
};

// Undefined outside the organization layout, where messages can't be saved
export const useSavedMessages = () => useContext(SavedMessagesContext);
