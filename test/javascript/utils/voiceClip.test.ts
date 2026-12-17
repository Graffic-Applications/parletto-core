import {
  computePeaks,
  formatClipTime,
  isVoiceClipName,
  microphoneErrorMessage,
  voiceClipFile,
} from "../../../app/javascript/react/lib/utils/voiceClip";

describe("voiceClipFile", () => {
  const at = new Date(2026, 11, 16, 9, 5, 7);

  it.each([
    ["audio/webm;codecs=opus", "audio/webm", "webm"],
    ["audio/mp4", "audio/mp4", "m4a"],
    ["video/webm;codecs=opus", "audio/webm", "webm"],
    ["audio/ogg; codecs=opus", "audio/ogg", "ogg"],
    ["", "audio/webm", "webm"],
  ])("stores %p as %p", (recorded, type, extension) => {
    const file = voiceClipFile(new Blob(["x"], { type: recorded }), at);
    expect(file.type).toBe(type);
    expect(file.name).toBe(`Voice clip 2026-12-16 at 09.05.07.${extension}`);
    expect(isVoiceClipName(file.name)).toBe(true);
  });
});

describe("formatClipTime", () => {
  it.each([
    [0, "0:00"],
    [9.9, "0:09"],
    [75, "1:15"],
    [300, "5:00"],
    [Infinity, "0:00"],
    [NaN, "0:00"],
  ])("%p is %p", (seconds, text) => {
    expect(formatClipTime(seconds)).toBe(text);
  });
});

describe("computePeaks", () => {
  it("takes the loudest sample in each slice, the loudest bar at 1", () => {
    const samples = new Float32Array([0.1, -0.2, 0.05, 0.4, 0, 0, -0.1, 0.1]);
    expect(computePeaks(samples, 4)).toEqual([0.5, 1, 0, 0.25]);
  });

  it("is flat for silence or nothing", () => {
    expect(computePeaks(new Float32Array(8), 4)).toEqual([0, 0, 0, 0]);
    expect(computePeaks(new Float32Array(0), 3)).toEqual([0, 0, 0]);
  });

  it("gives every bar a sample when there are fewer samples than bars", () => {
    const peaks = computePeaks(new Float32Array([0.5, 1]), 4);
    expect(peaks).toHaveLength(4);
    expect(Math.max(...peaks)).toBe(1);
  });
});

describe("microphoneErrorMessage", () => {
  it("says the microphone is blocked when permission is denied", () => {
    expect(microphoneErrorMessage({ name: "NotAllowedError" })).toMatch(
      /blocked/
    );
    expect(microphoneErrorMessage({ name: "NotFoundError" })).toBe(
      "No microphone was found."
    );
    expect(microphoneErrorMessage(new Error("?"))).toBe(
      "Couldn't start recording. Try again."
    );
  });
});

describe("isVoiceClipName", () => {
  it("is false for other audio files", () => {
    expect(isVoiceClipName("song.mp3")).toBe(false);
    expect(isVoiceClipName("Voice clip of the meeting.webm")).toBe(false);
  });
});
