/**
 * The player for voice clips and other audio attachments (PCORE-672):
 * play/pause, the time, and a waveform scrubbed with the keyboard. The
 * waveform and duration come from decoding the clip, fetched from its
 * attachment URL.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { VoiceClipPlayer } from "../../../app/javascript/react/components/messages/VoiceClipPlayer";
import { useAudioAttachmentPlayers } from "../../../app/javascript/react/components/messages/AudioAttachmentPlayers";
import {
  WAVEFORM_BARS,
  clearDecodedClips,
} from "../../../app/javascript/react/lib/utils/voiceClip";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("VoiceClipPlayer", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: jest.Mock;
  let play: jest.SpyInstance;
  let pause: jest.SpyInstance;

  beforeEach(() => {
    clearDecodedClips();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    // 12.4 s, quiet then loud
    const samples = new Float32Array(400);
    samples.fill(0.25, 0, 200);
    samples.fill(1, 200);
    class FakeAudioContext {
      decodeAudioData = jest.fn().mockResolvedValue({
        duration: 12.4,
        getChannelData: () => samples,
      });
      close = jest.fn().mockResolvedValue(undefined);
    }
    (window as unknown as { AudioContext: unknown }).AudioContext =
      FakeAudioContext;
    const blob = new Blob(["clip"], { type: "audio/webm" });
    (blob as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer =
      () => Promise.resolve(new ArrayBuffer(4));
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(blob),
    });
    global.fetch = fetchMock;
    URL.createObjectURL = jest.fn(() => "blob:clip");
    URL.revokeObjectURL = jest.fn();

    // jsdom has no media playback
    play = jest
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(function (this: HTMLMediaElement) {
        Object.defineProperty(this, "paused", {
          configurable: true,
          value: false,
        });
        this.dispatchEvent(new Event("play"));
        return Promise.resolve();
      });
    pause = jest
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(function (this: HTMLMediaElement) {
        Object.defineProperty(this, "paused", {
          configurable: true,
          value: true,
        });
        this.dispatchEvent(new Event("pause"));
      });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    play.mockRestore();
    pause.mockRestore();
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    window.localStorage.clear();
  });

  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  const renderPlayer = async () => {
    await act(async () => {
      root.render(
        <VoiceClipPlayer src="/uploads/organizations/1/files/a.webm" name="Hi.webm" />
      );
    });
    await settle();
  };

  const playButton = () =>
    container.querySelector<HTMLButtonElement>("[data-voice-clip-play]")!;
  const seek = () =>
    container.querySelector<HTMLInputElement>("[data-voice-clip-seek]")!;
  const time = () =>
    container.querySelector("[data-voice-clip-time]")!.textContent;
  const audio = () => container.querySelector("audio")!;

  it("shows the decoded duration and waveform, playing from the fetched bytes", async () => {
    await renderPlayer();

    expect(fetchMock).toHaveBeenCalledWith(
      "/uploads/organizations/1/files/a.webm",
      { credentials: "include" }
    );
    expect(time()).toBe("0:12");
    const bars = container.querySelectorAll<HTMLElement>(
      ".voice-clip-player__bar"
    );
    expect(bars).toHaveLength(WAVEFORM_BARS);
    expect(bars[0].style.height).toBe("25%");
    expect(bars[WAVEFORM_BARS - 1].style.height).toBe("100%");
    expect(audio().getAttribute("src")).toBe("blob:clip");
    expect(seek().max).toBe("12.4");
    expect(seek().getAttribute("aria-label")).toBe("Seek Hi.webm");
  });

  it("plays and pauses from its button", async () => {
    await renderPlayer();

    expect(playButton().getAttribute("aria-label")).toBe(
      "Play Hi.webm"
    );
    await act(async () => playButton().click());
    expect(play).toHaveBeenCalled();
    expect(playButton().getAttribute("aria-label")).toBe(
      "Pause Hi.webm"
    );

    await act(async () => playButton().click());
    expect(pause).toHaveBeenCalled();
    expect(playButton().getAttribute("aria-label")).toBe(
      "Play Hi.webm"
    );
  });

  it("scrubs 5 s at a time with the arrow keys", async () => {
    await renderPlayer();

    await act(async () => {
      seek().dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(audio().currentTime).toBe(5);
    expect(seek().getAttribute("aria-valuetext")).toBe("0:05 of 0:12");
    expect(time()).toBe("0:05 / 0:12");

    await act(async () => {
      seek().dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
      seek().dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(audio().currentTime).toBe(12.4);

    await act(async () => {
      seek().dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })
      );
    });
    expect(audio().currentTime).toBe(7.4);
  });

  it("cycles the playback speed 1× → 1.5× → 2× → 1×, mid-playback too, kept on this device", async () => {
    await renderPlayer();
    const speed = () =>
      container.querySelector<HTMLButtonElement>("[data-voice-clip-speed]")!;

    expect(speed().textContent).toBe("1×");
    expect(speed().getAttribute("aria-label")).toBe("Playback speed, 1×");
    expect(audio().playbackRate).toBe(1);

    await act(async () => playButton().click());
    await act(async () => speed().click());
    expect(speed().textContent).toBe("1.5×");
    expect(speed().getAttribute("aria-label")).toBe("Playback speed, 1.5×");
    expect(speed().title).toBe("Playback speed, 1.5×");
    expect(audio().playbackRate).toBe(1.5);
    expect(audio().defaultPlaybackRate).toBe(1.5);
    expect(window.localStorage.getItem("parletto:audio-speed")).toBe("1.5");
    // Still playing
    expect(playButton().getAttribute("aria-label")).toBe("Pause Hi.webm");

    await act(async () => speed().click());
    expect(speed().textContent).toBe("2×");
    expect(audio().playbackRate).toBe(2);
    expect(window.localStorage.getItem("parletto:audio-speed")).toBe("2");

    await act(async () => speed().click());
    expect(speed().textContent).toBe("1×");
    expect(audio().playbackRate).toBe(1);
    expect(window.localStorage.getItem("parletto:audio-speed")).toBeNull();
  });

  it("starts at the stored speed and follows another player's change", async () => {
    window.localStorage.setItem("parletto:audio-speed", "2");
    await act(async () => {
      root.render(
        <>
          <VoiceClipPlayer src="/uploads/organizations/1/files/a.webm" />
          <VoiceClipPlayer src="/uploads/organizations/1/files/b.webm" />
        </>
      );
    });
    await settle();
    const speeds = () =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>("[data-voice-clip-speed]")
      );
    const rates = () =>
      Array.from(container.querySelectorAll("audio")).map(
        (element) => element.playbackRate
      );

    expect(speeds().map((button) => button.textContent)).toEqual(["2×", "2×"]);
    expect(rates()).toEqual([2, 2]);

    await act(async () => speeds()[0].click());
    expect(speeds().map((button) => button.textContent)).toEqual(["1×", "1×"]);
    expect(rates()).toEqual([1, 1]);
  });

  it("ignores a stored speed it doesn't offer", async () => {
    window.localStorage.setItem("parletto:audio-speed", "3");
    await renderPlayer();

    expect(
      container.querySelector("[data-voice-clip-speed]")!.textContent
    ).toBe("1×");
    expect(audio().playbackRate).toBe(1);
  });

  it("falls back to the audio's own duration when the clip can't be decoded", async () => {
    fetchMock.mockResolvedValue({ ok: false });
    await renderPlayer();

    expect(audio().getAttribute("src")).toBe(
      "/uploads/organizations/1/files/a.webm"
    );
    expect(time()).toBe("0:00");
    expect(seek().disabled).toBe(true);

    Object.defineProperty(audio(), "duration", {
      configurable: true,
      value: 42,
    });
    await act(async () => {
      audio().dispatchEvent(new Event("loadedmetadata"));
    });
    expect(time()).toBe("0:42");
    expect(seek().disabled).toBe(false);
  });

  it("replaces each audio attachment's native player in a message", async () => {
    const html = `
      <p>Listen</p>
      <figure class="attachment attachment--preview attachment--webm">
        <audio class="plyr-audio" controls preload="metadata">
          <source src="/uploads/organizations/1/files/a.webm" type="audio/webm">
        </audio>
        <figcaption class="attachment__caption"><span class="attachment__name">Voice clip 2026-12-16 at 09.05.07.webm</span></figcaption>
      </figure>`;
    const MessageBody = () => {
      const ref = React.useRef<HTMLDivElement | null>(null);
      const players = useAudioAttachmentPlayers(ref, html);
      return (
        <>
          <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
          {players}
        </>
      );
    };
    await act(async () => root.render(<MessageBody />));
    await settle();

    const native = container.querySelector<HTMLAudioElement>("audio.plyr-audio")!;
    expect(native.hidden).toBe(true);
    const player = container.querySelector("figure [data-voice-clip-player]");
    expect(player).not.toBeNull();
    expect(
      player!.querySelector("[data-voice-clip-play]")!.getAttribute("aria-label")
    ).toBe("Play voice clip");
    // A recording's name is only its date
    expect(container.querySelector<HTMLElement>("figcaption")!.hidden).toBe(true);
    expect(time()).toBe("0:12");
  });
});
