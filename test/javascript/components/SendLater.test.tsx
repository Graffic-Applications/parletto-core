/**
 * "Send later" from the composer. The menu schedules the
 * composer's content in 1 hour, tomorrow at 9 AM or at a custom time, and a
 * "N scheduled messages" notice above the composer opens a dialog to edit,
 * send now or cancel each one.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { scheduledMessagesService } from "../../../app/javascript/react/lib/services/scheduledMessages";
import type { SubmitOverrides } from "../../../app/javascript/react/lib/hooks/useMessageSubmission";
import type { ScheduledMessage } from "../../../app/javascript/react/types";

// Slash commands read the signed-in user; not needed here
jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
  useTrixEditor: () => ({ editorRef: { current: null }, loadContent: jest.fn() }),
  // The toolbar row is Trix's; Create poll and Send later render into it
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

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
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

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = scheduledMessagesService as jest.Mocked<typeof scheduledMessagesService>;

const scheduledItem = (overrides: Partial<ScheduledMessage> = {}): ScheduledMessage => ({
  id: 7,
  channel_id: 3,
  organization_id: 1,
  content: "<div>Standup moved</div>",
  excerpt: "Standup moved",
  send_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  ...overrides,
});

describe("Send later", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    service.list.mockResolvedValue({ success: true, scheduled_messages: [] });
    service.create.mockResolvedValue({ success: true, scheduled_message: scheduledItem() });
    service.cancel.mockResolvedValue({ success: true });
    service.sendNow.mockResolvedValue({ success: true, message_id: 9 });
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
      root.render(<MessageForm channelId={3} organizationId={1} />);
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

  it("schedules the composer's message in 1 hour", async () => {
    await render();
    const before = Date.now();

    await click(button("Send later"));
    expect(document.querySelector("[role='menu']")?.textContent).toContain("Tomorrow at 9 AM");
    await click(button("In 1 hour"));

    expect(service.create).toHaveBeenCalledTimes(1);
    const [channelId, content, at] = service.create.mock.calls[0];
    expect([channelId, content]).toEqual([3, "<div>Later</div>"]);
    expect(at.getTime() - before).toBeGreaterThanOrEqual(60 * 60 * 1000);
    expect(at.getTime() - before).toBeLessThan(60 * 60 * 1000 + 5000);
    expect(mockClearDraft).toHaveBeenCalled();
    // The list reloads to show the new one
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it("schedules for tomorrow at 9 AM in the browser's time zone", async () => {
    await render();

    await click(button("Send later"));
    await click(button("Tomorrow at 9 AM"));

    const at = service.create.mock.calls[0][2];
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect([at.getDate(), at.getHours(), at.getMinutes()]).toEqual([tomorrow.getDate(), 9, 0]);
  });

  it("schedules at a custom date and time", async () => {
    await render();

    await click(button("Send later"));
    await click(button("Custom time…"));
    const input = document.querySelector<HTMLInputElement>("input[type='datetime-local']")!;
    expect(input).not.toBeNull();
    const target = new Date();
    target.setDate(target.getDate() + 3);
    target.setHours(14, 30, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    const value = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T14:30`;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Schedule"));

    expect(service.create.mock.calls[0][2].getTime()).toBe(target.getTime());
    // Only scheduled; the composer's own submit (send now) didn't run
    expect(mockSubmitForm).toHaveBeenCalledTimes(1);
    expect(mockSubmitForm.mock.calls[0][0]).toBeDefined();
  });

  it("shows no notice without scheduled messages", async () => {
    await render();
    expect(container.textContent).not.toContain("scheduled message");
  });

  it("shows the notice, and the dialog sends now or cancels one", async () => {
    service.list.mockResolvedValue({
      success: true,
      scheduled_messages: [scheduledItem(), scheduledItem({ id: 8, excerpt: "Second one" })],
    });
    await render();

    await click(button("2 scheduled messages"));
    const list = document.querySelector("[aria-label='Scheduled messages']")!;
    expect(list.textContent).toContain("Standup moved");
    expect(list.textContent).toContain("Second one");

    const firstItem = list.querySelector("li")!;
    await click(
      Array.from(firstItem.querySelectorAll("button")).find((b) => b.textContent === "Send now")!
    );
    expect(service.sendNow).toHaveBeenCalledWith(7);

    await click(
      Array.from(firstItem.querySelectorAll("button")).find(
        (b) => b.textContent === "Cancel message"
      )!
    );
    expect(service.cancel).toHaveBeenCalledWith(7);
  });

  it("opens the editor with the message's text and time", async () => {
    service.list.mockResolvedValue({ success: true, scheduled_messages: [scheduledItem()] });
    await render();

    await click(button("1 scheduled message"));
    await click(button("Edit"));

    expect(document.body.textContent).toContain("Edit scheduled message");
    expect(document.querySelector("trix-editor[aria-label='Edit scheduled message']")).not.toBeNull();
    expect(document.querySelector<HTMLInputElement>("input[type='datetime-local']")?.value).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
    );
  });
});
