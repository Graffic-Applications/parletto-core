/**
 * "Change to a private channel"'s confirm (PCORE-828): it says what changes
 * and that it is one way, and only the confirm button converts.
 */
import React from "react";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MakeChannelPrivateDialog } from "../../../app/javascript/react/components/dialogs/MakeChannelPrivateDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("MakeChannelPrivateDialog", () => {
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

  const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const button = (label: string) =>
    Array.from(dialog().querySelectorAll("button")).find((b) => b.textContent === label)!;

  const render = (props: Partial<React.ComponentProps<typeof MakeChannelPrivateDialog>> = {}) => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    act(() =>
      root.render(
        <MakeChannelPrivateDialog
          isOpen
          onClose={onClose}
          onConfirm={onConfirm}
          channelName="design"
          {...props}
        />
      )
    );
    return { onConfirm, onClose };
  };

  it("explains who keeps it, who loses it and that it can't be undone", () => {
    render();
    const text = dialog().textContent;
    expect(text).toContain("Change #design to a private channel?");
    expect(text).toContain("Only its current members will see it and its history.");
    expect(text).toContain("can't find it, join it or open links to it");
    expect(text).toContain("It can't be made public again.");
  });

  it("converts only on confirm; Cancel closes", () => {
    const { onConfirm, onClose } = render();
    act(() => button("Cancel").click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    act(() => button("Change to private").click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("can't be confirmed twice while saving", () => {
    const { onConfirm } = render({ isSaving: true });
    const confirm = Array.from(dialog().querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Loading")
    )!;
    expect(confirm.disabled).toBe(true);
    act(() => confirm.click());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
