/**
 * The speed button over a message's video attachments (PCORE-906): the voice
 * clips' 1× → 1.5× → 2× and their stored speed, one for the device, set on
 * the <video>. Also on the Files tab's player (MediaDialog).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { useVideoAttachmentSpeeds } from "../../../app/javascript/react/components/messages/VideoAttachmentSpeeds";
import { VoiceClipPlayer } from "../../../app/javascript/react/components/messages/VoiceClipPlayer";
import { MediaDialog } from "../../../app/javascript/react/components/files/MediaDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIDEO_HTML = `
  <p>Look</p>
  <figure class="attachment attachment--preview attachment--webm">
    <video class="plyr-video" controls crossorigin="anonymous" preload="metadata">
      <source src="/uploads/organizations/1/files/v.webm" type="video/webm">
    </video>
    <figcaption class="attachment__caption"><span class="attachment__name">clip.webm</span></figcaption>
  </figure>`;

const MessageBody: React.FC<{ html: string }> = ({ html }) => {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const speeds = useVideoAttachmentSpeeds(ref, html);
  return (
    <>
      <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
      {speeds}
    </>
  );
};

describe("useVideoAttachmentSpeeds", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // VoiceClipPlayer decodes its clip; nothing to decode here
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  const pill = () =>
    container.querySelector<HTMLButtonElement>("[data-video-speed]")!;
  const video = () => container.querySelector<HTMLVideoElement>("video")!;

  it("puts a speed button over each video's top-right, cycling and kept on this device", async () => {
    await act(async () => root.render(<MessageBody html={VIDEO_HTML} />));

    // The video sits in a box with the button, still in its figure, with
    // its native controls
    const frame = container.querySelector("figure > [data-video-frame]")!;
    expect(frame.firstElementChild).toBe(video());
    expect(frame.querySelector("[data-video-speed-host] [data-video-speed]")).toBe(pill());
    expect(video().controls).toBe(true);

    expect(pill().textContent).toBe("1×");
    expect(pill().getAttribute("aria-label")).toBe("Playback speed, 1×");
    expect(video().playbackRate).toBe(1);

    await act(async () => pill().click());
    expect(pill().textContent).toBe("1.5×");
    expect(video().playbackRate).toBe(1.5);
    // Holds when playback starts later or the source loads again
    expect(video().defaultPlaybackRate).toBe(1.5);
    expect(window.localStorage.getItem("parletto:audio-speed")).toBe("1.5");

    await act(async () => pill().click());
    expect(video().playbackRate).toBe(2);
    await act(async () => pill().click());
    expect(pill().textContent).toBe("1×");
    expect(video().playbackRate).toBe(1);
  });

  it("starts at the stored speed", async () => {
    window.localStorage.setItem("parletto:audio-speed", "2");
    await act(async () => root.render(<MessageBody html={VIDEO_HTML} />));
    expect(pill().textContent).toBe("2×");
    expect(video().playbackRate).toBe(2);
    expect(video().defaultPlaybackRate).toBe(2);
  });

  it("shares the speed with voice clips", async () => {
    await act(async () =>
      root.render(
        <>
          <MessageBody html={VIDEO_HTML} />
          <VoiceClipPlayer src="/uploads/organizations/1/files/a.webm" />
        </>
      )
    );
    const voiceSpeed = () =>
      container.querySelector<HTMLButtonElement>("[data-voice-clip-speed]")!;

    await act(async () => pill().click());
    expect(voiceSpeed().textContent).toBe("1.5×");
    expect(container.querySelector("audio")!.playbackRate).toBe(1.5);

    await act(async () => voiceSpeed().click());
    expect(pill().textContent).toBe("2×");
    expect(video().playbackRate).toBe(2);
  });

  it("doesn't pass the click on to the message", async () => {
    const onClick = jest.fn();
    container.addEventListener("click", onClick);
    await act(async () => root.render(<MessageBody html={VIDEO_HTML} />));
    await act(async () => pill().click());
    expect(onClick).not.toHaveBeenCalled();
  });

  it("leaves a message without video alone", async () => {
    await act(async () => root.render(<MessageBody html="<p>Hi</p>" />));
    expect(container.querySelector("[data-video-speed]")).toBeNull();
    expect(container.querySelector("[data-video-frame]")).toBeNull();
  });

  it("plays the Files tab's video at the stored speed, with the button", async () => {
    window.localStorage.setItem("parletto:audio-speed", "1.5");
    await act(async () =>
      root.render(
        <MediaDialog
          media={{ url: "/uploads/organizations/1/files/v.mp4", filename: "v.mp4" }}
          onClose={() => {}}
        />
      )
    );
    const player = document.querySelector<HTMLVideoElement>("[data-media-player]")!;
    expect(player.playbackRate).toBe(1.5);
    const button = document.querySelector<HTMLButtonElement>("[data-video-speed]")!;
    expect(button.textContent).toBe("1.5×");
    await act(async () => button.click());
    expect(player.playbackRate).toBe(2);
  });
});
