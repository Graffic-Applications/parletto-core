/**
 * Removing a pending upload from the composer (Backspace, Delete or
 * the x button) deletes it on the server once the undo window has passed.
 * Trix also fires trix-attachment-remove when the editor is cleared to send,
 * or reloaded for an edit or a draft, and those must never delete anything.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { useTrixFileUpload } from "../../../app/javascript/react/lib/hooks/useTrixFileUpload";
import { MAX_ATTACHMENT_SIZE } from "../../../app/javascript/react/lib/utils/attachmentLimits";
import { downscaleImage } from "../../../app/javascript/react/lib/utils/downscaleImage";
import {
  UNDO_GRACE_MS,
  markSending,
  unmarkSending,
} from "../../../app/javascript/react/lib/utils/trixAttachmentDelete";
import type {
  TrixAttachment,
  TrixEditorElement,
} from "../../../app/javascript/react/lib/types/trix";

jest.mock("sonner", () => ({ toast: { error: jest.fn(), info: jest.fn() } }));
jest.mock("../../../app/javascript/react/lib/utils/downscaleImage", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/downscaleImage"),
  downscaleImage: jest.fn(async (file: File) => file),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DELETE_URL = "/organizations/1/files/__BLOB_ID__";

class FakeXHR {
  static last: FakeXHR | null = null;
  upload = { addEventListener: () => {} };
  status = 0;
  responseText = "";
  body: FormData | null = null;
  private listeners: Record<string, () => void> = {};
  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  open() {}
  setRequestHeader() {}
  send(body: FormData) {
    this.body = body;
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

function Composer({ scope = "message_content_1" }: { scope?: string }) {
  const editorRef = useRef<TrixEditorElement | null>(null);
  const { policyNotice, dismissPolicyNotice } = useTrixFileUpload({ editorRef, uploadUrl: "/organizations/1/files", deleteUrl: DELETE_URL, scope });
  return (
    <>
      {policyNotice && (
        <p data-policy-notice onClick={dismissPolicyNotice}>
          {policyNotice}
        </p>
      )}
      <trix-editor ref={editorRef as unknown as React.Ref<HTMLElement>} />
    </>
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

  describe("the size limit", () => {
    const fileOfSize = (size: number) => {
      const file = new File(["x"], "video.mp4", { type: "video/mp4" });
      Object.defineProperty(file, "size", { value: size });
      return file;
    };

    beforeEach(() => {
      FakeXHR.last = null;
      (toast.error as jest.Mock).mockClear();
    });

    it("uploads a file of exactly 50 MB", () => {
      const attachment = fakeAttachment({}, fileOfSize(MAX_ATTACHMENT_SIZE));
      fire("trix-attachment-add", attachment);

      expect(MAX_ATTACHMENT_SIZE).toBe(50 * 1024 * 1024);
      expect(FakeXHR.last).not.toBeNull();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("refuses a bigger file with the server's message, without uploading it", () => {
      const attachment = fakeAttachment({}, fileOfSize(MAX_ATTACHMENT_SIZE + 1));
      fire("trix-attachment-add", attachment);

      expect(FakeXHR.last).toBeNull();
      expect(attachment.remove).toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith("video.mp4: File size must be less than 50MB");
    });
  });

  describe("a host's upload policy", () => {
    beforeEach(() => {
      FakeXHR.last = null;
      (toast.error as jest.Mock).mockClear();
    });

    it("says whether the file is a voice clip or an attachment", () => {
      fire("trix-attachment-add", fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" })));
      expect(FakeXHR.last!.body!.get("kind")).toBe("attachment");

      const clip = new File(["ogg"], "Voice clip 2026-12-21 at 10.15.42.webm", { type: "audio/webm" });
      fire("trix-attachment-add", fakeAttachment({}, clip));
      expect(FakeXHR.last!.body!.get("kind")).toBe("voice_clip");
    });

    const notice = () => container.querySelector("[data-policy-notice]");

    it("keeps the policy's reason next to the composer, not in a toast", () => {
      const attachment = fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" }));
      fire("trix-attachment-add", attachment);
      const reason = "Uploading files needs a paid plan.";
      act(() => {
        FakeXHR.last!.respond(403, { success: false, error: reason, errors: [reason], code: "upload_policy" });
      });

      expect(attachment.remove).toHaveBeenCalled();
      expect(notice()!.textContent).toBe(reason);
      expect(toast.error).not.toHaveBeenCalled();

      act(() => (notice() as HTMLElement).click());
      expect(notice()).toBeNull();
    });

    it("clears the reason when the composer switches conversation", () => {
      fire("trix-attachment-add", fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" })));
      act(() => {
        FakeXHR.last!.respond(403, { error: "No uploads", code: "upload_policy" });
      });
      expect(notice()).not.toBeNull();

      act(() => root.render(<Composer scope="message_content_2" />));
      expect(notice()).toBeNull();
    });

    it("toasts a refusal that isn't a policy's", () => {
      fire("trix-attachment-add", fakeAttachment({}, new File(["png"], "a.png", { type: "image/png" })));
      act(() => {
        FakeXHR.last!.respond(403, { success: false, errors: ["Not allowed"] });
      });

      expect(toast.error).toHaveBeenCalledWith("Not allowed");
      expect(notice()).toBeNull();
    });
  });

  describe("photos", () => {
    const camera = (size = 6 * 1024 * 1024) => {
      const file = new File(["raw"], "IMG_0042.JPG", { type: "image/jpeg" });
      Object.defineProperty(file, "size", { value: size });
      return file;
    };

    beforeEach(() => {
      FakeXHR.last = null;
      (toast.error as jest.Mock).mockClear();
    });

    it("uploads the downscaled photo and captions it with its name and size", async () => {
      const resized = new File(["jpeg"], "IMG_0042.jpg", { type: "image/jpeg" });
      (downscaleImage as jest.Mock).mockResolvedValueOnce(resized);
      const original = camera();
      const attachment = fakeAttachment({}, original);

      fire("trix-attachment-add", attachment);
      expect(downscaleImage).toHaveBeenCalledWith(original);
      // Still encoding: the upload counts, nothing is sent yet
      expect(FakeXHR.last).toBeNull();
      await act(async () => {});

      expect(FakeXHR.last!.body!.get("file")).toBe(resized);
      expect(attachment.getAttributes()).toMatchObject({
        filename: "IMG_0042.jpg",
        filesize: resized.size,
        contentType: "image/jpeg",
      });
    });

    it("refuses a photo still over the limit after resizing", async () => {
      const original = camera(MAX_ATTACHMENT_SIZE + 1);
      const attachment = fakeAttachment({}, original);

      fire("trix-attachment-add", attachment);
      await act(async () => {});

      expect(FakeXHR.last).toBeNull();
      expect(attachment.remove).toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith("IMG_0042.JPG: File size must be less than 50MB");
    });

    it("sends a PNG as it is, without resizing", () => {
      const png = new File(["png"], "Screenshot.png", { type: "image/png" });
      (downscaleImage as jest.Mock).mockClear();
      fire("trix-attachment-add", fakeAttachment({}, png));

      expect(downscaleImage).not.toHaveBeenCalled();
      expect(FakeXHR.last!.body!.get("file")).toBe(png);
    });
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

  describe("when the composer is left", () => {
    // What Trix's document holds; a send clears it before the request
    let inEditor: TrixAttachment[];

    beforeEach(() => {
      inEditor = [];
      (editor() as TrixEditorElement).editor = {
        getDocument: () => ({ getAttachments: () => inEditor }),
      } as unknown as TrixEditorElement["editor"];
    });

    it("deletes uploads still in the editor when it goes away", () => {
      inEditor = [upload(7)];
      act(() => root.unmount());

      expect(deleteCalls()).toEqual([
        ["/organizations/1/files/7", expect.objectContaining({ method: "DELETE" })],
      ]);
      root = createRoot(container);
    });

    it("deletes uploads still in the editor when it switches conversation", () => {
      inEditor = [upload(7)];
      act(() => root.render(<Composer scope="message_content_2" />));

      expect(deleteCalls()).toEqual([
        ["/organizations/1/files/7", expect.objectContaining({ method: "DELETE" })],
      ]);
    });

    it("deletes them with keepalive when the page is closed", () => {
      inEditor = [upload(7)];
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));

      expect(deleteCalls()).toEqual([
        ["/organizations/1/files/7", expect.objectContaining({ method: "DELETE", keepalive: true })],
      ]);
    });

    it("keeps them when the page goes to the back/forward cache", () => {
      inEditor = [upload(7)];
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));

      expect(deleteCalls()).toHaveLength(0);
    });

    it("doesn't delete uploads that were sent", () => {
      const sent = upload(7);
      // clearEditor before the send request
      inEditor = [];
      fire("trix-attachment-remove", sent);
      act(() => root.render(<Composer scope="message_content_2" />));
      act(() => root.unmount());

      expect(deleteCalls()).toHaveLength(0);
      root = createRoot(container);
    });

    it("never deletes files it didn't upload (an edited message, a restored draft)", () => {
      const existing = fakeAttachment({ url: "/uploads/old.png", "data-trix-blob-id": 42, sgid: "old" });
      fire("trix-attachment-add", existing);
      inEditor = [existing];
      act(() => root.unmount());

      expect(deleteCalls()).toHaveLength(0);
      root = createRoot(container);
    });

    it("doesn't delete anything while a send is in flight", () => {
      inEditor = [upload(7)];
      markSending(editor());
      act(() => root.render(<Composer scope="message_content_2" />));

      expect(deleteCalls()).toHaveLength(0);
    });

    it("deletes them again once a failed send left them in the editor", () => {
      inEditor = [upload(7)];
      markSending(editor());
      unmarkSending(editor());
      act(() => root.unmount());

      expect(deleteCalls()).toHaveLength(1);
      root = createRoot(container);
    });

    it("deletes each upload only once", () => {
      inEditor = [upload(7)];
      act(() => root.render(<Composer scope="message_content_2" />));
      act(() => root.unmount());

      expect(deleteCalls()).toHaveLength(1);
      root = createRoot(container);
    });
  });
});
