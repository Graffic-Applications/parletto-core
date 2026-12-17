import React from "react";
import { createPortal } from "react-dom";
import { VoiceClipPlayer } from "./VoiceClipPlayer";
import { isVoiceClipName } from "../../lib/utils/voiceClip";

interface AudioAttachment {
  host: HTMLElement;
  src: string;
  name?: string;
}

/**
 * Puts a VoiceClipPlayer in place of each audio attachment's native <audio>
 * in a message's rendered HTML (see MessagesHelper#highlight_mentions). The
 * native player stays in the HTML, hidden, for anything without this script.
 */
export function useAudioAttachmentPlayers(
  containerRef: React.RefObject<HTMLElement | null>,
  contentHtml: string
): React.ReactNode {
  const [attachments, setAttachments] = React.useState<AudioAttachment[]>([]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      setAttachments([]);
      return;
    }
    const found: AudioAttachment[] = [];
    container
      .querySelectorAll<HTMLAudioElement>("figure.attachment audio")
      .forEach((audio) => {
        const src =
          audio.querySelector("source")?.getAttribute("src") ??
          audio.getAttribute("src");
        if (!src) return;
        const figure = audio.closest("figure")!;
        let host = figure.querySelector<HTMLElement>("[data-voice-clip-host]");
        if (!host) {
          host = document.createElement("div");
          host.setAttribute("data-voice-clip-host", "");
          audio.before(host);
        }
        audio.hidden = true;
        const caption = figure.querySelector<HTMLElement>("figcaption");
        const filename =
          caption?.querySelector(".attachment__name")?.textContent?.trim() ||
          undefined;
        // A recorded clip's name is only its date: the player says enough.
        // Another audio file keeps its name.
        const recorded = !!filename && isVoiceClipName(filename);
        if (caption && recorded) caption.hidden = true;
        found.push({ host, src, name: recorded ? undefined : filename });
      });
    setAttachments(found);
  }, [containerRef, contentHtml]);

  return attachments.map(({ host, src, name }, index) =>
    createPortal(<VoiceClipPlayer src={src} name={name} />, host, `${index}:${src}`)
  );
}
