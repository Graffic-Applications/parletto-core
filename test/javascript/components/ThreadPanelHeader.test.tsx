/**
 * A thread on a phone says which conversation it is in under "Thread"
 * ("#general", or the DM person's name), and tapping it goes there. The
 * desktop panel keeps its one-line header.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadPanelHeader } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader";
import { threadChannelLabel } from "../../../app/javascript/react/lib/utils/composerLabel";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ThreadPanelHeader", () => {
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

  const render = (props: {
    isMobile: boolean;
    channelLabel?: string;
    onOpenChannel?: () => void;
  }) => {
    act(() => {
      root.render(
        <ThreadPanelHeader onClose={() => {}} onBack={() => {}} {...props} />
      );
    });
  };

  const channelButton = () =>
    container.querySelector<HTMLButtonElement>("[data-thread-channel]");

  it("shows a channel under Thread on a phone, and goes to it when tapped", () => {
    const onOpenChannel = jest.fn();
    render({
      isMobile: true,
      channelLabel: threadChannelLabel({ kind: "public_channel", name: "general" }),
      onOpenChannel,
    });

    expect(container.textContent).toContain("Thread");
    expect(channelButton()!.textContent).toBe("#general");
    expect(channelButton()!.getAttribute("aria-label")).toBe("Go to #general");

    act(() => channelButton()!.click());
    expect(onOpenChannel).toHaveBeenCalledTimes(1);
  });

  it("shows the DM person's name, without a #", () => {
    render({
      isMobile: true,
      channelLabel: threadChannelLabel({
        kind: "direct_message",
        name: "dm-1-2",
        members: [{ id: 2, name: "Alice Smith" }],
      }),
      onOpenChannel: () => {},
    });

    expect(channelButton()!.textContent).toBe("Alice Smith");
  });

  it("keeps the desktop panel's header to Thread alone", () => {
    render({ isMobile: false, channelLabel: "#general", onOpenChannel: () => {} });

    expect(channelButton()).toBeNull();
    expect(container.textContent).toBe("Thread");
  });
});
