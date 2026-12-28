/**
 * "Leave #name?" (PCORE-834): leaving a private channel asks first, as in
 * Slack, since only an invite from a member lets the user back in. Public
 * channels and DMs don't ask.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  LeaveChannelDialog,
  leaveNeedsConfirmation,
} from "../../../app/javascript/react/components/dialogs/LeaveChannelDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LeaveChannelDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = jest.fn();
  const onConfirm = jest.fn();

  beforeEach(() => {
    onClose.mockReset();
    onConfirm.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (channel: { name: string } | null, isLeaving = false) =>
    act(() =>
      root.render(
        <LeaveChannelDialog
          channel={channel}
          onClose={onClose}
          onConfirm={onConfirm}
          isLeaving={isLeaving}
        />
      )
    );

  const dialog = () => document.querySelector<HTMLElement>("[role='dialog']");
  const button = (label: string) =>
    Array.from(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.trim() === label
    )!;

  it("only private channels ask", () => {
    expect(leaveNeedsConfirmation({ kind: "private_channel" })).toBe(true);
    expect(leaveNeedsConfirmation({ kind: "public_channel" })).toBe(false);
    expect(leaveNeedsConfirmation({ kind: "direct_message" })).toBe(false);
  });

  it("is closed without a channel", () => {
    render(null);
    expect(dialog()).toBeNull();
  });

  it("names the channel, says an invite is needed to rejoin and that messages stay", () => {
    render({ name: "plans" });
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Leave #plans?");
    expect(dialog()?.textContent).toContain(
      "You won't be able to rejoin unless a member invites you."
    );
    expect(dialog()?.textContent).toContain("Your messages will stay in the channel.");
    // Full screen on a phone, with 44px buttons
    expect(dialog()?.className).toContain("max-md:inset-0");
    expect(button("Cancel").className).toContain("max-md:h-11");
    expect(button("Leave channel").className).toContain("max-md:h-11");
  });

  it("Cancel closes it without leaving; Leave channel confirms", () => {
    render({ name: "plans" });
    act(() => button("Cancel").click());
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

    act(() => button("Leave channel").click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("can't be confirmed twice while leaving", () => {
    render({ name: "plans" }, true);
    expect(dialog()?.textContent).not.toContain("Leave channel");
    const buttons = Array.from(dialog()!.querySelectorAll<HTMLButtonElement>("button"));
    expect(buttons.filter((b) => b.disabled).map((b) => b.textContent?.trim())).toEqual([
      "Cancel",
      "Loading...",
    ]);
  });
});
