/**
 * "Bo joined #General" (PCORE-528): a system message is one muted line with
 * its time, without the avatar, author header, hover toolbar, long-press
 * sheet, reactions or thread row a written message has. Adjacent lines
 * stack. It never places the "New messages" divider.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";
import { findFirstUnread } from "../../../app/javascript/react/lib/utils/unreadDivider";
import { isSystemMessage } from "../../../app/javascript/react/lib/utils/messageKind";
import { PAYLOAD, Pwned, trackParsedHtml } from "../support/trackParsedHtml";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => <div data-testid="context-menu" />,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => <div data-testid="bottom-sheet" />,
}));

const bo = {
  id: 5,
  name: "Bo",
  email: "bo@example.com",
  created_at: "2026-11-23T10:00:00Z",
  updated_at: "2026-11-23T10:00:00Z",
};

const joinLine = (id: number, text: string, createdAt = "2026-11-23T10:00:00Z"): MessageType => ({
  id,
  kind: "system_join",
  content: `<div class="trix-content">\n  ${text}\n</div>\n`,
  user_id: bo.id,
  channel_id: 3,
  created_at: createdAt,
  updated_at: createdAt,
  // A reaction that slipped through must still not show
  reactions: [{ emoji: "👍", users: [{ id: 1, name: "Ana" }] }],
  reply_count: 2,
  user: bo,
});

describe("system message", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.restoreAllMocks();
    container.remove();
  });

  it("is one muted line with the time and nothing to act on", () => {
    render(<Message message={joinLine(9, "Bo joined #General")} currentUserId={1} />);

    const line = container.querySelector<HTMLElement>("[data-system-message]");
    expect(line).not.toBeNull();
    expect(line!.getAttribute("data-system-message")).toBe("system_join");
    expect(line!.getAttribute("data-message-id")).toBe("9");
    expect(line!.querySelector("span")?.textContent).toBe("Bo joined #General");
    expect(line!.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-23T10:00:00Z");
    expect(line!.getAttribute("aria-label")).toMatch(/^Bo joined #General, /);
    expect(line!.className).toContain("text-gray-500");

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("strong")).toBeNull();
    expect(container.querySelector("[data-testid='context-menu']")).toBeNull();
    expect(container.querySelector("[data-testid='bottom-sheet']")).toBeNull();
    expect(container.querySelector("[data-thread-replies]")).toBeNull();
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows the text, not markup, from the content", () => {
    render(<Message message={joinLine(9, "Bo &lt;b&gt; joined #General")} />);

    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("[data-system-message] span")?.textContent).toBe(
      "Bo <b> joined #General"
    );
  });

  it("stacks adjacent lines", () => {
    render(
      <>
        <Message message={joinLine(9, "Bo joined #General")} />
        <Message message={joinLine(10, "Cy joined #General")} />
      </>
    );

    expect(
      Array.from(container.querySelectorAll("[data-system-message] span")).map((s) => s.textContent)
    ).toEqual(["Bo joined #General", "Cy joined #General"]);
  });

  // PCORE-531: the other channel events render the same line, and a
  // description stays plain text
  it("renders a rename and a description line the same way", () => {
    render(
      <>
        <Message
          message={{ ...joinLine(12, "Bo renamed the channel from #old to #new"), kind: "system_rename" }}
          currentUserId={1}
        />
        <Message
          message={{
            ...joinLine(13, "Bo set the channel description: **Ship** &lt;i&gt;it&lt;/i&gt;"),
            kind: "system_description",
          }}
        />
      </>
    );

    const lines = Array.from(container.querySelectorAll<HTMLElement>("[data-system-message]"));
    expect(lines.map((line) => line.getAttribute("data-system-message"))).toEqual([
      "system_rename",
      "system_description",
    ]);
    expect(lines.map((line) => line.querySelector("span")?.textContent)).toEqual([
      "Bo renamed the channel from #old to #new",
      "Bo set the channel description: **Ship** <i>it</i>",
    ]);
    expect(container.querySelector("i")).toBeNull();
    expect(container.querySelector("[data-testid='context-menu']")).toBeNull();
    expect(isSystemMessage({ kind: "system_archive" })).toBe(true);
  });

  it("renders nothing once deleted", () => {
    render(<Message message={{ ...joinLine(9, ""), deleted: true }} />);

    expect(container.innerHTML).toBe("");
  });

  it("a written message keeps its menu", () => {
    render(<Message message={{ ...joinLine(11, "Hello"), kind: "message" }} currentUserId={1} />);

    expect(container.querySelector("[data-system-message]")).toBeNull();
    expect(container.querySelector("[data-testid='context-menu']")).not.toBeNull();
  });

  it("never places the New messages divider", () => {
    const line = joinLine(9, "Bo joined #General", "2026-11-23T10:00:00Z");
    const written = { ...joinLine(10, "Hi", "2026-11-23T10:01:00Z"), kind: "message" as const };

    expect(findFirstUnread([line], "2026-11-23T09:00:00Z", 1, false)).toEqual({ kind: "none" });
    expect(findFirstUnread([line, written], "2026-11-23T09:00:00Z", 1, false)).toEqual({
      kind: "found",
      messageId: 10,
    });
  });

  it("only kinds other than message are system messages", () => {
    expect(isSystemMessage({ kind: "system_join" })).toBe(true);
    expect(isSystemMessage({ kind: "message" })).toBe(false);
    expect(isSystemMessage({})).toBe(false);
  });

  // PCORE-562: the line's text comes from an inert parse
  it("reads its text without running the content's markup", () => {
    delete (window as Pwned).__pwned;
    const tracker = trackParsedHtml();
    render(
      <Message
        message={joinLine(14, `Bo joined #General${PAYLOAD}`)}
        currentUserId={1}
      />
    );
    tracker.fireImageErrors();

    expect((window as Pwned).__pwned).toBeUndefined();
    expect(tracker.images()).toHaveLength(1);
    expect(tracker.images()[0].ownerDocument.defaultView).toBeNull();
    expect(container.querySelector("[data-system-message] span")!.textContent).toBe(
      "Bo joined #Generale"
    );
    expect(container.querySelector("img")).toBeNull();
  });
});
