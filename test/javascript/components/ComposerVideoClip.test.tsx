/**
 * Video clips (PCORE-893): the composer's camera button opens a recorder
 * sheet; the recorded clip is sent as a video attachment, through the same
 * insertFiles and upload as a picked or dropped video, once it has
 * uploaded. Runs the real Trix and toolbar setup; MediaRecorder and
 * getUserMedia are stubbed.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

// The editor element itself and the toolbar setup are real; the rest of the
// editor hooks are stubbed
jest.mock("../../../app/javascript/react/lib/hooks", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useRef } = require("react");
  return {
    useSlashCommandAutocomplete: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
    ).useSlashCommandAutocomplete,
    useTrixEditor: () => ({ editorRef: useRef(null), loadContent: jest.fn() }),
    useTrixToolbar: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useTrixToolbar"
    ).useTrixToolbar,
    useTrixFileUpload: () => ({
      isUploading: false,
      progress: 0,
      progressPosition: null,
      pendingUploads: 0,
    }),
    useTrixAutoResize: jest.fn(),
    useTrixMobileKeyboard: jest.fn(),
    useMentionAutocomplete: () => ({
      isOpen: false,
      filteredMembers: [],
      selectedIndex: 0,
      position: null,
      selectMember: jest.fn(),
    }),
    useTrixShortcuts: jest.fn(),
    useTrixMarkdownShortcuts: jest.fn(),
    useTrixRichContent: jest.fn(),
  };
});

const mockSubmitForm = jest.fn();
jest.mock("../../../app/javascript/react/lib/hooks/useMessageSubmission", () => ({
  useMessageSubmission: () => ({ submitForm: mockSubmitForm }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useDraft", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useDraft"),
  useDraft: () => ({ clearDraft: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/lib/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ scheduled: [], refresh: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;



type Listener = (event: unknown) => void;

let supportedTypes: string[] = [];

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (type: string) => supportedTypes.includes(type);
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  private listeners: Record<string, Listener[]> = {};
  constructor(
    public stream: MediaStream,
    options?: { mimeType?: string }
  ) {
    this.mimeType = options?.mimeType ?? "";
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

describe("the composer's video clips", () => {
  let container: HTMLDivElement;
  let root: Root;
  let getUserMedia: jest.Mock;
  let videoStop: jest.Mock;
  let audioStop: jest.Mock;

  beforeAll(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    // jsdom has no media playback
    jest
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    jest.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  beforeEach(async () => {
    supportedTypes = ["audio/webm;codecs=opus", "video/webm;codecs=vp9,opus"];
    FakeMediaRecorder.instances = [];
    mockSubmitForm.mockReset();
    videoStop = jest.fn();
    audioStop = jest.fn();
    const tracks = [
      { kind: "video", stop: videoStop, getSettings: () => ({ facingMode: "user" }) },
      { kind: "audio", stop: audioStop, getSettings: () => ({}) },
    ];
    getUserMedia = jest.fn().mockResolvedValue({
      getTracks: () => tracks,
      getVideoTracks: () => tracks.slice(0, 1),
    });
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder =
      FakeMediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia, enumerateDevices: jest.fn().mockResolvedValue([]) },
    });
    URL.createObjectURL = jest.fn(() => "blob:clip");
    URL.revokeObjectURL = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  });

  const renderComposer = async () => {
    await act(async () => {
      root.render(
        <MessageForm
          channelId={7}
          organizationId={1}
          userId={2}
          ariaLabel="Message #general"
        />
      );
    });
    // useTrixToolbar sets up the toolbar 50ms after trix-initialize
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  };

  const cameraButton = () =>
    container.querySelector<HTMLButtonElement>(
      "button[aria-label='Record video clip']"
    );
  // The sheet is in a portal
  const button = (label: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) =>
        candidate.getAttribute("aria-label") === label ||
        candidate.textContent === label
    );
  const sheet = () => document.querySelector("[data-video-recorder]");
  const click = async (element: HTMLElement) => {
    await act(async () => {
      element.click();
    });
  };
  // The clip is read (for its WebM Duration) before the review shows
  const stopRecording = async () => {
    await click(button("Stop recording")!);
    await act(async () => {
      for (let i = 0; i < 100; i++) {
        if (document.querySelector("[data-video-recorder-review]")) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });
  };
  const allStopped = () => {
    expect(videoStop).toHaveBeenCalled();
    expect(audioStop).toHaveBeenCalled();
  };

  it("has no camera button where MediaRecorder records no video type", async () => {
    supportedTypes = ["audio/webm;codecs=opus"];
    await renderComposer();

    expect(
      container.querySelector("button[aria-label='Record voice clip']")
    ).not.toBeNull();
    expect(cameraButton()).toBeNull();
  });

  it("records, reviews and sends the clip as a video attachment once uploaded", async () => {
    await renderComposer();
    const camera = cameraButton()!;
    expect(camera.closest("[data-composer-actions]")).not.toBeNull();

    await click(camera);

    expect(getUserMedia).toHaveBeenCalledWith({
      video: expect.objectContaining({ facingMode: "user" }),
      audio: true,
    });
    expect(sheet()).not.toBeNull();
    expect(
      document.querySelector("[data-video-recorder-preview]")
    ).not.toBeNull();
    // One camera: nothing to switch to
    expect(button("Switch camera")).toBeUndefined();
    const start = button("Start recording")!;
    expect(document.activeElement).toBe(start);

    await click(start);
    expect(FakeMediaRecorder.instances[0].mimeType).toBe(
      "video/webm;codecs=vp9,opus"
    );
    expect(
      document.querySelector("[data-video-recording-time]")?.textContent
    ).toBe("0:00");

    await stopRecording();
    allStopped();
    expect(document.querySelector("[data-video-recorder-review]")).not.toBeNull();

    const editorElement =
      container.querySelector<TrixEditorElement>("trix-editor")!;
    const editor = editorElement.editor!;
    const insertFiles = jest.spyOn(editor, "insertFiles");

    await click(button("Send video clip")!);

    expect(sheet()).toBeNull();
    // The same path as a picked or dropped file
    expect(insertFiles).toHaveBeenCalledTimes(1);
    const file = (insertFiles.mock.calls[0][0] as File[])[0];
    expect(file.type).toBe("video/webm");
    expect(file.name).toMatch(/^Video clip .+\.webm$/);
    expect(mockSubmitForm).not.toHaveBeenCalled();

    const attachment = editor
      .getDocument()
      .getAttachments!()
      .find((candidate) => candidate.file === file)!;
    await act(async () => {
      attachment.setAttributes({ url: "/uploads/clip.webm", sgid: "sgid" });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(mockSubmitForm).toHaveBeenCalledTimes(1);
  });

  it("Discard throws the clip away and releases the camera", async () => {
    await renderComposer();
    const editor =
      container.querySelector<TrixEditorElement>("trix-editor")!.editor!;
    const insertFiles = jest.spyOn(editor, "insertFiles");

    await click(cameraButton()!);
    await click(button("Start recording")!);
    await stopRecording();
    await click(button("Discard")!);

    expect(sheet()).toBeNull();
    allStopped();
    expect(insertFiles).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:clip");
  });

  it("shows the camera's picture from the start as the review's poster", async () => {
    // Android's WebView shows a grey play icon, not the first frame, for a
    // video with no poster (PCORE-900)
    const drawImage = jest.fn();
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    jest
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValue("data:image/jpeg;base64,frame");
    try {
      await renderComposer();
      await click(cameraButton()!);
      const preview = document.querySelector<HTMLVideoElement>(
        "[data-video-recorder-preview]"
      )!;
      Object.defineProperty(preview, "videoWidth", { value: 720 });
      Object.defineProperty(preview, "videoHeight", { value: 1280 });

      await click(button("Start recording")!);
      await stopRecording();

      expect(drawImage).toHaveBeenCalledWith(preview, 0, 0);
      expect(
        document
          .querySelector("[data-video-recorder-review]")
          ?.getAttribute("poster")
      ).toBe("data:image/jpeg;base64,frame");
    } finally {
      jest.mocked(HTMLCanvasElement.prototype.getContext).mockRestore();
      jest.mocked(HTMLCanvasElement.prototype.toDataURL).mockRestore();
    }
  });

  it("closing the sheet mid-recording releases the camera and sends nothing", async () => {
    await renderComposer();
    const editor =
      container.querySelector<TrixEditorElement>("trix-editor")!.editor!;
    const insertFiles = jest.spyOn(editor, "insertFiles");

    await click(cameraButton()!);
    await click(button("Start recording")!);
    await click(button("Close")!);

    expect(sheet()).toBeNull();
    allStopped();
    expect(insertFiles).not.toHaveBeenCalled();
  });

  it("on a touch screen is in the attach menu, not the toolbar", async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      await renderComposer();
      expect(cameraButton()).toBeNull();

      await click(container.querySelector<HTMLElement>(".trix-button--icon-attach")!);
      const items = [
        ...document.querySelectorAll("[role='menu'] [role='menuitem']"),
      ].map((item) => item.textContent);
      expect(items).toEqual([
        "Photos & videos",
        "Camera",
        "Record video clip",
        "File",
        // The Create group (PCORE-913)
        "Poll",
      ]);

      await click(button("Record video clip")!);
      expect(document.querySelector("[role='menu']")).toBeNull();
      expect(sheet()).not.toBeNull();
      expect(getUserMedia).toHaveBeenCalled();
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  it("with a mouse is in the attach menu too, after Upload (PCORE-913)", async () => {
    await renderComposer();
    expect(cameraButton()).not.toBeNull();

    await click(container.querySelector<HTMLElement>(".trix-button--icon-attach")!);
    const items = [
      ...document.querySelectorAll("[role='menu'] [role='menuitem']"),
    ].map((item) => item.textContent);
    expect(items).toEqual([
      "Upload from your computer",
      "Record voice clip",
      "Record video clip",
      "Poll",
    ]);

    await click(
      [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
        (item) => item.textContent === "Record video clip"
      )!
    );
    expect(document.querySelector("[role='menu']")).toBeNull();
    expect(sheet()).not.toBeNull();
    expect(getUserMedia).toHaveBeenCalled();
  });

  it("says so in the sheet when the camera is blocked", async () => {
    getUserMedia.mockRejectedValueOnce(
      Object.assign(new Error("Permission denied"), { name: "NotAllowedError" })
    );
    await renderComposer();

    await click(cameraButton()!);

    expect(document.querySelector("[role='alert']")?.textContent).toContain(
      "Camera access is blocked"
    );
    expect(FakeMediaRecorder.instances).toHaveLength(0);

    await click(button("Close")!);
    expect(sheet()).toBeNull();
    expect(cameraButton()!.disabled).toBe(false);
  });
});
