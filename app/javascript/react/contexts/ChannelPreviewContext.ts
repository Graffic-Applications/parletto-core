import { createContext } from "react";

/**
 * True while previewing a public channel the user hasn't joined (PCORE-258):
 * its messages, threads and polls are read-only, with no menus, reactions,
 * votes or reply box, since the API takes none of those from a non-member.
 * Set by the channel page, false everywhere else.
 */
export const ChannelPreviewContext = createContext(false);
