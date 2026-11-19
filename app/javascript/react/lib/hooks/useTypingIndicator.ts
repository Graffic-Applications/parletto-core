import { useEffect, useState } from "react";
import { getConsumer } from "../actioncable";
import { useAuth } from "../../contexts/AuthContext";
import type { TrixEditorElement } from "../types/trix";

/** How often a composer with text re-announces that its user is typing. */
export const TYPING_PING_INTERVAL_MS = 3000;
/** How long an indicator stays up without a fresh ping. */
export const TYPING_EXPIRY_MS = 5000;

export interface TypingUser {
  id: number;
  name: string;
}

interface TypingEvent {
  type: "typing" | "stopped_typing";
  user_id: number;
  user_name: string;
}

/** "Ana is typing…", "Ana and Ben are typing…", "Several people are typing…" */
export function formatTypingText(users: TypingUser[]): string | null {
  if (users.length === 0) return null;
  if (users.length === 1) return `${users[0].name} is typing…`;
  if (users.length === 2) {
    return `${users[0].name} and ${users[1].name} are typing…`;
  }
  return "Several people are typing…";
}

const editorHasText = (editor: TrixEditorElement): boolean => {
  const text = editor.editor
    ? editor.editor.getDocument().toString()
    : editor.textContent ?? "";
  return text.trim() !== "";
};

export interface UseTypingIndicatorOptions {
  channelId: number;
  /** Set for a thread's reply composer; omit for the channel composer. */
  threadRootId?: number;
  /** Element containing the composer's `<trix-editor>`. */
  containerRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
}

/**
 * Share typing state over TypingChannel for one channel or thread: announce
 * the current user while they edit the composer inside `containerRef`
 * (throttled to one ping per TYPING_PING_INTERVAL_MS, plus a `stop` once the
 * editor is emptied, e.g. after sending), and return the other members who
 * are typing there. An entry disappears TYPING_EXPIRY_MS after its last ping.
 */
export function useTypingIndicator({
  channelId,
  threadRootId,
  containerRef,
  enabled = true,
}: UseTypingIndicatorOptions): TypingUser[] {
  const { user } = useAuth();
  const currentUserId = user?.id;
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);

  useEffect(() => {
    if (!enabled || !currentUserId) return;

    const timers = new Map<number, ReturnType<typeof setTimeout>>();

    const remove = (userId: number) => {
      const timer = timers.get(userId);
      if (timer) clearTimeout(timer);
      timers.delete(userId);
      setTypingUsers((prev) =>
        prev.some((u) => u.id === userId)
          ? prev.filter((u) => u.id !== userId)
          : prev
      );
    };

    const received = (data: unknown) => {
      const event = data as TypingEvent;
      if (!event || event.user_id === currentUserId) return;

      if (event.type === "stopped_typing") {
        remove(event.user_id);
      } else if (event.type === "typing") {
        const existing = timers.get(event.user_id);
        if (existing) clearTimeout(existing);
        timers.set(
          event.user_id,
          setTimeout(() => remove(event.user_id), TYPING_EXPIRY_MS)
        );
        setTypingUsers((prev) =>
          prev.some((u) => u.id === event.user_id)
            ? prev
            : [...prev, { id: event.user_id, name: event.user_name }]
        );
      }
    };

    // The server runs a connection's commands on a thread pool, so a command
    // sent before the subscription is confirmed (or right after an unsubscribe)
    // can reach it with no subscription and log "Unable to find subscription".
    // Only perform while confirmed, and only unsubscribe once confirmed.
    let confirmed = false;
    let disposed = false;
    // 0 means we have not announced typing since the editor was last empty.
    let lastPingAt = 0;

    const subscription = getConsumer().subscriptions.create(
      {
        channel: "TypingChannel",
        channel_id: channelId,
        ...(threadRootId ? { thread_root_id: threadRootId } : {}),
      },
      {
        received: (data: unknown) => {
          if (!disposed) received(data);
        },
        connected: () => {
          // Cleaned up while the subscribe was in flight: drop it now that
          // the server has it, so it doesn't keep streaming to this socket
          if (disposed) subscription.unsubscribe();
          else confirmed = true;
        },
        disconnected: () => {
          confirmed = false;
          // The server announced stopped_typing when the socket closed
          lastPingAt = 0;
        },
      }
    );

    const stop = () => {
      if (lastPingAt === 0) return;
      lastPingAt = 0;
      if (confirmed) subscription.perform("stop", {});
    };

    const editor = containerRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;

    const onChange = () => {
      if (!editor) return;
      if (!editorHasText(editor)) {
        stop();
        return;
      }
      // Draft restores also fire trix-change; only count the user's own edits.
      if (document.activeElement !== editor) return;
      const now = Date.now();
      if (confirmed && now - lastPingAt >= TYPING_PING_INTERVAL_MS) {
        lastPingAt = now;
        subscription.perform("typing", {});
      }
    };

    editor?.addEventListener("trix-change", onChange);

    return () => {
      editor?.removeEventListener("trix-change", onChange);
      // No stop here: sent next to the unsubscribe, the server could run it
      // second. TypingChannel#unsubscribed announces stopped_typing instead.
      disposed = true;
      if (confirmed) subscription.unsubscribe();
      // An unconfirmed one unsubscribes from `connected`; a rejected one is
      // already gone on both ends and never gets there
      timers.forEach(clearTimeout);
      timers.clear();
      setTypingUsers([]);
    };
  }, [channelId, threadRootId, containerRef, enabled, currentUserId]);

  return typingUsers;
}
