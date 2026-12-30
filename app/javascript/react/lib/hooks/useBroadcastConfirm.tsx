import React, { useCallback, useContext, useRef, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import {
  broadcastToConfirm,
  findBroadcastKeyword,
  type BroadcastChannel,
  type BroadcastKeyword,
} from "../utils/broadcastKeywords";
import { readCachedConversation } from "../utils/organizationCache";

interface Pending {
  keyword: BroadcastKeyword;
  channel: BroadcastChannel & { member_count: number };
  resolve: (send: boolean) => void;
}

export type ConfirmBroadcast = (
  html: string,
  previousHtml?: string
) => Promise<boolean>;

/**
 * Before a message with @channel or @here goes to a channel of more than
 * five, asks "Notify N people?", as Slack does (PCORE-905). The channel is
 * the one the channel page loaded (GET /api/v1/channels/:id has its
 * member_count), or the copy kept on this device; nothing is fetched, and
 * without a member count the message just sends.
 *
 * `confirm` resolves true to send, false to keep the text in the composer.
 * Render `dialog` next to the composer.
 */
export function useBroadcastConfirm(channelId: number, userId?: number) {
  // Not useQueryClient, which throws without a provider: a composer
  // rendered on its own (tests) just sends
  const queryClient = useContext(QueryClientContext);
  // Kept after it closes, so the dialog's text holds while it fades out
  const [pending, setPending] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const pendingRef = useRef<Pending | null>(null);

  const finish = useCallback((send: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setOpen(false);
    current?.resolve(send);
  }, []);

  const confirm = useCallback<ConfirmBroadcast>(
    async (html, previousHtml) => {
      // Most messages: nothing to look up
      if (!findBroadcastKeyword(html)) return true;
      const key = ["channel", channelId];
      const known = () =>
        queryClient?.getQueryData<{ channel?: BroadcastChannel }>(key)?.channel ??
        (userId ? readCachedConversation(userId, channelId)?.channel : undefined);
      let channel = known();
      // Sent while the channel page is still loading the channel: wait for
      // that load (fetchQuery joins it rather than fetching again)
      if (
        channel?.member_count === undefined &&
        queryClient?.getQueryState(key)?.fetchStatus === "fetching"
      ) {
        await queryClient.fetchQuery({ queryKey: key }).catch(() => undefined);
        channel = known();
      }
      const keyword = broadcastToConfirm(channel, html, previousHtml);
      if (!keyword || !channel) return true;
      // A second ask replaces the first, which keeps its text
      pendingRef.current?.resolve(false);
      return new Promise<boolean>((resolve) => {
        const next = {
          keyword,
          channel: channel as Pending["channel"],
          resolve,
        };
        pendingRef.current = next;
        setPending(next);
        setOpen(true);
      });
    },
    [queryClient, channelId, userId]
  );

  // The sender isn't notified
  const others = pending ? pending.channel.member_count - 1 : 0;
  const dialog = (
    <ConfirmDialog
      isOpen={open}
      onClose={() => finish(false)}
      onConfirm={() => finish(true)}
      focusConfirm
      title={
        pending?.keyword === "here"
          ? "Notify everyone who is active?"
          : `Notify ${others} people?`
      }
      description={
        pending?.keyword === "here"
          ? `@here in #${pending.channel.name} notifies every member who is active and has not muted the channel, up to ${others} people.`
          : `@channel in #${pending?.channel.name ?? ""} notifies every member who has not muted the channel.`
      }
      confirmText="Send"
    />
  );

  return { confirm, dialog };
}
