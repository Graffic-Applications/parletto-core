import { useEffect, useState } from "react";

// How long a message log stays silent after a history page or another
// conversation has been rendered into it. Screen readers pick up DOM changes
// asynchronously, so aria-live is only restored once they have seen them.
export const LOG_QUIET_MS = 1000;

/**
 * The aria-live value for a role="log" message list. A log announces every
 * message added to it, which should only be the ones that arrive live:
 * history pages prepended while scrolling up (pagingHistory) and switching
 * the log to another conversation would otherwise read out a whole page.
 * The log is "off" from when the page is requested until LOG_QUIET_MS after
 * it has rendered, then "polite" again.
 */
export const useLogLive = (
  pagingHistory: boolean,
  conversation?: unknown
): "polite" | "off" => {
  const [quiet, setQuiet] = useState(false);
  const [shownConversation, setShownConversation] = useState(conversation);
  // Set during render, so the commit that swaps or prepends the messages
  // already has aria-live="off"
  if (conversation !== shownConversation) {
    setShownConversation(conversation);
    setQuiet(true);
  }
  if (pagingHistory && !quiet) setQuiet(true);

  useEffect(() => {
    if (!quiet || pagingHistory) return;
    const timer = setTimeout(() => setQuiet(false), LOG_QUIET_MS);
    return () => clearTimeout(timer);
  }, [quiet, pagingHistory]);

  return quiet || pagingHistory ? "off" : "polite";
};
