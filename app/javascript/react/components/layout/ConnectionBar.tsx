import React from "react";
import { Loader2, WifiOff } from "lucide-react";
import { cn } from "../../lib/utils/cn";
import {
  ConnectionStatus,
  useConnection,
} from "../../contexts/ConnectionContext";

export const CONNECTION_MESSAGES: Record<
  Exclude<ConnectionStatus, "online">,
  string
> = {
  connecting: "Connecting…",
  offline: "You're offline. Messages will send when you reconnect.",
};

/**
 * The thin strip under a conversation's header while the app isn't live
 * (PCORE-875), as in Slack mobile; nothing when it is. Screen readers hear
 * ConnectionAnnouncer instead, once, however many strips are on the page.
 */
export const ConnectionBar: React.FC<{ className?: string }> = ({
  className,
}) => {
  const status = useConnection();
  if (status === "online") return null;

  return (
    <div
      data-connection-bar={status}
      aria-hidden="true"
      className={cn(
        "shrink-0 h-7 px-4 flex items-center justify-center gap-2 text-xs font-medium border-b",
        status === "offline"
          ? "bg-warning/15 border-warning/30 text-ink-black"
          : "bg-gray-100 border-gray-200 text-gray-600",
        className
      )}
    >
      {status === "offline" ? (
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-warning" />
      ) : (
        // A spinner that stays still when motion is reduced
        <Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" />
      )}
      <span className="truncate">{CONNECTION_MESSAGES[status]}</span>
    </div>
  );
};

/** The connection status for screen readers, mounted once in Layout. */
export const ConnectionAnnouncer: React.FC = () => {
  const status = useConnection();
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {status === "online" ? "" : CONNECTION_MESSAGES[status]}
    </div>
  );
};
