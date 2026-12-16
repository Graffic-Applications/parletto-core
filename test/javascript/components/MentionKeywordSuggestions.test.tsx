/**
 * In a channel the mention suggestions start with @channel and
 * @here, each with a short hint. DMs (and anywhere without the channel
 * page's context) don't offer them.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import { ChannelMentionKeywordsContext } from "../../../app/javascript/react/contexts/ChannelMentionKeywordsContext";

// Trix does not run in jsdom. The other editor hooks are stubbed; the real
// useMentionAutocomplete runs against a fake Trix editor object.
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { id: 7, name: "Ben Invitee", email: "ben@example.com" },
  { id: 9, name: "Benedikt Other", email: "benedikt@example.com" },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("@channel and @here suggestions", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(members),
    });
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

  it("lists them first, with a hint, in a channel", async () => {
    await renderEditor(true);
    await type("@");

    expect(options().map((o) => o.textContent)).toEqual([
      "@channelNotify everyone in this channel",
      "@hereNotify everyone online",
      "Ben Invitee",
      "Benedikt Other",
    ]);
    expect(options()[0].getAttribute("data-mention-keyword")).toBe("channel");
    expect(options()[1].getAttribute("data-mention-keyword")).toBe("here");
    expect(options()[0].getAttribute("aria-selected")).toBe("true");
    expect(new Set(options().map((o) => o.id)).size).toBe(4);
  });

  it("filters them like members", async () => {
    await renderEditor(true);
    await type("@chan");

    expect(options().map((o) => o.getAttribute("data-mention-keyword"))).toEqual([
      "channel",
    ]);
  });

  it("leaves them out elsewhere, such as in DMs", async () => {
    await renderEditor(false);
    await type("@");

    expect(options().map((o) => o.textContent)).toEqual([
      "Ben Invitee",
      "Benedikt Other",
    ]);
  });
});
