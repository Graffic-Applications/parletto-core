/**
 * The phone's Search button in the channel and thread headers.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { ThreadPanelHeader } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader";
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

const search = () => container.querySelector<HTMLButtonElement>('button[aria-label="Search"]');

describe("header Search button", () => {
  it("is in a channel or DM header with onSearch, for phones only", () => {
    const onSearch = jest.fn();
    act(() => root.render(<Header channel={channel()} onSearch={onSearch} />));

    expect(search()!.className).toContain("md:hidden");
    expect(search()!.className).toContain("min-h-11");
    act(() => search()!.click());
    expect(onSearch).toHaveBeenCalledTimes(1);

    act(() => root.render(<Header channel={channel({ kind: "direct_message" })} onSearch={onSearch} />));
    expect(search()).not.toBeNull();

    act(() => root.render(<Header channel={channel()} />));
    expect(search()).toBeNull();
  });

  it("is in a thread's header on a phone", () => {
    const onSearch = jest.fn();
    act(() =>
      root.render(<ThreadPanelHeader onClose={jest.fn()} onBack={jest.fn()} isMobile onSearch={onSearch} />)
    );

    act(() => search()!.click());
    expect(onSearch).toHaveBeenCalledTimes(1);

    act(() =>
      root.render(<ThreadPanelHeader onClose={jest.fn()} onBack={jest.fn()} isMobile={false} onSearch={onSearch} />)
    );
    expect(search()).toBeNull();
  });
});
