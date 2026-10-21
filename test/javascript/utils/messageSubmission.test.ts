/**
 * GH #12 / PCORE-19: a message sent while an attachment was still uploading
 * lost the attachment (or saved a broken image).
 */
import {
  buildTrimmedSubmission,
  hasPendingAttachments,
} from "../../../app/javascript/react/lib/utils/messageSubmission";
import type { TrixAttachment } from "../../../app/javascript/react/lib/types/trix";

const attachment = (
  attrs: Record<string, unknown>,
  opts: { file?: File; pending?: boolean } = {}
): TrixAttachment => ({
  file: opts.file ?? null,
  getAttributes: () => attrs,
  setAttributes: jest.fn(),
  remove: jest.fn(),
  ...(opts.pending === undefined ? {} : { isPending: () => opts.pending! }),
});

const buildEditor = (attachments: TrixAttachment[], innerHTML = "") => {
  const form = document.createElement("form");
  form.innerHTML = `<input type="hidden" name="message[content]" value="" /><trix-editor></trix-editor>`;
  const editor = form.querySelector("trix-editor") as HTMLElement & {
    editor?: unknown;
  };
  editor.innerHTML = innerHTML;
  editor.editor = {
    getDocument: () => ({
      toString: () => "Look\n",
      getAttachments: () => attachments,
    }),
  };
  return { form, editor };
};

const png = new File(["x"], "cat.png", { type: "image/png" });

describe("hasPendingAttachments", () => {
  it("is true while Trix reports an attachment as pending", () => {
    const { editor } = buildEditor([attachment({}, { file: png, pending: true })]);
    expect(hasPendingAttachments(editor)).toBe(true);
  });

  it("is false once the upload has set a url", () => {
    const { editor } = buildEditor([
      attachment({ url: "/uploads/abc", sgid: "s" }, { file: png, pending: false }),
    ]);
    expect(hasPendingAttachments(editor)).toBe(false);
  });

  it("falls back to file without url/sgid when isPending is unavailable", () => {
    expect(
      hasPendingAttachments(buildEditor([attachment({}, { file: png })]).editor)
    ).toBe(true);
    expect(
      hasPendingAttachments(
        buildEditor([attachment({ url: "/uploads/abc" }, { file: png })]).editor
      )
    ).toBe(false);
  });

  it("ignores content attachments such as mentions", () => {
    const { editor } = buildEditor([
      attachment({ content: "<span>@Ann</span>", contentType: "text/x-mention" }),
    ]);
    expect(hasPendingAttachments(editor)).toBe(false);
  });

  it("detects a non-serializable attachment figure in the editor DOM", () => {
    const { editor } = buildEditor(
      [],
      `<figure data-trix-attachment='{"contentType":"image/png"}' data-trix-serialize="false"></figure>`
    );
    expect(hasPendingAttachments(editor)).toBe(true);
  });

  it("is false for non-Trix elements", () => {
    expect(hasPendingAttachments(document.createElement("textarea"))).toBe(false);
    expect(hasPendingAttachments(null)).toBe(false);
  });
});

describe("buildTrimmedSubmission", () => {
  it("flags hasPendingUploads while an attachment is uploading", () => {
    const { form, editor } = buildEditor([
      attachment({}, { file: png, pending: true }),
    ]);
    const result = buildTrimmedSubmission({ form, contentElement: editor });
    expect(result.hasPendingUploads).toBe(true);
  });

  it("does not flag hasPendingUploads once uploads finished", () => {
    const { form, editor } = buildEditor([
      attachment({ url: "/uploads/abc" }, { file: png, pending: false }),
    ]);
    (form.querySelector("input") as HTMLInputElement).value = "<div>Look</div>";
    const result = buildTrimmedSubmission({ form, contentElement: editor });
    expect(result.hasPendingUploads).toBe(false);
    expect(result.trimmedHtml).toBe("<div>Look</div>");
  });
});
