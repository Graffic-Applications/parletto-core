import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  ReactNode,
} from "react";

interface ThreadPanelContextType {
  openThreadId: number | null;
  channelId: number | null;
  openThread: (channelId: number, rootMessageId: number) => void;
  closeThread: () => void;
}

const ThreadPanelContext = createContext<ThreadPanelContextType | undefined>(
  undefined
);

export const ThreadPanelProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [openThreadId, setOpenThreadId] = useState<number | null>(null);
  const [channelId, setChannelId] = useState<number | null>(null);

  const openThread = useCallback(
    (newChannelId: number, rootMessageId: number) => {
      setChannelId(newChannelId);
      setOpenThreadId(rootMessageId);
    },
    []
  );

  const closeThread = useCallback(() => {
    setOpenThreadId(null);
    setChannelId(null);
  }, []);

  return (
    <ThreadPanelContext.Provider
      value={{
        openThreadId,
        channelId,
        openThread,
        closeThread,
      }}
    >
      {children}
    </ThreadPanelContext.Provider>
  );
};

export const useThreadPanel = (): ThreadPanelContextType => {
  const context = useContext(ThreadPanelContext);
  if (context === undefined) {
    throw new Error(
      "useThreadPanel must be used within a ThreadPanelProvider"
    );
  }
  return context;
};

