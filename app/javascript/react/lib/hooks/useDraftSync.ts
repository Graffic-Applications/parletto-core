import { useEffect, useRef } from "react";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { draftsService, ServerDraft } from "../services/drafts";
import {
  draftKey,
  DraftsChangedDetail,
  DRAFTS_CHANGED_EVENT,
  listDrafts,
  markDraftSynced,
  parseDraftKey,
  readStored,
  writeDraft,
} from "../utils/drafts";

const keyFor = (userId: number, draft: ServerDraft) =>
  draft.parent_message_id
    ? draftKey(userId, draft.organization_id, "thread", draft.parent_message_id)
    : draftKey(userId, draft.organization_id, "channel", draft.channel_id);

const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).getTime() || 0 : 0;

/**
 * True when the server's copy of a draft this device has since removed is
 * from before the removal. A newer one (typed on another device afterwards)
 * ends the removal.
 */
const savedBeforeRemoval = (
  removedHere: Map<string, number>,
  key: string,
  updatedAt: string
) => {
  const removedAt = removedHere.get(key);
  if (removedAt === undefined) return false;
  if (time(updatedAt) <= removedAt) return true;
  removedHere.delete(key);
  return false;
};

/**
 * Mirrors the user's localStorage drafts (utils/drafts.ts) in the organization
 * to the server, so a draft follows them to their other devices (PCORE-667).
 *
 * - A draft this tab writes or removes is sent at once (useDraft already
 *   waits for the typing to stop), one request at a time per draft.
 * - On load and after a reconnect, the server's drafts and this device's are
 *   merged: the newer one wins, a synced draft gone from the server was
 *   removed elsewhere, and an unsynced one (typed offline) is sent.
 * - A draft_update push from another device is stored unless this device has
 *   unsent changes to it; useDraft loads it into a composer showing it.
 * - Once this device removes a draft (sent, or emptied), pushes and merges of
 *   saves from before the removal are ignored: the echo of a save still on
 *   its way would otherwise put a sent message back in the composer
 *   (PCORE-716).
 */
