/**
 * The phone's second line under the channel name: "4 members · <topic>".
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
  it("shows the member count and topic under the name, on phones only", () => {
    const onShowDetails = jest.fn();
    act(() =>
      root.render(
        <Header
          channel={channel({ member_count: 4, description: "Launch plans" })}
          onShowDetails={onShowDetails}
        />
      )
    );

    expect(subtitle()!.textContent).toBe("4 members · Launch plans");
    // Hidden from md up: the desktop header is unchanged
    expect(subtitle()!.className).toContain("md:hidden");
    expect(subtitle()!.className).toContain("truncate");
    // It is inside the button that opens the details
    expect(detailsButton()!.contains(subtitle())).toBe(true);
    act(() => subtitle()!.click());
    expect(onShowDetails).toHaveBeenCalledTimes(1);
  });

  it("shows only what there is", () => {
    act(() =>
      root.render(<Header channel={channel({ member_count: 1 })} onShowDetails={jest.fn()} />)
    );
    expect(subtitle()!.textContent).toBe("1 member");

    act(() =>
      root.render(<Header channel={channel({ description: "Launch plans" })} onShowDetails={jest.fn()} />)
    );
    expect(subtitle()!.textContent).toBe("Launch plans");

    act(() => root.render(<Header channel={channel()} onShowDetails={jest.fn()} />));
    expect(subtitle()).toBeNull();
  });

  it("shows no topic in a DM, and a count only in a group DM", () => {
    const dm = (member_count: number) =>
      channel({ kind: "direct_message", member_count, description: "ignored" });

    act(() => root.render(<Header channel={dm(2)} onShowDetails={jest.fn()} />));
    expect(subtitle()).toBeNull();

    act(() => root.render(<Header channel={dm(3)} onShowDetails={jest.fn()} />));
    expect(subtitle()!.textContent).toBe("3 members");
  });

  it("is not shown without the details button", () => {
    act(() =>
      root.render(<Header channel={channel({ member_count: 4, description: "Launch plans" })} />)
    );
    expect(subtitle()).toBeNull();
  });
});
