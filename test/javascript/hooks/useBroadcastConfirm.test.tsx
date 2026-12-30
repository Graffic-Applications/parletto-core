/**
 * PCORE-905: "Notify N people?" before @channel or @here goes to a channel
 * of more than five, with the channel the page loaded; nothing is fetched.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useBroadcastConfirm,
  type ConfirmBroadcast,
} from "../../../app/javascript/react/lib/hooks/useBroadcastConfirm";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useBroadcastConfirm", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;
  let confirm: ConfirmBroadcast;

  const Harness = () => {
    const broadcast = useBroadcastConfirm(7);
    confirm = broadcast.confirm;
    return broadcast.dialog;
  };

  const loadChannel = (member_count: number, kind = "public_channel") =>
    queryClient.setQueryData(["channel", 7], {
      channel: { id: 7, name: "general", kind, member_count },
    });

  const dialog = () => document.querySelector('[role="dialog"]');
  const button = (name: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === name
    ) as HTMLButtonElement;

  beforeEach(() => {
    queryClient = new QueryClient();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>
      )
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("asks in a channel of six, and Send sends", async () => {
    loadChannel(6);
    let answer: Promise<boolean>;
    await act(async () => {
      answer = confirm("<div>@channel hi</div>");
    });

    expect(dialog()?.textContent).toContain("Notify 5 people?");
    expect(dialog()?.textContent).toContain(
      "@channel in #general notifies every member who has not muted the channel."
    );
    // Enter presses the focused Send
    expect(document.activeElement).toBe(button("Send"));

    await act(async () => button("Send").click());
    await expect(answer!).resolves.toBe(true);
  });

  it("Cancel keeps the message", async () => {
    loadChannel(6);
    let answer: Promise<boolean>;
    await act(async () => {
      answer = confirm("<div>@channel hi</div>");
    });
    await act(async () => button("Cancel").click());
    await expect(answer!).resolves.toBe(false);
  });

  it("Esc keeps the message", async () => {
    loadChannel(6);
    let answer: Promise<boolean>;
    await act(async () => {
      answer = confirm("<div>@channel hi</div>");
    });
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await expect(answer!).resolves.toBe(false);
  });

  it("@here asks about everyone who is active", async () => {
    loadChannel(12);
    await act(async () => {
      void confirm("<div>@here standup</div>");
    });
    expect(dialog()?.textContent).toContain("Notify everyone who is active?");
    expect(dialog()?.textContent).toContain("up to 11 people");
  });

  it("sends without asking in a channel of five or fewer", async () => {
    loadChannel(5);
    await expect(confirm("<div>@channel hi</div>")).resolves.toBe(true);
    expect(dialog()).toBeNull();
  });

  it("sends without asking in a DM", async () => {
    loadChannel(9, "direct_message");
    await expect(confirm("<div>@channel hi</div>")).resolves.toBe(true);
    expect(dialog()).toBeNull();
  });

  it("waits for the channel the page is still loading, without fetching again", async () => {
    let finishLoad: () => void = () => {};
    const queryFn = jest.fn(
      () =>
        new Promise((resolve) => {
          finishLoad = () =>
            resolve({ channel: { id: 7, name: "general", kind: "public_channel", member_count: 6 } });
        })
    );
    void queryClient.fetchQuery({ queryKey: ["channel", 7], queryFn });

    let answer: Promise<boolean>;
    await act(async () => {
      answer = confirm("<div>@channel hi</div>");
    });
    expect(dialog()).toBeNull();
    await act(async () => finishLoad());

    expect(dialog()?.textContent).toContain("Notify 5 people?");
    expect(queryFn).toHaveBeenCalledTimes(1);
    await act(async () => button("Send").click());
    await expect(answer!).resolves.toBe(true);
  });

  it("sends without asking when the channel isn't loaded", async () => {
    await expect(confirm("<div>@channel hi</div>")).resolves.toBe(true);
    expect(dialog()).toBeNull();
  });
});
