/**
 * The attach button was first in a channel composer on a phone and last
 * everywhere else (PCORE-459). Every composer now has the same row, with
 * attach directly after link, set up by the one shared toolbar code. Runs the
 * real Trix and the real toolbar setup in the channel, DM, thread reply and
 * edit composers, at desktop and phone width.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { ThreadReplyForm } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm";
import { MessageEditDialog } from "../../../app/javascript/react/components/dialogs/MessageEditDialog";
import type { Message } from "../../../app/javascript/react/types";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

// The editor element itself and the toolbar setup are real; the rest of the
// editor hooks are stubbed
jest.mock("../../../app/javascript/react/lib/hooks", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useRef } = require("react");
  return {
    useSlashCommandAutocomplete: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
    ).useSlashCommandAutocomplete,
    useTrixEditor: () => ({ editorRef: useRef(null), loadContent: jest.fn() }),
    useTrixToolbar: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useTrixToolbar"
    ).useTrixToolbar,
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
  };
});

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

const message = {
  id: 11,
  content: "<div>Hello</div>",
  channel_id: 7,
} as unknown as Message;

const ThreadComposer = () => (
  <ThreadReplyForm
    channelId={7}
    rootMessageId={11}
    organizationId={1}
    userId={2}
    formRef={{ current: null }}
    repliesContainerRef={{ current: null }}
    onReplyAdded={jest.fn()}
    setReplies={jest.fn()}
  />
);

const composers: [string, () => React.ReactElement][] = [
  [
    "channel",
    () => (
      <MessageForm channelId={7} organizationId={1} userId={2} ariaLabel="Message #general" />
    ),
  ],
  [
    "DM",
    () => (
      <MessageForm
        channelId={7}
        organizationId={1}
        userId={2}
        ariaLabel="Message Alice"
        isDirectMessage
      />
    ),
  ],
  ["thread reply", ThreadComposer],
  [
    "edit",
    () => (
      <MessageEditDialog
        message={message}
        channelId={7}
        organizationId={1}
        isOpen
        onClose={jest.fn()}
      />
    ),
  ],
];

// The formatting buttons, in row order, by their Trix icon class
const EXPECTED_ORDER = ["bold", "italic", "strike", "link", "attach", "code", "bullet-list", "number-list"];

const buttonOrder = (toolbar: Element) =>
  [...toolbar.querySelectorAll(".trix-button-row .trix-button")].map((button) =>
    [...button.classList]
      .find((name) => name.startsWith("trix-button--icon-"))!
      .replace("trix-button--icon-", "")
  );

describe.each([
  ["desktop", false],
  ["phone", true],
])("the composer toolbar on %s", (_width, phone) => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      matches: phone && query.includes("max-width"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(composers)("puts attach directly after link in the %s composer", async (_name, Composer) => {
    await act(async () => {
      root.render(<Composer />);
    });
    // useTrixToolbar sets up the toolbar 50ms after trix-initialize
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    // The edit dialog renders in a portal, so look in the whole document
    const toolbars = document.querySelectorAll("trix-toolbar");
    expect(toolbars).toHaveLength(1);
    const toolbar = toolbars[0];

    const link = toolbar.querySelector(".trix-button--icon-link")!;
    const attach = toolbar.querySelector(".trix-button--icon-attach")!;
    expect(link).not.toBeNull();
    expect(attach).not.toBeNull();
    expect(link.nextElementSibling).toBe(attach);
    expect(attach.getAttribute("data-trix-action")).toBe("attachFiles");
    expect(attach.querySelector("svg")).not.toBeNull();
    expect(buttonOrder(toolbar)).toEqual(EXPECTED_ORDER);
  });
});
