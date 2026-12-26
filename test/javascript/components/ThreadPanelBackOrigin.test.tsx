/**
 * Back from a thread on a phone (the header's back button, Android's back,
 * the browser's) goes back to where the thread was opened from: the Threads
 * page, Mentions, or the channel. Only a thread opened from its URL (a deep
 * link, a notification) falls back to its channel.
 */
import { act, useState } from "react";
import { createRoot, Root } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useParams } from "react-router-dom";
import { ThreadPanel } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel";
import type { Message } from "../../../app/javascript/react/types";
import { handleShellBack } from "../../../app/javascript/react/lib/utils/shellBack";

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    thread: jest.fn(),
    markRead: jest.fn(() => Promise.resolve({ success: true })),
    delete: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useNotificationHandlers: () => ({
      handleReactionUpdate: () => {},
      handleLinkPreview: () => {},
    }),
  };
});

jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelResize", () => ({
  useThreadPanelResize: () => ({ panelWidth: 400 }),
}));

// The phone header's back button, and the channel under "Thread"
jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader", () => ({
  ThreadPanelHeader: ({
    onBack,
    onOpenChannel,
  }: {
    onBack: () => void;
    onOpenChannel: () => void;
  }) => (
    <>
      <button type="button" data-thread-back onClick={onBack}>
        Back
      </button>
      <button type="button" data-thread-channel onClick={onOpenChannel}>
        #general
      </button>
    </>
  ),
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm", () => ({
  ThreadReplyForm: () => null,
}));

jest.mock("../../../app/javascript/react/components/dialogs/ImageDialog", () => ({
  ImageDialog: () => null,
}));

