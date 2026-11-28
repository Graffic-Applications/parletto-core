/**
 * PCORE-561: pasted and editor HTML is parsed in an inert document, so an
 * `<img onerror>` from the clipboard can't run in the app's origin
 * (CodeQL js/xss #37/#38, js/xss-through-dom #40–#43).
 */
import { serializeDraft } from "../../../app/javascript/react/lib/hooks/useDraft";
import { parseHtmlInert } from "../../../app/javascript/react/lib/utils/inertHtml";
import {
  buildTrimmedSubmission,
  trimTrixHtml,
} from "../../../app/javascript/react/lib/utils/messageSubmission";
import { handlePaste } from "../../../app/javascript/react/lib/utils/trixPasteHandler";
import { draftText } from "../../../app/javascript/react/lib/utils/drafts";
import {
  meHtml,
  shrugHtml,
  stripLeadingText,
} from "../../../app/javascript/react/lib/utils/slashCommands";
import { PAYLOAD, Pwned, trackParsedHtml } from "../support/trackParsedHtml";

function fakeEditor(text: string) {
  let selection: [number, number] = [0, text.length];
  const links: Array<{ range: [number, number]; href: string }> = [];
  const editor = {
    getDocument: () => ({ toString: () => `${text}\n` }),
    getSelectedRange: () => selection,
    setSelectedRange: (range: [number, number]) => {
      selection = range;
    },
    activateAttribute: (attribute: string, value: string) => {
      if (attribute === "href") links.push({ range: selection, href: value });
    },
  };
  const element = document.createElement("trix-editor");
  Object.assign(element, { editor });
  return { element, links };
}

function pasteEvent(plain: string, html: string) {
  const event = new Event("paste", { cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) =>
        type === "text/plain" ? plain : type === "text/html" ? html : "",
    },
  });
  return event;
}

beforeEach(() => {
  delete (window as Pwned).__pwned;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("the tracking harness", () => {
  it("fires the handler of an image parsed by a live div", () => {
    const tracker = trackParsedHtml();
    document.createElement("div").innerHTML = PAYLOAD;
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBe(1);
  });
});

describe("parseHtmlInert", () => {
  it("returns a body with no browsing context", () => {
    const body = parseHtmlInert(PAYLOAD);

    expect(body.ownerDocument).not.toBe(document);
    expect(body.ownerDocument.defaultView).toBeNull();
    body.querySelector("img")!.dispatchEvent(new Event("error"));
    expect((window as Pwned).__pwned).toBeUndefined();
  });

  it("parses like a div's innerHTML", () => {
    const html =
      '<meta charset="utf-8"><!--x--> <style>p{}</style><p>a<table><tr><td>b</td></tr></table>';
    const div = document.createElement("div");
    div.innerHTML = html;

    expect(parseHtmlInert(html).innerHTML).toBe(div.innerHTML);
  });

  it("resolves relative links against the page", () => {
    const link = parseHtmlInert('<a href="/channels/1">c</a>').querySelector(
      "a"
    )!;

    expect(link.href).toBe(new URL("/channels/1", document.baseURI).href);
  });
});

describe("handlePaste with clipboard HTML over a selection", () => {
  it("extracts the link without running the clipboard's markup", () => {
    const tracker = trackParsedHtml();
    const { element, links } = fakeEditor("click here");
    const event = pasteEvent("", PAYLOAD);
    handlePaste(event, element);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(event.defaultPrevented).toBe(true);
    expect(links).toEqual([{ range: [0, 10], href: "https://e.com/" }]);
  });

  it("never parses into the live document, so images aren't fetched", () => {
    const tracker = trackParsedHtml();
    const { element } = fakeEditor("click here");
    handlePaste(pasteEvent("", '<img src="https://evil.example/x.png">'), element);

    expect(tracker.createSpy).not.toHaveBeenCalledWith("div");
    expect(tracker.images()).toHaveLength(1);
    tracker.images().forEach((img) => {
      expect(img.ownerDocument.defaultView).toBeNull();
    });
  });

  it("still falls back to the HTML's text", () => {
    const { element, links } = fakeEditor("click here");
    handlePaste(
      pasteEvent("", '<img src=x onerror="window.__pwned=1"><b>e.com/x</b>'),
      element
    );

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(links).toEqual([{ range: [0, 10], href: "https://e.com/x" }]);
  });
});

describe("editor HTML", () => {
  it("trimTrixHtml parses inertly and still trims", () => {
    const tracker = trackParsedHtml();
    const html = `<div>Hi${PAYLOAD}<!--block--><br><br></div>`;
    const trimmed = trimTrixHtml(html);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalledWith("div");
    expect(trimmed).toBe(
      '<div>Hi<img src="x" onerror="window.__pwned=1"><a href="https://e.com">e</a></div>'
    );
  });

  it("serializeDraft parses inertly and keeps the markup", () => {
    const tracker = trackParsedHtml();
    const draft = serializeDraft(`<div>Hi${PAYLOAD}</div>`);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalledWith("div");
    expect(draft).toBe(
      '<div>Hi<img src="x" onerror="window.__pwned=1"><a href="https://e.com">e</a></div>'
    );
  });

  it("buildTrimmedSubmission parses inertly", () => {
    const form = document.createElement("form");
    form.innerHTML = '<input type="hidden" name="message[content]">';
    form.querySelector("input")!.value = `<div>${PAYLOAD}</div>`;
    const tracker = trackParsedHtml();
    const { isBlank, trimmedHtml } = buildTrimmedSubmission({ form });
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalledWith("div");
    expect(isBlank).toBe(false);
    expect(trimmedHtml).toBe(`<div>${PAYLOAD}</div>`);
  });
});

// PCORE-562: the remaining live-div parses
describe("stored draft HTML", () => {
  it("draftText reads a stored draft's text without running its markup", () => {
    const tracker = trackParsedHtml();
    const text = draftText(`<div>Hi${PAYLOAD}</div><div>there</div>`);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalledWith("div");
    expect(text).toBe("Hie there");
  });
});

describe("slash command HTML", () => {
  const html = `<div>/shrug ok${PAYLOAD}</div>`;

  it("stripLeadingText parses inertly", () => {
    const tracker = trackParsedHtml();
    const stripped = stripLeadingText(html, 7);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalled();
    expect(stripped).toBe(
      '<div>ok<img src="x" onerror="window.__pwned=1"><a href="https://e.com">e</a></div>'
    );
  });

  it("shrugHtml parses inertly", () => {
    const tracker = trackParsedHtml();
    const shrugged = shrugHtml(html, 7);
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalled();
    expect(shrugged).toBe(
      '<div>ok<img src="x" onerror="window.__pwned=1"><a href="https://e.com">e</a> ¯\\_(ツ)_/¯</div>'
    );
  });

  it("shrugHtml adds its block in the parsed document", () => {
    const tracker = trackParsedHtml();

    expect(shrugHtml("/shrug <b>x</b>", 7)).toBe("<b>x</b><div> ¯\\_(ツ)_/¯</div>");
    expect(tracker.createSpy).not.toHaveBeenCalled();
  });

  it("meHtml parses inertly", () => {
    const tracker = trackParsedHtml();
    const me = meHtml(`<div>/me waves${PAYLOAD}</div>`, 4, "Ana");
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.createSpy).not.toHaveBeenCalled();
    expect(me).toBe(
      '<div><em>Ana waves<img src="x" onerror="window.__pwned=1"><a href="https://e.com">e</a></em></div>'
    );
  });
});
