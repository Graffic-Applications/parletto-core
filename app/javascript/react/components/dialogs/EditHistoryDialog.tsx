import React, { useState, useEffect } from "react";
import { messagesService } from "../../lib/services/messages";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { formatFullDateTime } from "../../lib/utils/dateFormatting";

interface EditHistoryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  messageId: number;
  channelId: number;
}

interface EditHistoryItem {
  content: string;
  edited_at: string;
}

interface EditHistoryData {
  current_version: {
    content: string;
    updated_at: string;
  };
  edits: EditHistoryItem[];
}

export const EditHistoryDialog: React.FC<EditHistoryDialogProps> = ({
  isOpen,
  onClose,
  messageId,
  channelId,
}) => {
  const [data, setData] = useState<EditHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && messageId && channelId) {
      loadEditHistory();
    } else {
      // Reset state when dialog closes
      setData(null);
      setError(null);
    }
  }, [isOpen, messageId, channelId]);

  const loadEditHistory = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await messagesService.editHistory(channelId, messageId);
      if (response.success && response.current_version && response.edits) {
        setData({
          current_version: response.current_version,
          edits: response.edits,
        });
      } else {
        throw new Error("Failed to load edit history.");
      }
    } catch (err) {
      console.error("Error loading edit history:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load edit history. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };


  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className="max-w-2xl max-h-[80vh] max-md:max-h-none flex flex-col"
        fullScreenOnPhone
      >
        <DialogHeader>
          <DialogTitle>Edit History</DialogTitle>
        </DialogHeader>
        {/* The versions scroll under the title */}
        <div className={`min-h-0 overflow-y-auto ${PHONE_DIALOG_BODY}`}>
          {loading && (
            <div className="p-4">
              <div className="flex items-center justify-center py-8">
                <div className="text-gray-500">Loading edit history...</div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-4">
              <div className="text-error">{error}</div>
            </div>
          )}

          {data && !loading && !error && (
            <div className="p-4">
              <div className="space-y-4">
                {/* Current version (most recent) */}
                <div className="border-l-2 border-parletto-plum pl-4 py-2">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-medium text-parletto-plum">
                      Current Version
                    </span>
                    <span className="text-xs text-gray-500">
                      {formatFullDateTime(data.current_version.updated_at)}
                    </span>
                  </div>
                  <div
                    className="message-prose text-sm"
                    dangerouslySetInnerHTML={{
                      __html: data.current_version.content,
                    }}
                  />
                </div>

                {/* Previous versions (from edit history, ordered newest to oldest) */}
                {data.edits.length > 0 ? (
                  data.edits.map((edit, index) => (
                    <div
                      key={index}
                      className="border-l-2 border-gray-300 pl-4 py-2"
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xs font-medium text-gray-600">
                          {index === data.edits.length - 1
                            ? "Original Version"
                            : "Previous Version"}
                        </span>
                        <span className="text-xs text-gray-500">
                          {formatFullDateTime(edit.edited_at)}
                        </span>
                      </div>
                      <div
                        className={`message-prose text-sm ${
                          index === data.edits.length - 1
                            ? "text-gray-600"
                            : "text-gray-700"
                        }`}
                        dangerouslySetInnerHTML={{ __html: edit.content }}
                      />
                    </div>
                  ))
                ) : (
                  /* No edits yet - show current as original */
                  <div className="border-l-2 border-gray-200 pl-4 py-2">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xs font-medium text-gray-500">
                        Original
                      </span>
                      <span className="text-xs text-gray-500">
                        {formatFullDateTime(data.current_version.updated_at)}
                      </span>
                    </div>
                    <div
                      className="message-prose text-sm text-gray-600"
                      dangerouslySetInnerHTML={{
                        __html: data.current_version.content,
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