export function useDraftSync(
  userId: number | undefined,
  organizationId: number | undefined
): void {
  // Per draft key: the request in flight, so a removal never overtakes the
  // save before it
  const queues = useRef(new Map<string, Promise<unknown>>());
  // Removals that didn't reach the server, retried on the next merge
  const pendingRemovals = useRef(new Map<string, ServerDraft>());
  // Per draft key this device removed: the server's time of the removal,
  // Infinity until the server has confirmed it
  const removedHere = useRef(new Map<string, number>());
  const syncRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!userId || !organizationId) return;
    let active = true;

    const enqueue = (key: string, work: () => Promise<unknown>) => {
      const previous = queues.current.get(key) ?? Promise.resolve();
      const next = previous.catch(() => {}).then(work);
      queues.current.set(key, next);
      next
        .catch(() => {})
        .finally(() => {
          if (queues.current.get(key) === next) queues.current.delete(key);
        });
    };

    const target = (key: string) => {
      const parsed = parseDraftKey(key);
      if (
        !parsed ||
        parsed.userId !== userId ||
        parsed.organizationId !== organizationId
      ) {
        return null;
      }
      if (parsed.scope === "channel") {
        return { channelId: parsed.id, parentMessageId: null };
      }
      const channelId = readStored(key)?.channelId;
      return channelId ? { channelId, parentMessageId: parsed.id } : null;
    };

    const push = (key: string) => {
      const stored = readStored(key);
      const html = stored?.html ?? "";
      if (html) {
        const where = target(key);
        if (!where) return;
        pendingRemovals.current.delete(key);
        enqueue(key, async () => {
          const response = await draftsService.save(where, html);
          if (response.draft) {
            markDraftSynced(key, html, response.draft.updated_at);
          }
        });
      } else {
        const removal = pendingRemovals.current.get(key);
        if (!removal) return;
        const where = {
          channelId: removal.channel_id,
          parentMessageId: removal.parent_message_id,
        };
        enqueue(key, async () => {
          const response = await draftsService.discard(where);
          if (pendingRemovals.current.get(key) === removal) {
            pendingRemovals.current.delete(key);
          }
          // Unless typed into again meanwhile
          if (removedHere.current.get(key) === Infinity) {
            const removedAt = time(response.removed_at);
            if (removedAt) removedHere.current.set(key, removedAt);
            else removedHere.current.delete(key);
          }
        });
      }
    };

    // A removal needs the draft's channel, which the removed key no longer
    // has for a thread: remember it while the draft is still stored
    const known = new Map<string, ServerDraft>();
    const remember = (key: string) => {
      const stored = readStored(key);
      const where = target(key);
      if (stored?.html && where) {
        known.set(key, {
          organization_id: organizationId,
          channel_id: where.channelId,
          parent_message_id: where.parentMessageId,
          body: null,
          updated_at: "",
        });
      } else if (!stored?.html) {
        known.delete(key);
      }
    };
    listDrafts(userId, organizationId).forEach((draft) =>
      remember(draft.key)
    );

    const onLocalChange = (event: Event) => {
      const detail = (event as CustomEvent<DraftsChangedDetail | undefined>)
        .detail;
      // Sign-out clearing this device's drafts has no detail: the server
      // keeps them
      if (!detail?.key || !parseDraftKey(detail.key)) return;
      if (detail.remote) {
        remember(detail.key);
        return;
      }
      if (!target(detail.key) && !known.has(detail.key)) return;
      if (!readStored(detail.key)?.html) {
        const removal = known.get(detail.key);
        if (!removal) return;
        pendingRemovals.current.set(detail.key, removal);
        removedHere.current.set(detail.key, Infinity);
        known.delete(detail.key);
      } else {
        removedHere.current.delete(detail.key);
        remember(detail.key);
      }
      push(detail.key);
    };

    const merge = async () => {
      let serverDrafts: ServerDraft[];
      try {
        serverDrafts = (await draftsService.list()).drafts;
      } catch {
        return;
      }
      if (!active) return;

      const onServer = new Map<string, ServerDraft>();
      serverDrafts
        .filter((draft) => draft.organization_id === organizationId)
        .forEach((draft) => onServer.set(keyFor(userId, draft), draft));

      // Removals that failed before: send them again
      pendingRemovals.current.forEach((_removal, key) => {
        onServer.delete(key);
        push(key);
      });

      onServer.forEach((draft, key) => {
        // A request for it is still on its way: its echo settles it
        if (queues.current.has(key)) return;
        if (savedBeforeRemoval(removedHere.current, key, draft.updated_at)) {
          return;
        }
        const local = readStored(key);
        if (
          !local?.html ||
          local.synced ||
          time(draft.updated_at) >= time(local.savedAt)
        ) {
          writeDraft(key, draft.body ?? "", draft.channel_id, {
            remote: true,
            savedAt: draft.updated_at,
          });
        } else {
          push(key);
        }
      });

      listDrafts(userId, organizationId).forEach((local) => {
        if (onServer.has(local.key) || queues.current.has(local.key)) return;
        if (local.synced) {
          // Removed on another device (or sent there)
          writeDraft(local.key, "", null, { remote: true });
        } else {
          push(local.key);
        }
      });
    };

    syncRef.current = () => {
      void merge();
    };
    window.addEventListener(DRAFTS_CHANGED_EVENT, onLocalChange);
    void merge();

    return () => {
      active = false;
      syncRef.current = () => {};
      window.removeEventListener(DRAFTS_CHANGED_EVENT, onLocalChange);
    };
  }, [userId, organizationId]);

  useNotificationSubscription((data: NotificationData) => {
    if (data.type === "reconnected") {
      syncRef.current();
      return;
    }
    if (data.type !== "draft_update" || !userId) return;
    const draft = data as unknown as ServerDraft;
    if (!draft.organization_id || !draft.channel_id) return;

    const key = keyFor(userId, draft);
    // An echo of a save from before this device removed it, e.g. by sending
    if (savedBeforeRemoval(removedHere.current, key, draft.updated_at)) {
      return;
    }
    const local = readStored(key);
    const body = draft.body ?? "";
    if (local?.html && !local.synced) {
      // Unsent changes here win; the server only caught up with them
      if (local.html === body) markDraftSynced(key, body, draft.updated_at);
      return;
    }
    // An older save of this device's arriving late
    if (local?.synced && time(local.savedAt) > time(draft.updated_at)) return;
    writeDraft(key, body, draft.channel_id, {
      remote: true,
      savedAt: draft.updated_at,
    });
  });
}
