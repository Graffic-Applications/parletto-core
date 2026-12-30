/**
 * Voice clips (PCORE-672): the composer's mic button records with
 * MediaRecorder and sends the clip as an attachment, through the same upload
 * as any file, once it has uploaded. Runs the real Trix and toolbar setup;
 * MediaRecorder and getUserMedia are stubbed.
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

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (type: string) => type === "audio/webm;codecs=opus";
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
    const data = new Blob(["voice"], { type: this.mimeType });
    this.listeners.dataavailable?.forEach((listener) => listener({ data }));
    this.listeners.stop?.forEach((listener) => listener({}));
  }
}

describe("the composer's voice clips", () => {
  let container: HTMLDivElement;
  let root: Root;
  let getUserMedia: jest.Mock;
  let trackStop: jest.Mock;

  beforeAll(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    FakeMediaRecorder.instances = [];
    mockSubmitForm.mockReset();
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

  const micButton = () =>
    container.querySelector<HTMLButtonElement>(
      "button[aria-label='Record voice clip']"
    );
  const button = (label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) =>
        candidate.getAttribute("aria-label") === label ||
        candidate.textContent === label
    );
  const liveRegion = () =>
    container.querySelector<HTMLElement>("[role='status'][aria-live='polite']");
  const click = async (element: HTMLElement) => {
    await act(async () => {
      element.click();
    });
  };

  it("has no mic button where the browser can't record", async () => {
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    await renderComposer();

    expect(container.querySelector(".trix-button--icon-attach")).not.toBeNull();
    expect(micButton()).toBeNull();
  });

  it("has no mic button without getUserMedia", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });
    await renderComposer();

    expect(micButton()).toBeNull();
  });

  it("records with a timer, Cancel and Send, then sends the clip once uploaded", async () => {
    await renderComposer();
    const mic = micButton()!;
    expect(mic.closest("[data-composer-actions]")).not.toBeNull();

    await click(mic);

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(FakeMediaRecorder.instances[0].mimeType).toBe(
      "audio/webm;codecs=opus"
    );
    expect(FakeMediaRecorder.instances[0].state).toBe("recording");
    expect(
      container.querySelector("[data-voice-recording-time]")?.textContent
    ).toBe("0:00");
    expect(button("Cancel")).toBeDefined();
    const send = button("Send voice clip")!;
    expect(document.activeElement).toBe(send);
    expect(liveRegion()?.textContent).toBe(
      "Recording voice clip. Press Escape to cancel."
    );
    expect(mic.disabled).toBe(true);

    const editorElement =
      container.querySelector<TrixEditorElement>("trix-editor")!;
    const editor = editorElement.editor!;
    const insertFiles = jest.spyOn(editor, "insertFiles");

    await click(send);

    expect(trackStop).toHaveBeenCalled();
    expect(insertFiles).toHaveBeenCalledTimes(1);
    const file = (insertFiles.mock.calls[0][0] as File[])[0];
    expect(file.type).toBe("audio/webm");
    expect(file.name).toMatch(/^Voice clip .+\.webm$/);
    expect(container.querySelector("[data-voice-recording-bar]")).toBeNull();
    expect(liveRegion()?.textContent).toBe("Sending voice clip");

    // Not sent while it uploads
    expect(mockSubmitForm).not.toHaveBeenCalled();
    const attachment = editor
      .getDocument()
      .getAttachments!()
      .find((candidate) => candidate.file === file)!;
    expect(attachment).toBeDefined();

    // The upload finishes (useTrixFileUpload sets the url and sgid)
    await act(async () => {
      attachment.setAttributes({ url: "/uploads/clip.webm", sgid: "sgid" });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(mockSubmitForm).toHaveBeenCalledTimes(1);
  });

  it("starts from the attach menu's Record voice clip too (PCORE-913)", async () => {
    await renderComposer();
    await click(
      container.querySelector<HTMLElement>(".trix-button--icon-attach")!
    );
    const item = [
      ...document.querySelectorAll<HTMLElement>("[role='menu'] [role='menuitem']"),
    ].find((candidate) => candidate.textContent === "Record voice clip")!;
    await click(item);

    expect(document.querySelector("[role='menu']")).toBeNull();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(FakeMediaRecorder.instances[0].state).toBe("recording");
    expect(document.activeElement).toBe(button("Send voice clip"));
  });

  it("doesn't send when the clip's upload fails", async () => {
    await renderComposer();
    await click(micButton()!);
    const editor =
      container.querySelector<TrixEditorElement>("trix-editor")!.editor!;
    await click(button("Send voice clip")!);

    expect(editor.getDocument().getAttachments!()).toHaveLength(1);
    // useTrixFileUpload removes the attachment and shows the error
    await act(async () => {
      editor.loadHTML("");
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(mockSubmitForm).not.toHaveBeenCalled();
  });

  it("throws the clip away on Cancel or Escape", async () => {
    await renderComposer();
    const editor =
      container.querySelector<TrixEditorElement>("trix-editor")!.editor!;
    const insertFiles = jest.spyOn(editor, "insertFiles");

    await click(micButton()!);
    await click(button("Cancel")!);

    expect(insertFiles).not.toHaveBeenCalled();
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-voice-recording-bar]")).toBeNull();
    expect(document.activeElement).toBe(micButton());
    expect(liveRegion()?.textContent).toBe("Voice clip cancelled");

    await click(micButton()!);
    await act(async () => {
      button("Send voice clip")!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });

    expect(insertFiles).not.toHaveBeenCalled();
    expect(trackStop).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-voice-recording-bar]")).toBeNull();
  });

  it("says so when the microphone is blocked, and can try again", async () => {
    getUserMedia.mockRejectedValueOnce(
      Object.assign(new Error("Permission denied"), { name: "NotAllowedError" })
    );
    await renderComposer();

    await click(micButton()!);

    const alert = container.querySelector("[role='alert']");
    expect(alert?.textContent).toContain("Microphone access is blocked");
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(micButton()!.disabled).toBe(false);

    await click(micButton()!);

    expect(container.querySelector("[role='alert']")).toBeNull();
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(button("Send voice clip")).toBeDefined();
  });
});
