/**
 * Recording a video clip (PCORE-893): open → preview → record → review →
 * send or discard, the cap on its length, switching camera, and the camera
 * and microphone released whatever happens.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  useVideoRecorder,
  type UseVideoRecorderState,
} from "../../../app/javascript/react/lib/hooks/useVideoRecorder";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Listener = (event: unknown) => void;

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (type: string) => type === "video/mp4";
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  private listeners: Record<string, Listener[]> = {};
  constructor(
    public stream: unknown,
    public options: { mimeType?: string; videoBitsPerSecond?: number } = {}
  ) {
    this.mimeType = options.mimeType ?? "";
    FakeMediaRecorder.instances.push(this);
  }
  addEventListener(type: string, listener: Listener) {
    (this.listeners[type] ||= []).push(listener);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    const data = new Blob(["video"], { type: this.mimeType });
    this.listeners.dataavailable?.forEach((listener) => listener({ data }));
    this.listeners.stop?.forEach((listener) => listener({}));
  }
}

const fakeStream = (deviceId: string, stop: jest.Mock) => {
  const tracks = [
    { kind: "video", stop, getSettings: () => ({ deviceId }) },
    { kind: "audio", stop, getSettings: () => ({}) },
  ];
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.slice(0, 1),
  };
};

describe("useVideoRecorder", () => {
  let root: Root;
  let recorder: UseVideoRecorderState;
  let onRecorded: jest.Mock;
  let trackStop: jest.Mock;
  let getUserMedia: jest.Mock;
  let enumerateDevices: jest.Mock;

  const Harness = ({ maxSeconds }: { maxSeconds?: number }) => {
    recorder = useVideoRecorder({ onRecorded, maxSeconds });
    return null;
  };

  // The clip is read before review: jsdom's FileReader answers on Node's
  // setImmediate, which isn't on the window and isn't faked
  const { setImmediate } = jest.requireActual<typeof import("timers")>("timers");
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    });

  const open = async () => {
    await act(async () => {
      await recorder.open();
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    FakeMediaRecorder.instances = [];
    onRecorded = jest.fn();
    trackStop = jest.fn();
    getUserMedia = jest.fn().mockResolvedValue(fakeStream("front", trackStop));
    enumerateDevices = jest.fn().mockResolvedValue([
      { kind: "audioinput", deviceId: "mic" },
      { kind: "videoinput", deviceId: "front" },
    ]);
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder =
      FakeMediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });
    URL.createObjectURL = jest.fn(() => "blob:clip");
    URL.revokeObjectURL = jest.fn();
    root = createRoot(document.createElement("div"));
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  });

  it("previews the front camera, records, stops for review and sends", async () => {
    await open();

    expect(getUserMedia).toHaveBeenCalledWith({
      video: expect.objectContaining({ facingMode: "user" }),
      audio: true,
    });
    expect(recorder.status).toBe("previewing");
    expect(recorder.stream).not.toBeNull();
    expect(recorder.canFlip).toBe(false);

    act(() => recorder.record());
    expect(recorder.status).toBe("recording");
    const media = FakeMediaRecorder.instances[0];
    expect(media.options).toEqual(
      expect.objectContaining({
        mimeType: "video/mp4",
        videoBitsPerSecond: 2_500_000,
      })
    );

    act(() => jest.advanceTimersByTime(1000));
    expect(recorder.elapsed).toBeCloseTo(1, 0);

    act(() => recorder.stop());
    await settle();
    expect(recorder.status).toBe("review");
    // Off while the clip is reviewed
    expect(trackStop).toHaveBeenCalledTimes(2);
    expect(recorder.stream).toBeNull();
    expect(recorder.clip?.url).toBe("blob:clip");
    expect(onRecorded).not.toHaveBeenCalled();

    act(() => recorder.send());
    expect(recorder.status).toBe("idle");
    expect(recorder.clip).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:clip");
    expect(onRecorded).toHaveBeenCalledTimes(1);
    const file: File = onRecorded.mock.calls[0][0];
    expect(file.type).toBe("video/mp4");
    expect(file.name).toMatch(/^Video clip .+\.mp4$/);
  });

  it("stops at the length cap, for review", async () => {
    act(() => root.render(<Harness maxSeconds={3} />));
    await open();
    act(() => recorder.record());

    act(() => jest.advanceTimersByTime(3250));
    await settle();

    expect(recorder.status).toBe("review");
    expect(trackStop).toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it("discards the clip and the camera on close, in any step", async () => {
    await open();
    act(() => recorder.close());
    expect(recorder.status).toBe("idle");
    expect(trackStop).toHaveBeenCalledTimes(2);

    await open();
    act(() => recorder.record());
    act(() => recorder.close());
    expect(recorder.status).toBe("idle");
    expect(trackStop).toHaveBeenCalledTimes(4);
    expect(recorder.clip).toBeNull();

    await open();
    act(() => recorder.record());
    act(() => recorder.stop());
    await settle();
    expect(recorder.status).toBe("review");
    act(() => recorder.close());
    expect(recorder.status).toBe("idle");
    expect(trackStop).toHaveBeenCalledTimes(6);
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it("drops a camera granted after the sheet was closed", async () => {
    let grant: (stream: unknown) => void = () => {};
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));

    let opening: Promise<void>;
    act(() => {
      opening = recorder.open();
    });
    expect(recorder.status).toBe("starting");
    act(() => recorder.close());
    await act(async () => {
      grant(fakeStream("front", trackStop));
      await opening;
    });

    expect(recorder.status).toBe("idle");
    expect(recorder.stream).toBeNull();
    expect(trackStop).toHaveBeenCalledTimes(2);
  });

  it("says why when the camera is blocked", async () => {
    getUserMedia.mockRejectedValueOnce(
      Object.assign(new Error("denied"), { name: "NotAllowedError" })
    );
    await open();

    expect(recorder.status).toBe("idle");
    expect(recorder.error).toContain("Camera access is blocked");

    act(() => recorder.close());
    expect(recorder.error).toBeNull();
  });

  it("switches to the next camera, releasing the one before", async () => {
    enumerateDevices.mockResolvedValue([
      { kind: "videoinput", deviceId: "front" },
      { kind: "videoinput", deviceId: "back" },
    ]);
    const backStop = jest.fn();
    await open();
    expect(recorder.canFlip).toBe(true);

    getUserMedia.mockResolvedValueOnce(fakeStream("back", backStop));
    await act(async () => {
      await recorder.flip();
    });

    expect(trackStop).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: expect.objectContaining({ deviceId: { exact: "back" } }),
      audio: true,
    });
    expect(recorder.status).toBe("previewing");

    act(() => root.render(<></>));
    expect(backStop).toHaveBeenCalledTimes(2);
  });

  it("releases the camera and keeps nothing when unmounted mid-recording", async () => {
    await open();
    act(() => recorder.record());

    act(() => root.render(<></>));

    expect(trackStop).toHaveBeenCalledTimes(2);
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
