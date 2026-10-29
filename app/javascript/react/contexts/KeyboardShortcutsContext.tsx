import React, {
  createContext,
  useCallback,
  useContext,
  useState,
  ReactNode,
} from "react";
import { useAuth } from "./AuthContext";
import { useKeyboardShortcutsHelp } from "../lib/hooks/useKeyboardShortcutsHelp";
import { KeyboardShortcutsDialog } from "../components/dialogs/KeyboardShortcutsDialog";

const KeyboardShortcutsContext = createContext<() => void>(() => {});

/**
 * The "Keyboard shortcuts" dialog (PCORE-226). It sits above every route, as
 * user settings render outside Layout and link to it too. The keys only work
 * once signed in.
 */
export const KeyboardShortcutsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  useKeyboardShortcutsHelp(!!user, open, setOpen);
  const openShortcuts = useCallback(() => setOpen(true), []);

  return (
    <KeyboardShortcutsContext.Provider value={openShortcuts}>
      {children}
      <KeyboardShortcutsDialog open={open} onOpenChange={setOpen} />
    </KeyboardShortcutsContext.Provider>
  );
};

/** Opens the "Keyboard shortcuts" dialog */
export const useOpenKeyboardShortcuts = () =>
  useContext(KeyboardShortcutsContext);
