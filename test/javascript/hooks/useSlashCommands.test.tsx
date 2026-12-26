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

jest.mock("sonner", () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));

const mockRefreshUser = jest.fn().mockResolvedValue(undefined);
const mockSetUser = jest.fn();
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { name: "Ana" },
    refreshUser: mockRefreshUser,
    setUser: mockSetUser,
  }),
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { update: jest.fn() },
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

  const render = (props: { isDirectMessage?: boolean; canEditTopic?: boolean }) => {
    const Harness = () => {
      hook = useSlashCommands({ channelId: 5, onTopicChanged, ...props });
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
});
