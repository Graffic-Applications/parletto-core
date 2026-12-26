import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { Message } from "../../types";
import { copyToClipboard } from "../utils/clipboard";
import { messagePlainText } from "../utils/messagePlainText";

/**
 * "Copy text" for a message: copies its plain text, line breaks kept.
 * Returns undefined for a deleted message or one with no text (only
 * attachments), where there is nothing to copy.
 */
export function useCopyMessageText(
  message: Pick<Message, "content" | "deleted">
) {
  const text = useMemo(
    () => (message.deleted ? "" : messagePlainText(message.content ?? "")),
    [message.deleted, message.content]
  );

  const copy = useCallback(async () => {
    try {
      await copyToClipboard(text);
      toast.success("Text copied");
    } catch {
      toast.error("Couldn't copy the text");
    }
  }, [text]);

  return text ? copy : undefined;
}
