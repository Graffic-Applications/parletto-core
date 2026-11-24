import { Message } from "../../types";

// A line the app posted, such as "Bo joined #General", rather than one
// someone wrote: no unread, no hover actions, no replies or reactions
export const isSystemMessage = (message: Pick<Message, "kind">): boolean =>
  message.kind !== undefined && message.kind !== "message";
