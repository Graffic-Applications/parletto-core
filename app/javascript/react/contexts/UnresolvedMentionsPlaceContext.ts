import { createContext } from "react";

/**
 * Where the not-in-channel notice (PCORE-917) says people aren't:
 * "#general", or "this conversation" in a DM. Set by the channel page.
 */
export const UnresolvedMentionsPlaceContext = createContext("this channel");
