import { useState, useCallback } from "react";
import { Message } from "../../types";
import { messagesService } from "../services/messages";

interface UseMessagesOptions {
  initialMessages?: Message[];
  channelId: number;
  currentUserId?: number;
  onDeleteMode?: "remove" | "mark-deleted";
}

export const useMessages = ({
  initialMessages = [],
  channelId,
  currentUserId,
  onDeleteMode = "mark-deleted",
}: UseMessagesOptions) => {
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);

  const updateMessage = useCallback((id: number, updates: Partial<Message>) => {
    setMessages((prev) =>
      prev.map((message) => {
        if (message.id === id) {
          return { ...message, ...updates };
        }
        return message;
      })
    );
  }, []);

  const deleteMessage = useCallback(
    async (messageId: number) => {
      try {
        const message = messages.find((m) => m.id === messageId);
        if (!message) return;

        // Validate message belongs to the expected channel
        if (message.channel_id !== channelId) {
          console.warn(
            `Message ${messageId} does not belong to channel ${channelId}`
          );
          return;
        }

        await messagesService.delete(channelId, messageId);

        if (onDeleteMode === "remove") {
          setMessages((prev) => prev.filter((m) => m.id !== messageId));
        } else {
          // Mark as deleted (optimistic update)
          updateMessage(messageId, {
            deleted: true,
            deleted_at: new Date().toISOString(),
          });
        }
      } catch (error) {
        console.error("Failed to delete message:", error);
        throw error;
      }
    },
    [messages, channelId, onDeleteMode, updateMessage]
  );

  const toggleReaction = useCallback(
    async (messageId: number, emoji: string) => {
      try {
        const message = messages.find((m) => m.id === messageId);
        if (!message) return;

        // Validate message belongs to the expected channel
        if (message.channel_id !== channelId) {
          console.warn(
            `Message ${messageId} does not belong to channel ${channelId}`
          );
          return;
        }

        const hasReacted = message.reactions?.some(
          (r) =>
            r.emoji === emoji && r.users.some((u) => u.id === currentUserId)
        );

        if (hasReacted) {
          await messagesService.removeReaction(channelId, messageId, emoji);
        } else {
          await messagesService.addReaction(channelId, messageId, emoji);
        }
        // The websocket will update the UI automatically
      } catch (error) {
        console.error("Failed to toggle reaction:", error);
        throw error;
      }
    },
    [messages, channelId, currentUserId]
  );

  return {
    messages,
    setMessages,
    editingMessage,
    setEditingMessage,
    updateMessage,
    deleteMessage,
    toggleReaction,
  };
};
