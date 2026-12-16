import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { Message } from "../../types";
import { messagePlainText } from "../utils/messagePlainText";

// The clipboard API needs a secure context, and an older Android WebView
// may not have it; a selected hidden textarea and execCommand("copy") still
// works there
async function writeToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (!document.execCommand("copy")) throw new Error("copy refused");
  } finally {
    textarea.remove();
  }
}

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
      await writeToClipboard(text);
      toast.success("Text copied");
    } catch {
      toast.error("Couldn't copy the text");
    }
  }, [text]);

  return text ? copy : undefined;
}
