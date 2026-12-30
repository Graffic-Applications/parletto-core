/**
 * A message's time is its link, as in Slack (PCORE-912): the full date and
 * time on hover and as its name, a click opens the message link in place,
 * a reply's time links to the reply in its thread.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

// Local time, so the weekday holds in any timezone: a Tuesday
const createdAt = new Date(2025, 11, 30, 15, 42).toISOString();
const message = (extra: Partial<MessageType> = {}): MessageType =>
  ({
    id: 12,
    kind: "message",
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: createdAt,
    updated_at: createdAt,
    user: { id: 2, name: "Bea", photo_url: null },
    reactions: [],
    ...extra,
  }) as unknown as MessageType;

describe("a message's time", () => {
  let container: HTMLDivElement;
  let root: Root;
  let location = "";

  const Location = () => {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    return null;
  };

  const renderInChannel = (element: React.ReactElement) => {
    const page = (
      <>
        {element}
        <Location />
      </>
    );
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="/organizations/:organizationId/channels/:id" element={page} />
            <Route
              path="/organizations/:organizationId/channels/:id/threads/:rootId"
              element={page}
            />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const timeLink = (selector: string) =>
    container.querySelector<HTMLAnchorElement>(`${selector} a[href]`) ??
    container.querySelector<HTMLAnchorElement>(`a${selector}`)!;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("links to the message with the full date and time as its title and name", () => {
    renderInChannel(<Message message={message()} />);

    const link = timeLink("[data-message-time]");
    expect(link.getAttribute("href")).toBe("/organizations/7/channels/3?message=12");
    expect(link.textContent).toMatch(/Dec 30, 2025 at 3:42/);
    expect(link.title).toBe("Tuesday, December 30, 2025 at 3:42 PM");
    expect(link.getAttribute("aria-label")).toBe(link.title);
    expect(link.querySelector("time")?.getAttribute("datetime")).toBe(createdAt);
  });

  it("opens the message link in place on a click", () => {
    renderInChannel(<Message message={message()} />);

    act(() => {
      timeLink("[data-message-time]").dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
      );
    });

    expect(location).toBe("/organizations/7/channels/3?message=12");
  });

  it("leaves a modifier click to the browser, for a new tab", () => {
    renderInChannel(<Message message={message()} />);

    const click = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
      metaKey: true,
    });
    act(() => {
      timeLink("[data-message-time]").dispatchEvent(click);
    });

    expect(click.defaultPrevented).toBe(false);
    expect(location).toBe("/organizations/7/channels/3");
  });

  it("links a reply's time to the reply in its thread", () => {
    renderInChannel(<Message message={message({ id: 15, thread_root_id: 12 })} inThreadPanel />);

    expect(timeLink("[data-message-time]").getAttribute("href")).toBe(
      "/organizations/7/channels/3/threads/12?message=15"
    );
  });

  it("links the gutter time of a grouped message too", () => {
    renderInChannel(<Message message={message({ id: 13 })} isContinuation />);

    const link = timeLink("[data-gutter-time]");
    expect(link.getAttribute("href")).toBe("/organizations/7/channels/3?message=13");
    expect(link.title).toBe("Tuesday, December 30, 2025 at 3:42 PM");
    expect(link.className).toContain("focus-visible:opacity-100");
  });

  it("is a plain time outside an organization's pages", () => {
    act(() => {
      root.render(<Message message={message()} />);
    });

    expect(container.querySelector("[data-message-time] a")).toBeNull();
    expect(container.querySelector("[data-message-time] time")?.getAttribute("title")).toBe(
      "Tuesday, December 30, 2025 at 3:42 PM"
    );
  });
});
