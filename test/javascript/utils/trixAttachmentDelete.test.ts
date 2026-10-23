/**
 * PCORE-91: the remove (x) button on composer and edit-dialog attachments.
 * Only files uploaded from this editor are deleted on the server; attachments
 * already in the message being edited stay (the server refuses with a 404).
 */
import { addDeleteButtonsToAttachments } from "../../../app/javascript/react/lib/utils/trixAttachmentDelete";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const DELETE_URL = "/organizations/1/files/__BLOB_ID__";

const figureHtml = (attributes: Record<string, unknown>) => `
  <figure data-trix-attachment='${JSON.stringify(attributes)}'>
    <figcaption class="attachment__caption"><span>notes.txt</span></figcaption>
  </figure>`;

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

  it("marks the button mutable so Trix keeps it when it re-renders", () => {
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addDeleteButtonsToAttachments(editor, DELETE_URL, editorRef, new Set());

    expect(button()?.getAttribute("data-trix-mutable")).toBe("true");
  });

  it("adds one button per attachment, however often it runs", () => {
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addDeleteButtonsToAttachments(editor, DELETE_URL, editorRef, new Set());
    addDeleteButtonsToAttachments(editor, DELETE_URL, editorRef, new Set());

    expect(editor.querySelectorAll(".attachment-delete")).toHaveLength(1);
  });

  it("deletes a file uploaded from this editor", () => {
    const uploaded = new Set(["7"]);
    editor.innerHTML = figureHtml({ "data-trix-blob-id": 7 });
    addDeleteButtonsToAttachments(editor, DELETE_URL, editorRef, uploaded);

    button()!.click();

    expect(editor.querySelector("figure")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/organizations/1/files/7",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(uploaded.has("7")).toBe(false);
  });

  it("only removes an attachment that was already in the message", () => {
    // Saved messages carry no blob id, or one this editor didn't upload
    editor.innerHTML =
      figureHtml({ url: "/uploads/organizations/1/files/a.txt" }) +
      figureHtml({ "data-trix-blob-id": 8, sgid: "abc" });
    addDeleteButtonsToAttachments(editor, DELETE_URL, editorRef, new Set(["7"]));

    editor
      .querySelectorAll<HTMLButtonElement>(".attachment-delete")
      .forEach((b) => b.click());

    expect(editor.querySelectorAll("figure")).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
