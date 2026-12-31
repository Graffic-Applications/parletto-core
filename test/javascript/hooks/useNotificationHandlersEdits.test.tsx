/**
 * The channel's live edit and delete handlers read the one message from
 * that id on, so a loaded message further back than the newest page is
 * updated too (PCORE-460).
 */
import { act, useState } from "react";
import { createRoot, Root } from "react-dom/client";
import { useNotificationHandlers } from "../../../app/javascript/react/lib/hooks/useNotificationHandlers";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { after: jest.fn(), index: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const after = messagesService.after as jest.Mock;
const message = (id: number, extra: Partial<Message> = {}) =>
  ({ id, channel_id: 5, content: `Message ${id}`, ...extra }) as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("useNotificationHandlers edits and deletes", () => {
  let container: HTMLDivElement;
  let root: Root;
  let messages: Message[];
  let notify: (data: NotificationData) => void;

  function Probe() {
    const [state, setState] = useState([message(10), message(11), message(12)]);
    messages = state;
    notify = useNotificationHandlers({ channelId: 5, setMessages: setState }).handleNotification;
    return null;
  }

  beforeEach(() => {
    after.mockReset();
    container = document.createElement("div");
    root = createRoot(container);
    act(() => root.render(<Probe />));
  });

  afterEach(() => act(() => root.unmount()));

  it("an edit reads that message alone and updates it", async () => {
    after.mockResolvedValue({ success: true, messages: [message(10, { content: "Edited" })] });

    act(() => notify({ type: "message_edit", channel_id: 5, message_id: 10 }));
    await flush();

    expect(after).toHaveBeenCalledWith(5, 9, undefined, 1);
    expect(messagesService.index).not.toHaveBeenCalled();
    expect(messages.map((m) => m.content)).toEqual(["Edited", "Message 11", "Message 12"]);
  });

  it("a delete reads that message alone and shows it deleted", async () => {
    after.mockResolvedValue({ success: true, messages: [message(11, { deleted: true, content: "" })] });

    act(() => notify({ type: "message_delete", channel_id: 5, message_id: 11 }));
    await flush();

    expect(after).toHaveBeenCalledWith(5, 10, undefined, 1);
    expect(messages[1].deleted).toBe(true);
  });

  it("a reply and a deleted reply update the root's faces (PCORE-925)", async () => {
    const cal = { id: 4, name: "Cal", photo_url: null, bot: false };
    const dee = { id: 6, name: "Dee", photo_url: null, bot: false };
    act(() =>
      notify({ type: "thread_reply", channel_id: 5, root_message_id: 10, replies_count: 2, repliers: [dee, cal] })
    );
    expect(messages[0].reply_count).toBe(2);
    expect(messages[0].repliers).toEqual([dee, cal]);

    after.mockResolvedValue({ success: true, messages: [message(12)] });
    act(() => notify({ type: "message_delete", channel_id: 5, message_id: 99, root_message_id: 10, repliers: [cal] }));
    await flush();
    expect(messages[0].repliers).toEqual([cal]);
    expect(messages[1].repliers).toBeUndefined();
  });

  it("leaves the list alone when the read returns another message", async () => {
    // A thread reply not in the channel: the next message in the channel comes back
    after.mockResolvedValue({ success: true, messages: [message(12, { content: "Other" })] });

    act(() => notify({ type: "message_edit", channel_id: 5, message_id: 11 }));
    await flush();

    expect(messages.map((m) => m.content)).toEqual(["Message 10", "Message 11", "Message 12"]);
  });
});
