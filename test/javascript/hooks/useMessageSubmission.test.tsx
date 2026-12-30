/**
 * GH #12: submitting while an attachment is still uploading must
 * not send (or clear the editor); it shows an "uploading" notice instead.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import {
  useMessageSubmission,
  UseMessageSubmissionReturn,
} from "../../../app/javascript/react/lib/hooks/useMessageSubmission";

jest.mock("sonner", () => ({ toast: { info: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useMessageSubmission", () => {
  let container: HTMLDivElement;
  let root: Root;
  let api: UseMessageSubmissionReturn;
  let onSubmit: jest.Mock;
  let onError: jest.Mock | undefined;
  let onSuccess: jest.Mock;
  let intercept: jest.Mock | undefined;
  let queue: jest.Mock | undefined;
  let confirmSend: jest.Mock | undefined;
  let pending: boolean;
  let loadHTML: jest.Mock;

  const Harness = () => {
    const formRef = useRef<HTMLFormElement>(null);
    api = useMessageSubmission({
      formRef,
      onSubmit,
      onSuccess,
      onError,
      intercept,
      queue,
      confirmSend,
    });
    return (
      <form ref={formRef}>
        <input type="hidden" name="message[content]" defaultValue="<div>Look</div>" />
        <trix-editor />
      </form>
    );
  };

  beforeEach(() => {
    pending = true;
    loadHTML = jest.fn();
    onSubmit = jest.fn().mockResolvedValue({ success: true });
    onError = undefined;
    onSuccess = jest.fn();
    intercept = undefined;
    queue = undefined;
    confirmSend = undefined;
    (toast.info as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));

    const editor = container.querySelector("trix-editor") as HTMLElement & {
      editor?: unknown;
    };
    editor.editor = {
      loadHTML,
      getDocument: () => ({
        toString: () => "Look\n",
        getAttachments: () => [
          {
            file: new File(["x"], "cat.png", { type: "image/png" }),
            getAttributes: () => ({}),
            isPending: () => pending,
          },
        ],
      }),
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("blocks the submit while an attachment is uploading", async () => {
    await act(async () => {
      await api.submitForm();
    });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(loadHTML).not.toHaveBeenCalled(); // editor content is kept
    expect(toast.info).toHaveBeenCalledWith(
      "Wait for your upload to finish before sending.",
      expect.anything()
    );
  });

  it("submits once the upload has finished", async () => {
    pending = false;

    await act(async () => {
      await api.submitForm();
    });

    expect(onSubmit).toHaveBeenCalledWith("<div>Look</div>");
    expect(toast.info).not.toHaveBeenCalled();
  });

  // Trix writes the hidden input on the frame after a keystroke,
  // so an Enter right after typing must wait for it instead of sending the
  // text from before the last keystroke.
  describe("when Enter follows the last keystroke at once", () => {
    let input: HTMLInputElement;

    beforeEach(() => {
      pending = false;
      input = container.querySelector(
        'input[name="message[content]"]'
      ) as HTMLInputElement;
      input.value = "<div>Loo</div>";
      requestAnimationFrame(() => {
        input.value = "<div>Look</div>";
      });
    });

    it("sends the text including the last keystroke", async () => {
      await act(async () => {
        await api.submitForm();
      });

      expect(onSubmit).toHaveBeenCalledWith("<div>Look</div>");
    });

    it("sends once when submitted twice in the same frame", async () => {
      await act(async () => {
        await Promise.all([api.submitForm(), api.submitForm()]);
      });

      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
  });

  // PCORE-716: a second tap on the send button while the first send is on
  // its way posted the message twice
  describe("while a send is on its way", () => {
    let finish: (result: { success: boolean }) => void;

    beforeEach(() => {
      pending = false;
      onSubmit.mockImplementation(
        () => new Promise((resolve) => (finish = resolve))
      );
    });

    it("ignores another submit until it has finished", async () => {
      let first: Promise<void> | undefined;
      await act(async () => {
        first = api.submitForm();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(loadHTML).toHaveBeenLastCalledWith("");

      await act(async () => {
        await api.submitForm();
      });
      expect(onSubmit).toHaveBeenCalledTimes(1);

      await act(async () => {
        finish({ success: true });
        await first;
      });
      expect(onSuccess).toHaveBeenCalledTimes(1);

      // Then the next message goes
      (container.querySelector('input[name="message[content]"]') as HTMLInputElement)
        .value = "<div>Next</div>";
      await act(async () => {
        const next = api.submitForm();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        finish({ success: true });
        await next;
      });
      expect(onSubmit).toHaveBeenCalledTimes(2);
    });
  });

  // PCORE-874: queued, the message goes to the list as "Sending…" and the
  // composer stays clear, whatever happens to the request
  describe("with a queue", () => {
    beforeEach(() => {
      pending = false;
      queue = jest.fn();
      act(() => root.render(<Harness />));
    });

    it("clears the composer, queues the message and doesn't await a send", async () => {
      await act(async () => {
        await api.submitForm();
      });

      expect(queue).toHaveBeenCalledWith("<div>Look</div>");
      expect(onSubmit).not.toHaveBeenCalled();
      expect(loadHTML).toHaveBeenCalledTimes(1);
      expect(loadHTML).toHaveBeenLastCalledWith("");
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });

    it("leaves Send later to its own onSubmit", async () => {
      const sendLater = jest.fn().mockResolvedValue({ success: true });
      await act(async () => {
        await api.submitForm({ onSubmit: sendLater });
      });

      expect(sendLater).toHaveBeenCalledWith("<div>Look</div>");
      expect(queue).not.toHaveBeenCalled();
    });
  });

  describe("when sending fails", () => {
    let consoleError: jest.SpyInstance;

    beforeEach(() => {
      pending = false;
      onSubmit.mockRejectedValue(new Error("boom"));
      consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => consoleError.mockRestore());

    it("restores the editor and shows the error", async () => {
      await act(async () => {
        await api.submitForm();
      });

      expect(loadHTML).toHaveBeenLastCalledWith("<div>Look</div>");
      expect(toast.error).toHaveBeenCalledWith("boom");
    });

    // A 404 after losing access is handled by the channel page
    it("skips the error toast when onError handled the error", async () => {
      onError = jest.fn().mockReturnValue(true);
      act(() => root.render(<Harness />));

      await act(async () => {
        await api.submitForm();
      });

      expect(onError).toHaveBeenCalled();
      expect(loadHTML).toHaveBeenLastCalledWith("<div>Look</div>");
      expect(toast.error).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    });
  });

  // Slash commands see the message before it is sent
  describe("with an intercept", () => {
    const rerender = (result: unknown) => {
      intercept = jest.fn().mockResolvedValue(result);
      act(() => root.render(<Harness />));
    };

    beforeEach(() => {
      pending = false;
    });

    it("sends the HTML it returns, given the HTML and the plain text", async () => {
      rerender({ send: "<div>Look ¯\\_(ツ)_/¯</div>" });
      await act(async () => {
        await api.submitForm();
      });

      expect(intercept).toHaveBeenCalledWith({
        html: "<div>Look</div>",
        text: "Look\n",
      });
      expect(onSubmit).toHaveBeenCalledWith("<div>Look ¯\\_(ツ)_/¯</div>");
    });

    it("clears the composer without sending when a command ran", async () => {
      rerender({ handled: true });
      await act(async () => {
        await api.submitForm();
      });

      expect(onSubmit).not.toHaveBeenCalled();
      expect(loadHTML).toHaveBeenCalledWith("");
      expect(onSuccess).toHaveBeenCalled();
    });

    it("keeps the text when a command failed", async () => {
      rerender({ handled: false });
      await act(async () => {
        await api.submitForm();
      });

      expect(onSubmit).not.toHaveBeenCalled();
      expect(loadHTML).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("is skipped for Send later", async () => {
      rerender({ handled: true });
      const schedule = jest.fn().mockResolvedValue({ success: true });
      await act(async () => {
        await api.submitForm({ onSubmit: schedule });
      });

      expect(intercept).not.toHaveBeenCalled();
      expect(schedule).toHaveBeenCalledWith("<div>Look</div>");
    });
  });

  // PCORE-905: "Notify N people?" before @channel or @here
  describe("with confirmSend", () => {
    beforeEach(() => {
      pending = false;
    });

    it("sends when confirmed", async () => {
      confirmSend = jest.fn().mockResolvedValue(true);
      act(() => root.render(<Harness />));
      await act(async () => {
        await api.submitForm();
      });

      expect(confirmSend).toHaveBeenCalledWith("<div>Look</div>", undefined);
      expect(onSubmit).toHaveBeenCalledWith("<div>Look</div>");
    });

    it("keeps the text when cancelled", async () => {
      confirmSend = jest.fn().mockResolvedValue(false);
      act(() => root.render(<Harness />));
      await act(async () => {
        await api.submitForm();
      });

      expect(onSubmit).not.toHaveBeenCalled();
      expect(loadHTML).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("asks before Send later schedules, and passes an edit's old content", async () => {
      confirmSend = jest.fn().mockResolvedValue(false);
      act(() => root.render(<Harness />));
      const schedule = jest.fn().mockResolvedValue({ success: true });
      await act(async () => {
        await api.submitForm({ onSubmit: schedule, editedFrom: "<div>Lo</div>" });
      });

      expect(confirmSend).toHaveBeenCalledWith("<div>Look</div>", "<div>Lo</div>");
      expect(schedule).not.toHaveBeenCalled();
    });
  });
});
