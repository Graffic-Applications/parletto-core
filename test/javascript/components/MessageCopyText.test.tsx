/**
 * "Copy text" in the message menu copies the message's text as it reads,
 * line breaks kept, without markup or attachments.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { messagePlainText } from "../../../app/javascript/react/lib/utils/messagePlainText";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello <strong>there</strong><br>second line</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("Copy text", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = jest.fn();

  const renderInChannel = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="/organizations/:organizationId/channels/:id" element={element} />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const copyButton = () =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Copy text"
    );

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("copies the plain text of a message, line breaks kept", async () => {
    renderInChannel(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith("Hello there\nsecond line");
    expect(toast.success).toHaveBeenCalledWith("Text copied");
  });

  it("copies a thread reply's text", async () => {
    renderInChannel(
      <MessageContextMenu
        message={message({ id: 15, thread_root_id: 12, content: "<div>A reply</div>" })}
        inThreadPanel
      />
    );
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith("A reply");
  });

  it("offers Copy text in the mobile bottom sheet too", async () => {
    renderInChannel(<MessageBottomSheet message={message()} isOpen onClose={jest.fn()} />);
    await flush();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith("Hello there\nsecond line");
  });

  it("falls back to execCommand when the clipboard API is missing", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    let copied: string | undefined;
    const execCommand = jest.fn(() => {
      copied = document.querySelector("textarea")?.value;
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      renderInChannel(<MessageContextMenu message={message()} />);
      await openMoreMenu();

      await act(async () => copyButton()!.click());

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(copied).toBe("Hello there\nsecond line");
      expect(toast.success).toHaveBeenCalledWith("Text copied");
      expect(document.querySelector("textarea")).toBeNull();
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });

  it("says so when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderInChannel(<MessageContextMenu message={message()} />);
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(toast.error).toHaveBeenCalledWith("Couldn't copy the text");
  });

  it("has no Copy text for a deleted message or one with only attachments", async () => {
    renderInChannel(<MessageContextMenu message={message({ deleted: true })} />);
    await openMoreMenu();
    expect(copyButton()).toBeUndefined();

    renderInChannel(
      <MessageContextMenu
        message={message({
          content: '<div><figure class="attachment"><img src="/x.png"><figcaption>x.png</figcaption></figure></div>',
        })}
      />
    );
    await openMoreMenu();
    expect(copyButton()).toBeUndefined();
  });
});

describe("messagePlainText", () => {
  it("keeps paragraphs, blank lines, lists and mentions as they read", () => {
    expect(
      messagePlainText(
        '<div>Hi <span class="mention">@Bea</span>,<br><br>the plan:</div>' +
          "<ul>\n<li>one</li>\n<li>two</li>\n</ul><ol><li>first</li><li>second</li></ol>" +
          "<pre>  indented\n  code</pre><div>a &amp; b &lt;tag&gt;</div>"
      )
    ).toBe(
      "Hi @Bea,\n\nthe plan:\n- one\n- two\n1. first\n2. second\n  indented\n  code\na & b <tag>"
    );
  });

  it("never runs what it parses", () => {
    const onerror = jest.fn();
    (window as unknown as { pwned: jest.Mock }).pwned = onerror;
    messagePlainText('<img src="x" onerror="window.pwned()"><div>ok</div>');
    expect(onerror).not.toHaveBeenCalled();
  });
});
