import { useCallback, useEffect, useState } from "react";
import { ScheduledMessage } from "../../types";
import { scheduledMessagesService } from "../services/scheduledMessages";

// Once the soonest one is due, wait this long for it to post, then refresh
const POSTED_REFRESH_DELAY_MS = 5000;
// setTimeout runs at once past about 24.8 days; refresh at least this often
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

// The current user's pending "Send later" messages in a channel, or with
// threadRootId in that thread, or with a null channelId in the whole
// organization (the Drafts page's Scheduled tab), soonest first. Refreshes
// itself once the soonest one has posted.
export function useScheduledMessages(
  channelId: number | null,
  enabled = true,
  threadRootId?: number,
) {
  const [scheduled, setScheduled] = useState<ScheduledMessage[]>([]);
  // Whether the first load has answered, so a list can tell "none" from
  // "not yet"
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const response =
        channelId === null
          ? await scheduledMessagesService.listAll()
          : await scheduledMessagesService.list(channelId, threadRootId);
      setScheduled(response.scheduled_messages);
    } catch {
      // Not worth an error toast: the composer still sends, and the list
      // loads again on the next refresh
    } finally {
      setLoaded(true);
    }
  }, [channelId, enabled, threadRootId]);

  useEffect(() => {
    setScheduled([]);
    setLoaded(false);
    refresh();
  }, [refresh]);

  const soonest = scheduled[0]?.send_at;
  useEffect(() => {
    if (!soonest) return;
    const wait =
      new Date(soonest).getTime() - Date.now() + POSTED_REFRESH_DELAY_MS;
    const timer = setTimeout(
      refresh,
      Math.min(Math.max(wait, 0), MAX_TIMER_MS),
    );
    return () => clearTimeout(timer);
  }, [soonest, refresh]);

  return { scheduled, refresh, loaded };
}
