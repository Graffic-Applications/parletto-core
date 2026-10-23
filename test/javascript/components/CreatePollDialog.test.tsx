/**
 * Tests for CreatePollDialog (PCORE-17): building a poll from the composer.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { CreatePollDialog } from "../../../app/javascript/react/components/dialogs/CreatePollDialog";
import { pollsService } from "../../../app/javascript/react/lib/services/polls";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/polls", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/services/polls"),
  pollsService: { create: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const create = pollsService.create as jest.Mock;

// React tracks input values itself, so set them through the native setter.
const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("CreatePollDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;
  let onCreated: jest.Mock;

  beforeEach(() => {
    create.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    onCreated = jest.fn();
    act(() => {
      root.render(
        <CreatePollDialog channelId={4} isOpen onClose={onClose} onCreated={onCreated} />
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const button = (text: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === text
    ) as HTMLButtonElement | undefined;

  const optionInputs = () =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input[aria-label^="Option"]'));

  const question = () => document.getElementById("poll_question") as HTMLInputElement;

  const submit = async () => {
    await act(async () => {
      button("Post poll")!.closest("form")!.requestSubmit();
    });
  };

  it("starts with two options and keeps Post disabled until question and 2 options are filled", () => {
    expect(optionInputs()).toHaveLength(2);
    expect(button("Post poll")!.disabled).toBe(true);

    typeInto(question(), "Lunch?");
    typeInto(optionInputs()[0], "Pizza");
    expect(button("Post poll")!.disabled).toBe(true);

    typeInto(optionInputs()[1], "Sushi");
    expect(button("Post poll")!.disabled).toBe(false);
  });

  it("adds options up to 10 and removes them down to 2", () => {
    for (let i = 0; i < 8; i++) {
      act(() => button("Add option")!.click());
    }
    expect(optionInputs()).toHaveLength(10);
    expect(button("Add option")).toBeUndefined();

    act(() => {
      (document.querySelector('[aria-label="Remove option 1"]') as HTMLButtonElement).click();
    });
    expect(optionInputs()).toHaveLength(9);
  });

  it("posts the trimmed question and non-blank options", async () => {
    create.mockResolvedValue({ success: true, message: { id: 1 } });
    act(() => button("Add option")!.click());
    typeInto(question(), "  Lunch?  ");
    typeInto(optionInputs()[0], " Pizza ");
    typeInto(optionInputs()[1], "");
    typeInto(optionInputs()[2], "Sushi");
    typeInto(optionInputs()[1], "   ");

    await submit();

    expect(create).toHaveBeenCalledWith(4, { question: "Lunch?", options: ["Pizza", "Sushi"] });
    expect(onCreated).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the server's error and stays open when creation fails", async () => {
    create.mockRejectedValue(
      new ApiError("Unprocessable", 422, { errors: ["Poll options must have between 2 and 10 choices"] })
    );
    typeInto(question(), "Lunch?");
    typeInto(optionInputs()[0], "Pizza");
    typeInto(optionInputs()[1], "Sushi");

    await submit();

    expect(document.querySelector('[role="alert"]')!.textContent).toContain("between 2 and 10");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("sends the chosen duration, and none by default", async () => {
    create.mockResolvedValue({ success: true, message: { id: 1 } });
    typeInto(question(), "Lunch?");
    typeInto(optionInputs()[0], "Pizza");
    typeInto(optionInputs()[1], "Sushi");

    const duration = document.getElementById("poll_duration") as HTMLSelectElement;
    expect(duration.value).toBe("");
    expect(Array.from(duration.options).map((o) => o.textContent)).toEqual([
      "No end",
      "15 minutes",
      "1 hour",
      "1 day",
      "3 days",
      "1 week",
    ]);

    act(() => {
      duration.value = "60";
      duration.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await submit();

    expect(create).toHaveBeenCalledWith(4, {
      question: "Lunch?",
      options: ["Pizza", "Sushi"],
      duration_minutes: 60,
    });
  });
});
