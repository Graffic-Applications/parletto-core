/**
 * PCORE-652: the "@" suggestions were fetched once when the composer
 * mounted, so someone who joined the organization or the channel afterwards
 * showed "No members found" until a reload. They now refetch on the
 * channel_members_changed and organization_members_changed pushes, on
 * coming back to the app, and when "@" opens on a list older than a minute,
 * showing the old list meanwhile.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import { ForegroundRefresher } from "../../../app/javascript/react/components/layout/ForegroundRefresher";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { ChannelMentionKeywordsContext } from "../../../app/javascript/react/contexts/ChannelMentionKeywordsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { FOREGROUND_REFRESH_INTERVAL_MS } from "../../../app/javascript/react/lib/hooks/useRefreshOnForeground";
import { MENTION_LIST_MAX_AGE_MS } from "../../../app/javascript/react/lib/hooks/useMentionAutocomplete";
import { optionText } from "../support/optionText";

const mockEditorRef = { current: null as HTMLElement | null };

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useTrixEditor: () => ({ editorRef: mockEditorRef, loadContent: jest.fn() }),
  useTrixToolbar: () => ({ actionsSlot: null }),
  useTrixFileUpload: () => ({
    isUploading: false,
    progress: 0,
    progressPosition: null,
    pendingUploads: 0,
  }),
  useTrixAutoResize: jest.fn(),
  useTrixMobileKeyboard: jest.fn(),
  useMentionAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMentionAutocomplete"
  ).useMentionAutocomplete,
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 }, setUser: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { markUnread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/utils/drafts", () => ({
  clearUserDrafts: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ben = { id: 7, name: "Ben Member", email: "ben@example.com" };
const alma = { id: 8, name: "Alma Newcomer", email: "alma@example.com" };
const MEMBERS_URL = "/api/v1/channels/5/members?include_addable=true";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("@-mention members after someone joins", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;
  let members: object[];
  let groups: object[];
  let now: number;
  let fetchMock: jest.Mock;
  const create = jest.fn();

  beforeEach(() => {
    members = [ben];
    groups = [];
    now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    fetchMock = jest.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(
            url === "/api/v1/user_groups" ? { user_groups: groups } : members
          ),
      })
    );
    global.fetch = fetchMock;
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    text = "";
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mockEditorRef.current = null;
    jest.restoreAllMocks();
  });

  const editor = () => container.querySelector("trix-editor") as HTMLElement;
  const optionNames = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map(
      optionText
    );
  const memberFetches = () =>
    fetchMock.mock.calls.filter(([url]) => url === MEMBERS_URL).length;
  const groupFetches = () =>
    fetchMock.mock.calls.filter(([url]) => url === "/api/v1/user_groups").length;

  const renderEditor = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <NotificationsProvider>
            <ForegroundRefresher />
            <ChannelMentionKeywordsContext.Provider value>
              <TrixEditor
                inputId="message_body_1"
                inputName="message[body]"
                channelId={5}
                uploadUrl="/u"
                deleteUrl="/d"
              />
            </ChannelMentionKeywordsContext.Provider>
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
    Object.assign(editor(), {
      editor: {
        getDocument: () => ({ toString: () => text }),
        getSelectedRange: () => [text.length, text.length],
      },
    });
    await act(async () => {
      editor().dispatchEvent(new Event("trix-initialize"));
      await wait(150);
    });
  };

  const type = async (value: string) => {
    text = value;
    await act(async () => {
      editor().dispatchEvent(new Event("trix-change"));
      await wait(10);
    });
  };

  const push = async (data: object) => {
    await act(async () => {
      create.mock.calls[0][1].received(data);
      await wait(10);
    });
  };

  it("shows a member added after mount once the channel push arrives, with the list open", async () => {
    await renderEditor();
    await type("@Al");
    expect(optionNames()).toEqual([]);

    members = [ben, alma];
    await push({ type: "channel_members_changed", channel_id: 5, organization_id: 3 });

    expect(optionNames()).toEqual(["Alma Newcomer"]);
  });

  it("refetches on organization_members_changed, and the groups with it", async () => {
    await renderEditor();
    expect(groupFetches()).toBe(1);

    members = [ben, alma];
    await push({ type: "organization_members_changed", organization_id: 3 });
    await type("@Al");

    expect(optionNames()).toEqual(["Alma Newcomer"]);
    expect(groupFetches()).toBe(2);
  });

  it("ignores another channel's push", async () => {
    await renderEditor();
    const before = memberFetches();

    await push({ type: "channel_members_changed", channel_id: 6, organization_id: 3 });

    expect(memberFetches()).toBe(before);
  });

  it("refetches the groups on user_groups_changed", async () => {
    await renderEditor();
    groups = [{ id: 2, handle: "design", name: "Design", member_count: 3 }];

    await push({ type: "user_groups_changed", organization_id: 3 });
    await type("@desi");

    expect(optionNames()).toEqual(["@designDesign · 3 members"]);
  });

  it("opening '@' on a list older than a minute refetches it, showing the old one meanwhile", async () => {
    await renderEditor();
    expect(memberFetches()).toBe(1);

    // Fresh: opening fetches nothing
    await type("@");
    await type("");
    expect(memberFetches()).toBe(1);

    now += MENTION_LIST_MAX_AGE_MS + 1;
    members = [ben, alma];
    let resolve: () => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = () => r({ ok: true, json: () => Promise.resolve(members) });
        })
    );
    await type("@");
    expect(memberFetches()).toBe(2);
    // The old list stays while the refetch is in flight
    expect(optionNames()).toContain("Ben Member");

    await act(async () => {
      resolve();
      await wait(10);
    });
    expect(optionNames()).toContain("Alma Newcomer");
  });

  it("coming back to the app refetches, at most every 30 seconds", async () => {
    await renderEditor();
    expect(memberFetches()).toBe(1);

    now += FOREGROUND_REFRESH_INTERVAL_MS;
    members = [ben, alma];
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await wait(10);
    });
    expect(memberFetches()).toBe(2);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await wait(10);
    });
    expect(memberFetches()).toBe(2);

    await type("@Al");
    expect(optionNames()).toEqual(["Alma Newcomer"]);
  });
});
