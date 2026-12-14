/**
 * PCORE-614: GIFs, stickers and images from Gboard (and any paste or drop of
 * an image) go into the composer as attachments, while text from the keyboard
 * stays Trix's.
 */
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

import { toast } from "sonner";
import {
  KEYBOARD_IMAGE_EVENT,
  attachRichContentListener,
  fileFromBase64,
  richContentOf,
} from "../../../app/javascript/react/lib/utils/trixRichContent";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const GIF_BYTES = "GIF89a\x01\x00\x01\x00";

function gif(name = "") {
  return new File([GIF_BYTES], name, { type: "image/gif" });
}

/** A DataTransfer stand-in: jsdom has none. */
function transfer(data: Record<string, string>, files: File[] = []) {
  const types = Object.keys(data);
  if (files.length) types.push("Files");
  return {
    types,
    files,
    items: files.map((file) => ({ kind: "file", getAsFile: () => file })),
    getData: (type: string) => data[type] || "",
  } as unknown as DataTransfer;
}

function editorElement() {
  const inserted: File[][] = [];
  const element = document.createElement("trix-editor") as TrixEditorElement;
  Object.assign(element, {
    editor: {
      insertFiles: (files: File[]) => inserted.push(Array.from(files)),
    },
  });
  document.body.appendChild(element);
  return { element, inserted };
}

function withTransfer<T extends Event>(event: T, key: string, value: DataTransfer) {
  Object.defineProperty(event, key, { value });
  return event;
}

const paste = (value: DataTransfer) =>
  withTransfer(new Event("paste", { cancelable: true }), "clipboardData", value);

function beforeInput(inputType: string, value: DataTransfer) {
  const event = new Event("beforeinput", { cancelable: true });
  Object.defineProperty(event, "inputType", { value: inputType });
  return withTransfer(event, "dataTransfer", value);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = "";
  jest.clearAllMocks();
});

describe("richContentOf", () => {
  it("takes a file", () => {
    const file = gif("tenor.gif");
    expect(richContentOf(transfer({}, [file]))).toEqual({
      kind: "files",
      files: [file],
    });
  });

  it("takes a file that comes with HTML or a link to it", () => {
    const file = gif();
    const value = transfer(
      {
        "text/html": '<img src="https://media.tenor.com/a/tenor.gif">',
        "text/plain": "https://media.tenor.com/a/tenor.gif",
      },
      [file]
    );
    expect(richContentOf(value)).toEqual({ kind: "files", files: [file] });
  });

  it("takes the image of HTML with only an <img>", () => {
    expect(
      richContentOf(
        transfer({
          "text/html": '<meta charset="utf-8"><img src="https://media.tenor.com/b.gif" alt="">',
        })
      )
    ).toEqual({ kind: "images", urls: ["https://media.tenor.com/b.gif"] });
  });

  it("leaves text to Trix", () => {
    expect(richContentOf(transfer({ "text/plain": "hello @ann" }))).toBeNull();
    // A voice typing or autocorrect replacement
    expect(richContentOf(transfer({ "text/plain": "their" }))).toBeNull();
    // A link on its own
    expect(
      richContentOf(transfer({ "text/plain": "https://example.com" }))
    ).toBeNull();
    expect(richContentOf(null)).toBeNull();
  });

  it("leaves text with a picture of it (an Office paste) to Trix", () => {
    const value = transfer(
      { "text/html": "<p>Quarterly numbers</p>", "text/plain": "Quarterly numbers" },
      [new File(["png"], "image.png", { type: "image/png" })]
    );
    expect(richContentOf(value)).toBeNull();
  });

  it("leaves HTML with words and an image to Trix", () => {
    expect(
      richContentOf(
        transfer({ "text/html": '<p>Look <img src="https://x.test/a.png"></p>' })
      )
    ).toBeNull();
  });

  it("ignores images it can't load", () => {
    expect(
      richContentOf(transfer({ "text/html": '<img src="content://gboard/1">' }))
    ).toBeNull();
  });

  it("leaves Trix's own drags and copies alone", () => {
    expect(
      richContentOf(
        transfer({ "application/x-trix-document": "{}" }, [gif("a.gif")])
      )
    ).toBeNull();
  });
});

