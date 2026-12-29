/**
 * A group DM's "Convert to a private channel" (PCORE-842): the name is
 * prefilled from its people's first names and editable, the dialog says
 * what happens, and Convert sends the name; a refused name shows the
 * server's reason and keeps the dialog open.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ConvertToChannelDialog,
  suggestedChannelName,
} from "../../../app/javascript/react/components/dialogs/ConvertToChannelDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { convertToChannel: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ana Lima" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const convertToChannel = channelsService.convertToChannel as jest.Mock;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

// The others in it: the API leaves out the viewer, who comes first
const members = [{ id: 2, name: "Bo" }, { id: 3, name: "Cy  Ortiz" }];

describe("suggestedChannelName", () => {
  it("joins the first names, within the 100 characters a name may have", () => {
    expect(suggestedChannelName([{ name: "Ana Lima" }, ...members])).toBe("Ana, Bo, Cy");
    const many = Array.from({ length: 30 }, (_, i) => ({ name: `Person${i} X` }));
    expect(suggestedChannelName(many).length).toBeLessThanOrEqual(100);
  });
});

describe("ConvertToChannelDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    convertToChannel.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const input = () => dialog().querySelector("#convert-channel-name") as HTMLInputElement;
  const button = (label: string) =>
    Array.from(dialog().querySelectorAll("button")).find((b) => b.textContent === label)!;
  const type = (value: string) =>
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });

  const render = () => {
    const onClose = jest.fn();
    const onConverted = jest.fn();
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <ConvertToChannelDialog
            isOpen
            onClose={onClose}
            channelId={9}
            members={members}
            onConverted={onConverted}
          />
        </QueryClientProvider>
      )
    );
    return { onClose, onConverted };
  };

  it("explains what happens, prefills the name and is full screen on a phone", () => {
    render();
    const text = dialog().textContent;
    expect(text).toContain("Convert to a private channel");
    expect(text).toContain(
      "Everyone in this conversation becomes a member. Messages and files stay. This can't be undone."
    );
    expect(input().value).toBe("Ana, Bo, Cy");
    expect(dialog().className).toContain("max-md:inset-0");
    expect(button("Convert").className).toContain("max-md:h-11");
  });

  it("converts with the edited name", async () => {
    const saved = { id: 9, name: "Launch", kind: "private_channel" };
    convertToChannel.mockResolvedValue({ success: true, channel: saved });
    const { onConverted } = render();

    type("  Launch ");
    act(() => button("Convert").click());
    await flush();

    expect(convertToChannel).toHaveBeenCalledWith(9, "Launch");
    expect(onConverted).toHaveBeenCalledWith(saved);
  });

  it("shows why a name was refused and stays open", async () => {
    convertToChannel.mockRejectedValue({
      errors: ["Name is already used by another channel in this organization"],
    });
    const { onConverted } = render();

    act(() => button("Convert").click());
    await flush();

    expect(dialog().querySelector('[role="alert"]')!.textContent).toContain("already used");
    expect(onConverted).not.toHaveBeenCalled();
  });

  it("refuses a one-letter name without asking, and Cancel closes", () => {
    const { onClose } = render();
    type("A");
    act(() => button("Convert").click());
    expect(convertToChannel).not.toHaveBeenCalled();
    expect(dialog().querySelector('[role="alert"]')!.textContent).toContain("at least 2 characters");

    act(() => button("Cancel").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