jest.mock("../../../app/javascript/react/components/dialogs/MessageEditDialog", () => ({
  MessageEditDialog: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const THREAD = "/organizations/1/channels/5/threads/1";
const CHANNEL = "/organizations/1/channels/5";
const rootMessage = { id: 1, channel_id: 5 } as Message;

// The channel page: opens the thread from its URL, or from "Reply in thread"
// without navigating (the panel pushes the thread's URL itself)
const ChannelStub = () => {
  const { rootId } = useParams<{ rootId?: string }>();
  const [openedHere, setOpenedHere] = useState(false);
  const [closed, setClosed] = useState(false);
  const open = (openedHere || !!rootId) && !closed;
  return (
    <div data-page="channel">
      <button
        type="button"
        data-open-thread
        onClick={() => {
          setClosed(false);
          setOpenedHere(true);
        }}
      >
        Reply in thread
      </button>
      <Link to={`${THREAD}?message=2`} data-reply-link>
        Link to a reply
      </Link>
      {open && (
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          replies={[]}
          currentUserId={1}
          organizationId={1}
          onClose={() => {
            setClosed(true);
            setOpenedHere(false);
          }}
        />
      )}
    </div>
  );
};

const ListStub = ({ name }: { name: string }) => (
  <div data-page={name}>
    <Link to={`${THREAD}?message=3`} data-thread-link>
      A thread
    </Link>
  </div>
);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

// Back may go through jsdom's history, which pops asynchronously and later
// under load: wait until the page has left the thread, then let it settle
const backFromThread = async (back: () => void) => {
  act(back);
  const deadline = Date.now() + 5000;
  while (window.location.pathname === THREAD && Date.now() < deadline) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  await flush();
};

describe("Back from a thread", () => {
  let container: HTMLDivElement;
  let root: Root;

  const page = () =>
    container.querySelector<HTMLElement>("[data-page]")?.dataset.page;
  const threadOpen = () => !!container.querySelector("[data-thread-back]");
  const click = async (selector: string) => {
    act(() => {
      container.querySelector<HTMLElement>(selector)!.click();
    });
    await flush();
  };

  const render = async (url: string) => {
    window.history.replaceState(null, "", url);
    act(() => {
      root.render(
        <BrowserRouter>
          <Routes>
            <Route path="/organizations/:organizationId/threads" element={<ListStub name="threads" />} />
            <Route path="/organizations/:organizationId/mentions" element={<ListStub name="mentions" />} />
            <Route path="/organizations/:organizationId/channels/:id" element={<ChannelStub />} />
            <Route
              path="/organizations/:organizationId/channels/:id/threads/:rootId"
              element={<ChannelStub />}
            />
          </Routes>
        </BrowserRouter>
      );
    });
    await flush();
  };

  // Each origin, and each way back
  const backs: [string, () => Promise<void>][] = [
    [
      "the header's back button",
      () =>
        backFromThread(() =>
          container.querySelector<HTMLElement>("[data-thread-back]")!.click()
        ),
    ],
    [
      "Android's back button",
      () =>
        backFromThread(() => {
          expect(handleShellBack()).toBe(true);
        }),
    ],
    ["the browser's back", () => backFromThread(() => window.history.back())],
  ];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    act(() => root.unmount());
    container.remove();
    // jsdom keeps one history per test file: start each test on a fresh entry
    window.history.replaceState(null, "", "/");
  });

  describe.each(backs)("with %s", (_name, back) => {
    it("goes back to the Threads page a thread was opened from", async () => {
      await render("/organizations/1/threads");
      await click("[data-thread-link]");
      expect(window.location.pathname).toBe(THREAD);
      expect(threadOpen()).toBe(true);

      await back();

      expect(window.location.pathname).toBe("/organizations/1/threads");
      expect(page()).toBe("threads");
      expect(threadOpen()).toBe(false);
    });

    it("goes back to Your Mentions a thread was opened from", async () => {
      await render("/organizations/1/mentions");
      await click("[data-thread-link]");

      await back();

      expect(window.location.pathname).toBe("/organizations/1/mentions");
      expect(page()).toBe("mentions");
    });

    it("goes back to the channel a thread was opened in", async () => {
      await render(CHANNEL);
      await click("[data-open-thread]");
      expect(window.location.pathname).toBe(THREAD);

      await back();

      expect(window.location.pathname).toBe(CHANNEL);
      expect(page()).toBe("channel");
      expect(threadOpen()).toBe(false);
    });

    it("goes back to the channel a link to a reply was followed in", async () => {
      await render(CHANNEL);
      await click("[data-reply-link]");
      expect(window.location.pathname).toBe(THREAD);
      expect(threadOpen()).toBe(true);

      await back();

      expect(window.location.pathname).toBe(CHANNEL);
      expect(threadOpen()).toBe(false);
    });
  });

  it.each(backs.slice(0, 2))(
    "falls back to the channel for a thread opened from its URL, with %s",
    async (_name, back) => {
      await render(`${THREAD}?message=2`);
      expect(threadOpen()).toBe(true);
      const back_ = jest.spyOn(window.history, "back");

      await back();

      expect(back_).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe(CHANNEL);
      expect(page()).toBe("channel");
      expect(threadOpen()).toBe(false);
      back_.mockRestore();
    }
  );

  describe("the channel under Thread", () => {
    const openChannel = () =>
      backFromThread(() =>
        container.querySelector<HTMLElement>("[data-thread-channel]")!.click()
      );

    it("goes to the channel from a thread opened on the Threads page", async () => {
      await render("/organizations/1/threads");
      await click("[data-thread-link]");

      await openChannel();

      expect(window.location.pathname).toBe(CHANNEL);
      expect(page()).toBe("channel");
      expect(threadOpen()).toBe(false);
      // The thread's entry became the channel's: back is the Threads page
      await backFromThread(() => window.history.back());
      expect(page()).toBe("threads");
    });

    it("goes back to the channel a thread was opened in", async () => {
      await render(CHANNEL);
      await click("[data-open-thread]");

      await openChannel();

      expect(window.location.pathname).toBe(CHANNEL);
      expect(threadOpen()).toBe(false);
    });

    it("goes to the channel of a thread opened from its URL", async () => {
      await render(`${THREAD}?message=2`);

      await openChannel();

      expect(window.location.pathname).toBe(CHANNEL);
      expect(page()).toBe("channel");
      expect(threadOpen()).toBe(false);
    });
  });
});
