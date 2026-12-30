/**
 * PCORE-917: a mention of someone who isn't in the channel, and whom the
 * sender can't add, notifies nobody. The sender sees a line under their
 * message saying so, until the next send, ~10 s or its ×.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import {
  pendingConversation,
  queuePendingMessage,
  resetPendingMessages,
  wakePendingMessages,
} from "../../../app/javascript/react/lib/pendingMessages";
import {
  dismissUnresolvedMentions,
  showUnresolvedMentions,
  UNRESOLVED_MENTIONS_NOTICE_MS,
  type UnresolvedMention,
} from "../../../app/javascript/react/lib/unresolvedMentions";
import { UnresolvedMentionsNotice } from "../../../app/javascript/react/components/messages/UnresolvedMentionsNotice";
import { UnresolvedMentionsPlaceContext } from "../../../app/javascript/react/contexts/UnresolvedMentionsPlaceContext";

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { create: jest.fn(), replies: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { info: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const person = (id: number, name: string): UnresolvedMention => ({
  id,
  username: name,
  display_name: name,
});
const bo = person(5, "Bo");
const ann = person(6, "Ann");

describe("UnresolvedMentionsNotice", () => {
  let container: HTMLDivElement;
  let root: Root;
  let online: boolean;
  const create = messagesService.create as jest.Mock;
  const replies = messagesService.replies as jest.Mock;

  const render = (place = "#general") =>
    act(() =>
      root.render(
        <UnresolvedMentionsPlaceContext.Provider value={place}>
          <div data-row="41">
            <UnresolvedMentionsNotice messageId={41} />
          </div>
          <div data-row="42">
            <UnresolvedMentionsNotice messageId={42} />
          </div>
        </UnresolvedMentionsPlaceContext.Provider>
      )
    );
  const notice = (id: number) =>
    container.querySelector(`[data-row="${id}"] [data-testid="unresolved-mentions-notice"]`);
  const flush = async (ms = 0) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    online = true;
    jest.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    create.mockReset();
    replies.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    render();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    act(() => {
      dismissUnresolvedMentions();
      resetPendingMessages();
    });
    window.localStorage.clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("names one person under that message only", () => {
    act(() => showUnresolvedMentions(41, [bo]));

    expect(notice(41)?.textContent).toBe("Bo isn't in #general and won't be notified.");
    expect(notice(42)).toBeNull();
  });

  it("names several, and says this conversation in a DM", () => {
    render("this conversation");
    act(() => showUnresolvedMentions(42, [bo, ann, person(7, "Cy")]));

    expect(notice(42)?.textContent).toBe(
      "Bo, Ann and Cy aren't in this conversation and won't be notified."
    );
  });

  it("shows nothing for an empty list, and leaves the current notice", () => {
    act(() => showUnresolvedMentions(41, [bo]));
    act(() => showUnresolvedMentions(42, []));

    expect(notice(41)).not.toBeNull();
    expect(notice(42)).toBeNull();
  });

  it("goes with its ×", () => {
    act(() => showUnresolvedMentions(41, [bo]));
    act(() => (notice(41)!.querySelector("button[aria-label='Dismiss']") as HTMLButtonElement).click());

    expect(notice(41)).toBeNull();
  });

  it("goes after about 10 seconds", async () => {
    act(() => showUnresolvedMentions(41, [bo]));
    await flush(UNRESOLVED_MENTIONS_NOTICE_MS - 1);
    expect(notice(41)).not.toBeNull();

    await flush(1);
    expect(notice(41)).toBeNull();
  });

  it("shows from a send's response, and goes with the next send", async () => {
    create.mockResolvedValueOnce({ success: true, message: { id: 41 }, unresolved_mentions: [bo, ann] });
    act(() => {
      queuePendingMessage({
        conversation: pendingConversation("channel", 7),
        content: "<div>@Bo @Ann</div>",
        target: { channelId: 7 },
      });
    });
    await flush();

    expect(notice(41)?.textContent).toBe("Bo and Ann aren't in #general and won't be notified.");

    create.mockReturnValueOnce(new Promise(() => {}));
    act(() => {
      queuePendingMessage({
        conversation: pendingConversation("channel", 7),
        content: "<div>next</div>",
        target: { channelId: 7 },
      });
    });
    expect(notice(41)).toBeNull();
  });

  it("shows for a thread reply sent once the connection is back", async () => {
    online = false;
    replies.mockResolvedValueOnce({ success: true, message: { id: 42 }, unresolved_mentions: [bo] });
    act(() => {
      queuePendingMessage({
        conversation: pendingConversation("thread", 30),
        content: "<div>@Bo</div>",
        target: { channelId: 7, rootId: 30 },
      });
    });
    await flush();
    expect(replies).not.toHaveBeenCalled();
    expect(notice(42)).toBeNull();

    online = true;
    act(() => wakePendingMessages());
    await flush();

    expect(replies).toHaveBeenCalled();
    expect(notice(42)?.textContent).toBe("Bo isn't in #general and won't be notified.");
  });

  it("shows nothing when the response has no list (an older server)", async () => {
    create.mockResolvedValueOnce({ success: true, message: { id: 41 } });
    act(() => {
      queuePendingMessage({
        conversation: pendingConversation("channel", 7),
        content: "<div>hi</div>",
        target: { channelId: 7 },
      });
    });
    await flush();

    expect(notice(41)).toBeNull();
  });
});
