import React, { createContext, useCallback, useContext, useState } from "react";
import { useActionCable } from "../lib/hooks/useActionCable";

/**
 * Who in the organization is connected right now (PCORE-201). Subscribing to
 * PresenceChannel is what makes the current user online; the server answers
 * with everyone online, then sends each change. Outside the provider (or
 * while disconnected) nobody is shown online.
 */
interface PresenceContextType {
  isOnline: (userId: number) => boolean;
}

const PresenceContext = createContext<PresenceContextType>({
  isOnline: () => false,
});

type PresenceMessage =
  | { type: "online"; user_ids: number[] }
  | { type: "presence"; user_id: number; online: boolean };

export const PresenceProvider: React.FC<{
  organizationId: number | string;
  children: React.ReactNode;
}> = ({ organizationId, children }) => {
  const [onlineIds, setOnlineIds] = useState<Set<number>>(() => new Set());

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

  return (
    <PresenceContext.Provider value={{ isOnline }}>
      {children}
    </PresenceContext.Provider>
  );
};

export const usePresence = () => useContext(PresenceContext);
