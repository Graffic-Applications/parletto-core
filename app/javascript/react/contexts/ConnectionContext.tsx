import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";

export type ConnectionStatus = "online" | "connecting" | "offline";

// A page just loaded connects in well under this: no "Connecting…" for it
export const FIRST_CONNECT_GRACE_MS = 1500;

const ConnectionContext = createContext<ConnectionStatus>("online");

const browserOnline = () =>
  typeof navigator === "undefined" || navigator.onLine !== false;

/**
 * Whether the app is live (PCORE-875): "offline" while the device has no
 * network, "connecting" while the cable is down or reconnecting, "online"
 * otherwise. The cable's state is NotificationsContext's, the app's one
 * subscription, which provides this. On the first load "connecting" waits
 * FIRST_CONNECT_GRACE_MS for the first connect; after a drop it shows at once.
 *
 * Coming back needs nothing here: the cable reconnecting refetches every
 * query (NotificationsContext's "reconnected"), and back online reopens it.
 */
export const ConnectionProvider: React.FC<{
  // The cable connects only once someone is signed in
  signedIn: boolean;
  isConnected: boolean;
  children: ReactNode;
}> = ({ signedIn, isConnected, children }) => {
  const [online, setOnline] = useState(browserOnline);
  const connectedBeforeRef = useRef(false);
  const [graceOver, setGraceOver] = useState(false);

  if (isConnected) connectedBeforeRef.current = true;

  useEffect(() => {
    const update = () => setOnline(browserOnline());
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const waitingForFirstConnect =
    signedIn && !isConnected && !connectedBeforeRef.current;

  useEffect(() => {
    if (!waitingForFirstConnect) return;
    const timer = window.setTimeout(
      () => setGraceOver(true),
      FIRST_CONNECT_GRACE_MS
    );
    return () => window.clearTimeout(timer);
  }, [waitingForFirstConnect]);

  let status: ConnectionStatus = "online";
  if (!online) status = "offline";
  else if (
    signedIn &&
    !isConnected &&
    (connectedBeforeRef.current || graceOver)
  )
    status = "connecting";

  return (
    <ConnectionContext.Provider value={status}>
      {children}
    </ConnectionContext.Provider>
  );
};

export const useConnection = (): ConnectionStatus =>
  useContext(ConnectionContext);
