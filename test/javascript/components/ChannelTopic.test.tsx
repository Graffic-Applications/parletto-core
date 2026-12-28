/**
 * A channel's topic (description) in the channel header, and in the
 * channel browser / quick switcher results.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { ChannelNewForm } from "../../../app/javascript/react/components/forms/ChannelNewForm";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { Channel } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { search: jest.fn(), create: jest.fn(), join: jest.fn(), show: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: jest.fn(),
}));

jest.mock("../../../app/javascript/react/components/forms/AddPeopleToChannelDialog", () => ({
  __esModule: true,
  default: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const search = channelsService.search as jest.Mock;
const create = channelsService.create as jest.Mock;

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

const topic = () => container.querySelector<HTMLElement>('[data-testid="channel-topic"]');

describe("channel header topic", () => {
  const renderHeader = (props: Partial<React.ComponentProps<typeof Header>>) =>
    act(() => {
      root.render(<Header channel={channel()} {...props} />);
    });

  it("shows the topic on one line with the full text in the title, and edits it on click", () => {
    const onEditTopic = jest.fn();
    const text = "Shipping the next release, with notes, dates and who does what";
    renderHeader({ channel: channel({ description: text }), onEditTopic });

    expect(topic()?.tagName).toBe("BUTTON");
    expect(topic()?.textContent).toBe(text);
    expect(topic()?.getAttribute("title")).toBe(text);
    expect(topic()?.className).toContain("truncate");
    // Narrow headers cut the topic before the channel name
    expect(topic()?.className).toContain("shrink-[100]");

    act(() => topic()!.click());
    expect(onEditTopic).toHaveBeenCalledTimes(1);
  });

  it("offers 'Set a topic' when there is none and the user may set it", () => {
    const onEditTopic = jest.fn();
    renderHeader({ onEditTopic });

    expect(topic()?.textContent).toBe("Set a topic");
    act(() => topic()!.click());
    expect(onEditTopic).toHaveBeenCalledTimes(1);
  });

  it("shows the topic read-only, and no affordance, for someone who can't edit it", () => {
    renderHeader({ channel: channel({ description: "Read only" }) });
    expect(topic()?.tagName).toBe("SPAN");
    expect(topic()?.getAttribute("title")).toBe("Read only");

    renderHeader({});
    expect(topic()).toBeNull();
    expect(container.textContent).not.toContain("Set a topic");
  });

  it("never shows a topic for a DM", () => {
    renderHeader({
      channel: channel({ kind: "direct_message", description: "Not here" }),
      onEditTopic: jest.fn(),
    });
    expect(topic()).toBeNull();
  });
});

describe("channel browser topic", () => {
  const typeInto = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const settleSearch = () =>
    act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });

  beforeEach(() => {
    jest.useFakeTimers();
    search.mockReset().mockResolvedValue({
      channels: [
        { id: 1, name: "release-planning", description: "Shipping the next release", score: 80, member_count: 3, is_member: false, archived: false },
        { id: 2, name: "random", description: null, score: 40, member_count: 2, is_member: true, archived: false },
      ],
      direct_messages: [],
    });
    create.mockReset().mockResolvedValue({ success: true, channel: { id: 5 } });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7/channels/new"]}>
            <Routes>
              <Route path="/organizations/:organizationId/channels/new" element={<ChannelNewForm />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const combobox = () => container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const option = (name: string) =>
    Array.from(container.querySelectorAll('[role="option"]')).find((o) =>
      o.textContent?.includes(name)
    ) as HTMLElement;

  it("shows a channel's description under its name when it has one", async () => {
    typeInto(combobox(), "r");
    await settleSearch();

    const withTopic = option("release-planning");
    const described = Array.from(withTopic.querySelectorAll("div")).find(
      (d) => d.textContent === "Shipping the next release"
    );
    expect(described).toBeTruthy();
    expect(described!.getAttribute("title")).toBe("Shipping the next release");

    expect(option("random").textContent).toBe("#random2 membersOpen");
  });

  it("sends the optional description when creating a channel", async () => {
    typeInto(combobox(), "launch");
    await settleSearch();

    const description = container.querySelector<HTMLInputElement>("#new-channel-description")!;
    expect(description.maxLength).toBe(250);
    typeInto(description, "  Launch day  ");

    const createButton = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Create"
    )!;
    await act(async () => {
      createButton.click();
      await Promise.resolve();
    });

    expect(create).toHaveBeenCalledWith({ name: "launch", description: "Launch day", private: false });
  });
});
