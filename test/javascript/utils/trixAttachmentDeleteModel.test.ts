/**
 * The remove (x) button removed only the figure from the DOM, so
 * the attachment stayed in Trix's document and came back on the next render
 * while its file was deleted on the server. Runs against the real Trix.
 */
import {
  PendingUploads,
  UNDO_GRACE_MS,
  blobIdOfAttachment,
  handleAttachmentClick,
  renderDeleteButtonsWithTrix,
} from "../../../app/javascript/react/lib/utils/trixAttachmentDelete";
import type {
  TrixAttachment,
  TrixEditorElement,
} from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the remove button with a real Trix editor", () => {
  let editor: TrixEditorElement;
  let uploads: PendingUploads;
  let fetchMock: jest.Mock;
  let removed: string[];

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    editor = document.createElement("trix-editor") as TrixEditorElement;
    document.body.appendChild(editor);
    await customElements.whenDefined("trix-editor");
    await nextTask();

    uploads = new PendingUploads("/organizations/1/files/__BLOB_ID__");
    uploads.add("7");
    removed = [];
    // What useTrixFileUpload does with a removal
    editor.addEventListener("trix-attachment-remove", (event) => {
      const { attachment } = event as unknown as { attachment: TrixAttachment };
      removed.push(String(blobIdOfAttachment(attachment)));
      if (!uploads.isUserRemoving) return;
      const blobId = blobIdOfAttachment(attachment);
      if (blobId) uploads.remove(blobId);
    });

    // What useTrixFileUpload does: Trix renders the buttons, the editor
    // handles a press
    renderDeleteButtonsWithTrix();
    editor.addEventListener(
      "click",
      (event) => handleAttachmentClick(event, { current: editor }, uploads),
      true
    );

    const attachment = new window.Trix!.Attachment!({
      content: "<span>a.png</span>",
      "data-trix-blob-id": 7,
    });
    editor.editor!.insertAttachment(attachment);
    await nextTask();
  });

  afterEach(() => {
    editor.remove();
    jest.useRealTimers();
  });

  it("removes the attachment from Trix's document, so it stays gone", async () => {
    expect(editor.editor!.getDocument().getAttachments!()).toHaveLength(1);

    editor.querySelector<HTMLButtonElement>(".attachment-delete")!.click();
    // A later render must not bring it back
    editor.editor!.insertString("x");
    await nextTask();

    expect(editor.editor!.getDocument().getAttachments!()).toHaveLength(0);
    expect(editor.querySelectorAll("figure")).toHaveLength(0);
    expect(removed).toEqual(["7"]);
  });

  it("deletes the upload exactly once", () => {
    jest.useFakeTimers();
    editor.querySelector<HTMLButtonElement>(".attachment-delete")!.click();
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/7",
      expect.objectContaining({ method: "DELETE" })
    );
  });
});

// Leaving the composer deletes the uploads still in Trix's document
describe("PendingUploads#discard with a real Trix editor", () => {
  let editor: TrixEditorElement;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    editor = document.createElement("trix-editor") as TrixEditorElement;
    document.body.appendChild(editor);
    await customElements.whenDefined("trix-editor");
    await nextTask();
  });

  afterEach(() => editor.remove());

  const insert = (blobId: number) =>
    editor.editor!.insertAttachment(
      new window.Trix!.Attachment!({ content: "<span>a.png</span>", "data-trix-blob-id": blobId })
    );

  it("deletes its own uploads in the document, and nothing else", () => {
    const uploads = new PendingUploads("/organizations/1/files/__BLOB_ID__");
    uploads.add("7");
    uploads.add("8");
    insert(7);
    insert(42);

    uploads.discard(editor);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/7",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("deletes nothing once the editor was cleared to send", () => {
    const uploads = new PendingUploads("/organizations/1/files/__BLOB_ID__");
    uploads.add("7");
    insert(7);
    editor.editor!.loadHTML("");

    uploads.discard(editor);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
