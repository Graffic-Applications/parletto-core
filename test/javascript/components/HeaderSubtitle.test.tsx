/**
 * The phone's second line under the channel name: the topic, with no member
 * count (PCORE-785).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { Channel } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const channel = (overrides: Partial<Channel> = {}): Channel => ({
  id: 1,
  name: "general",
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
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const subtitle = () =>
  container.querySelector<HTMLElement>('[data-testid="channel-header-subtitle"]');
const detailsButton = () =>
  container.querySelector<HTMLButtonElement>("[data-channel-details]");

describe("channel header second line", () => {
  it("shows only the topic under the name, on phones only", () => {
    const onShowDetails = jest.fn();
    act(() =>
      root.render(
        <Header
          channel={channel({ member_count: 4, description: "Launch plans" })}
          onShowDetails={onShowDetails}
        />
      )
    );

    expect(subtitle()!.textContent).toBe("Launch plans");
    expect(container.textContent).not.toContain("members");
    // Hidden from md up: the desktop header is unchanged
    expect(subtitle()!.className).toContain("md:hidden");
    expect(subtitle()!.className).toContain("truncate");
    // It is inside the button that opens the details
    expect(detailsButton()!.contains(subtitle())).toBe(true);
    act(() => subtitle()!.click());
    expect(onShowDetails).toHaveBeenCalledTimes(1);
  });

  it("is not shown without a topic: the name sits alone", () => {
    act(() =>
      root.render(<Header channel={channel({ member_count: 4 })} onShowDetails={jest.fn()} />)
    );
    expect(subtitle()).toBeNull();
    expect(container.textContent).not.toContain("member");

    act(() =>
      root.render(<Header channel={channel({ description: "  " })} onShowDetails={jest.fn()} />)
    );
    expect(subtitle()).toBeNull();
  });

  it("is never shown in a DM, group DMs included", () => {
    const dm = (member_count: number) =>
      channel({ kind: "direct_message", member_count, description: "ignored" });

    act(() => root.render(<Header channel={dm(2)} onShowDetails={jest.fn()} />));
    expect(subtitle()).toBeNull();

    act(() => root.render(<Header channel={dm(3)} onShowDetails={jest.fn()} />));
    expect(subtitle()).toBeNull();
    expect(container.textContent).not.toContain("members");
  });

  it("is not shown without the details button", () => {
    act(() =>
      root.render(<Header channel={channel({ member_count: 4, description: "Launch plans" })} />)
    );
    expect(subtitle()).toBeNull();
  });
});
