import React, { createContext, useCallback, useContext, useState } from "react";
import { useActionCable } from "../lib/hooks/useActionCable";
import { CustomStatus } from "../types";

/**
 * Who in the organization is connected right now (PCORE-201). Subscribing to
 * PresenceChannel is what makes the current user online; the server answers
 * with everyone online, then sends each change. Outside the provider (or
 * while disconnected) nobody is shown online.
 *
 * The same channel carries custom statuses (PCORE-213): all of them with the
 * first message, then each change. They don't depend on being online, so a
 * disconnect keeps them; statusFor drops one once it has expired.
 */
interface PresenceContextType {
  isOnline: (userId: number) => boolean;
  statusFor: (userId: number) => CustomStatus | null;
}

const PresenceContext = createContext<PresenceContextType>({
  isOnline: () => false,
  statusFor: () => null,
});

type PresenceMessage =
  | {
      type: "online";
      user_ids: number[];
      statuses?: Record<string, CustomStatus>;
    }
  | { type: "presence"; user_id: number; online: boolean }
  | { type: "status"; user_id: number; status: CustomStatus | null };

export const isStatusActive = (status: CustomStatus | null | undefined) =>
  !!status &&
  !!(status.emoji || status.text) &&
  (!status.expires_at || new Date(status.expires_at).getTime() > Date.now());

export const PresenceProvider: React.FC<{
  organizationId: number | string;
  children: React.ReactNode;
}> = ({ organizationId, children }) => {
  const [onlineIds, setOnlineIds] = useState<Set<number>>(() => new Set());
  const [statuses, setStatuses] = useState<Map<number, CustomStatus>>(
    () => new Map()
  );

  useActionCable({
    channel: "PresenceChannel",
    params: { organization_id: organizationId },
    // A stale list is worse than none: the server sends a fresh one on
    // reconnect
    onDisconnected: () => setOnlineIds(new Set()),
    onRejected: () => setOnlineIds(new Set()),
    onReceived: (data) => {
      const message = data as PresenceMessage;
      if (message.type === "online") {
        setOnlineIds(new Set(message.user_ids));
        setStatuses(
          new Map(
            Object.entries(message.statuses ?? {}).map(([id, status]) => [
              Number(id),
              status,
            ])
          )
        );
      } else if (message.type === "status") {
        setStatuses((previous) => {
          const next = new Map(previous);
          if (message.status) next.set(message.user_id, message.status);
          else next.delete(message.user_id);
          return next;
        });
      } else if (message.type === "presence") {
        setOnlineIds((previous) => {
          if (previous.has(message.user_id) === message.online) return previous;
          const next = new Set(previous);
          if (message.online) next.add(message.user_id);
          else next.delete(message.user_id);
          return next;
        });
      }
    },
  });

  const isOnline = useCallback(
    (userId: number) => onlineIds.has(userId),
    [onlineIds]
  );

  const statusFor = useCallback(
    (userId: number) => {
      const status = statuses.get(userId);
      return status && isStatusActive(status) ? status : null;
    },
    [statuses]
  );

  return (
    <PresenceContext.Provider value={{ isOnline, statusFor }}>
      {children}
    </PresenceContext.Provider>
  );
};

export const usePresence = () => useContext(PresenceContext);
