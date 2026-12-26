/**
 * In a channel the organization's user groups are suggested after
 * @channel and @here and before people, with the member count as a hint.
 * DMs don't offer them.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import { ChannelMentionKeywordsContext } from "../../../app/javascript/react/contexts/ChannelMentionKeywordsContext";
import { optionText } from "../support/optionText";

// Trix does not run in jsdom. The other editor hooks are stubbed; the real
// useMentionAutocomplete runs against a fake Trix editor object.
const mockEditorRef = { current: null as HTMLElement | null };

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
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
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useMentionAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMentionAutocomplete"
  ).useMentionAutocomplete,
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { id: 7, name: "Ben Invitee", email: "ben@example.com" },
  { id: 9, name: "Benedikt Other", email: "benedikt@example.com" },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const groups = [
  { id: 3, handle: "designers", name: "Design team", member_ids: [7, 9], member_count: 2 },
  { id: 4, handle: "ops", name: "Operations", member_ids: [7], member_count: 1 },
];

describe("user group suggestions", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(
            url === "/api/v1/user_groups"
              ? { success: true, user_groups: groups }
              : members
          ),
      })
    );
    global.fetch = fetchMock;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    text = "";
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mockEditorRef.current = null;
  });

  const editor = () => container.querySelector("trix-editor") as HTMLElement;
  const options = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));

  const renderEditor = async (inChannel: boolean) => {
    await act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ChannelMentionKeywordsContext.Provider value={inChannel}>
            <TrixEditor
              inputId="message_body_1"
              inputName="message[body]"
              mentionMembersUrl="/members"
              uploadUrl="/u"
              deleteUrl="/d"
            />
          </ChannelMentionKeywordsContext.Provider>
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
    });
  };

  it("lists groups after people, before @channel and @here, with the member count", async () => {
    await renderEditor(true);
    await type("@");

    expect(options().map(optionText)).toEqual([
      "Ben Invitee",
      "Benedikt Other",
      "@designersDesign team · 2 members",
      "@opsOperations · 1 member",
      "@channelNotify everyone in this channel",
      "@hereNotify everyone online",
    ]);
    expect(options()[2].getAttribute("data-mention-group")).toBe("designers");
    expect(options()[2].getAttribute("data-mention-keyword")).toBeNull();
    expect(new Set(options().map((o) => o.id)).size).toBe(6);
  });

  it("filters groups by handle", async () => {
    await renderEditor(true);
    await type("@desi");

    expect(options().map((o) => o.getAttribute("data-mention-group"))).toEqual([
      "designers",
    ]);
  });

  it("adds groups that load after the list opened", async () => {
    let releaseGroups: () => void = () => {};
    fetchMock.mockImplementation((url: string) =>
      url === "/api/v1/user_groups"
        ? new Promise((resolve) => {
            releaseGroups = () =>
              resolve({
                ok: true,
                json: () => Promise.resolve({ success: true, user_groups: groups }),
              });
          })
        : Promise.resolve({ ok: true, json: () => Promise.resolve(members) })
    );
    await renderEditor(true);
    await type("@desi");
    expect(options()).toEqual([]);

    await act(async () => {
      releaseGroups();
      // React Query hands the result over on a later timer
      await wait(20);
    });

    expect(options().map((o) => o.getAttribute("data-mention-group"))).toEqual([
      "designers",
    ]);
  });

  it("keeps late groups when the frame after typing @ runs late", async () => {
    let releaseGroups: () => void = () => {};
    fetchMock.mockImplementation((url: string) =>
      url === "/api/v1/user_groups"
        ? new Promise((resolve) => {
            releaseGroups = () =>
              resolve({
                ok: true,
                json: () => Promise.resolve({ success: true, user_groups: groups }),
              });
          })
        : Promise.resolve({ ok: true, json: () => Promise.resolve(members) })
    );
    const frames: FrameRequestCallback[] = [];
    const raf = jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => frames.push(callback));
    await renderEditor(true);
    act(() => {
      editor().dispatchEvent(new KeyboardEvent("keydown", { key: "@" }));
    });
    await type("@desi");

    await act(async () => {
      releaseGroups();
      // React Query hands the result over on a later timer
      await wait(20);
    });
    act(() => frames.forEach((callback) => callback(0)));
    raf.mockRestore();

    expect(options().map((o) => o.getAttribute("data-mention-group"))).toEqual([
      "designers",
    ]);
  });

  it("inserts the mention and its space at once, keeping the editor focused", async () => {
    await renderEditor(true);
    const calls: string[] = [];
    Object.assign((editor() as unknown as { editor: object }).editor, {
      setSelectedRange: (range: number[]) => calls.push(`range ${range}`),
      insertAttachment: () => calls.push("attachment"),
      insertString: (value: string) => calls.push(`string "${value}"`),
    });
    (window as unknown as { Trix: object }).Trix = {
      Attachment: function Attachment() {},
    };
    await type("Review @desi");

    const option = options()[0];
    const mousedown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    option.dispatchEvent(mousedown);
    act(() => option.click());

    expect(mousedown.defaultPrevented).toBe(true);
    expect(calls).toEqual(["range 7,12", "attachment", 'string " "']);
    delete (window as unknown as { Trix?: object }).Trix;
  });

  it("does not load or offer groups in DMs", async () => {
    await renderEditor(false);
    await type("@");

    expect(options().map(optionText)).toEqual([
      "Ben Invitee",
      "Benedikt Other",
    ]);
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(
      "/api/v1/user_groups"
    );
  });
});
