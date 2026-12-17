/**
 * Recording a voice clip (PCORE-672): the cap on its length, and the
 * microphone released whatever happens.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  useVoiceRecorder,
  type UseVoiceRecorderState,
} from "../../../app/javascript/react/lib/hooks/useVoiceRecorder";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Listener = (event: unknown) => void;

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/mp4";
  private listeners: Record<string, Listener[]> = {};
  constructor() {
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
    const data = new Blob(["voice"], { type: this.mimeType });
    this.listeners.dataavailable?.forEach((listener) => listener({ data }));
    this.listeners.stop?.forEach((listener) => listener({}));
  }
}

describe("useVoiceRecorder", () => {
  let container: HTMLDivElement;
  let root: Root;
  let recorder: UseVoiceRecorderState;
  let onRecorded: jest.Mock;
  let trackStop: jest.Mock;
  let getUserMedia: jest.Mock;

  const Harness = ({ maxSeconds }: { maxSeconds?: number }) => {
    recorder = useVoiceRecorder({ onRecorded, maxSeconds });
    return null;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    FakeMediaRecorder.instances = [];
    onRecorded = jest.fn();
    trackStop = jest.fn();
    getUserMedia = jest
      .fn()
      .mockResolvedValue({ getTracks: () => [{ stop: trackStop }] });
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder =
      FakeMediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  });

  it("stops at the length cap and hands over the clip", async () => {
    act(() => root.render(<Harness maxSeconds={3} />));
    await act(async () => {
      await recorder.start();
    });
    expect(recorder.status).toBe("recording");

    act(() => jest.advanceTimersByTime(1500));
    expect(recorder.elapsed).toBeCloseTo(1.5, 0);
    expect(onRecorded).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(2000));

    expect(recorder.status).toBe("idle");
    expect(trackStop).toHaveBeenCalled();
    expect(onRecorded).toHaveBeenCalledTimes(1);
    const file: File = onRecorded.mock.calls[0][0];
    expect(file.type).toBe("audio/mp4");
    expect(file.name).toMatch(/\.m4a$/);
  });

  it("drops a start cancelled while the permission prompt is up", async () => {
    let grant: (stream: unknown) => void = () => {};
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    act(() => root.render(<Harness />));

    let starting: Promise<void>;
    act(() => {
      starting = recorder.start();
    });
    expect(recorder.status).toBe("starting");
    act(() => recorder.cancel());
    await act(async () => {
      grant({ getTracks: () => [{ stop: trackStop }] });
      await starting;
    });

    expect(recorder.status).toBe("idle");
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(trackStop).toHaveBeenCalled();
  });

  it("releases the microphone and keeps nothing when unmounted mid-recording", async () => {
    act(() => root.render(<Harness />));
    await act(async () => {
      await recorder.start();
    });

    act(() => root.render(<></>));

    expect(trackStop).toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
