/**
 * The channel details (PCORE-725): the header's channel name opens a dialog
 * with About, Members, Pinned and Files tabs. About has the topic, who created
 * it and when, the member count, the id with Copy link, and the actions; the
 * other tabs reuse the Members and Pinned lists and the Files rows.
 * Notifications are one row that opens a sheet with All / Mentions / Nothing,
 * and a separate Mute switch, as in Slack (PCORE-771).
 */
import React, { act, useState } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChannelDetailsDialog,
  ChannelDetailsTab,
} from "../../../app/javascript/react/components/dialogs/ChannelDetailsDialog";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { ChannelPinsProvider } from "../../../app/javascript/react/contexts/ChannelPinsContext";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { pinsService } from "../../../app/javascript/react/lib/services/pins";
import { filesService } from "../../../app/javascript/react/lib/services/files";
import type {
  ChannelWithMembership,
  NotificationLevel,
} from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), removeMember: jest.fn(), setManager: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/pins", () => ({
  pinsService: { list: jest.fn(), pin: jest.fn(), unpin: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channelBookmarks", () => ({
  channelBookmarksService: { list: jest.fn().mockResolvedValue({ success: true, bookmarks: [] }) },
}));
jest.mock("../../../app/javascript/react/lib/services/files", () => ({
  filesService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada", email: "ada@example.com" } }),
}));

jest.mock("../../../app/javascript/react/contexts/PresenceContext", () => ({
  usePresence: () => ({ isOnline: () => false, statusFor: () => null }),
}));

