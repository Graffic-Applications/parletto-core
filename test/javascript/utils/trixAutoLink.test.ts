/**
 * GH #16: bare URLs pasted or typed into the composer become links.
 */
import {
  attachAutoLinkListener,
  findUrlBeforeCaret,
  isBareUrl,
  normalizeUrl,
} from "../../../app/javascript/react/lib/utils/trixAutoLink";
import { handlePaste } from "../../../app/javascript/react/lib/utils/trixPasteHandler";

const KAYAK_URL =
  "https://www.kayak.com/hotels/Lisbon,Portugal-c41936/2026-11-03/2026-11-07/2adults?sort=rank_a&fs=stars=4,5";

/** Minimal Trix stand-in that records the text and the href ranges applied. */
function fakeEditor(initialText = "") {
  let text = initialText;
  let selection: [number, number] = [text.length, text.length];
  const links: Array<{ range: [number, number]; href: string }> = [];
  const editor = {
    getDocument: () => ({ toString: () => `${text}\n` }),
    getSelectedRange: () => selection,
    setSelectedRange: (range: [number, number]) => {
      selection = range;
    },
    insertString: (value: string) => {
      text = text.slice(0, selection[0]) + value + text.slice(selection[1]);
      const end = selection[0] + value.length;
      selection = [end, end];
    },
    attributeIsActive: (attribute: string) =>
      attribute === "href" &&
      links.some(
        (link) =>
          link.range[0] <= selection[0] && link.range[1] >= selection[1]
      ),
    activateAttribute: (attribute: string, value: string) => {
      if (attribute === "href") links.push({ range: selection, href: value });
    },
  };
  const element = document.createElement("trix-editor");
  Object.assign(element, { editor });
  return { element, editor, links, text: () => text, selection: () => selection };
}

function pasteEvent(plain: string, html = "") {
  const event = new Event("paste", { cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) =>
        type === "text/plain" ? plain : type === "text/html" ? html : "",
    },
  });
  return event;
}

describe("isBareUrl", () => {
  it.each([
    KAYAK_URL,
    "http://example.com",
    "https://example.com/",
    "https://sub.example.co.uk/a/b?c=d#e",
    "www.example.com",
    "WWW.Example.com/path",
  ])("accepts %s", (url) => {
    expect(isBareUrl(url)).toBe(true);
  });

  it.each([
    "",
    "hello",
    "example.com",
    "e.g. this",
    "https://",
    "https://localhost",
    "ftp://example.com",
    "see https://example.com",
    "https://example.com and more",
    "www.",
  ])("rejects %p", (text) => {
    expect(isBareUrl(text)).toBe(false);
  });
});

describe("normalizeUrl", () => {
  it("keeps URLs that already have a scheme", () => {
    expect(normalizeUrl("http://example.com")).toBe("http://example.com");
    expect(normalizeUrl(KAYAK_URL)).toBe(KAYAK_URL);
  });

  it("adds https:// to www. URLs", () => {
    expect(normalizeUrl("www.example.com")).toBe("https://www.example.com");
  });
});

describe("findUrlBeforeCaret", () => {
  it("finds the URL token ending at the caret", () => {
    const text = "look at https://example.com/x";
    expect(findUrlBeforeCaret(text, text.length)).toEqual({
      range: [8, text.length],
      href: "https://example.com/x",
    });
  });

  it("finds a URL at the start of a line", () => {
    const text = "first\nwww.example.com";
    expect(findUrlBeforeCaret(text, text.length)).toEqual({
      range: [6, text.length],
      href: "https://www.example.com",
    });
  });

  it("leaves trailing sentence punctuation out of the link", () => {
    const text = "see https://example.com/a.";
    expect(findUrlBeforeCaret(text, text.length)?.range).toEqual([4, 25]);
  });

  it("drops an unbalanced closing parenthesis but keeps balanced ones", () => {
    const wrapped = "(https://example.com)";
    expect(findUrlBeforeCaret(wrapped, wrapped.length)?.range).toEqual([1, 20]);
    const wiki = "https://en.wikipedia.org/wiki/Trix_(editor)";
    expect(findUrlBeforeCaret(wiki, wiki.length)?.range).toEqual([0, wiki.length]);
  });

  it("returns null when the token is not a URL", () => {
    expect(findUrlBeforeCaret("hello world", 11)).toBeNull();
    expect(findUrlBeforeCaret("https://example.com ", 20)).toBeNull();
  });
});

describe("handlePaste with nothing selected", () => {
  it("inserts a pasted bare URL as a link", () => {
    const { element, links, text, selection } = fakeEditor("Hotel: ");
    const event = pasteEvent(`${KAYAK_URL}\n`);
    handlePaste(event, element);

    expect(event.defaultPrevented).toBe(true);
    expect(text()).toBe(`Hotel: ${KAYAK_URL}`);
    expect(links).toEqual([
      { range: [7, 7 + KAYAK_URL.length], href: KAYAK_URL },
    ]);
    expect(selection()).toEqual([7 + KAYAK_URL.length, 7 + KAYAK_URL.length]);
  });

  it("leaves other pastes to Trix", () => {
    const { element, links, text } = fakeEditor();
    const event = pasteEvent("some text with https://example.com in it");
    handlePaste(event, element);

    expect(event.defaultPrevented).toBe(false);
    expect(text()).toBe("");
    expect(links).toEqual([]);
  });
});

describe("handlePaste with text selected", () => {
  it("still links the selected text to the pasted URL", () => {
    const { element, editor, links, text } = fakeEditor("my hotel");
    editor.setSelectedRange([3, 8]);
    const event = pasteEvent("https://example.com");
    handlePaste(event, element);

    expect(event.defaultPrevented).toBe(true);
    expect(text()).toBe("my hotel");
    expect(links).toEqual([{ range: [3, 8], href: "https://example.com" }]);
  });
});

describe("attachAutoLinkListener", () => {
  const press = (element: HTMLElement, key: string) => {
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    element.dispatchEvent(event);
    return event;
  };

  it("links a typed URL when a space follows it", () => {
    const { element, links, selection } = fakeEditor("go to www.example.com");
    attachAutoLinkListener(element);
    const event = press(element, " ");

    expect(links).toEqual([
      { range: [6, 21], href: "https://www.example.com" },
    ]);
    expect(selection()).toEqual([21, 21]);
    // The space itself still goes through to Trix.
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores other keys and non-URL words", () => {
    const { element, links } = fakeEditor("https://example.com");
    attachAutoLinkListener(element);
    press(element, "a");
    expect(links).toEqual([]);
    // Enter sends; the message's URLs are linked when shown (PCORE-779)
    press(element, "Enter");
    expect(links).toEqual([]);

    const plain = fakeEditor("just words");
    attachAutoLinkListener(plain.element);
    press(plain.element, " ");
    expect(plain.links).toEqual([]);
  });

  it("does not relink a URL that is already a link", () => {
    const { element, links, selection } = fakeEditor("https://example.com");
    links.push({ range: [0, 19], href: "https://other.example" });
    attachAutoLinkListener(element);
    press(element, " ");

    expect(links).toEqual([{ range: [0, 19], href: "https://other.example" }]);
    expect(selection()).toEqual([19, 19]);
  });
});
