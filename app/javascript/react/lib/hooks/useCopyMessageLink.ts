import { useCallback } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { Message } from "../../types";
import { messageUrl } from "../utils/messageLinks";
import { copyToClipboard } from "../utils/clipboard";

/**
 * "Copy link" for a message: copies its absolute URL (its thread's URL for a
 * reply). Returns undefined outside an organization's pages, where there is
 * no URL to build.
 */
export function useCopyMessageLink(
  message: Pick<Message, "id" | "channel_id" | "thread_root_id">
) {
  const { organizationId } = useParams<{ organizationId?: string }>();

  const copy = useCallback(async () => {
    if (!organizationId) return;
    const url = messageUrl(
      organizationId,
      message.channel_id,
      message.id,
      message.thread_root_id
    );
    try {
      await copyToClipboard(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  }, [organizationId, message.channel_id, message.id, message.thread_root_id]);

  return organizationId ? copy : undefined;
}
