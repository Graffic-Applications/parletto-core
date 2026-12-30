import {
  cameraErrorMessage,
  preferredVideoRecordingType,
  videoClipFile,
  videoRecordingSupported,
} from "../../../app/javascript/react/lib/utils/videoClip";

describe("videoClipFile", () => {
  const at = new Date(2026, 11, 30, 10, 15, 7);

  it.each([
    ["video/webm;codecs=vp9,opus", "video/webm", "webm"],
    ["video/webm", "video/webm", "webm"],
    ["video/mp4", "video/mp4", "mp4"],
    ["video/mp4;codecs=avc1", "video/mp4", "mp4"],
    ["", "video/webm", "webm"],
  ])("stores %p as %p", (recorded, type, extension) => {
    const file = videoClipFile(new Blob(["x"], { type: recorded }), at);
    expect(file.type).toBe(type);
    expect(file.name).toBe(`Video clip 2026-12-30 at 10.15.07.${extension}`);
  });
});

describe("video recording support", () => {
  afterEach(() => {
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  });

  const stub = (supported: string[]) => {
    const MediaRecorder = function () {} as unknown as {
      isTypeSupported: (type: string) => boolean;
    };
    MediaRecorder.isTypeSupported = (type) => supported.includes(type);
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder =
      MediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: jest.fn() },
    });
  };

  it("prefers VP9, then VP8, then MP4 (Safari)", () => {
    stub(["video/mp4", "video/webm;codecs=vp8,opus"]);
    expect(preferredVideoRecordingType()).toBe("video/webm;codecs=vp8,opus");
    stub(["video/mp4"]);
    expect(preferredVideoRecordingType()).toBe("video/mp4");
    expect(videoRecordingSupported()).toBe(true);
  });

  it("is unsupported when MediaRecorder records no video type", () => {
    stub(["audio/webm;codecs=opus"]);
    expect(preferredVideoRecordingType()).toBe("");
    expect(videoRecordingSupported()).toBe(false);
  });

  it("is unsupported without MediaRecorder", () => {
    expect(videoRecordingSupported()).toBe(false);
  });
});

describe("cameraErrorMessage", () => {
  it.each([
    ["NotAllowedError", "Camera access is blocked"],
    ["NotFoundError", "No camera was found"],
    ["NotReadableError", "in use by another app"],
    ["AbortError", "Couldn't start the camera"],
  ])("%p", (name, text) => {
    expect(cameraErrorMessage({ name })).toContain(text);
  });
});
