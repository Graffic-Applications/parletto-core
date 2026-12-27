/**
 * The phone channel header's topic button: the second line under the name,
 * which opens the topic dialog instead of the details (PCORE-822).
 */
import { act, useState } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { ChannelTopicDialog } from "../../../app/javascript/react/components/dialogs/ChannelTopicDialog";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { Channel } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { update: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const update = channelsService.update as jest.Mock;

const channel = (overrides: Partial<Channel> = {}): Channel => ({
  id: 1,
  name: "release-planning",
  kind: "public_channel",
  organization_id: 7,
  archived: false,
  deleted: false,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  update.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const topic = () => container.querySelector<HTMLElement>('[data-testid="channel-topic"]');
const subtitle = () =>
  container.querySelector<HTMLElement>('[data-testid="channel-header-subtitle"]');
const detailsButton = () =>
  container.querySelector<HTMLButtonElement>("[data-channel-details]");

describe("phone channel header topic", () => {
  it("is a button of its own under the name, which edits the topic", () => {
    const onEditTopic = jest.fn();
    const onShowDetails = jest.fn();
    act(() =>
      root.render(
        <Header
          channel={channel({ description: "Launch plans" })}
          onEditTopic={onEditTopic}
          onShowDetails={onShowDetails}
        />
      )
    );

    expect(topic()?.tagName).toBe("BUTTON");
    expect(topic()?.textContent).toBe("Launch plans");
    expect(topic()?.getAttribute("aria-haspopup")).toBe("dialog");
    // Shown on phones too, on one line in small type, under the name
    expect(topic()?.className).not.toContain("max-md:hidden");
    expect(topic()?.className).toContain("truncate");
    expect(topic()?.className).toContain("max-md:text-xs");
    expect(topic()?.parentElement?.className).toContain("max-md:flex-col");
    // Not inside the details button, and no second copy in it
    expect(detailsButton()!.contains(topic())).toBe(false);
    expect(subtitle()).toBeNull();

    act(() => topic()!.click());
    expect(onEditTopic).toHaveBeenCalledTimes(1);
    expect(onShowDetails).not.toHaveBeenCalled();

    act(() => detailsButton()!.click());
    expect(onShowDetails).toHaveBeenCalledTimes(1);
    expect(onEditTopic).toHaveBeenCalledTimes(1);
  });

  it("splits the header's height between the name's and the topic's tap areas", () => {
    act(() =>
      root.render(
        <Header channel={channel()} onEditTopic={jest.fn()} onShowDetails={jest.fn()} />
      )
    );
    // The ::after boxes are placed on the wrapper, the 44px of both lines
    expect(topic()?.parentElement?.className).toContain("max-md:relative");
    expect(topic()?.parentElement?.className).toContain("max-md:min-h-11");
    expect(detailsButton()!.className).toContain("after:-top-1.5");
    expect(detailsButton()!.className).toContain("after:bottom-5");
    expect(topic()?.className).toContain("after:top-6");
    expect(topic()?.className).toContain("after:-bottom-1.5");
    // Desktop keeps the plain buttons
    expect(topic()?.className).toContain("md:after:hidden");
    expect(detailsButton()!.className).toContain("md:after:hidden");
  });

  it("offers 'Set a topic' when there is none", () => {
    const onEditTopic = jest.fn();
    act(() =>
      root.render(
        <Header channel={channel()} onEditTopic={onEditTopic} onShowDetails={jest.fn()} />
      )
    );
    expect(topic()?.textContent).toBe("Set a topic");
    act(() => topic()!.click());
    expect(onEditTopic).toHaveBeenCalledTimes(1);
  });

  it("keeps a topic you can't edit as the name's second line, with no affordance", () => {
    act(() =>
      root.render(
        <Header channel={channel({ description: "Read only" })} onShowDetails={jest.fn()} />
      )
    );
    expect(subtitle()?.textContent).toBe("Read only");
    expect(topic()?.tagName).toBe("SPAN");
    expect(topic()?.className).toContain("max-md:hidden");
    expect(detailsButton()!.className).toContain("min-h-11");
    expect(container.textContent).not.toContain("Set a topic");
  });

  it("leaves DMs unchanged", () => {
    act(() =>
      root.render(
        <Header
          channel={channel({ kind: "direct_message", description: "Not here" })}
          onEditTopic={jest.fn()}
          onShowDetails={jest.fn()}
        />
      )
    );
    expect(topic()).toBeNull();
    expect(subtitle()).toBeNull();
    expect(detailsButton()!.className).toContain("min-h-11");
  });

  it("opens the topic dialog full screen with the field focused, and saves", async () => {
    update.mockResolvedValue({ channel: channel({ description: "Ship it" }) });
    const onSaved = jest.fn();
    const Page = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Header
            channel={channel()}
            onEditTopic={() => setOpen(true)}
            onShowDetails={jest.fn()}
          />
          <ChannelTopicDialog
            isOpen={open}
            onClose={() => setOpen(false)}
            channelId={1}
            currentTopic=""
            onSaved={(saved) => {
              onSaved(saved);
              setOpen(false);
            }}
          />
        </>
      );
    };
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <Page />
        </QueryClientProvider>
      )
    );

    act(() => topic()!.click());
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog).not.toBeNull();
    // Full screen on a phone, down to the keyboard
    expect(dialog.className).toContain("max-md:bottom-[var(--keyboard-inset,0px)]");
    const input = dialog.querySelector<HTMLInputElement>("#channel-topic")!;
    expect(document.activeElement).toBe(input);
    const buttons = Array.from(dialog.querySelectorAll("button")).filter((b) =>
      ["Cancel", "Save"].includes(b.textContent ?? "")
    );
    expect(buttons).toHaveLength(2);
    buttons.forEach((b) => expect(b.className).toContain("max-md:h-11"));

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, "Ship it");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      dialog.querySelector("form")!.requestSubmit();
    });

    expect(update).toHaveBeenCalledWith(1, { description: "Ship it" });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});
