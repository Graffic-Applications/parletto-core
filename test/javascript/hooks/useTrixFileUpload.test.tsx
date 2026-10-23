/**
 * PCORE-96: removing a pending upload from the composer (Backspace, Delete or
 * the x button) deletes it on the server once the undo window has passed.
 * Trix also fires trix-attachment-remove when the editor is cleared to send,
 * or reloaded for an edit or a draft, and those must never delete anything.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useTrixFileUpload } from "../../../app/javascript/react/lib/hooks/useTrixFileUpload";
import { UNDO_GRACE_MS } from "../../../app/javascript/react/lib/utils/trixAttachmentDelete";
import type {
  TrixAttachment,
  TrixEditorElement,
} from "../../../app/javascript/react/lib/types/trix";

jest.mock("sonner", () => ({ toast: { error: jest.fn(), info: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DELETE_URL = "/organizations/1/files/__BLOB_ID__";

class FakeXHR {
  static last: FakeXHR | null = null;
  upload = { addEventListener: () => {} };
  status = 0;
  responseText = "";
  private listeners: Record<string, () => void> = {};
  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  open() {}
  setRequestHeader() {}
  send() {
    FakeXHR.last = this;
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.listeners.load();
  }
}

type FakeAttachment = TrixAttachment & { remove: jest.Mock };

function fakeAttachment(
  attributes: Record<string, unknown> = {},
  file: File | null = null
): FakeAttachment {
  let current = { ...attributes };
  return {
    file,
    getAttributes: () => current,
    setAttributes: (changes) => {
      current = { ...current, ...changes };
    },
    remove: jest.fn(),
    setUploadProgress: jest.fn(),
  };
}

function Composer() {
  const editorRef = useRef<TrixEditorElement | null>(null);
  useTrixFileUpload({ editorRef, uploadUrl: "/organizations/1/files", deleteUrl: DELETE_URL });
  return (
    <trix-editor ref={editorRef as unknown as React.Ref<HTMLElement>} />
  );
}

describe("useTrixFileUpload removal of pending uploads", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: jest.Mock;
  const originalXHR = global.XMLHttpRequest;

  const editor = () => container.querySelector("trix-editor")!;

  const fire = (type: string, attachment: TrixAttachment) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { attachment });
    act(() => {
      editor().dispatchEvent(event);
    });
  };

  const pressBackspace = () => {
    editor().dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
  };

  /** Uploads a file the way Trix hands it over; returns the attachment. */
  const upload = (blobId = 7) => {
    const attachment = fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" }));
    fire("trix-attachment-add", attachment);
    act(() => {
      FakeXHR.last!.respond(201, { success: true, url: "/uploads/a.png", blob_id: blobId, sgid: "sg" });
    });
    return attachment;
  };

  const deleteCalls = () =>
    fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    global.XMLHttpRequest = FakeXHR as unknown as typeof XMLHttpRequest;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Composer />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    global.XMLHttpRequest = originalXHR;
    jest.useRealTimers();
  });

  it("doesn't delete an upload when the editor is cleared to send it", () => {
    const attachment = upload();
    // editor.loadHTML("") fires this with no user input before the send request
    fire("trix-attachment-remove", attachment);
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
  });

  it("deletes an upload removed with Backspace once the undo window has passed", () => {
    const attachment = upload();
    pressBackspace();
    fire("trix-attachment-remove", attachment);

    jest.advanceTimersByTime(UNDO_GRACE_MS - 1);
    expect(deleteCalls()).toHaveLength(0);
    jest.advanceTimersByTime(1);
    expect(deleteCalls()).toEqual([
      ["/organizations/1/files/7", expect.objectContaining({ method: "DELETE" })],
    ]);
  });

  it("keeps an upload that undo brings back", () => {
    const attachment = upload();
    pressBackspace();
    fire("trix-attachment-remove", attachment);
    fire("trix-attachment-add", attachment);
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
    expect(attachment.remove).not.toHaveBeenCalled();
  });

  it("drops an attachment undo brings back after its file was deleted", () => {
    const attachment = upload();
    pressBackspace();
    fire("trix-attachment-remove", attachment);
    jest.advanceTimersByTime(UNDO_GRACE_MS);
    fire("trix-attachment-add", attachment);
    jest.advanceTimersByTime(0);

    expect(attachment.remove).toHaveBeenCalled();
  });

  it("never deletes files it didn't upload (an edited message, a restored draft)", () => {
    upload(7);
    const restored = fakeAttachment({ url: "/uploads/b.png", "data-trix-blob-id": 99 });
    fire("trix-attachment-add", restored);
    pressBackspace();
    fire("trix-attachment-remove", restored);
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
  });

  it("doesn't delete anything when a message is loaded to edit and then saved", () => {
    // The edit dialog loads the message with loadHTML: its attachments are
    // added without an upload, then removed again when the dialog clears
    const existing = fakeAttachment({ url: "/uploads/old.png", "data-trix-blob-id": 42, sgid: "old" });
    fire("trix-attachment-add", existing);
    const added = upload(7);
    fire("trix-attachment-remove", existing);
    fire("trix-attachment-remove", added);
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
  });

  it("doesn't delete an upload when a draft is restored over it", () => {
    const attachment = upload();
    // useDraft's loadHTML(draft) on a channel switch, with no user input
    fire("trix-attachment-remove", attachment);
    act(() => root.unmount());
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
    root = createRoot(container);
  });

  it("doesn't count a Backspace from an earlier task as the user removing", () => {
    const attachment = upload();
    pressBackspace();
    jest.advanceTimersByTime(0);
    // e.g. clearEditor on send, after the keystroke has been handled
    fire("trix-attachment-remove", attachment);
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(deleteCalls()).toHaveLength(0);
  });

  it("deletes an upload removed before it finished, once it finishes", () => {
    const attachment = fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" }));
    fire("trix-attachment-add", attachment);
    pressBackspace();
    fire("trix-attachment-remove", attachment);
    act(() => {
      FakeXHR.last!.respond(201, { success: true, url: "/uploads/a.png", blob_id: 8, sgid: "sg" });
    });
    jest.advanceTimersByTime(UNDO_GRACE_MS);

    expect(deleteCalls()).toEqual([
      ["/organizations/1/files/8", expect.objectContaining({ method: "DELETE" })],
    ]);
  });

  it("deletes removed uploads right away when the composer goes away", () => {
    const attachment = upload();
    pressBackspace();
    fire("trix-attachment-remove", attachment);
    act(() => root.unmount());

    expect(deleteCalls()).toEqual([
      ["/organizations/1/files/7", expect.objectContaining({ method: "DELETE", keepalive: true })],
    ]);
    root = createRoot(container);
  });
});
