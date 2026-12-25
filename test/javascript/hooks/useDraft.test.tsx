/**
 * GH #15: unsent composer content is autosaved to localStorage,
 * restored on mount and cleared after a successful send.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  DRAFT_SAVE_DELAY_MS,
  draftKey,
  readDraft,
  serializeDraft,
  writeDraft,
  useDraft,
  UseDraftReturn,
} from "../../../app/javascript/react/lib/hooks/useDraft";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeTrix = HTMLElement & {
  value: string;
  editor: {
    loadHTML: (html: string) => void;
    getDocument: () => { toString: () => string; getLength: () => number };
    setSelectedRange: jest.Mock;
  };
};

/** Minimal stand-in for a Trix editor: loadHTML updates value and fires trix-change. */
function attachFakeTrix(el: HTMLElement, initialHtml = "") {
  const fake = el as FakeTrix;
  if (fake.editor) return;
  fake.value = initialHtml;
  const text = () => {
    const div = document.createElement("div");
    div.innerHTML = fake.value;
    return `${div.textContent ?? ""}\n`;
  };
  fake.editor = {
    loadHTML: (html: string) => {
      fake.value = html;
      fake.dispatchEvent(new Event("trix-change", { bubbles: true }));
    },
    getDocument: () => ({ toString: text, getLength: () => text().length }),
    setSelectedRange: jest.fn(),
  };
}

const type = (editor: FakeTrix, html: string) => {
  act(() => editor.editor.loadHTML(html));
};

