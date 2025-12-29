import React, { useState, useEffect } from "react";
import { Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";

interface DeletedMessageDialogProps {
  isOpen: boolean;
  onClose: () => void;
  messageId: number;
  channelId: number;
}

interface DeletedMessage {
  id: number;
  content: string;
  user: {
    name: string;
  };
  created_at: string;
}

export const DeletedMessageDialog: React.FC<DeletedMessageDialogProps> = ({
  isOpen,
  onClose,
  messageId,
  channelId,
}) => {
  const [message, setMessage] = useState<DeletedMessage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && messageId && channelId) {
      loadDeletedMessage();
    } else {
      // Reset state when dialog closes
      setMessage(null);
      setError(null);
    }
  }, [isOpen, messageId, channelId]);

  const loadDeletedMessage = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/v1/channels/${channelId}/messages/${messageId}`,
        {
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        }
      );

      if (!response.ok) {
        if (response.status === 403) {
          throw new Error(
            "Only organization owners can view deleted message content."
          );
        }
        throw new Error("Failed to load message content.");
      }

      const data = await response.json();
      if (data.success && data.message) {
        setMessage(data.message);
      } else {
        throw new Error("Message not found.");
      }
    } catch (err) {
      console.error("Error loading deleted message:", err);
      setError(
        err instanceof Error ? err.message : "Failed to load message content."
      );
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <div className="flex items-center gap-3">
              <div className="shrink-0 w-10 h-10 rounded-full bg-red-100 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <h2 className="text-xl font-semibold text-gray-900">
                Deleted Message
              </h2>
            </div>
          </DialogTitle>
        </DialogHeader>
        {loading && (
          <div className="flex items-center justify-center py-8">
            <div className="text-gray-500">Loading...</div>
          </div>
        )}

        {error && (
          <div className="py-4">
            <div className="text-red-600">{error}</div>
          </div>
        )}

        {message && !loading && !error && (
          <>
            <div className="mb-4 pb-4 border-b border-gray-200">
              <div className="flex items-center gap-2 mb-2">
                <strong className="text-gray-900 text-sm font-semibold">
                  {message.user.name}
                </strong>
                <span className="text-gray-500 text-xs">
                  {formatTime(message.created_at)}
                </span>
              </div>
              <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-100 text-red-700 text-xs font-medium rounded">
                <Trash2 className="w-3 h-3" />
                <span>Deleted</span>
              </div>
            </div>

            <div className="message-prose text-gray-800">
              <div
                className="prose prose-sm max-w-none"
                dangerouslySetInnerHTML={{ __html: message.content }}
              />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
