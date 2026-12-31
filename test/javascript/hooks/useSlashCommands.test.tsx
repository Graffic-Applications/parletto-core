/**
 * Running slash commands on send. /shrug and /me change the
 * message, the others call the existing channel and user APIs and send
 * nothing, unknown commands are sent as typed and "//" sends a literal "/".
 * The commands of the bots in the channel follow the built-ins and go to
 * their bot.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { useSlashCommands } from "../../../app/javascript/react/lib/hooks/useSlashCommands";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { channelCommandsService } from "../../../app/javascript/react/lib/services/channelCommands";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { SHRUG } from "../../../app/javascript/react/lib/utils/slashCommands";
import { setConversationMediaCollapsed } from "../../../app/javascript/react/lib/hooks/useCollapsedMedia";
import {
  clearSharedItems,
  readSharedItems,
} from "../../../app/javascript/react/lib/utils/sharedItems";
import { OPEN_MESSAGE_SEARCH_EVENT } from "../../../app/javascript/react/lib/utils/messageSearchFilters";

const mockNavigate = jest.fn();
const mockOpenKeyboardShortcuts = jest.fn();
jest.mock("../../../app/javascript/react/contexts/KeyboardShortcutsContext", () => ({
  useOpenKeyboardShortcuts: () => mockOpenKeyboardShortcuts,
}));
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock("sonner", () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));

const mockRefreshUser = jest.fn().mockResolvedValue(undefined);
const mockSetUser = jest.fn();
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Ana" },
    refreshUser: mockRefreshUser,
    setUser: mockSetUser,
  }),
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    update: jest.fn(),
    search: jest.fn(),
    join: jest.fn(),
    members: jest.fn(),
    dmMembers: jest.fn(),
    checkExistingDM: jest.fn(),
    createDM: jest.fn(),
  },
}));
jest.mock("../../../app/javascript/react/lib/hooks/useCollapsedMedia", () => ({
  setConversationMediaCollapsed: jest.fn(),
}));
jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { update: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/channelCommands", () => ({
  channelCommandsService: { list: jest.fn(), run: jest.fn() },
}));

const DEPLOY = {
  name: "deploy",
  args: "[env]",
  hint: "Deploy to an environment",
  bot: { id: 9, name: "Deploybot" },
};

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Hook = ReturnType<typeof useSlashCommands>;

describe("useSlashCommands", () => {
  let container: HTMLDivElement;
  let root: Root;
  let hook: Hook;
  let onTopicChanged: jest.Mock;
  let queryClient: QueryClient;

  const render = (
    props: Partial<Parameters<typeof useSlashCommands>[0]>
  ) => {
    const Harness = () => {
      hook = useSlashCommands({
        channelId: 5,
        organizationId: 3,
        onTopicChanged,
        ...props,
      });
      return null;
    };
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>
      )
    );
  };

  // Lets the bot commands query settle: React Query notifies on a timeout
  const settle = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  // The composer sends Trix's HTML and plain text, which ends with a line break
  const run = (typed: string) =>
    hook.intercept({ html: `<div>${typed}</div>`, text: `${typed}\n` });

  beforeEach(() => {
    jest.clearAllMocks();
    onTopicChanged = jest.fn();
    (channelsService.update as jest.Mock).mockResolvedValue({
      success: true,
      channel: { id: 5, description: "Q4 planning" },
    });
    (usersService.update as jest.Mock).mockResolvedValue({ success: true });
    (channelCommandsService.list as jest.Mock).mockResolvedValue({
      success: true,
      commands: [],
    });
    (channelCommandsService.run as jest.Mock).mockResolvedValue({
      success: true,
      invocation: { id: 1, name: "deploy", bot: DEPLOY.bot },
    });
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    container = document.createElement("div");
    root = createRoot(container);
    render({ canEditTopic: true });
  });

  afterEach(() => act(() => root.unmount()));

  it("sends ordinary messages and unknown commands as typed", async () => {
    expect(await run("hello")).toEqual({ send: "<div>hello</div>" });
    expect(await run("/giphy cats")).toEqual({ send: "<div>/giphy cats</div>" });
  });

  it("sends // as a single slash", async () => {
    expect(await run("//shrug")).toEqual({ send: "<div>/shrug</div>" });
  });

  it("/shrug sends the text followed by the shrug", async () => {
    expect(await run("/shrug fine by me")).toEqual({
      send: `<div>fine by me ${SHRUG}</div>`,
    });
  });

  it("/me sends an italic line with the author's name", async () => {
    expect(await run("/me is stepping out")).toEqual({
      send: "<div><em>Ana is stepping out</em></div>",
    });
  });

  it("/me without an action sends nothing and says why", async () => {
    expect(await run("/me")).toEqual({ handled: false });
    expect(toast.info).toHaveBeenCalledWith(
      "Add an action, e.g. /me is stepping out",
      expect.anything()
    );
  });

  it("/topic sets the channel topic", async () => {
    expect(await run("/topic Q4 planning")).toEqual({ handled: true });
    expect(channelsService.update).toHaveBeenCalledWith(5, {
      description: "Q4 planning",
    });
    expect(onTopicChanged).toHaveBeenCalledWith({
      id: 5,
      description: "Q4 planning",
    });
    expect(toast.success).toHaveBeenCalledWith("Topic updated");
  });

  it("/topic is refused in a DM or without permission", async () => {
    render({ isDirectMessage: true });
    expect(await run("/topic x")).toEqual({ handled: false });
    expect(toast.info).toHaveBeenLastCalledWith(
      "Direct messages don't have a topic",
      expect.anything()
    );

    render({ canEditTopic: false });
    expect(await run("/topic x")).toEqual({ handled: false });
    expect(toast.info).toHaveBeenLastCalledWith(
      "You can't change this channel's topic",
      expect.anything()
    );
    expect(channelsService.update).not.toHaveBeenCalled();
  });

  it("offers /topic only where it can be used", () => {
    expect(hook.commands.map((c) => c.name)).toContain("topic");
    render({ canEditTopic: false });
    expect(hook.commands.map((c) => c.name)).not.toContain("topic");
  });

  it("keeps the text when the API refuses", async () => {
    (channelsService.update as jest.Mock).mockRejectedValue(
      new ApiError("Permission denied", 403, {})
    );
    expect(await run("/topic x")).toEqual({ handled: false });
    expect(toast.error).toHaveBeenCalledWith("Permission denied");
  });

  it("/status sets the emoji and text, with no expiry", async () => {
    expect(await run("/status 🌴 On holiday")).toEqual({ handled: true });
    expect(usersService.update).toHaveBeenCalledWith({
      status_emoji: "🌴",
      status_text: "On holiday",
      status_expires_at: null,
    });
    expect(mockRefreshUser).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Status set");
  });

  it("/status without an emoji uses the default one", async () => {
    await run("/status In a meeting");
    expect(usersService.update).toHaveBeenCalledWith({
      status_emoji: "💬",
      status_text: "In a meeting",
      status_expires_at: null,
    });
  });

  it("/status clear removes the status", async () => {
    expect(await run("/status clear")).toEqual({ handled: true });
    expect(usersService.update).toHaveBeenCalledWith({
      status_emoji: null,
      status_text: null,
      status_expires_at: null,
    });
    expect(toast.success).toHaveBeenCalledWith("Status cleared");
  });

  it("/status without text sends nothing", async () => {
    expect(await run("/status")).toEqual({ handled: false });
    expect(usersService.update).not.toHaveBeenCalled();
  });

  // The same state as Set yourself as away / active in the user menu
  it("/away and /active turn presence off and on", async () => {
    (usersService.update as jest.Mock).mockResolvedValueOnce({
      user: { name: "Ana", presence_visible: false },
    });
    expect(await run("/away")).toEqual({ handled: true });
    expect(usersService.update).toHaveBeenLastCalledWith({
      presence_visible: false,
    });
    // The signed-in user is updated at once, from the answer
    expect(mockSetUser).toHaveBeenLastCalledWith({
      name: "Ana",
      presence_visible: false,
    });
    expect(toast.success).toHaveBeenLastCalledWith(
      "You appear away: others no longer see when you're online"
    );
    expect(await run("/active")).toEqual({ handled: true });
    expect(usersService.update).toHaveBeenLastCalledWith({
      presence_visible: true,
    });
    expect(toast.success).toHaveBeenLastCalledWith(
      "Others can see when you're online"
    );
  });

  describe("bot commands", () => {
    beforeEach(async () => {
      (channelCommandsService.list as jest.Mock).mockResolvedValue({
        success: true,
        commands: [DEPLOY],
      });
      await settle();
      // As if the list had loaded with the bot's command
      queryClient.setQueryData(["channelCommands", 5], [DEPLOY]);
      await settle();
    });

    it("are offered after the built-ins, with the bot's name", () => {
      expect(channelCommandsService.list).toHaveBeenCalledWith(5);
      const names = hook.commands.map((c) => c.name);
      expect(names.indexOf("deploy")).toBe(names.length - 1);
      expect(hook.commands[names.length - 1]).toEqual({
        name: "deploy",
        args: "[env]",
        hint: "Deploy to an environment",
        botName: "Deploybot",
      });
    });

    it("go to the bot instead of being sent, and say so", async () => {
      expect(await run("/deploy prod")).toEqual({ handled: true });
      expect(channelCommandsService.run).toHaveBeenCalledWith(5, "deploy", "prod");
      expect(toast.success).toHaveBeenCalledWith(
        "Sent /deploy to Deploybot",
        expect.objectContaining({ duration: 2000 })
      );
    });

    it("keep the text and refetch the list when the command is gone", async () => {
      (channelCommandsService.run as jest.Mock).mockRejectedValue(
        new ApiError("Not found", 404, {})
      );
      expect(await run("/deploy prod")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenCalledWith(
        "/deploy isn't available here any more",
        expect.anything()
      );
      await settle();
      expect(channelCommandsService.list).toHaveBeenCalledTimes(2);
      expect(hook.commands.map((c) => c.name)).toContain("deploy");
    });

    it("leave other unknown commands to be sent as typed", async () => {
      expect(await run("/deploy-all now")).toEqual({
        send: "<div>/deploy-all now</div>",
      });
      expect(channelCommandsService.run).not.toHaveBeenCalled();
    });
  });

  describe("Slack's everyday commands", () => {
    const actions = () => ({
      setMuted: jest.fn(),
      leave: jest.fn(),
      archive: jest.fn(),
      canAddPeople: true,
      search: jest.fn(),
    });

    it("are offered only with the channel actions they need", () => {
      render({});
      const names = hook.commands.map((c) => c.name);
      expect(names).toEqual(
        expect.arrayContaining([
          "remind",
          "dnd",
          "join",
          "open",
          "msg",
          "dm",
          "search",
        ])
      );
      for (const name of [
        "mute",
        "unmute",
        "leave",
        "invite",
        "archive",
        "invite_people",
      ]) {
        expect(names).not.toContain(name);
      }
      render({ channelActions: actions() });
      expect(hook.commands.map((c) => c.name)).toEqual(
        expect.arrayContaining(["mute", "unmute", "leave", "invite", "archive"])
      );
      expect(hook.commands.map((c) => c.name)).not.toContain("invite_people");
      render({
        channelActions: { ...actions(), openInvitePeople: jest.fn() },
      });
      expect(hook.commands.map((c) => c.name)).toContain("invite_people");
    });

    it("/remind opens the Remind me dialog filled in, sending nothing", async () => {
      expect(await run("/remind me in 20 minutes to call Bo")).toEqual({
        handled: true,
      });
      await settle();
      expect(hook.reminder?.text).toBe("call Bo");
      expect(hook.reminder?.at).toBeInstanceOf(Date);
      act(() => hook.closeReminder());
      expect(hook.reminder).toBeNull();
    });

    it("/remind list opens the reminders list, sending nothing", async () => {
      expect(await run("/remind LIST ")).toEqual({ handled: true });
      await settle();
      expect(hook.remindersListOpen).toBe(true);
      expect(hook.reminder).toBeNull();
      act(() => hook.closeRemindersList());
      expect(hook.remindersListOpen).toBe(false);
    });

    it("/remind for a channel or someone else is refused", async () => {
      expect(await run("/remind #general to stand up at 9am")).toEqual({
        handled: false,
      });
      expect(hook.reminder).toBeNull();
    });

    it("/dnd pauses notifications for the time given, /dnd off resumes", async () => {
      (usersService.update as jest.Mock).mockResolvedValue({
        success: true,
        user: { id: 1 },
      });
      const before = Date.now();
      expect(await run("/dnd 1 hour")).toEqual({ handled: true });
      const until = new Date(
        (usersService.update as jest.Mock).mock.calls[0][0]
          .notifications_paused_until
      ).getTime();
      expect(until - before).toBeGreaterThanOrEqual(60 * 60 * 1000);
      expect(until - before).toBeLessThan(61 * 60 * 1000);

      // Not paused (the mocked user has no pause): nothing to resume
      expect(await run("/dnd off")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Notifications aren't paused",
        expect.anything()
      );
      expect(await run("/dnd for a while")).toEqual({ handled: false });
    });

    it("/mute and /unmute set the conversation's notifications", async () => {
      const channelActions = actions();
      render({ channelActions });
      expect(await run("/mute")).toEqual({ handled: true });
      expect(channelActions.setMuted).toHaveBeenLastCalledWith(true);
      expect(await run("/unmute")).toEqual({ handled: true });
      expect(channelActions.setMuted).toHaveBeenLastCalledWith(false);
    });

    it("/leave and /archive use the page's actions, which confirm", async () => {
      const channelActions = actions();
      render({ channelActions });
      expect(await run("/leave")).toEqual({ handled: true });
      expect(channelActions.leave).toHaveBeenCalled();
      expect(await run("/archive")).toEqual({ handled: true });
      expect(channelActions.archive).toHaveBeenCalled();

      render({});
      expect(await run("/archive")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "You can't archive this channel",
        expect.anything()
      );
    });

    it("/join joins the channel by name and opens it", async () => {
      (channelsService.search as jest.Mock).mockResolvedValue({
        channels: [
          { id: 7, name: "design-review", is_member: false },
          { id: 8, name: "design", is_member: false },
        ],
        direct_messages: [],
      });
      (channelsService.join as jest.Mock).mockResolvedValue({ success: true });
      expect(await run("/join #Design")).toEqual({ handled: true });
      expect(channelsService.join).toHaveBeenCalledWith(8);
      expect(mockNavigate).toHaveBeenCalledWith("/organizations/3/channels/8");
      expect(toast.success).toHaveBeenCalledWith("You joined #design");
    });

    it("/join a channel that isn't there sends nothing and says so", async () => {
      (channelsService.search as jest.Mock).mockResolvedValue({
        channels: [{ id: 7, name: "design-review", is_member: true }],
        direct_messages: [],
      });
      expect(await run("/join #design")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "There's no channel named #design",
        expect.anything()
      );
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("/open #channel opens the channel, a public one as a preview", async () => {
      (channelsService.search as jest.Mock).mockResolvedValue({
        channels: [
          { id: 7, name: "design-review", is_member: true },
          { id: 8, name: "design", is_member: false },
        ],
        direct_messages: [],
      });
      expect(await run("/open #Design")).toEqual({ handled: true });
      expect(channelsService.search).toHaveBeenCalledWith("Design", {
        includePrivate: true,
      });
      expect(channelsService.join).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith("/organizations/3/channels/8");
    });

    it("/open a channel that isn't there, or is private, sends nothing and says so", async () => {
      // The search leaves out private channels the user isn't in
      (channelsService.search as jest.Mock).mockResolvedValue({
        channels: [{ id: 7, name: "design-review", is_member: true }],
        direct_messages: [],
      });
      expect(await run("/open #design")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "There's no channel named #design",
        expect.anything()
      );
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("/open @person opens the DM, picked as a chip or typed", async () => {
      clearSharedItems();
      (channelsService.dmMembers as jest.Mock).mockResolvedValue([
        { id: 2, name: "Bo Diaz" },
      ]);
      (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
        exists: false,
      });
      (channelsService.createDM as jest.Mock).mockResolvedValue({
        success: true,
        channel_id: 12,
      });
      expect(await run("/open @Bo Diaz")).toEqual({ handled: true });
      expect(channelsService.createDM).toHaveBeenCalledWith({
        member_ids: [1, 2],
      });
      expect(mockNavigate).toHaveBeenCalledWith("/organizations/3/channels/12");
      expect(readSharedItems()).toBeNull();

      (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
        exists: true,
        channel_id: 13,
      });
      const result = await hook.intercept({
        html: '<div>/open <figure data-trix-attachment="{}" data-trix-content-type="text/x-mention"><span class="mention">@Bo Diaz</span></figure></div>',
        text: "/open \uFFFC\n",
      });
      expect(result).toEqual({ handled: true });
      expect(mockNavigate).toHaveBeenLastCalledWith(
        "/organizations/3/channels/13"
      );
    });

    it("/open someone unknown, or nothing, sends nothing and says so", async () => {
      (channelsService.dmMembers as jest.Mock).mockResolvedValue([
        { id: 2, name: "Bo Diaz" },
      ]);
      expect(await run("/open @zed")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "There's no one named @zed",
        expect.anything()
      );
      expect(await run("/open @Bo Diaz hello")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Add a channel or a person, e.g. /open @Bo",
        expect.anything()
      );
      expect(await run("/open")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Add a channel or a person, e.g. /open #design",
        expect.anything()
      );
      expect(channelsService.createDM).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("/open the conversation you're in says so", async () => {
      (channelsService.search as jest.Mock).mockResolvedValue({
        channels: [{ id: 5, name: "general", is_member: true }],
        direct_messages: [],
      });
      expect(await run("/open general")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "You're already in this conversation",
        expect.anything()
      );
    });

    it("/invite adds the people named who aren't in the channel yet", async () => {
      render({ channelActions: actions() });
      (channelsService.members as jest.Mock).mockResolvedValue([
        { id: 1, name: "Ana" },
        { id: 2, name: "Bo Diaz", addable: true },
        { id: 4, name: "Cy Young", addable: true },
      ]);
      (channelsService.update as jest.Mock).mockResolvedValue({ success: true });
      // A picked mention chip is U+FFFC in the text, named in the HTML
      const result = await hook.intercept({
        html: '<div>/invite <figure data-trix-attachment="{}" data-trix-content-type="text/x-mention"><span class="mention">@Bo Diaz</span></figure> @cy</div>',
        text: "/invite \uFFFC @cy\n",
      });
      expect(result).toEqual({ handled: true });
      expect(channelsService.update).toHaveBeenCalledWith(5, {
        member_ids: [2, 4],
      });
      expect(toast.success).toHaveBeenCalledWith(
        "Added Bo Diaz, Cy Young to the channel"
      );
    });

    it("/invite someone unknown adds no one", async () => {
      render({ channelActions: actions() });
      (channelsService.members as jest.Mock).mockResolvedValue([
        { id: 2, name: "Bo Diaz", addable: true },
      ]);
      expect(await run("/invite @Bo Diaz @zed")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "No one named @zed can be added",
        expect.anything()
      );
      expect(channelsService.update).not.toHaveBeenCalled();
    });

    it("/msg opens the DM with the text waiting in its composer, unsent", async () => {
      clearSharedItems();
      (channelsService.dmMembers as jest.Mock).mockResolvedValue([
        { id: 2, name: "Bo Diaz" },
      ]);
      (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
        exists: false,
      });
      (channelsService.createDM as jest.Mock).mockResolvedValue({
        success: true,
        channel_id: 12,
      });
      expect(await run("/msg @Bo Diaz hello there")).toEqual({ handled: true });
      expect(channelsService.createDM).toHaveBeenCalledWith({
        member_ids: [1, 2],
      });
      expect(mockNavigate).toHaveBeenCalledWith("/organizations/3/channels/12");
      expect(readSharedItems()).toMatchObject({
        channel_id: 12,
        text: "hello there",
      });
      clearSharedItems();

      (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
        exists: true,
        channel_id: 13,
      });
      expect(await run("/dm @bo")).toEqual({ handled: true });
      expect(mockNavigate).toHaveBeenLastCalledWith(
        "/organizations/3/channels/13"
      );
      expect(readSharedItems()).toBeNull();
    });

    it("/search opens search with the text", async () => {
      const opened = jest.fn();
      const listener = (event: Event) =>
        opened((event as CustomEvent).detail.query);
      window.addEventListener(OPEN_MESSAGE_SEARCH_EVENT, listener);
      expect(await run("/search launch plan")).toEqual({ handled: true });
      window.removeEventListener(OPEN_MESSAGE_SEARCH_EVENT, listener);
      expect(opened).toHaveBeenCalledWith("launch plan");

      const channelActions = actions();
      render({ channelActions });
      await run("/search budget");
      expect(channelActions.search).toHaveBeenCalledWith("budget");
    });

    it("/shortcuts opens the keyboard shortcuts dialog, sending nothing", async () => {
      expect(await run("/shortcuts")).toEqual({ handled: true });
      expect(mockOpenKeyboardShortcuts).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("/prefs opens Preferences, sending nothing", async () => {
      expect(await run("/prefs")).toEqual({ handled: true });
      expect(mockNavigate).toHaveBeenCalledWith("/user/settings");
      expect(mockOpenKeyboardShortcuts).not.toHaveBeenCalled();
    });

    it("/invite_people opens the organization's invite form for an admin, sending nothing", async () => {
      const openInvitePeople = jest.fn();
      render({ channelActions: { openInvitePeople } });
      expect(await run("/invite_people")).toEqual({ handled: true });
      expect(openInvitePeople).toHaveBeenCalledTimes(1);
    });

    it("/invite_people is refused for someone who can't invite, keeping the text", async () => {
      render({ channelActions: { canAddPeople: true } });
      expect(await run("/invite_people")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenCalledWith(
        "Only admins can invite people to the organization",
        { id: "slash-command" }
      );
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    describe("/darkmode (PCORE-971)", () => {
      afterEach(() => document.documentElement.classList.remove("dark"));

      it("turns dark mode on while light shows, sending nothing", async () => {
        expect(await run("/darkmode")).toEqual({ handled: true });
        expect(mockSetUser).toHaveBeenCalledWith({
          id: 1,
          name: "Ana",
          theme: "dark",
        });
        expect(usersService.update).toHaveBeenCalledWith({ theme: "dark" });
      });

      it("turns it off while dark shows, Match system included", async () => {
        document.documentElement.classList.add("dark");
        expect(await run("/darkmode")).toEqual({ handled: true });
        expect(usersService.update).toHaveBeenCalledWith({ theme: "light" });
      });

      it("puts the theme back when the save fails, keeping the text", async () => {
        (usersService.update as jest.Mock).mockRejectedValueOnce(
          new Error("offline")
        );
        expect(await run("/darkmode")).toEqual({ handled: false });
        const revert = mockSetUser.mock.calls[1][0];
        expect(revert({ id: 1, name: "Ana", theme: "dark" })).toEqual({
          id: 1,
          name: "Ana",
          theme: undefined,
        });
        // A later pick is left alone
        expect(revert({ id: 1, name: "Ana", theme: "light" })).toEqual({
          id: 1,
          name: "Ana",
          theme: "light",
        });
      });
    });

    it("/saved opens the Saved page, sending nothing", async () => {
      expect(await run("/saved")).toEqual({ handled: true });
      expect(mockNavigate).toHaveBeenCalledWith("/organizations/3/saved");
    });

    it("in a thread offers and runs only its commands; the rest are sent as typed", async () => {
      (channelCommandsService.list as jest.Mock).mockResolvedValue({
        success: true,
        commands: [DEPLOY],
      });
      (channelCommandsService.list as jest.Mock).mockClear();
      render({ only: ["shortcuts", "prefs"] });
      await settle();
      expect(hook.commands.map((c) => c.name)).toEqual(["shortcuts", "prefs"]);
      expect(channelCommandsService.list).not.toHaveBeenCalled();

      expect(await run("/prefs")).toEqual({ handled: true });
      expect(mockNavigate).toHaveBeenCalledWith("/user/settings");
      expect(await run("/shortcuts")).toEqual({ handled: true });
      expect(mockOpenKeyboardShortcuts).toHaveBeenCalledTimes(1);

      expect(await run("/shrug ok")).toEqual({ send: "<div>/shrug ok</div>" });
      expect(await run("/topic Q4")).toEqual({ send: "<div>/topic Q4</div>" });
      expect(await run("//prefs")).toEqual({ send: "<div>//prefs</div>" });
      expect(await run("/deploy prod")).toEqual({
        send: "<div>/deploy prod</div>",
      });
      expect(channelsService.update).not.toHaveBeenCalled();
      expect(channelCommandsService.run).not.toHaveBeenCalled();
    });
  });

  describe("/collapse, /expand, /who, /remove and /rename (PCORE-933)", () => {
    const BO = { id: 2, name: "Bo Diaz" };
    const CY = { id: 3, name: "Cy" };
    const actions = () => ({
      channelName: "design",
      openRename: jest.fn(),
      onRenamed: jest.fn(),
      removeMember: jest.fn(),
    });

    beforeEach(() => {
      (channelsService.members as jest.Mock).mockResolvedValue([BO, CY]);
    });

    it("/collapse and /expand hide or show the conversation's media", async () => {
      expect(await run("/collapse")).toEqual({ handled: true });
      expect(setConversationMediaCollapsed).toHaveBeenLastCalledWith(5, true);
      expect(await run("/expand")).toEqual({ handled: true });
      expect(setConversationMediaCollapsed).toHaveBeenLastCalledWith(5, false);
    });

    it("/who lists the members to this user only, sending nothing", async () => {
      render({ channelActions: actions() });
      expect(await run("/who")).toEqual({ handled: true });
      expect(toast.info).toHaveBeenLastCalledWith(
        "3 members in #design",
        expect.objectContaining({ description: "Ana (you), Bo Diaz and Cy" })
      );

      render({ isDirectMessage: true, channelActions: actions() });
      await run("/who");
      expect(toast.info).toHaveBeenLastCalledWith(
        "3 members in this conversation",
        expect.anything()
      );
    });

    it("/remove and /kick are offered only where removing is allowed", () => {
      render({});
      const names = hook.commands.map((c) => c.name);
      for (const name of ["remove", "kick", "rename"]) {
        expect(names).not.toContain(name);
      }
      expect(names).toEqual(
        expect.arrayContaining(["collapse", "expand", "who"])
      );
      render({ channelActions: actions() });
      expect(hook.commands.map((c) => c.name)).toEqual(
        expect.arrayContaining(["remove", "kick", "rename"])
      );
    });

    it("/remove @person asks the page to confirm removing them", async () => {
      const channelActions = actions();
      render({ channelActions });
      expect(await run("/remove @Bo Diaz")).toEqual({ handled: true });
      expect(channelActions.removeMember).toHaveBeenLastCalledWith(BO);
      expect(await run("/kick @cy")).toEqual({ handled: true });
      expect(channelActions.removeMember).toHaveBeenLastCalledWith(CY);
    });

    it("/remove refuses without permission, in a DM, yourself or no one", async () => {
      render({});
      expect(await run("/remove @Bo")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "You can't remove people from this channel",
        expect.anything()
      );

      render({ isDirectMessage: true, channelActions: actions() });
      expect(await run("/kick @Bo")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "People can't be removed from a direct message",
        expect.anything()
      );

      const channelActions = actions();
      render({ channelActions });
      expect(await run("/remove @Ana")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Use /leave to leave this channel",
        expect.anything()
      );
      expect(await run("/remove @Zed")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "No one named @Zed is in this channel",
        expect.anything()
      );
      expect(await run("/remove")).toEqual({ handled: false });
      expect(channelActions.removeMember).not.toHaveBeenCalled();
    });

    it("/rename renames the channel with the dialog's checks", async () => {
      const renamed = { id: 5, name: "design-crit" };
      (channelsService.update as jest.Mock).mockResolvedValue({
        success: true,
        channel: renamed,
      });
      const channelActions = actions();
      render({ channelActions });

      expect(await run("/rename #design-crit")).toEqual({ handled: true });
      expect(channelsService.update).toHaveBeenLastCalledWith(5, {
        name: "design-crit",
      });
      expect(channelActions.onRenamed).toHaveBeenLastCalledWith(renamed);

      (channelsService.update as jest.Mock).mockClear();
      expect(await run("/rename x")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Channel name must be at least 2 characters",
        expect.anything()
      );
      expect(await run("/rename design")).toEqual({ handled: false });
      expect(channelsService.update).not.toHaveBeenCalled();

      // Alone, it opens Rename channel
      expect(await run("/rename")).toEqual({ handled: true });
      expect(channelActions.openRename).toHaveBeenCalled();
    });

    it("/rename shows the server's refusal and keeps the text", async () => {
      (channelsService.update as jest.Mock).mockRejectedValue(
        new ApiError("Name has already been taken", 422, {})
      );
      render({ channelActions: actions() });
      expect(await run("/rename general")).toEqual({ handled: false });
      expect(toast.error).toHaveBeenLastCalledWith(
        "Name has already been taken"
      );
    });

    it("/rename is refused in a DM, and without permission", async () => {
      render({ isDirectMessage: true, channelActions: actions() });
      expect(await run("/rename x-files")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "Direct messages can't be renamed",
        expect.anything()
      );
      expect(channelsService.update).not.toHaveBeenCalled();

      // Alone it opens the dialog, which only a renamer has
      render({});
      expect(await run("/rename")).toEqual({ handled: false });
      expect(toast.info).toHaveBeenLastCalledWith(
        "You can't rename this channel",
        expect.anything()
      );
      // With a name the server decides, as while the channel loads
      (channelsService.update as jest.Mock).mockRejectedValue(
        new ApiError("Permission denied", 403, {})
      );
      expect(await run("/rename x-files")).toEqual({ handled: false });
      expect(toast.error).toHaveBeenLastCalledWith("Permission denied");
    });
  });
});