describe("useDraft", () => {
  const KEY = draftKey(5, 1, "channel", 7);
  let container: HTMLDivElement;
  let root: Root;
  let api: UseDraftReturn;

  const Harness = ({ draftId, channelId }: { draftId: string | null; channelId?: number }) => {
    const formRef = useRef<HTMLFormElement>(null);
    api = useDraft(draftId, formRef, channelId);
    return (
      <form ref={formRef}>
        <trix-editor tabIndex={0} ref={(el) => el && attachFakeTrix(el)} />
      </form>
    );
  };

  const render = (draftId: string | null = KEY) =>
    act(() => root.render(<Harness draftId={draftId} />));

  const editor = () => container.querySelector("trix-editor") as FakeTrix;

  beforeEach(() => {
    jest.useFakeTimers();
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("builds keys per user, organization and channel or thread", () => {
    expect(draftKey(5, 3, "channel", 42)).toBe("draft:5:3:channel:42");
    expect(draftKey(5, 3, "thread", 9)).toBe("draft:5:3:thread:9");
  });

  it("saves the editor HTML after the debounce delay", () => {
    render();
    type(editor(), "<div>Hel</div>");
    type(editor(), "<div>Hello</div>");

    act(() => jest.advanceTimersByTime(DRAFT_SAVE_DELAY_MS - 1));
    expect(window.localStorage.getItem(KEY)).toBeNull();

    act(() => jest.advanceTimersByTime(1));
    expect(readDraft(KEY)).toBe("<div>Hello</div>");
  });

  it("restores a saved draft into the editor on mount", () => {
    window.localStorage.setItem(KEY, "<div>Unsent</div>");
    render();

    expect(editor().value).toBe("<div>Unsent</div>");
    expect(editor().editor.setSelectedRange).toHaveBeenCalled();
  });

  it("puts the caret after the restored text, before Trix's trailing newline", () => {
    const focus = jest.spyOn(HTMLElement.prototype, "focus");
    window.localStorage.setItem(KEY, "<div>Unsent</div>");
    render();

    // "Unsent\n" has length 7; the end of the text is offset 6
    expect(editor().editor.setSelectedRange).toHaveBeenLastCalledWith([6, 6]);
    // Focused before the range is set, so the browser doesn't move the caret
    expect(focus.mock.invocationCallOrder[0]).toBeLessThan(
      editor().editor.setSelectedRange.mock.invocationCallOrder[0]
    );
    focus.mockRestore();
  });

  it("restores a draft on a phone without focusing the editor", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    const focus = jest.spyOn(HTMLElement.prototype, "focus");
    window.localStorage.setItem(KEY, "<div>Unsent</div>");

    try {
      render();

      // Focus would pop the keyboard over the messages
      expect(editor().value).toBe("<div>Unsent</div>");
      expect(focus).not.toHaveBeenCalled();
      expect(editor().editor.setSelectedRange).not.toHaveBeenCalled();
    } finally {
      focus.mockRestore();
      window.matchMedia = matchMedia;
    }
  });

  it("removes the draft once the message is sent", () => {
    window.localStorage.setItem(KEY, "<div>Unsent</div>");
    render();

    // useMessageSubmission empties the editor, then onSuccess clears the draft
    act(() => editor().editor.loadHTML(""));
    act(() => api.clearDraft());

    expect(window.localStorage.getItem(KEY)).toBeNull();
    act(() => jest.runAllTimers());
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("removes the draft when the editor is emptied", () => {
    render();
    type(editor(), "<div>Hi</div>");
    act(() => jest.runAllTimers());
    type(editor(), "<div><br></div>");
    act(() => jest.runAllTimers());

    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("flushes a pending save when the page is hidden", () => {
    render();
    type(editor(), "<div>Reloading</div>");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    expect(readDraft(KEY)).toBe("<div>Reloading</div>");
  });

  it("keeps drafts separate when switching channels", () => {
    const other = draftKey(5, 1, "channel", 8);
    window.localStorage.setItem(other, "<div>For channel 8</div>");
    render();
    type(editor(), "<div>For channel 7</div>");

    render(other);
    expect(readDraft(KEY)).toBe("<div>For channel 7</div>");
    expect(editor().value).toBe("<div>For channel 8</div>");

    render(KEY);
    expect(editor().value).toBe("<div>For channel 7</div>");
  });

  it("keeps a thread draft's channel, so the Drafts page can open it", () => {
    const threadKey = draftKey(5, 1, "thread", 30);
    act(() => root.render(<Harness draftId={threadKey} channelId={7} />));
    type(editor(), "<div>Reply</div>");
    act(() => jest.runAllTimers());

    expect(JSON.parse(window.localStorage.getItem(threadKey)!)).toMatchObject({
      html: "<div>Reply</div>",
      channelId: 7,
    });
  });

  it("flushes a pending save when the editor loses focus", () => {
    render();
    type(editor(), "<div>Switching apps</div>");
    act(() => {
      editor().dispatchEvent(new Event("blur"));
    });

    expect(readDraft(KEY)).toBe("<div>Switching apps</div>");
  });

  // PCORE-716: saving what is about to be sent raced the send, and the
  // save's echo from the server put the message back in the composer
  it("doesn't save on losing focus to the send button", () => {
    render();
    const sendButton = document.createElement("button");
    sendButton.setAttribute("data-trix-send-button", "true");
    container.querySelector("form")!.appendChild(sendButton);
    type(editor(), "<div>Sent with the button</div>");
    act(() => {
      editor().dispatchEvent(
        new FocusEvent("blur", { relatedTarget: sendButton })
      );
    });

    expect(window.localStorage.getItem(KEY)).toBeNull();

    // The send clears the editor and removes the draft
    type(editor(), "");
    act(() => api.clearDraft());
    act(() => jest.advanceTimersByTime(DRAFT_SAVE_DELAY_MS));
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  describe("a draft from another device", () => {
    const remote = (html: string) =>
      act(() => writeDraft(KEY, html, 7, { remote: true }));

    it("loads into an empty editor without being sent back", () => {
      render();
      remote("<div>From my phone</div>");

      expect(editor().value).toBe("<div>From my phone</div>");
      act(() => jest.runAllTimers());
      expect(JSON.parse(window.localStorage.getItem(KEY)!)).toMatchObject({
        html: "<div>From my phone</div>",
        synced: true,
      });
    });

    it("never replaces typing that isn't saved yet", () => {
      render();
      act(() => editor().focus());
      type(editor(), "<div>Still typ</div>");
      remote("<div>From my phone</div>");

      expect(editor().value).toBe("<div>Still typ</div>");
      act(() => jest.runAllTimers());
      expect(readDraft(KEY)).toBe("<div>Still typ</div>");
    });

    it("replaces saved text, and a removal empties it (sent elsewhere)", () => {
      render();
      act(() => editor().focus());
      type(editor(), "<div>Saved</div>");
      act(() => jest.runAllTimers());

      remote("<div>Edited on the desktop</div>");
      expect(editor().value).toBe("<div>Edited on the desktop</div>");

      remote("");
      expect(editor().value).toBe("");
      act(() => jest.runAllTimers());
      expect(window.localStorage.getItem(KEY)).toBeNull();
    });

    it("leaves other composers alone", () => {
      render();
      act(() =>
        writeDraft(draftKey(5, 1, "channel", 8), "<div>Elsewhere</div>", 8, {
          remote: true,
        })
      );

      expect(editor().value).toBe("");
    });
  });

  it("does nothing with a null key", () => {
    window.localStorage.setItem(KEY, "<div>Unsent</div>");
    render(null);
    type(editor(), "<div>Typed</div>");
    act(() => jest.runAllTimers());

    expect(editor().value).toBe("<div>Typed</div>");
    expect(window.localStorage.getItem(KEY)).toBe("<div>Unsent</div>");
  });
});

describe("serializeDraft", () => {
  it("drops attachments, keeping the text", () => {
    const html =
      '<div>Look<figure data-trix-attachment="{}"><img src="blob:x"></figure></div>';
    expect(serializeDraft(html)).toBe("<div>Look</div>");
  });

  it("returns an empty string when only attachments or whitespace remain", () => {
    expect(serializeDraft('<div><figure data-trix-attachment="{}"></figure></div>')).toBe("");
    expect(serializeDraft("<div>&nbsp;<br></div>")).toBe("");
  });
});
