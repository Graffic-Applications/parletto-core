/**
 * Comments on a channel document's text: anchors counted like the server,
 * highlights in the body, the Comment button on a selection, and the
 * panel's post, reply, resolve and delete.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { DocumentBody } from "../../../app/javascript/react/components/documents/DocumentBody";
import { DocumentCommentsPanel } from "../../../app/javascript/react/components/documents/DocumentCommentsPanel";
import {
  anchorOfRange,
  highlightRange,
} from "../../../app/javascript/react/lib/utils/documentAnchors";
import { documentCommentsService } from "../../../app/javascript/react/lib/services/documentComments";
import type { DocumentCommentThread } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../../app/javascript/react/lib/services/documentComments", () => ({
  documentCommentsService: {
    create: jest.fn(),
    reply: jest.fn(),
    setResolved: jest.fn(),
    deleteComment: jest.fn(),
  },
}));
const service = documentCommentsService as jest.Mocked<typeof documentCommentsService>;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (element: React.ReactElement) => act(() => root.render(element));
const flush = () => act(async () => {});
const click = (element: Element) =>
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
const button = (name: string) => {
  const found = Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name
  );
  if (!found) throw new Error(`No button ${name}`);
  return found;
};
const hasButton = (name: RegExp) =>
  Array.from(container.querySelectorAll("button")).some(
    (b) => name.test(b.textContent ?? "") || name.test(b.getAttribute("aria-label") ?? "")
  );
const type = (element: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
const field = (id: string) => container.querySelector<HTMLTextAreaElement>(`#${id}`)!;

const BODY = '<div class="trix-content">\n  <div>We ship <strong>the beta</strong> in May. 🚀 Then June.</div>\n</div>\n';

const thread = (overrides: Partial<DocumentCommentThread> = {}): DocumentCommentThread => ({
  id: 8,
  document_id: 3,
  quoted_text: "the beta in May",
  start_offset: 11,
  end_offset: 26,
  anchored: true,
  resolved: false,
  resolved_at: null,
  resolved_by: null,
  author: { id: 2, name: "Rex Reader" },
  created_at: new Date().toISOString(),
  comments: [
    {
      id: 21,
      body: "Is May realistic?",
      author: { id: 2, name: "Rex Reader" },
      created_at: new Date().toISOString(),
      can_delete: true,
    },
  ],
  ...overrides,
});

describe("document anchors", () => {
  it("counts a selection's offsets in the body's text, UTF-16 like the server", () => {
    const container = document.createElement("div");
    container.innerHTML = BODY;
    const text = container.textContent ?? "";
    const strong = container.querySelector("strong")!.firstChild as Text;
    const range = document.createRange();
    range.setStart(strong, 4);
    const tail = strong.parentElement!.nextSibling as Text;
    range.setEnd(tail, tail.data.indexOf("Then") + 4);

    const anchor = anchorOfRange(container, range)!;
    expect(anchor.quoted_text).toBe("beta in May. 🚀 Then");
    expect(text.slice(anchor.start_offset, anchor.end_offset)).toBe(anchor.quoted_text);
    // The rocket is two code units
    expect(anchor.end_offset - anchor.start_offset).toBe(20);
  });

  it("highlights a range across elements without changing the text", () => {
    const container = document.createElement("div");
    container.innerHTML = BODY;
    const before = container.textContent;

    const marks = highlightRange(container, 11, 26, 8);

    expect(marks.map((mark) => mark.textContent)).toEqual(["the beta", " in May"]);
    expect(marks.every((mark) => mark.dataset.threadId === "8")).toBe(true);
    expect(container.textContent).toBe(before);
  });
});

describe("DocumentBody", () => {
  it("highlights the open threads whose text is there, and a click opens the thread", () => {
    const onSelectThread = jest.fn();
    render(
      <DocumentBody
        html={BODY}
        threads={[thread(), thread({ id: 9, resolved: true }), thread({ id: 10, anchored: false })]}
        activeThreadId={8}
        onSelectThread={onSelectThread}
      />
    );

    const marks = document.querySelectorAll("mark.document-comment-highlight");
    expect(Array.from(marks).map((mark) => mark.textContent)).toEqual(["the beta", " in May"]);
    expect(marks[0].classList.contains("is-active")).toBe(true);
    click(marks[1]);
    expect(onSelectThread).toHaveBeenCalledWith(8);
  });

  it("offers Comment on selected text and hands over its anchor", async () => {
    // jsdom has no layout
    Range.prototype.getBoundingClientRect = () => new DOMRect(40, 100, 60, 18);
    const onComment = jest.fn();
    render(
      <DocumentBody html={BODY} threads={[]} activeThreadId={null} onSelectThread={jest.fn()} onComment={onComment} />
    );
    const body = container.querySelector("[data-testid=document-body]")!;
    const text = body.querySelector("strong")!.firstChild as Text;
    const range = document.createRange();
    range.selectNodeContents(text);
    act(() => {
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });

    click(document.querySelector("[data-testid=document-comment-button]")!);
    expect(onComment).toHaveBeenCalledWith({ quoted_text: "the beta", start_offset: 11, end_offset: 19 });
  });
});

describe("DocumentCommentsPanel", () => {
  const props = {
    channelId: 5,
    documentId: 3,
    isLoading: false,
    readOnly: false,
    showResolved: false,
    onShowResolvedChange: jest.fn(),
    activeThreadId: null,
    onActivate: jest.fn(),
    draft: null,
    onDraftDone: jest.fn(),
    onChanged: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  it("posts a comment on the selected text and opens its thread", async () => {
    service.create.mockResolvedValue({ success: true, thread: thread({ id: 12 }) });
    const draft = { quoted_text: "the beta", start_offset: 11, end_offset: 19 };
    render(<DocumentCommentsPanel {...props} threads={[]} draft={draft} />);

    type(field("new-comment-3"), " Why May? ");
    click(button("Comment"));
    await flush();

    expect(props.onActivate).toHaveBeenCalledWith(12);
    expect(service.create).toHaveBeenCalledWith(5, 3, draft, "Why May?");
    expect(props.onDraftDone).toHaveBeenCalled();
    expect(props.onChanged).toHaveBeenCalled();
  });

  it("replies in the open thread, resolves it and deletes a comment", async () => {
    service.reply.mockResolvedValue({ success: true, thread: thread() });
    service.setResolved.mockResolvedValue({ success: true, thread: thread({ resolved: true }) });
    service.deleteComment.mockResolvedValue({ success: true, thread_deleted: true });
    render(<DocumentCommentsPanel {...props} threads={[thread()]} activeThreadId={8} />);

    type(field("reply-8"), "Yes");
    click(button("Reply"));
    await flush();
    expect(service.reply).toHaveBeenCalledWith(5, 3, 8, "Yes");

    click(button("Resolve"));
    await flush();
    expect(service.setResolved).toHaveBeenCalledWith(5, 3, 8, true);

    click(button("Delete comment"));
    await flush();
    expect(service.deleteComment).toHaveBeenCalledWith(5, 3, 8, 21);
    expect(props.onChanged).toHaveBeenCalledTimes(3);
  });

  it("marks a thread whose text was changed, shows resolved ones on request, and is read-only when asked", () => {
    render(
      <DocumentCommentsPanel
        {...props}
        readOnly
        threads={[thread({ anchored: false, resolved: true, resolved_by: { id: 1, name: "Ada Author" } })]}
      />
    );

    expect(container.querySelector("[data-testid=comment-text-changed]")!.textContent).toBe("Original text changed");
    expect(container.textContent).toContain("Resolved by Ada Author");
    expect(hasButton(/Reopen|Delete comment/)).toBe(false);
    click(container.querySelector("input[type=checkbox]")!);
    expect(props.onShowResolvedChange).toHaveBeenCalledWith(true);
  });
});
