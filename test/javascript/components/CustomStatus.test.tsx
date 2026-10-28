/**
 * PCORE-213: a member's custom status (emoji and short text) next to their
 * name. PresenceChannel delivers every status, then each change; the members
 * dialog and user popover read them from PresenceProvider and drop expired
 * ones.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PresenceProvider } from "../../../app/javascript/react/contexts/PresenceContext";
import { ChannelMembersDialog } from "../../../app/javascript/react/components/dialogs/ChannelMembersDialog";
import { UserPopover } from "../../../app/javascript/react/components/ui/UserPopover";
import { statusExpiresAt } from "../../../app/javascript/react/components/forms/CustomStatusSection";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { UseActionCableOptions } from "../../../app/javascript/react/lib/hooks/useActionCable";
import { User } from "../../../app/javascript/react/types";

const cable: { options?: UseActionCableOptions } = {};
jest.mock("../../../app/javascript/react/lib/hooks/useActionCable", () => ({
  useActionCable: (options: UseActionCableOptions) => {
    cable.options = options;
    return null;
  },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), checkExistingDM: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Me", email: "me@example.com" },
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ana: User = {
  id: 2,
  name: "Ana",
  email: "ana@example.com",
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
};
const ben: User = { ...ana, id: 3, name: "Ben", email: "ben@example.com" };

const inAnHour = () => new Date(Date.now() + 60 * 60_000).toISOString();
const aMinuteAgo = () => new Date(Date.now() - 60_000).toISOString();

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  cable.options = undefined;
  (channelsService.members as jest.Mock).mockResolvedValue([ana, ben]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const receive = (data: unknown) =>
  act(() => {
    cable.options!.onReceived!(data);
  });

describe("custom status in the user popover", () => {
  const renderPopover = () =>
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            <UserPopover user={ana}>
              <span>Ana</span>
            </UserPopover>
          </PresenceProvider>
        </MemoryRouter>
      );
    });

  const openPopover = () =>
    act(() => {
      container
        .querySelector("span")!
        .parentElement!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

  const statusText = () =>
    container.querySelector("[data-testid='user-popover-status']")?.textContent;

  it("shows the emoji, the full text, and says it to screen readers", () => {
    renderPopover();
    openPopover();
    expect(statusText()).toBeUndefined();

    const text = "Heads down on the quarterly report until the afternoon standup";
    receive({
      type: "online",
      user_ids: [],
      statuses: { "2": { emoji: "📅", text, expires_at: inAnHour() } },
    });

    expect(statusText()).toBe(text);
    const emoji = container.querySelector("span[title]") as HTMLElement;
    expect(emoji.getAttribute("title")).toBe(text);
    expect(emoji.querySelector("[aria-hidden='true']")?.textContent).toBe("📅");
    expect(emoji.querySelector(".sr-only")?.textContent).toBe(`Status: ${text}`);
  });

  it("follows live changes and clears", () => {
    renderPopover();
    openPopover();
    receive({ type: "online", user_ids: [], statuses: {} });

    receive({
      type: "status",
      user_id: 2,
      status: { emoji: "🌴", text: "On vacation", expires_at: null },
    });
    expect(statusText()).toBe("On vacation");

    receive({ type: "status", user_id: 2, status: null });
    expect(statusText()).toBeUndefined();
    expect(container.textContent).not.toContain("🌴");
  });

  it("does not show an expired status", () => {
    renderPopover();
    openPopover();
    receive({
      type: "online",
      user_ids: [],
      statuses: { "2": { emoji: "📅", text: "In a meeting", expires_at: aMinuteAgo() } },
    });

    expect(statusText()).toBeUndefined();
    expect(container.textContent).not.toContain("📅");
  });
});

describe("custom status in the channel members dialog", () => {
  it("puts the emoji next to each name, the text for screen readers", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <PresenceProvider organizationId={7}>
            <ChannelMembersDialog isOpen onClose={() => {}} channelId={5} />
          </PresenceProvider>
        </QueryClientProvider>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    receive({
      type: "online",
      user_ids: [],
      statuses: {
        "1": { emoji: "🏠", text: "Working remotely", expires_at: null },
        "3": { emoji: "🤒", text: "Out sick", expires_at: inAnHour() },
      },
    });

    const row = (name: string) =>
      Array.from(document.body.querySelectorAll("li")).find((li) =>
        li.textContent?.includes(name)
      )!;
    expect(row("Me (you)").textContent).toContain("Status: Working remotely");
    expect(row("Ben").textContent).toContain("🤒");
    expect(row("Ben").textContent).toContain("Status: Out sick");
    expect(row("Ana").textContent).not.toContain("Status:");
  });
});

describe("statusExpiresAt", () => {
  // Wednesday 28 October 2026, 15:20 local time
  const now = new Date(2026, 9, 28, 15, 20);

  it("counts minutes and hours from now", () => {
    expect(statusExpiresAt("30_minutes", now)).toEqual(new Date(2026, 9, 28, 15, 50));
    expect(statusExpiresAt("1_hour", now)).toEqual(new Date(2026, 9, 28, 16, 20));
    expect(statusExpiresAt("4_hours", now)).toEqual(new Date(2026, 9, 28, 19, 20));
  });

  it("ends today at midnight and this week at Sunday's midnight", () => {
    expect(statusExpiresAt("today", now)).toEqual(new Date(2026, 9, 29));
    expect(statusExpiresAt("this_week", now)).toEqual(new Date(2026, 10, 2));
    // On a Sunday, this week is today
    expect(statusExpiresAt("this_week", new Date(2026, 10, 1, 9))).toEqual(
      new Date(2026, 10, 2)
    );
  });

  it("never clears with Don't clear", () => {
    expect(statusExpiresAt("never", now)).toBeNull();
  });
});
