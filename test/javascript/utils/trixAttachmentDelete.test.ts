/**
 * The remove (x) button on composer and edit-dialog attachments.
 * Only files uploaded from this editor are deleted on the server; attachments
 * already in the message being edited stay (the server refuses with a 404).
 * Image previews get the button too, and the file is deleted once
 * the undo window has passed.
 */
import {
  PendingUploads,
  UNDO_GRACE_MS,
  addDeleteButtonsToAttachments,
  handleAttachmentClick,
} from "../../../app/javascript/react/lib/utils/trixAttachmentDelete";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const DELETE_URL = "/organizations/1/files/__BLOB_ID__";

const figureHtml = (attributes: Record<string, unknown>) => `
  <figure data-trix-attachment='${JSON.stringify(attributes)}'>
    <figcaption class="attachment__caption"><span>notes.txt</span></figcaption>
  </figure>`;

const imageHtml = (attributes: Record<string, unknown>) => `
  <figure class="attachment attachment--preview" data-trix-attachment='${JSON.stringify(attributes)}'>
    <img src="/uploads/a.png">
    <figcaption class="attachment__caption"><span>a.png</span></figcaption>
  </figure>`;

const uploadsWith = (...blobIds: string[]) => {
  const uploads = new PendingUploads(DELETE_URL);
  blobIds.forEach((id) => uploads.add(id));
  return uploads;
};

describe("addDeleteButtonsToAttachments", () => {
  let editor: HTMLElement;
  let editorRef: { current: TrixEditorElement | null };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    editor = document.createElement("trix-editor");
    document.body.appendChild(editor);
    editorRef = { current: null };
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    editor.remove();
    jest.useRealTimers();
  });

  const button = () =>
    editor.querySelector<HTMLButtonElement>(".attachment-delete");

  // Adds the buttons, with a press handled on the editor as the composer does
  const addButtons = (uploads: PendingUploads) => {
    editor.onclick = (event) => handleAttachmentClick(event, editorRef, uploads);
    addDeleteButtonsToAttachments(editor);
  };

  it("marks the button mutable so Trix's mutation observer leaves it alone", () => {
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addButtons(uploadsWith());

    expect(button()?.getAttribute("data-trix-mutable")).toBe("true");
  });

  it("adds one button per attachment, however often it runs", () => {
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addButtons(uploadsWith());
    addButtons(uploadsWith());

    expect(editor.querySelectorAll(".attachment-delete")).toHaveLength(1);
  });

  it("deletes a file uploaded from this editor once the undo window has passed", () => {
    const uploads = uploadsWith("7");
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addButtons(uploads);

    button()!.click();

    expect(editor.querySelector("figure")).toBeNull();
    expect(uploads.has("7")).toBe(false);
    jest.advanceTimersByTime(UNDO_GRACE_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/7",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(uploads.wasDeleted("7")).toBe(true);
  });

  it("puts the button on image previews, whose caption is hidden", () => {
    const uploads = uploadsWith("9");
    editor.innerHTML = imageHtml({ "data-trix-blob-id": 9 });
    addButtons(uploads);
    addButtons(uploads);

    const figure = editor.querySelector("figure")!;
    expect(figure.querySelectorAll(".attachment-delete")).toHaveLength(1);
    expect(button()!.parentElement).toBe(figure);

    button()!.click();
    jest.advanceTimersByTime(UNDO_GRACE_MS);

    expect(editor.querySelector("figure")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/9",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("only removes an attachment that was already in the message", () => {
    // Saved messages carry no blob id, or one this editor didn't upload
    editor.innerHTML =
      figureHtml({ url: "/uploads/organizations/1/files/a.txt" }) +
      figureHtml({ "data-trix-blob-id": 8, sgid: "abc" });
    addButtons(uploadsWith("7"));

    editor
      .querySelectorAll<HTMLButtonElement>(".attachment-delete")
      .forEach((b) => b.click());
    jest.advanceTimersByTime(UNDO_GRACE_MS);

    expect(editor.querySelectorAll("figure")).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("PendingUploads", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("keeps a removed upload that comes back within the undo window", () => {
    const uploads = uploadsWith("7");
    uploads.remove("7");
    uploads.restore("7");
    jest.advanceTimersByTime(UNDO_GRACE_MS * 2);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(uploads.has("7")).toBe(true);
  });

  it("ignores files it didn't upload", () => {
    const uploads = uploadsWith();
    uploads.remove("8");
    uploads.flush();
    jest.advanceTimersByTime(UNDO_GRACE_MS);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes removed uploads right away when flushed, surviving the page closing", () => {
    const uploads = uploadsWith("7");
    uploads.remove("7");
    uploads.flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/7",
      expect.objectContaining({ method: "DELETE", keepalive: true })
    );
    jest.advanceTimersByTime(UNDO_GRACE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["keydown", { key: "Backspace" }, true],
    ["keydown", { key: "Delete" }, true],
    ["keydown", { key: "Enter" }, false],
    ["beforeinput", { inputType: "deleteContentBackward" }, true],
    ["beforeinput", { inputType: "deleteWordForward" }, true],
    ["beforeinput", { inputType: "deleteByCut" }, false],
    ["beforeinput", { inputType: "deleteByDrag" }, false],
    ["beforeinput", { inputType: "historyUndo" }, false],
  ])("%s %j counts as the user removing: %s", (type, init, expected) => {
    const uploads = uploadsWith();
    const event = new Event(type);
    Object.assign(event, init);
    uploads.noteInput(event);

    expect(uploads.isUserRemoving).toBe(expected);
    jest.advanceTimersByTime(0);
    expect(uploads.isUserRemoving).toBe(false);
  });
});
