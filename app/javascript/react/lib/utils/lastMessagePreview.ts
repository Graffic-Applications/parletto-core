import { LastMessage } from "../../types";

// What a message without text carries, as Slack mobile's DMs say it
const KIND_LABELS: Partial<Record<LastMessage["kind"], string>> = {
  photo: "📷 Photo",
  video: "🎬 Video",
  voice_clip: "🎤 Voice clip",
  file: "📎 File",
  forward: "↪️ Forwarded message",
};

/**
 * The line under a DM's name on the phone's DMs tab (PCORE-880): the last
 * message's text, or what it carries when it has none, with "You: " in
 * front of the user's own. null when there is nothing to show.
 */
export function lastMessagePreviewText(
  lastMessage: LastMessage | null | undefined,
  currentUserId: number | undefined
): string | null {
  if (!lastMessage) return null;

  const body =
    lastMessage.kind === "poll"
      ? `📊 Poll${lastMessage.preview ? `: ${lastMessage.preview}` : ""}`
      : lastMessage.preview || KIND_LABELS[lastMessage.kind] || "";
  if (!body) return null;

  const own = currentUserId !== undefined && lastMessage.user_id === currentUserId;
  return own ? `You: ${body}` : body;
}
