/**
 * Code blocks in a message can be copied on their own (PCORE-908): a Copy
 * button over each <pre> on desktop, "Copy code" in the long-press sheet on
 * a phone. The stored HTML is untouched.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { COPIED_MS } from "../../../app/javascript/react/components/messages/CodeBlockCopy";
import {
  codeBlockLabel,
  messageCodeBlocks,
} from "../../../app/javascript/react/lib/utils/codeBlocks";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

const TWO_BLOCKS =
  "<div>Try this:</div><pre>SELECT 1;\nSELECT 2;\n</pre>" +
  "<div>or</div><pre>puts 1<br>puts 2</pre><pre>\n</pre>";

const message = (content: string): MessageType => ({
  id: 7,
  content,
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
});

describe("code block Copy button", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = jest.fn();

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };

  const copyButtons = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("[data-code-block-copy] button"));

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("puts a button by each code block with text, outside the pre", () => {
    render(<Message message={message(TWO_BLOCKS)} />);

    expect(container.querySelectorAll("pre")).toHaveLength(3);
    expect(copyButtons()).toHaveLength(2);
    container.querySelectorAll("[data-code-block-copy]").forEach((host) => {
      expect(host.closest("pre")).toBeNull();
      expect(host.parentElement!.querySelector(":scope > pre")).not.toBeNull();
    });
    expect(copyButtons()[0].getAttribute("aria-label")).toBe("Copy code");
  });

  it("copies the block's text, line breaks kept, trailing newline dropped", async () => {
    render(<Message message={message(TWO_BLOCKS)} />);

    await act(async () => copyButtons()[0].click());
    expect(writeText).toHaveBeenLastCalledWith("SELECT 1;\nSELECT 2;");

    await act(async () => copyButtons()[1].click());
    expect(writeText).toHaveBeenLastCalledWith("puts 1\nputs 2");
  });

  it("says Copied for a moment, then Copy again", async () => {
    jest.useFakeTimers();
    render(<Message message={message(TWO_BLOCKS)} />);
    const button = copyButtons()[0];

    await act(async () => button.click());
    expect(button.textContent).toBe("Copied");
    expect(button.getAttribute("aria-label")).toBe("Copied");

    act(() => {
      jest.advanceTimersByTime(COPIED_MS);
    });
    expect(button.textContent).toBe("Copy");
  });

  it("says so when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<Message message={message(TWO_BLOCKS)} />);

    await act(async () => copyButtons()[0].click());

    expect(toast.error).toHaveBeenCalledWith("Couldn't copy the code");
    expect(copyButtons()[0].textContent).toBe("Copy");
  });

  it("follows an edit: a new block gets a button, a removed one loses it", () => {
    render(<Message message={message("<pre>one</pre>")} />);
    expect(copyButtons()).toHaveLength(1);

    render(<Message message={message("<pre>one</pre><pre>two</pre>")} />);
    expect(copyButtons()).toHaveLength(2);

    render(<Message message={message("<div>no code</div>")} />);
    expect(copyButtons()).toHaveLength(0);
  });
});

describe("Copy code in the bottom sheet", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = jest.fn();
  let MessageBottomSheet: typeof import("../../../app/javascript/react/components/messages/MessageBottomSheet").MessageBottomSheet;

  beforeAll(() => {
    MessageBottomSheet = jest.requireActual(
      "../../../app/javascript/react/components/messages/MessageBottomSheet"
    ).MessageBottomSheet;
  });

  const renderSheet = async (content: string) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/channels/:id"
              element={<MessageBottomSheet message={message(content)} isOpen onClose={jest.fn()} />}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const button = (label: string) =>
    Array.from(document.querySelectorAll("button")).find((b) => b.textContent === label);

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

  it("copies a message's only code block", async () => {
    await renderSheet("<div>Run:</div><pre>make test\n</pre>");

    await act(async () => button("Copy code")!.click());

    expect(writeText).toHaveBeenCalledWith("make test");
    expect(toast.success).toHaveBeenCalledWith("Code copied");
  });

  it("lists several blocks by their first line and copies the one picked", async () => {
    await renderSheet(TWO_BLOCKS);
    expect(button("SELECT 1;")).toBeUndefined();

    await act(async () => button("Copy code")!.click());
    expect(button("Copy code")!.getAttribute("aria-expanded")).toBe("true");
    expect(button("SELECT 1;")).toBeDefined();

    await act(async () => button("puts 1")!.click());
    expect(writeText).toHaveBeenCalledWith("puts 1\nputs 2");
  });

  it("says so when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await renderSheet("<pre>x</pre>");

    await act(async () => button("Copy code")!.click());

    expect(toast.error).toHaveBeenCalledWith("Couldn't copy the code");
  });

  it("has no Copy code without a code block; Copy text stays", async () => {
    await renderSheet("<div>plain words</div>");

    expect(button("Copy code")).toBeUndefined();
    expect(button("Copy text")).toBeDefined();
  });
});

describe("messageCodeBlocks", () => {
  it("finds each block with text, in order", () => {
    expect(messageCodeBlocks(TWO_BLOCKS)).toEqual(["SELECT 1;\nSELECT 2;", "puts 1\nputs 2"]);
    expect(messageCodeBlocks("<div>none</div>")).toEqual([]);
  });

  it("never runs what it parses", () => {
    const onerror = jest.fn();
    (window as unknown as { pwned: jest.Mock }).pwned = onerror;
    messageCodeBlocks('<pre>x</pre><img src="x" onerror="window.pwned()">');
    expect(onerror).not.toHaveBeenCalled();
  });

  it("labels a block by its first line with text", () => {
    expect(codeBlockLabel("\n  def x\n  end")).toBe("def x");
  });
});
