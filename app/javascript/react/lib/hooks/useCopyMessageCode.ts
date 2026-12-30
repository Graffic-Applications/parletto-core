import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { Message } from "../../types";
import { copyToClipboard } from "../utils/clipboard";
import { messageCodeBlocks } from "../utils/codeBlocks";

/**
 * "Copy code" for a message (PCORE-908): the text of each of its code
 * blocks, and a function copying the one at an index. No blocks for a
 * deleted message or one without code.
 */
export function useCopyMessageCode(
  message: Pick<Message, "content" | "deleted">
) {
  const blocks = useMemo(
    () => (message.deleted ? [] : messageCodeBlocks(message.content ?? "")),
    [message.deleted, message.content]
  );

  const copy = useCallback(
    async (index: number) => {
      const text = blocks[index];
      if (text === undefined) return;
      try {
        await copyToClipboard(text);
        toast.success("Code copied");
      } catch {
        toast.error("Couldn't copy the code");
      }
    },
    [blocks]
  );

  return { blocks, copy };
}
