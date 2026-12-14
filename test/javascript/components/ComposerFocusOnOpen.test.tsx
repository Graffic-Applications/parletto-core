/**
 * Opening a channel or DM puts the caret in its composer, and so
 * does switching to another channel, so typing starts right away. Not on
 * phones (the keyboard would cover the messages), and not while a dialog, a
 * thread's reply composer or another field has the focus.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";

// Trix does not run in jsdom; the editor hooks are stubbed so the real
// TrixEditor markup renders, and the test plays Trix's part below.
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

jest.mock("../../../app/javascript/react/lib/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ scheduled: [], refresh: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const setPhone = (phone: boolean) =>
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: phone && query.includes("max-width"),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));

type FakeTrix = { setSelectedRange: jest.Mock };

describe("composer focus when a channel opens", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setPhone(false);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  const composer = () =>
    container.querySelector<HTMLElement>("trix-editor[aria-label='Message']")!;

  // Trix's part: the editor object appears and trix-initialize fires, as
  // when the element connects. The draft holds "Hello" (length 6 with
  // Trix's trailing newline).
  const initializeTrix = (element: HTMLElement): FakeTrix => {
    const trix = {
      getDocument: () => ({ getLength: () => 6 }),
      setSelectedRange: jest.fn(),
    };
    Object.assign(element, { editor: trix });
    element.dispatchEvent(new Event("trix-initialize"));
    return trix;
  };

  const nextFrame = () =>
    act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  const render = async (channelId: number, archived = false) => {
    await act(async () => {
      root.render(
        <MessageForm
          channelId={channelId}
          organizationId={1}
          channelArchived={archived}
        />
      );
    });
  };

  it("focuses the composer, caret at the end, when the channel opens", async () => {
    await render(3);
    const trix = initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).toBe(composer());
    expect(trix.setSelectedRange).toHaveBeenCalledWith([5, 5]);
  });

  it("focuses it again after switching to another channel", async () => {
    await render(3);
    const trix = initializeTrix(composer());
    await nextFrame();

    // The user moves on, e.g. clicks a link in the sidebar
    const link = document.createElement("a");
    link.href = "#";
    document.body.appendChild(link);
    link.focus();
    expect(document.activeElement).toBe(link);
    trix.setSelectedRange.mockClear();

    // The same editor, now initialized, serves the next channel
    await render(4);
    await nextFrame();

    expect(document.activeElement).toBe(composer());
    expect(trix.setSelectedRange).toHaveBeenCalledWith([5, 5]);
  });

  it("leaves the focus alone on a phone", async () => {
    setPhone(true);
    await render(3);
    const trix = initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).toBe(document.body);
    expect(trix.setSelectedRange).not.toHaveBeenCalled();
  });

  it("doesn't take the focus from a field the user is typing in", async () => {
    const search = document.createElement("input");
    search.type = "search";
    document.body.appendChild(search);
    search.focus();

    await render(3);
    initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).toBe(search);
  });

  it("leaves an open thread's reply composer to focus itself", async () => {
    const reply = document.createElement("trix-editor");
    reply.setAttribute("input", "thread_message_content_9");
    document.body.appendChild(reply);

    await render(3);
    initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).not.toBe(composer());
  });

  it("doesn't focus behind an open dialog", async () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);

    await render(3);
    initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).not.toBe(composer());
  });

  it("doesn't focus an archived channel's composer", async () => {
    await render(3, true);
    initializeTrix(composer());
    await nextFrame();

    expect(document.activeElement).not.toBe(composer());
  });
});
