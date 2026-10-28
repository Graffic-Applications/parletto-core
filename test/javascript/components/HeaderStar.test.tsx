/**
 * PCORE-221: the star toggle in the channel header.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { Channel } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const star = () => container.querySelector<HTMLButtonElement>('[data-testid="channel-star"]');

describe("channel header star", () => {
  it("stars an unstarred channel and unstars a starred one", () => {
    const onToggleStar = jest.fn();
    act(() => root.render(<Header channel={channel()} onToggleStar={onToggleStar} />));

    expect(star()?.getAttribute("aria-label")).toBe("Star channel");
    expect(star()?.getAttribute("aria-pressed")).toBe("false");
    act(() => star()!.click());
    expect(onToggleStar).toHaveBeenCalledTimes(1);

    act(() => root.render(<Header channel={channel()} onToggleStar={onToggleStar} isStarred />));

    expect(star()?.getAttribute("aria-label")).toBe("Unstar channel");
    expect(star()?.getAttribute("aria-pressed")).toBe("true");
    expect(star()?.querySelector("svg")?.getAttribute("class")).toContain("fill-current");
  });

  it("names a DM as a direct message", () => {
    act(() =>
      root.render(
        <Header channel={channel({ kind: "direct_message" })} onToggleStar={jest.fn()} />
      )
    );

    expect(star()?.getAttribute("aria-label")).toBe("Star direct message");
  });

  it("is not shown without onToggleStar", () => {
    act(() => root.render(<Header channel={channel()} />));

    expect(star()).toBeNull();
  });
});
