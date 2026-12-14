/**
 * The composer's <trix-editor> had only a placeholder, so screen
 * readers met an unnamed textbox (and the placeholder disappears once text is
 * typed). Each composer now carries an aria-label naming the conversation.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { ThreadReplyForm } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm";
import {
  alsoSendLabel,
  composerLabel,
  dmComposerLabel,
} from "../../../app/javascript/react/lib/utils/composerLabel";

// Trix does not run in jsdom; the editor hooks are stubbed so the real
// TrixEditor markup renders.
// Slash commands read the signed-in user; not needed here
jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useTrixEditor: () => ({ editorRef: { current: null }, loadContent: jest.fn() }),
  useTrixToolbar: () => ({ actionsSlot: null }),
  useTrixFileUpload: () => ({
    isUploading: false,
    progress: 0,
    progressPosition: null,
    pendingUploads: 0,
  }),
  useTrixAutoResize: jest.fn(),
  useTrixMobileKeyboard: jest.fn(),
  useMentionAutocomplete: () => ({
    isOpen: false,
    filteredMembers: [],
    selectedIndex: 0,
    position: null,
    selectMember: jest.fn(),
  }),
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useMessageSubmission", () => ({
  useMessageSubmission: () => ({ submitForm: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useDraft", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useDraft"),
  useDraft: () => ({ clearDraft: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("composer accessible name", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const editor = () => container.querySelector("trix-editor") as HTMLElement;

  it("names the channel composer after the channel and keeps the placeholder", () => {
    act(() =>
      root.render(
        <MessageForm
          channelId={1}
          organizationId={1}
          ariaLabel={composerLabel({
            kind: "public_channel",
            name: "General",
          })}
        />
      )
    );

    expect(editor().getAttribute("aria-label")).toBe("Message #General");
    expect(editor().getAttribute("placeholder")).toBe("Type a message…");
  });

  it("names the thread composer 'Reply in thread'", () => {
    act(() =>
      root.render(
        <ThreadReplyForm
          channelId={1}
          rootMessageId={5}
          organizationId={1}
          formRef={{ current: null }}
          repliesContainerRef={{ current: null }}
          onReplyAdded={jest.fn()}
          setReplies={jest.fn()}
        />
      )
    );

    expect(editor().getAttribute("aria-label")).toBe("Reply in thread");
  });

  it("labels the 'Also send' checkbox after the channel or the DM", () => {
    expect(alsoSendLabel({ kind: "public", name: "general" })).toBe(
      "Also send to #general"
    );
    expect(alsoSendLabel({ kind: "direct_message", name: "Alice" })).toBe(
      "Also send as direct message"
    );
  });

  it("shows the 'Also send' checkbox only when given its label", () => {
    const form = (label?: string) => (
      <ThreadReplyForm
        channelId={1}
        rootMessageId={5}
        organizationId={1}
        formRef={{ current: null }}
        repliesContainerRef={{ current: null }}
        onReplyAdded={jest.fn()}
        setReplies={jest.fn()}
        alsoSendLabel={label}
      />
    );
    act(() => root.render(form()));
    expect(
      document.querySelector('[data-testid="also-send-to-channel"]')
    ).toBeNull();

    act(() => root.render(form("Also send to #general")));
    const checkbox = document.querySelector<HTMLInputElement>(
      '[data-testid="also-send-to-channel"]'
    )!;
    expect(checkbox.checked).toBe(false);
    expect(checkbox.closest("label")!.textContent).toBe("Also send to #general");
    act(() => checkbox.click());
    expect(checkbox.checked).toBe(true);
  });

  it("falls back to the placeholder when no name is given", () => {
    act(() =>
      root.render(
        <TrixEditor
          inputId="x"
          inputName="x"
          placeholder="Edit your message…"
          uploadUrl="/u"
          deleteUrl="/d"
        />
      )
    );

    expect(editor().getAttribute("aria-label")).toBe("Edit your message…");
  });
});

describe("composerLabel", () => {
  it("prefixes channels with #", () => {
    expect(composerLabel({ kind: "private_channel", name: "design" })).toBe(
      "Message #design"
    );
  });

  it("names DMs after the other people", () => {
    const dm = (names: string[]) =>
      composerLabel({
        kind: "direct_message",
        name: "dm-1-2",
        members: names.map((name, id) => ({ id, name, email: "" })),
      });

    expect(dm(["Alice"])).toBe("Message Alice");
    expect(dm(["Alice", "Bob"])).toBe("Message Alice and Bob");
    expect(dm(["Alice", "Bob", "Carol"])).toBe("Message Alice, Bob, and Carol");
  });

  it("is plain 'Message' for a DM with no one picked yet", () => {
    expect(dmComposerLabel([])).toBe("Message");
  });
});