jest.mock("../../../app/javascript/react/lib/utils/browser_detection", () => ({
  isMobileDevice: jest.fn(() => false),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = channelsService.members as jest.Mock;
const setManager = channelsService.setManager as jest.Mock;
const pinsList = pinsService.list as jest.Mock;
const filesList = filesService.list as jest.Mock;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const channel = (overrides: Partial<ChannelWithMembership> = {}): ChannelWithMembership => ({
  id: 3,
  name: "design",
  description: "Pixels and type",
  kind: "public_channel",
  organization_id: 7,
  archived: false,
  deleted: false,
  created_at: "2026-11-12T10:00:00Z",
  updated_at: "2026-11-12T10:00:00Z",
  created_by: { id: 2, name: "Bea" },
  member_count: 2,
  is_member: true,
  ...overrides,
});

const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement | null;
const tabs = () => Array.from(document.querySelectorAll('[role="tab"]')) as HTMLElement[];
const tab = (label: string) => tabs().find((t) => t.textContent === label)!;
const panel = () => document.querySelector('[role="tabpanel"]') as HTMLElement;
const buttonNamed = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label
  ) as HTMLButtonElement | undefined;
const notificationsRow = () =>
  Array.from(dialog()!.querySelectorAll('button[aria-haspopup="dialog"]')).find((b) =>
    b.textContent?.startsWith("Notifications")
  ) as HTMLButtonElement;
const levelShown = () =>
  document.querySelector('[data-testid="channel-details-notification-level"]')!.textContent;
const sheet = () =>
  document.querySelector('[data-testid="notification-level-sheet"]') as HTMLElement | null;
const sheetRadios = () => Array.from(sheet()!.querySelectorAll('[role="radio"]')) as HTMLElement[];
const muteSwitch = () =>
  dialog()!.querySelector('button[role="switch"][aria-describedby="channel-details-mute-hint"]') as HTMLElement;
const click = async (element: Element) => {
  act(() => {
    (element as HTMLElement).click();
  });
  await flush();
  await flush();
};

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

describe("ChannelDetailsDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let actions: Record<string, jest.Mock>;
  // The channel's can_edit_managers
  let canEditManagers: boolean;

  // The page's wiring: the header's name opens it on About
  const Page: React.FC<{
    channel: ChannelWithMembership;
    previewing?: boolean;
    level: NotificationLevel;
  }> = ({ channel: shown, previewing, level }) => {
    const [detailsTab, setDetailsTab] = useState<ChannelDetailsTab | null>(null);
    return (
      <>
        <Header channel={shown} onShowDetails={() => setDetailsTab("about")} />
        <ChannelDetailsDialog
          channel={shown}
          tab={detailsTab}
          onTabChange={setDetailsTab}
          onClose={() => setDetailsTab(null)}
          previewing={previewing}
          onEditTopic={actions.onEditTopic}
          onToggleStar={actions.onToggleStar}
          onSetNotificationLevel={actions.onSetNotificationLevel}
          notificationLevel={level}
          onLeave={actions.onLeave}
          onCloseConversation={actions.onCloseConversation}
          onAddPeople={actions.onAddPeople}
          onSearchInChannel={actions.onSearchInChannel}
          onToggleJoinLeaveMessages={actions.onToggleJoinLeaveMessages}
          onMakePrivate={actions.onMakePrivate}
          onConvertToChannel={actions.onConvertToChannel}
          canEditManagers={canEditManagers}
        />
      </>
    );
  };

  const render = async (
    shown = channel(),
    previewing = false,
    level: NotificationLevel = "mentions"
  ) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id/*"
                element={
                  <ChannelPinsProvider channelId={3}>
                    <Page channel={shown} previewing={previewing} level={level} />
                    <Location />
                  </ChannelPinsProvider>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await flush();
  };

  const openDetails = () =>
    click(document.querySelector("button[data-channel-details]")!);

  beforeEach(() => {
    canEditManagers = false;
    actions = {
      onEditTopic: jest.fn(),
      onToggleStar: jest.fn(),
      onSetNotificationLevel: jest.fn(),
      onLeave: jest.fn(),
      onCloseConversation: jest.fn(),
      onAddPeople: jest.fn(),
      onSearchInChannel: jest.fn(),
    };
    members.mockReset().mockResolvedValue([{ id: 2, name: "Bea" }]);
    pinsList.mockReset().mockResolvedValue({ success: true, pins: [] });
    filesList.mockReset().mockResolvedValue({ files: [], has_more: false, next_before: null });
    (toast.success as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("opens from the channel name on About, with the topic, creator, members and id", async () => {
    await render();
    const name = document.querySelector("button[data-channel-details]")!;
    expect(name.closest("h2")).not.toBeNull();
    expect(name.getAttribute("aria-haspopup")).toBe("dialog");
    expect(name.textContent).toContain("design");
    expect(dialog()).toBeNull();

    await openDetails();

    expect(dialog()).not.toBeNull();
    expect(dialog()!.getAttribute("aria-labelledby")).toBeTruthy();
    expect(tabs().map((t) => t.textContent)).toEqual(["About", "Members", "Pinned", "Files"]);
    expect(tab("About").getAttribute("aria-selected")).toBe("true");
    expect(panel().getAttribute("aria-labelledby")).toBe(tab("About").id);
    const text = panel().textContent;
    expect(text).toContain("Pixels and type");
    expect(text).toContain("By Bea on 12 November 2026");
    expect(text).toContain("2 members");
    expect(document.querySelector('[data-testid="channel-details-id"]')!.textContent).toBe("3");
  });

  it("copies the channel's link", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await render();
    await openDetails();

    await click(buttonNamed("Copy link")!);

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/organizations/7/channels/3`);
    expect(toast.success).toHaveBeenCalledWith("Link copied");
  });

  it("switches tabs by click and arrow keys: Members, Pinned and the channel's Files", async () => {
    filesList.mockResolvedValue({
      files: [
        {
          id: 40,
          filename: "mockup.png",
          content_type: "image/png",
          byte_size: 2048,
          url: "/uploads/mockup.png",
          shared_at: new Date().toISOString(),
          message_id: 9,
          thread_root_id: null,
          channel: { id: 3, name: "design", kind: "public_channel" },
          user: { id: 2, name: "Bea" },
        },
      ],
      has_more: false,
      next_before: null,
    });
    await render();
    await openDetails();

    await click(tab("Members"));
    expect(tab("Members").getAttribute("aria-selected")).toBe("true");
    expect(members).toHaveBeenCalledWith(3);
    expect(panel().querySelector('ul[aria-label="Channel members"]')!.textContent).toContain("Bea");
    expect(panel().textContent).toContain("2 members");

    act(() => {
      tab("Members").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    await flush();
    expect(tab("Pinned").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("Pinned"));
    expect(panel().textContent).toContain("Nothing is pinned yet");

    await click(tab("Files"));
    await flush();
    expect(filesList).toHaveBeenCalledWith({ channelId: 3 }, undefined);
    const row = panel().querySelector("[data-file-row='40']")!;
    expect(row.textContent).toContain("mockup.png");
    expect(row.textContent).toContain("Bea");

    // The image opens in the viewer over the details; closing it goes back
    await click(row.querySelector("button[aria-label='View mockup.png']") as HTMLElement);
    const viewer = () => document.querySelector("[data-image-viewer-card] img");
    expect(viewer()!.getAttribute("src")).toBe("/uploads/mockup.png");
    await click(document.querySelector("button[aria-label='Close'][class*='rounded-full']") as HTMLElement);
    expect(viewer()).toBeNull();
    expect(dialog()).not.toBeNull();
    expect(panel().querySelector("[data-file-row='40']")).not.toBeNull();

    // Its message link closes the details and goes to the message
    await click(Array.from(row.querySelectorAll("a")).find((a) => a.textContent === "Open message")!);
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="location"]')!.textContent).toBe(
      "/organizations/7/channels/3?message=9"
    );
  });

  it("says when a channel has no files", async () => {
    await render();
    await openDetails();
    await click(tab("Files"));
    await flush();
    expect(panel().textContent).toContain("No files yet");
  });

  it("leaves out Members and Files while previewing a public channel", async () => {
    await render(channel({ is_member: false }), true);
    await openDetails();
    expect(tabs().map((t) => t.textContent)).toEqual(["About", "Pinned"]);
  });

  it("About's actions: Star and notifications stay open, Edit topic and Leave close it first", async () => {
    await render();
    await openDetails();

    await click(buttonNamed("Star")!);
    expect(actions.onToggleStar).toHaveBeenCalled();
    await click(notificationsRow());
    await click(sheetRadios()[2]);
    expect(actions.onSetNotificationLevel).toHaveBeenCalledWith("nothing");
    expect(dialog()).not.toBeNull();

    await click(buttonNamed("Edit topic")!);
    expect(actions.onEditTopic).toHaveBeenCalled();
    expect(dialog()).toBeNull();

    await openDetails();
    await click(buttonNamed("Leave channel")!);
    expect(actions.onLeave).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("one Notifications row shows the level and opens a sheet of All / Mentions / Nothing", async () => {
    await render();
    await openDetails();
    expect(notificationsRow().disabled).toBe(false);
    expect(levelShown()).toBe("Only mentions");
    expect(sheet()).toBeNull();

    await click(notificationsRow());
    expect(sheet()).not.toBeNull();
    expect(sheetRadios().map((r) => r.textContent)).toEqual([
      "All messagesEvery new message notifies you",
      "Only mentionsOnly messages that mention you",
      "NothingNo notifications, but it still shows unread",
    ]);
    expect(sheetRadios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);

    // Picking the level already set changes nothing but closes the sheet
    await click(sheetRadios()[1]);
    expect(actions.onSetNotificationLevel).not.toHaveBeenCalled();
    expect(sheet()).toBeNull();

    await click(notificationsRow());
    await click(sheetRadios()[0]);
    expect(actions.onSetNotificationLevel).toHaveBeenCalledWith("all");
    expect(sheet()).toBeNull();
    expect(dialog()).not.toBeNull();
  });

  it("Mute is its own switch: on mutes, off goes back to All messages", async () => {
    await render();
    await openDetails();
    expect(muteSwitch().getAttribute("aria-checked")).toBe("false");
    await click(muteSwitch());
    expect(actions.onSetNotificationLevel).toHaveBeenCalledWith("muted");
    act(() => root.unmount());

    root = createRoot(container);
    actions.onSetNotificationLevel.mockClear();
    await render(channel(), false, "muted");
    await openDetails();
    expect(muteSwitch().getAttribute("aria-checked")).toBe("true");
    // Muted still notifies of mentions; the level waits until unmuted
    expect(notificationsRow().disabled).toBe(true);
    expect(levelShown()).toBe("Only mentions");
    await click(muteSwitch());
    expect(actions.onSetNotificationLevel).toHaveBeenCalledWith("all");
  });

  it("Show when people join or leave is a switch, on unless the channel turned it off (PCORE-825)", async () => {
    const joinLeaveSwitch = () =>
      Array.from(dialog()!.querySelectorAll('button[role="switch"]')).find((b) =>
        b.textContent?.includes("Show when people join or leave")
      ) as HTMLElement | undefined;

    await render();
    await openDetails();
    expect(joinLeaveSwitch()).toBeUndefined();
    act(() => root.unmount());

    actions.onToggleJoinLeaveMessages = jest.fn();
    root = createRoot(container);
    await render();
    await openDetails();
    expect(joinLeaveSwitch()!.getAttribute("aria-checked")).toBe("true");
    expect(joinLeaveSwitch()!.className).toContain("min-h-11");
    await click(joinLeaveSwitch()!);
    expect(actions.onToggleJoinLeaveMessages).toHaveBeenCalledTimes(1);
    // A setting, like the posting restriction: the details stay open
    expect(dialog()).not.toBeNull();
    act(() => root.unmount());

    root = createRoot(container);
    await render(channel({ join_leave_messages_enabled: false }));
    await openDetails();
    expect(joinLeaveSwitch()!.getAttribute("aria-checked")).toBe("false");
  });

  it("Change to a private channel shows where it may be done, and closes the details for the confirm (PCORE-828)", async () => {
    const makePrivate = () =>
      Array.from(dialog()!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Change to a private channel")
      ) as HTMLElement | undefined;

    await render();
    await openDetails();
    expect(makePrivate()).toBeUndefined();
    act(() => root.unmount());

    actions.onMakePrivate = jest.fn();
    root = createRoot(container);
    await render();
    await openDetails();
    expect(makePrivate()!.className).toContain("min-h-11");
    await click(makePrivate()!);
    expect(actions.onMakePrivate).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    act(() => root.unmount());

    // Never on a channel that is already private
    root = createRoot(container);
    await render(channel({ kind: "private_channel" }));
    await openDetails();
    expect(makePrivate()).toBeUndefined();
  });

  it("Convert to a private channel shows in a DM that may be converted, and closes the details for the name (PCORE-842)", async () => {
    const convert = () =>
      Array.from(dialog()!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Convert to a private channel")
      ) as HTMLElement | undefined;
    const groupDM = channel({
      kind: "direct_message",
      members: [
        { id: 1, name: "Ada" },
        { id: 2, name: "Bea" },
        { id: 4, name: "Cy" },
      ],
    });

    // Not offered (a 1:1, a guest, a bot in it): the page leaves it out
    await render(groupDM);
    await openDetails();
    expect(convert()).toBeUndefined();
    act(() => root.unmount());

    // Never on a channel
    actions.onConvertToChannel = jest.fn();
    root = createRoot(container);
    await render();
    await openDetails();
    expect(convert()).toBeUndefined();
    act(() => root.unmount());

    root = createRoot(container);
    await render(groupDM);
    await openDetails();
    expect(convert()!.className).toContain("min-h-11");
    await click(convert()!);
    expect(actions.onConvertToChannel).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("a DM's switch is Mute conversation", async () => {
    await render(channel({ kind: "direct_message", members: [{ id: 2, name: "Bea" }] }));
    await openDetails();
    expect(muteSwitch().textContent).toContain("Mute conversation");
  });

  it("Search in this channel, a computer's only, closes it first", async () => {
    await render();
    await openDetails();
    const search = buttonNamed("Search in this channel")!;
    expect(search.className).toContain("max-md:hidden");
    await click(search);
    expect(actions.onSearchInChannel).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("Add people in the Members tab closes it first", async () => {
    await render();
    await openDetails();
    await click(tab("Members"));
    await click(buttonNamed("Add people")!);
    expect(actions.onAddPeople).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("Escape closes it", async () => {
    await render();
    await openDetails();
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await flush();
    expect(dialog()).toBeNull();
  });

  it("a DM shows who it is with and no topic", async () => {
    await render(
      channel({
        kind: "direct_message",
        name: "dm-1-2",
        description: null,
        members: [{ id: 2, name: "Bea" }],
      })
    );
    expect(document.querySelector("button[data-channel-details]")!.textContent).toContain(
      "DM with Bea"
    );
    await openDetails();
    expect(dialog()!.textContent).toContain("DM with Bea");
    expect(document.querySelector('[data-testid="channel-details-topic"]')).toBeNull();
    expect(buttonNamed("Leave channel")).toBeUndefined();
    expect(tabs().map((t) => t.textContent)).toEqual(["About", "Members", "Pinned", "Files"]);
  });

  it("a DM offers Close conversation instead of Leave, and a channel doesn't", async () => {
    await render(
      channel({
        kind: "direct_message",
        name: "dm-1-2",
        description: null,
        members: [{ id: 2, name: "Bea" }],
      })
    );
    await openDetails();
    await click(buttonNamed("Close conversation")!);
    expect(actions.onCloseConversation).toHaveBeenCalled();
    expect(dialog()).toBeNull();

    await render();
    await openDetails();
    expect(buttonNamed("Close conversation")).toBeUndefined();
  });

  // Slack's Channel Managers (PCORE-980)
  const managedBy = () =>
    document.querySelector('[data-testid="channel-details-managers"]')?.textContent;

  it("shows who manages the channel in About, with Edit for someone who may change it", async () => {
    await render(channel({ managers: [{ id: 2, name: "Bea" }, { id: 4, name: "Cy" }] }));
    await openDetails();
    expect(managedBy()).toBe("Bea, Cy");
    expect(buttonNamed("Edit channel managers")).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(container);
    canEditManagers = true;
    await render(channel({ managers: [] }));
    await openDetails();
    expect(managedBy()).toBe("No channel managers");
    await click(buttonNamed("Edit channel managers")!);
    expect(tab("Members").getAttribute("aria-selected")).toBe("true");
  });

  it("has no Managed by in a DM", async () => {
    await render(channel({ kind: "direct_message", managers: [] }));
    await openDetails();
    expect(managedBy()).toBeUndefined();
  });

  it("makes a member a channel manager, or removes one, from the Members tab", async () => {
    canEditManagers = true;
    members.mockResolvedValue([
      { id: 2, name: "Bea", manager: true },
      { id: 4, name: "Cy" },
      { id: 5, name: "Gus", guest: true },
    ]);
    setManager.mockReset().mockResolvedValue({ success: true });
    await render(channel({ managers: [{ id: 1, name: "Ada" }, { id: 2, name: "Bea" }] }));
    await openDetails();
    await click(tab("Members"));

    const rows = Array.from(panel().querySelectorAll("li"));
    expect(rows[0].textContent).toContain("Ada (you)");
    expect(rows[0].textContent).toContain("Channel Manager");
    expect(rows[1].textContent).toContain("Channel Manager");
    expect(rows[2].textContent).not.toContain("Channel Manager");
    expect(buttonNamed("Make Gus channel manager")).toBeUndefined();
    await click(buttonNamed("Make Cy channel manager")!);
    expect(setManager).toHaveBeenCalledWith(3, 4, true);
    expect(toast.success).toHaveBeenCalledWith("Cy is now a channel manager");

    await click(buttonNamed("Remove Bea as channel manager")!);
    expect(setManager).toHaveBeenCalledWith(3, 2, false);
    expect(toast.success).toHaveBeenCalledWith("Bea is no longer a channel manager");
  });

  it("offers no manager buttons without can_edit_managers", async () => {
    members.mockResolvedValue([{ id: 2, name: "Bea", manager: true }]);
    await render();
    await openDetails();
    await click(tab("Members"));
    expect(panel().textContent).toContain("Channel Manager");
    expect(buttonNamed("Remove Bea as channel manager")).toBeUndefined();
  });
});

describe("Header with channel details", () => {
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

  const render = (onShowDetails?: () => void, tabs?: React.ReactNode) =>
    act(() =>
      root.render(
        <Header
          channel={channel()}
          onShowDetails={onShowDetails}
          onEditTopic={() => {}}
          onSearch={() => {}}
          tabs={tabs}
        />
      )
    );

  const classOf = (selector: string) => container.querySelector(selector)!.className;

  it("keeps a topic it can edit on a phone, under the name (PCORE-822)", () => {
    render(() => {});
    expect(classOf('[data-testid="channel-topic"]')).not.toContain("max-md:hidden");
    // Search stays beside the name
    expect(classOf('button[aria-label="Search"]')).not.toContain("max-md:hidden");
  });

  it("has no menu of its own: the details hold its actions (PCORE-780)", () => {
    render(() => {});
    expect(container.querySelector('button[aria-label="Channel actions"]')).toBeNull();
    expect(container.querySelector('[data-testid="channel-star"]')).toBeNull();
    expect(container.querySelectorAll("button").length).toBe(3); // name, topic, Search
  });

  it("puts the tabs it is given at the right of the row", () => {
    render(() => {}, <div role="tablist" aria-label="Channel views" />);
    const tablist = container.querySelector('[role="tablist"]')!;
    expect(tablist.parentElement!.contains(container.querySelector('button[aria-label="Search"]'))).toBe(
      true
    );
  });

  it("keeps a plain name without it", () => {
    render(undefined);
    expect(container.querySelector("button[data-channel-details]")).toBeNull();
    expect(container.querySelector("h2")!.textContent).toBe("design");
  });
});
