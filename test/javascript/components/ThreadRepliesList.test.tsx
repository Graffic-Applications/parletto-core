/**
 * Tests for ThreadRepliesList deletes (PCORE-82): a refused delete in the
 * thread panel shows the server's specific error instead of failing silently.
 */
import { act, createRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadRepliesList } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadRepliesList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { toast } from "sonner";
import type { Message } from "../../../app/javascript/react/types";

// Stand-in for the message row: a button that triggers its onDelete
jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({
    message,
    onDelete,
  }: {
    message: { id: number };
    onDelete: (id: number) => Promise<void>;
  }) => (
    <button data-testid={`delete-${message.id}`} onClick={() => onDelete(message.id)}>
      Delete
    </button>
  ),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { delete: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deleteMessage = messagesService.delete as jest.Mock;

const rootMessage = { id: 1, channel_id: 5 } as Message;
const reply = { id: 2, channel_id: 5 } as Message;

describe("ThreadRepliesList", () => {
  let container: HTMLDivElement;
  let root: Root;
  let deleteReply: jest.Mock;

  const refused = () => {
    const errors = ["You can only delete your own messages."];
    return new ApiError(errors.join(", "), 403, { errors });
  };

  beforeEach(() => {
    deleteMessage.mockReset();
    (toast.error as jest.Mock).mockReset();
    deleteReply = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <ThreadRepliesList
          rootMessage={rootMessage}
          replies={[reply]}
          channelId={5}
          organizationId={1}
          repliesContainerRef={createRef<HTMLDivElement>()}
          onImageClick={jest.fn()}
          onEdit={jest.fn()}
          deleteReply={deleteReply}
        />
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const clickDelete = async (id: number) => {
    await act(async () => {
      (container.querySelector(`[data-testid="delete-${id}"]`) as HTMLButtonElement).click();
    });
  };

  it("shows the specific error when deleting the thread root is refused", async () => {
    deleteMessage.mockRejectedValue(refused());

    await clickDelete(rootMessage.id);

    expect(deleteMessage).toHaveBeenCalledWith(5, 1);
    expect(toast.error).toHaveBeenCalledWith("You can only delete your own messages.");
  });

  it("shows the specific error when deleting a reply is refused", async () => {
    deleteReply.mockRejectedValue(refused());

    await clickDelete(reply.id);

    expect(deleteReply).toHaveBeenCalledWith(2);
    expect(toast.error).toHaveBeenCalledWith("You can only delete your own messages.");
  });
});
