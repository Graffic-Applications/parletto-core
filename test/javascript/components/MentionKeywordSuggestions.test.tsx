/**
 * In a channel the mention suggestions end with @channel and @here, each
 * with a short hint, after the people, whose first is preselected
 * (PCORE-763). DMs (and anywhere without the channel page's context) don't
 * offer them.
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
  { id: 7, name: "Ben Invitee", email: "ben@example.com", photo_url: "/ben.png" },
  { id: 9, name: "Benedikt Lund", email: "benedikt@example.com", photo_url: null },
  { id: 11, name: "Christopher Smith", email: "chris@example.com", photo_url: null },
  { id: 12, name: "Hanna Hill", email: "hanna@example.com", photo_url: null },
];

const people = ["Ben Invitee", "Benedikt Lund", "Christopher Smith", "Hanna Hill"];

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

  it("lists them after the people, with a hint, in a channel", async () => {
    await renderEditor(true);
    await type("@");

    expect(options().map(optionText)).toEqual([
      ...people,
      "@channelNotify everyone in this channel",
      "@hereNotify everyone online",
    ]);
    expect(options()[4].getAttribute("data-mention-keyword")).toBe("channel");
    expect(options()[5].getAttribute("data-mention-keyword")).toBe("here");
    expect(new Set(options().map((o) => o.id)).size).toBe(6);
  });

  it("preselects the first person, never @channel, so Enter picks them", async () => {
    await renderEditor(true);
    await type("@");

    expect(
      options()
        .filter((o) => o.getAttribute("aria-selected") === "true")
        .map(optionText)
    ).toEqual(["Ben Invitee"]);

    const inserted: string[] = [];
    Object.assign((editor() as unknown as { editor: object }).editor, {
      setSelectedRange: jest.fn(),
      insertAttachment: (attachment: { content: string }) =>
        inserted.push(attachment.content),
      insertString: jest.fn(),
    });
    (window as unknown as { Trix: object }).Trix = {
      Attachment: function Attachment(this: object, options: object) {
        Object.assign(this, options);
      },
    };
    act(() => {
      editor().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", cancelable: true })
      );
    });
    delete (window as unknown as { Trix?: object }).Trix;

    expect(inserted).toEqual(['<span class="mention">@Ben Invitee</span>']);
  });

  it("shows each person's photo, or their initial, and an icon for the keywords", async () => {
    await renderEditor(true);
    await type("@");

    const avatars = options().map((o) => o.querySelector('[aria-hidden="true"]'));
    expect(avatars[0]?.querySelector("img")?.getAttribute("src")).toBe("/ben.png");
    expect(avatars[1]?.textContent).toBe("B");
    expect(avatars[4]?.querySelector("svg")).not.toBeNull();
    expect(avatars[5]?.querySelector("svg")).not.toBeNull();
  });

  it("filters them like members, first when the filter starts their name", async () => {
    await renderEditor(true);
    await type("@chan");

    expect(options().map((o) => o.getAttribute("data-mention-keyword"))).toEqual([
      "channel",
    ]);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");

    // "her" starts @here, but is only inside "Christopher Smith"
    await type("@her");
    expect(options().map(optionText)).toEqual([
      "@hereNotify everyone online",
      "Christopher Smith",
    ]);
  });

  it("keeps a person whose name starts with the filter above a keyword", async () => {
    await renderEditor(true);
    await type("@h");

    expect(options().map(optionText)).toEqual([
      "Hanna Hill",
      "@hereNotify everyone online",
      "Christopher Smith",
      "@channelNotify everyone in this channel",
    ]);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");
  });

  it("leaves them out elsewhere, such as in DMs", async () => {
    await renderEditor(false);
    await type("@");

    expect(options().map(optionText)).toEqual(people);
  });
});