describe("attachRichContentListener", () => {
  it("attaches a pasted GIF and keeps the paste from Trix", () => {
    const { element, inserted } = editorElement();
    const trix = jest.fn();
    attachRichContentListener(element);
    element.addEventListener("paste", trix);

    const event = paste(transfer({}, [gif()]));
    element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(trix).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(1);
    expect(inserted[0][0].type).toBe("image/gif");
    // Named, so the attachment and upload have one
    expect(inserted[0][0].name).toMatch(/^pasted-image-\d+\.gif$/);
  });

  it("attaches a file a beforeinput carries (insertReplacementText too)", () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element);

    for (const type of ["insertFromPaste", "insertReplacementText"]) {
      const event = beforeInput(type, transfer({}, [gif("sticker.gif")]));
      element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(inserted.map((files) => files[0].name)).toEqual([
      "sticker.gif",
      "sticker.gif",
    ]);
  });

  it("leaves text input to Trix", () => {
    const { element, inserted } = editorElement();
    const trix = jest.fn();
    attachRichContentListener(element);
    element.addEventListener("beforeinput", trix);

    const replacement = beforeInput(
      "insertReplacementText",
      transfer({ "text/plain": "there" })
    );
    element.dispatchEvent(replacement);
    const pasted = paste(transfer({ "text/plain": "hello world" }));
    element.dispatchEvent(pasted);

    expect(replacement.defaultPrevented).toBe(false);
    expect(pasted.defaultPrevented).toBe(false);
    expect(trix).toHaveBeenCalledTimes(1);
    expect(inserted).toHaveLength(0);
  });

  it("downloads an <img> URL and attaches the file", async () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob([GIF_BYTES], { type: "image/gif" }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const event = paste(
      transfer({ "text/html": '<img src="https://media.tenor.com/x/cat.gif?y=1">' })
    );
    element.dispatchEvent(event);
    await flush();

    expect(event.defaultPrevented).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://media.tenor.com/x/cat.gif?y=1",
      { credentials: "omit" }
    );
    expect(inserted[0][0].name).toBe("cat.gif");
    expect(inserted[0][0].type).toBe("image/gif");
  });

  it("says so when an <img> URL can't be loaded", async () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element);
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError("CORS")) as unknown as typeof fetch;

    element.dispatchEvent(
      paste(transfer({ "text/html": '<img src="https://x.test/a.gif">' }))
    );
    await flush();

    expect(inserted).toHaveLength(0);
    expect(toast.error).toHaveBeenCalled();
  });

  it("takes an image dragged from a page, not dropped files", () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element);
    global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;

    const files = withTransfer(
      new Event("drop", { cancelable: true }),
      "dataTransfer",
      transfer({}, [gif("a.gif")])
    );
    element.dispatchEvent(files);
    expect(files.defaultPrevented).toBe(false); // Trix drops it where it lands

    const image = withTransfer(
      new Event("drop", { cancelable: true }),
      "dataTransfer",
      transfer({ "text/html": '<img src="https://x.test/a.gif">' })
    );
    element.dispatchEvent(image);
    expect(image.defaultPrevented).toBe(true);
    expect(inserted).toHaveLength(0);
  });

  it("stops listening on cleanup", () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element)();
    element.dispatchEvent(paste(transfer({}, [gif()])));
    expect(inserted).toHaveLength(0);
  });
});

describe("keyboard images from the Android app", () => {
  const send = (detail: object) =>
    window.dispatchEvent(new CustomEvent(KEYBOARD_IMAGE_EVENT, { detail }));
  const data = btoa(GIF_BYTES);

  it("go in the focused composer", () => {
    const { element, inserted } = editorElement();
    element.tabIndex = 0;
    attachRichContentListener(element);
    element.focus();

    send({ mimeType: "image/gif", data });

    expect(inserted).toHaveLength(1);
    expect(inserted[0][0].type).toBe("image/gif");
    expect(inserted[0][0].size).toBe(GIF_BYTES.length);
  });

  it("are refused with a message outside a composer", () => {
    const { element, inserted } = editorElement();
    attachRichContentListener(element);
    (document.activeElement as HTMLElement | null)?.blur();

    send({ mimeType: "image/gif", data });

    expect(inserted).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith(
      "Images from the keyboard can only go in a message."
    );
  });

  it("report an image the app couldn't read", () => {
    const { element, inserted } = editorElement();
    element.tabIndex = 0;
    attachRichContentListener(element);
    element.focus();

    send({ error: "too-large" });

    expect(inserted).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith("That image is too large to send.");
  });

  it("decode to a named file", () => {
    const file = fileFromBase64(btoa("RIFF....WEBP"), "image/webp");
    expect(file.type).toBe("image/webp");
    expect(file.name).toMatch(/\.webp$/);
  });
});
