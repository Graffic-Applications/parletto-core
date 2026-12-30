import { useEffect, useState } from "react";
import { Message } from "../../types";
import { messagesService } from "../services/messages";
import { reportChannelNotFound } from "../utils/channelAccess";

// The thread bell of a root message, shared by the hover bar and
// the phone bottom sheet. undefined is an unknown state: it isn't guessed,
// a click lets the server toggle and shows its answer. A known state is
// flipped optimistically and the server is asked for exactly that state, so
// a click always does what the bell showed.
export function useThreadMute(
  message: Pick<Message, "id" | "channel_id">,
  threadParticipationMuted: boolean | undefined,
  onThreadMuteChange?: (muted: boolean) => Promise<void>
) {
  const [isMuted, setIsMuted] = useState(threadParticipationMuted);

  useEffect(() => {
    if (threadParticipationMuted !== undefined) {
      setIsMuted(threadParticipationMuted);
    }
  }, [threadParticipationMuted]);

  const toggleThreadMute = async () => {
    const wanted = isMuted === undefined ? undefined : !isMuted;
    if (wanted !== undefined) {
      setIsMuted(wanted);
      onThreadMuteChange?.(wanted);
    }

    try {
      const response = await messagesService.toggleThreadMute(
        message.channel_id,
        message.id,
        wanted
      );
      setIsMuted(response.muted);
      onThreadMuteChange?.(response.muted);
    } catch (error) {
      if (!reportChannelNotFound(error, message.channel_id)) {
        console.error("Failed to toggle thread mute:", error);
      }
      if (wanted !== undefined) {
        setIsMuted(!wanted);
        onThreadMuteChange?.(!wanted);
      }
    }
  };

  // Following the thread unmutes it on the server (useThreadFollow)
  return { isMuted, toggleThreadMute, syncMuted: setIsMuted };
}
