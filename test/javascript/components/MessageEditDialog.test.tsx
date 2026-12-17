/**
 * Tests for MessageEditDialog submission (Save did a native GET
 * submit because the submit listener was attached before the Radix portal
 * mounted the form).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageEditDialog } from "../../../app/javascript/react/components/dialogs/MessageEditDialog";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { toast } from "sonner";
import type { Message } from "../../../app/javascript/react/types";

// Trix does not run in jsdom; render a stand-in <trix-editor> with the same
// shape buildTrimmedSubmission reads (editor document text + hidden input).
jest.mock("../../../app/javascript/react/components/editor", () => ({
  TrixEditor: ({ inputId, inputName }: { inputId: string; inputName: string }) => (
    <>
      <input type="hidden" id={inputId} name={inputName} />
      <trix-editor input={inputId} />
    </>
  ),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { update: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const update = messagesService.update as jest.Mock;

const message = { id: 2, content: "<div>Old text</div>" } as Message;

describe("MessageEditDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;
  let onSave: jest.Mock;

  beforeEach(() => {
    update.mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    onSave = jest.fn();
    act(() => {
      root.render(
        <MessageEditDialog
          message={message}
          channelId={1}
          organizationId={1}
          isOpen
          onClose={onClose}
          onSave={onSave}
        />
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const setEditorContent = (text: string, html: string) => {
    const editor = document.querySelector("trix-editor") as HTMLElement & {
      editor?: unknown;
    };
    editor.editor = { getDocument: () => ({ toString: () => `${text}\n` }) };
    (document.querySelector('input[name="message[content]"]') as HTMLInputElement).value = html;
  };

  const clickSave = async () => {
    const save = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Save"
    )!;
    await act(async () => {
      save.click();
      // Save reads the content after the editor's next frame
      await new Promise((r) => setTimeout(r, 50));
    });
  };

  it("saves the last keystroke when Save follows it at once", async () => {
    update.mockResolvedValue({ success: true, message });
    // Like Trix, the hidden input catches up on the next animation frame
    setEditorContent("New text", "<div>New tex</div>");
    const input = document.querySelector(
      'input[name="message[content]"]'
    ) as HTMLInputElement;
    requestAnimationFrame(() => {
      input.value = "<div>New text</div>";
    });

    await clickSave();

    expect(update).toHaveBeenCalledWith(1, 2, { content: "<div>New text</div>" });
  });

  it("PATCHes the new content through messagesService.update on Save", async () => {
    const updated = { ...message, content: "<div>New text</div>" };
    update.mockResolvedValue({ success: true, message: updated });
    setEditorContent("New text", "<div>New text<br></div>");

    await clickSave();

    expect(update).toHaveBeenCalledWith(1, 2, { content: "<div>New text</div>" });
    expect(onSave).toHaveBeenCalledWith(updated);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not call the API when the content is blank", async () => {
    setEditorContent("", "");

    await clickSave();

    expect(update).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows the server's specific error when the edit is refused", async () => {
    const errors = ["You can only edit your own messages."];
    update.mockRejectedValue(new ApiError(errors.join(", "), 403, { errors }));
    setEditorContent("New text", "<div>New text<br></div>");

    await clickSave();

    expect(toast.error).toHaveBeenCalledWith("You can only edit your own messages.");
    expect(onSave).not.toHaveBeenCalled();
  });
});
