import { createContext } from "react";

/**
 * True inside a channel that is not a DM: its composers (message, thread
 * reply, edit) offer @channel and @here (PCORE-218). Set by the channel page,
 * false everywhere else.
 */
export const ChannelMentionKeywordsContext = createContext(false);
