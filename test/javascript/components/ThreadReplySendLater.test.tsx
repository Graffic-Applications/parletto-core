/**
 * "Send later" in a thread's composer (PCORE-804). As in the channel's,
 * the menu sets a send time and the next send schedules the reply, here in
 * the thread and with its "Also send to #channel"; the thread's own
 * "N scheduled messages" notice lists only its scheduled replies.
 */
import React from "react";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadReplyForm } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm";
import { scheduledMessagesService } from "../../../app/javascript/react/lib/services/scheduledMessages";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { SubmitOverrides } from "../../../app/javascript/react/lib/hooks/useMessageSubmission";
import type { ScheduledMessage } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useTrixEditor: () => ({ editorRef: { current: null }, loadContent: jest.fn() }),
  // The toolbar row is Trix's; Send later renders into it
  useTrixToolbar: () => ({ actionsSlot: globalThis.document.body }),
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

// The composer's content is "<div>Later</div>"; the real submit reads it
// from Trix, which doesn't run in jsdom
const mockSubmitForm = jest.fn(async (overrides?: SubmitOverrides) => {
  const result = await overrides?.onSubmit?.("<div>Later</div>");
  if (result?.success) overrides?.onSuccess?.();
});
jest.mock("../../../app/javascript/react/lib/hooks/useMessageSubmission", () => ({
  useMessageSubmission: () => ({ submitForm: mockSubmitForm }),
}));

const mockClearDraft = jest.fn();
jest.mock("../../../app/javascript/react/lib/hooks/useDraft", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useDraft"),
  useDraft: () => ({ clearDraft: mockClearDraft }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/lib/services/scheduledMessages", () => ({
  scheduledMessagesService: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    sendNow: jest.fn(),
    cancel: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { replies: jest.fn() },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = scheduledMessagesService as jest.Mocked<typeof scheduledMessagesService>;

const scheduledReply = (overrides: Partial<ScheduledMessage> = {}): ScheduledMessage => ({
  id: 7,
  channel_id: 3,
  organization_id: 1,
  content: "<div>Later</div>",
  excerpt: "Later",
  send_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  thread_root_id: 42,
  also_in_channel: false,
  ...overrides,
});

const Harness: React.FC = () => {
  const formRef = React.useRef<HTMLFormElement | null>(null);
  const repliesRef = React.useRef<HTMLDivElement | null>(null);
  return (
    <ThreadReplyForm
      channelId={3}
      rootMessageId={42}
      organizationId={1}
      formRef={formRef}
      repliesContainerRef={repliesRef}
      onReplyAdded={jest.fn()}
      setReplies={jest.fn()}
      alsoSendLabel="Also send to #general"
    />
  );
};

describe("Send later in a thread", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    service.list.mockResolvedValue({ success: true, scheduled_messages: [] });
    service.create.mockResolvedValue({ success: true, scheduled_message: scheduledReply() });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const flush = () => act(async () => {});

  const render = async () => {
    await act(async () => {
      root.render(<Harness />);
    });
    await flush();
  };

  const button = (name: string) => {
    const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name
    );
    if (!found) throw new Error(`No button "${name}"`);
    return found;
  };

  const click = async (el: HTMLElement) => {
    await act(async () => el.click());
    await flush();
  };

  const submit = async () => {
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
  };

  const alsoSend = () =>
    container.querySelector<HTMLInputElement>("[data-testid='also-send-to-channel']")!;

  it("lists only this thread's scheduled replies", async () => {
    await render();
    expect(service.list).toHaveBeenCalledWith(3, 42);
  });

  it("schedules the reply in the thread, with Also send, instead of sending it", async () => {
    await render();

    await click(alsoSend());
    await click(button("Send later"));
    await click(button("In 1 hour"));
    expect(
      Array.from(container.querySelectorAll("button")).some((b) =>
        b.textContent?.startsWith("Scheduled for")
      )
    ).toBe(true);
    await submit();

    expect(messagesService.replies).not.toHaveBeenCalled();
    expect(service.create).toHaveBeenCalledWith(3, "<div>Later</div>", expect.any(Date), {
      threadRootId: 42,
      alsoInChannel: true,
    });
    expect(mockClearDraft).toHaveBeenCalled();
    // Cleared after it is scheduled, as after a send
    expect(alsoSend().checked).toBe(false);
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it("without a time, a send replies at once", async () => {
    (messagesService.replies as jest.Mock).mockResolvedValue({ success: true });
    await render();

    await submit();

    expect(mockSubmitForm).toHaveBeenCalledWith();
    expect(service.create).not.toHaveBeenCalled();
  });

  it("shows the thread's notice and opens its scheduled replies", async () => {
    service.list.mockResolvedValue({ success: true, scheduled_messages: [scheduledReply()] });
    await render();

    await click(button("1 scheduled message"));

    const list = document.querySelector("[aria-label='Scheduled messages']")!;
    expect(list.textContent).toContain("Later");
  });
});
