/**
 * Trix previews a new image twice: from the file (a blob: URL) and, once the
 * upload sets its url, from the server, whose preload revokes the blob.
 * Whichever preload finished last set the preview, so a file preload that
 * finished after the server's left a broken image (PCORE-706).
 *
 * Runs the real Trix and the real upload hook; the image loads are faked so
 * the test decides their order.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useTrixFileUpload } from "../../../app/javascript/react/lib/hooks/useTrixFileUpload";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("sonner", () => ({ toast: { error: jest.fn(), info: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BLOB_URL = "blob:http://localhost/file-1";
const SERVER_URL = "/uploads/a.png";

class FakeXHR {
  static last: FakeXHR | null = null;
  upload = { addEventListener: () => {} };
  status = 0;
  responseText = "";
  private listeners: Record<string, () => void> = {};
  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  open() {}
  setRequestHeader() {}
  send() {
    FakeXHR.last = this;
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.listeners.load();
  }
}

/** Trix's image preloads; a test loads each one when it chooses. */
class FakePreloadImage {
  static all: FakePreloadImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 40;
  naturalHeight = 30;
  width = 0;
  height = 0;
  src = "";
  constructor() {
    FakePreloadImage.all.push(this);
  }
  static load(url: string) {
    const image = FakePreloadImage.all.find((i) => i.src === url);
    if (!image) throw new Error(`no preload of ${url}`);
    image.onload!();
  }
}

function Composer() {
  const editorRef = useRef<TrixEditorElement | null>(null);
  useTrixFileUpload({
    editorRef,
    uploadUrl: "/organizations/1/files",
    deleteUrl: "/organizations/1/files/__BLOB_ID__",
  });
  return <trix-editor ref={editorRef as unknown as React.Ref<HTMLElement>} />;
}

describe("useTrixFileUpload image preview", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalXHR = global.XMLHttpRequest;
  const originalImage = window.Image;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let revoked: string[];

  const editor = () => container.querySelector("trix-editor") as TrixEditorElement;
  const previewSrc = () => container.querySelector("trix-editor img")!.getAttribute("src");

  /** Lets the preload promises' then() callbacks run. */
  const settle = async () => {
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
  };

  const attachAndUpload = async () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    act(() => {
      editor().editor!.insertFile(file);
    });
    act(() => {
      FakeXHR.last!.respond(201, { success: true, url: SERVER_URL, blob_id: 7, sgid: "sg" });
    });
    await settle();
  };

  beforeEach(async () => {
    FakePreloadImage.all = [];
    revoked = [];
    window.Image = FakePreloadImage as unknown as typeof Image;
    URL.createObjectURL = () => BLOB_URL;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };
    global.XMLHttpRequest = FakeXHR as unknown as typeof XMLHttpRequest;
    // Unmounting deletes the upload left in the editor
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Composer />));
    // Trix sets up its editor once the element is connected
    await customElements.whenDefined("trix-editor");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.Image = originalImage;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    global.XMLHttpRequest = originalXHR;
  });

  it("ends on the server URL when the file preload finishes after the server's", async () => {
    await attachAndUpload();

    FakePreloadImage.load(SERVER_URL);
    await settle();
    expect(revoked).toEqual([BLOB_URL]);

    FakePreloadImage.load(BLOB_URL);
    await settle();

    expect(previewSrc()).toBe(SERVER_URL);
  });

  it("ends on the server URL when the file preload finishes first", async () => {
    await attachAndUpload();

    FakePreloadImage.load(BLOB_URL);
    await settle();
    FakePreloadImage.load(SERVER_URL);
    await settle();

    expect(previewSrc()).toBe(SERVER_URL);
  });

  it("shows the file while it uploads", async () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    act(() => {
      editor().editor!.insertFile(file);
    });
    FakePreloadImage.load(BLOB_URL);
    await settle();

    expect(previewSrc()).toBe(BLOB_URL);
  });
});
