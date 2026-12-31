import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addHours } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useOpenKeyboardShortcuts } from "../../contexts/KeyboardShortcutsContext";
import { ApiError } from "../api";
import { channelsService } from "../services/channels";
import { channelCommandsService } from "../services/channelCommands";
import { usersService } from "../services/users";
import { setConversationMediaCollapsed } from "./useCollapsedMedia";
import { useManualAway } from "./useManualAway";
import { PREFERENCES_PATH } from "./useNavigationShortcuts";
import { useNotificationsPause } from "./useNotificationsPause";
import { reportChannelNotFound } from "../utils/channelAccess";
import { handleApiError } from "../utils/errorHandling";
import { openMessageSearch } from "../utils/messageSearchFilters";
import { writeSharedItems } from "../utils/sharedItems";
import {
  attachmentMentionNames,
  DEFAULT_STATUS_EMOJI,
  meHtml,
  parseChannelArg,
  parseDndArgs,
  parseOpenArgs,
  parseRemindArgs,
  parseSlashCommand,
  parseStatusArgs,
  shrugHtml,
  SLASH_COMMANDS,
  stripLeadingText,
  takePeople,
  whoList,
  type SlashCommand,
  type SlashCommandName,
} from "../utils/slashCommands";
import type { InterceptResult } from "./useMessageSubmission";
import type { SlashReminder } from "../../components/messages/SlashRemindDialog";
import type { Channel } from "../../types";

// "Sent /deploy to Deploybot" goes quickly, like "Scheduled for ..."
const BOT_COMMAND_TOAST_MS = 2000;

/** The cache key of a channel's bot commands, refetched on bot_commands_changed */
export const channelCommandsQueryKey = (channelId: number) => [
  "channelCommands",
  channelId,
];

// /who's list stays up long enough to read
const WHO_TOAST_MS = 10000;

/**
 * The channel page's own actions, so /mute, /leave, /archive, /rename,
 * /remove and /search do what its menus do (the same confirmations and toasts). Left out
 * where there is no channel page around the composer: those commands
 * aren't offered there.
 */
export interface SlashChannelActions {
  /** Mute, or unmute back to all messages */
  setMuted?: (muted: boolean) => void;
  /** As the menu's Leave: a private channel asks first, a DM closes */
  leave?: () => void;
  /** Asks "Archive #name?" first; only where the menu offers archiving */
  archive?: () => void;
  canAddPeople?: boolean;
  /** Opens search with the text; the sidebar search by default */
  search?: (query: string) => void;
  /** For /who and /rename */
  channelName?: string;
  /** Opens Rename channel; only where renaming is allowed */
  openRename?: () => void;
  /** After /rename, as the Rename dialog's own success */
  onRenamed?: (channel: Channel) => void;
  /**
   * Asks "Remove Bo from #design?" first; left out where removing is known
   * not to be allowed (the server refuses the rest)
   */
  removeMember?: (person: { id: number; name: string }) => void;
  /**
   * Opens the organization's invite form (Settings → Members); only for its
   * admins, who may invite
   */
  openInvitePeople?: () => void;
}

/** Offered only with their channel action */
const NEEDS_ACTION: Partial<
  Record<SlashCommandName, (actions: SlashChannelActions) => boolean>
> = {
  mute: (actions) => !!actions.setMuted,
  unmute: (actions) => !!actions.setMuted,
  leave: (actions) => !!actions.leave,
  archive: (actions) => !!actions.archive,
  invite: (actions) => !!actions.canAddPeople,
  rename: (actions) => !!actions.openRename,
  remove: (actions) => !!actions.removeMember,
  kick: (actions) => !!actions.removeMember,
  invite_people: (actions) => !!actions.openInvitePeople,
};

interface UseSlashCommandsOptions {
  channelId: number;
  /** For /join, /open and /msg, which open another conversation */
  organizationId?: number;
  isDirectMessage?: boolean;
  /** The channel's topic may be changed by this user */
  canEditTopic?: boolean;
  onTopicChanged?: (channel: Channel) => void;
  /** Off in an archived channel: no bot commands are fetched */
  enabled?: boolean;
  channelActions?: SlashChannelActions;
  /**
   * Only these built-ins, as in a thread's composer: the rest, bots'
   * commands and "//" are sent as typed
   */
  only?: SlashCommandName[];
}

/**
 * Slash commands in the composer: the commands to suggest, and the
 * submit intercept that runs them. /shrug and /me change the message; the
 * others call the existing channel and user APIs and send nothing. The
 * commands of the bots in the channel follow the built-ins and go to their
 * bot instead of being sent. Unknown commands are sent as typed, and "//"
 * sends a literal "/".
 */
export const useSlashCommands = ({
  channelId,
  organizationId,
  isDirectMessage = false,
  canEditTopic = false,
  onTopicChanged,
  enabled = true,
  channelActions,
  only,
}: UseSlashCommandsOptions) => {
  const { user, setUser, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openKeyboardShortcuts = useOpenKeyboardShortcuts();
  const { setAway } = useManualAway();
  const { pausedUntil, pausedBySchedule, pause, resume } =
    useNotificationsPause();
  const paused = pausedUntil !== null;
  // /remind's dialog, filled in (SlashRemindDialog)
  const [reminder, setReminder] = useState<SlashReminder | null>(null);
  // /remind list's dialog (RemindersListDialog)
  const [remindersListOpen, setRemindersListOpen] = useState(false);

  const { data: botCommands } = useQuery({
    queryKey: channelCommandsQueryKey(channelId),
    queryFn: async () =>
      (await channelCommandsService.list(channelId)).commands,
    enabled: enabled && !only,
    staleTime: 5 * 60 * 1000,
  });

  const commands = useMemo<SlashCommand[]>(
    () => [
      ...SLASH_COMMANDS.filter((command) => {
        if (only) return only.includes(command.name);
        if (command.name === "topic") return canEditTopic;
        const needs = NEEDS_ACTION[command.name];
        return !needs || needs(channelActions ?? {});
      }),
      ...(only ? [] : (botCommands ?? [])).map((command) => ({
        name: command.name,
        args: command.args ?? undefined,
        hint: command.hint ?? "",
        botName: command.bot.name,
      })),
    ],
    [canEditTopic, botCommands, channelActions, only]
  );

  const updateUser = useCallback(
    async (
      values: Parameters<typeof usersService.update>[0],
      message: string
    ) => {
      await usersService.update(values);
      await refreshUser();
      toast.success(message);
    },
    [refreshUser]
  );

  const intercept = useCallback(
    async ({
      html,
      text,
    }: {
      html: string;
      text: string;
    }): Promise<InterceptResult> => {
      const parsed = parseSlashCommand(
        text,
        (botCommands ?? []).map((command) => command.name)
      );
      if (
        parsed.type === "message" ||
        (only && (parsed.type !== "command" || !only.includes(parsed.name)))
      ) {
        return { send: html };
      }
      if (parsed.type === "escaped") return { send: stripLeadingText(html, 1) };

      if (parsed.type === "bot") {
        const botName =
          botCommands?.find((command) => command.name === parsed.name)?.bot
            .name ?? "the bot";
        try {
          await channelCommandsService.run(channelId, parsed.name, parsed.args);
          toast.success(`Sent /${parsed.name} to ${botName}`, {
            id: "slash-command",
            duration: BOT_COMMAND_TOAST_MS,
            closeButton: true,
          });
          return { handled: true };
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            // The bot left or dropped the command since the list loaded
            queryClient.invalidateQueries({
              queryKey: channelCommandsQueryKey(channelId),
            });
            toast.info(`/${parsed.name} isn't available here any more`, {
              id: "slash-command",
            });
          } else {
            handleApiError(error, `/${parsed.name} failed. Please try again.`);
          }
          return { handled: false };
        }
      }

      const { name, args, prefixLength } = parsed;
      const refuse = (message: string) => {
        toast.info(message, { id: "slash-command" });
        return { handled: false };
      };

      // The DM with these people, as the People page opens it
      const findOrCreateDM = async (people: { id: number }[]) => {
        const memberIds = Array.from(
          new Set([...(user ? [user.id] : []), ...people.map((p) => p.id)])
        );
        const existing = await channelsService.checkExistingDM(memberIds);
        return existing.exists && existing.channel_id
          ? existing.channel_id
          : (await channelsService.createDM({ member_ids: memberIds }))
              .channel_id;
      };

      try {
        switch (name) {
          case "shrug":
            return { send: shrugHtml(html, prefixLength) };

          case "me":
            if (!args) return refuse("Add an action, e.g. /me is stepping out");
            return { send: meHtml(html, prefixLength, user?.name ?? "") };

          case "topic": {
            if (isDirectMessage) {
              return refuse("Direct messages don't have a topic");
            }
            if (!canEditTopic) {
              return refuse("You can't change this channel's topic");
            }
            if (!args) return refuse("Add a topic, e.g. /topic Q4 planning");
            const { channel } = await channelsService.update(channelId, {
              description: args,
            });
            onTopicChanged?.(channel);
            toast.success("Topic updated");
            return { handled: true };
          }

          case "status": {
            const status = parseStatusArgs(args);
            if (status.clear) {
              await updateUser(
                {
                  status_emoji: null,
                  status_text: null,
                  status_expires_at: null,
                },
                "Status cleared"
              );
              return { handled: true };
            }
            if (!status.text) {
              return refuse("Add a status, e.g. /status 🌴 On holiday");
            }
            await updateUser(
              {
                status_emoji: status.emoji ?? DEFAULT_STATUS_EMOJI,
                status_text: status.text,
                status_expires_at: null,
              },
              "Status set"
            );
            return { handled: true };
          }

          // The same as Set yourself as away / active in the user menu
          case "away":
            await setAway(true);
            return { handled: true };

          case "active":
            await setAway(false);
            return { handled: true };

          case "remind": {
            const remind = parseRemindArgs(args);
            // Shown to this user only, as /who; nothing is sent
            if (remind.for === "list") {
              setRemindersListOpen(true);
              return { handled: true };
            }
            if (remind.for === "other") {
              return refuse(
                "Reminders are just for you, e.g. /remind me in 20 minutes to call Bo"
              );
            }
            setReminder({ text: remind.text, at: remind.at });
            return { handled: true };
          }

          // The same as Pause notifications in the user menu
          case "dnd": {
            const dnd = parseDndArgs(args);
            if (dnd.type === "invalid") {
              return refuse("Try /dnd 1 hour, /dnd until 5pm or /dnd off");
            }
            const resuming =
              dnd.type === "off" || (dnd.type === "toggle" && paused);
            if (resuming && pausedBySchedule) {
              return refuse(
                "Your notification schedule paused them: change it in Settings → Notifications"
              );
            }
            if (dnd.type === "off" && !paused) {
              return refuse("Notifications aren't paused");
            }
            if (resuming) await resume();
            else
              await pause(
                dnd.type === "until" ? dnd.until : addHours(new Date(), 1)
              );
            return { handled: true };
          }

          case "mute":
          case "unmute":
            if (!channelActions?.setMuted) {
              return refuse(`/${name} works in a channel or a DM`);
            }
            channelActions.setMuted(name === "mute");
            return { handled: true };

          case "leave":
            if (!channelActions?.leave) {
              return refuse("/leave works in a channel you're in");
            }
            channelActions.leave();
            return { handled: true };

          case "archive":
            if (isDirectMessage) {
              return refuse("Direct messages can't be archived");
            }
            if (!channelActions?.archive) {
              return refuse("You can't archive this channel");
            }
            channelActions.archive();
            return { handled: true };

          case "join": {
            const channelName = parseChannelArg(args);
            if (!channelName) return refuse("Add a channel, e.g. /join #design");
            const { channels } = await channelsService.search(channelName, {
              includePrivate: true,
            });
            const found = channels.find(
              (channel) =>
                channel.name.toLowerCase() === channelName.toLowerCase()
            );
            if (!found) return refuse(`There's no channel named #${channelName}`);
            if (!found.is_member) {
              await channelsService.join(found.id);
              queryClient.invalidateQueries({
                queryKey: ["channels", organizationId],
              });
              toast.success(`You joined #${found.name}`);
            }
            navigate(`/organizations/${organizationId}/channels/${found.id}`);
            return { handled: true };
          }

          // As the quick switcher: a channel by name, the public ones the user
          // isn't in as a preview, or the DM with someone. Private channels
          // the user isn't in aren't found
          case "open": {
            const target = parseOpenArgs(args);
            if (target.type === "none") {
              return refuse("Add a channel or a person, e.g. /open #design");
            }
            let openId: number;
            if (target.type === "channel") {
              const { channels } = await channelsService.search(target.name, {
                includePrivate: true,
              });
              const found = channels.find(
                (channel) =>
                  channel.name.toLowerCase() === target.name.toLowerCase()
              );
              if (!found) {
                return refuse(`There's no channel named #${target.name}`);
              }
              openId = found.id;
            } else {
              const people = await channelsService.dmMembers({
                includeBots: true,
              });
              const { found, unknown, rest } = takePeople(
                args,
                attachmentMentionNames(html),
                people
              );
              if (unknown.length > 0) {
                return refuse(`There's no one named ${unknown[0]}`);
              }
              if (found.length === 0 || rest) {
                return refuse("Add a channel or a person, e.g. /open @Bo");
              }
              openId = await findOrCreateDM(found);
            }
            if (openId === channelId) {
              return refuse("You're already in this conversation");
            }
            navigate(`/organizations/${organizationId}/channels/${openId}`);
            return { handled: true };
          }

          // The Add people dialog's call
          case "invite": {
            if (!channelActions?.canAddPeople) {
              return refuse(
                isDirectMessage
                  ? "People can't be added to a direct message"
                  : "You can't add people to this channel"
              );
            }
            const candidates = await channelsService.members(channelId, {
              includeAddable: true,
            });
            const { found, unknown } = takePeople(
              args,
              attachmentMentionNames(html),
              candidates
            );
            if (unknown.length > 0) {
              return refuse(`No one named ${unknown.join(", ")} can be added`);
            }
            if (found.length === 0) return refuse("Add people, e.g. /invite @Bo");
            const adding = candidates.filter(
              (candidate) =>
                candidate.addable &&
                found.some((person) => person.id === candidate.id)
            );
            if (adding.length === 0) {
              return refuse(
                found.length === 1
                  ? `${found[0].name} is already in this channel`
                  : "They're already in this channel"
              );
            }
            await channelsService.update(channelId, {
              member_ids: adding.map((person) => person.id),
            });
            queryClient.invalidateQueries({
              queryKey: ["channelMembers", channelId],
            });
            toast.success(
              `Added ${adding.map((person) => person.name).join(", ")} to the channel`
            );
            return { handled: true };
          }

          // The DM opened as from the People page; the text waits in its
          // composer, unsent, as a share does
          case "msg":
          case "dm": {
            if (!user) return { handled: false };
            const people = await channelsService.dmMembers({
              includeBots: true,
            });
            const { found, unknown, rest } = takePeople(
              args,
              attachmentMentionNames(html),
              people
            );
            if (unknown.length > 0) {
              return refuse(`There's no one named ${unknown[0]} to message`);
            }
            if (found.length === 0) {
              return refuse(`Add a person, e.g. /${name} @Bo hello`);
            }
            const dmId = await findOrCreateDM(found);
            if (dmId === channelId) {
              return refuse("You're already in this conversation");
            }
            if (rest) {
              writeSharedItems({
                organization_id: organizationId,
                title: null,
                text: rest,
                url: null,
                files: [],
                errors: [],
                channel_id: dmId,
              });
            }
            navigate(`/organizations/${organizationId}/channels/${dmId}`);
            return { handled: true };
          }

          case "search":
            (channelActions?.search ?? openMessageSearch)(args);
            return { handled: true };

          // Every message's collapse chevron at once, for this session
          case "collapse":
          case "expand":
            setConversationMediaCollapsed(channelId, name === "collapse");
            return { handled: true };

          // Shown to this user only; nothing is sent or stored
          case "who": {
            // The endpoint lists everyone but the current user
            const members = await channelsService.members(channelId);
            const count = members.length + (user ? 1 : 0);
            const place =
              isDirectMessage || !channelActions?.channelName
                ? "this conversation"
                : `#${channelActions.channelName}`;
            toast.info(
              `${count} ${count === 1 ? "member" : "members"} in ${place}`,
              {
                id: "slash-command",
                description: whoList(
                  user?.name ?? null,
                  members.map((member) => member.name)
                ),
                duration: WHO_TOAST_MS,
                closeButton: true,
              }
            );
            return { handled: true };
          }

          // The members list's Remove from channel, with its confirmation
          case "remove":
          case "kick": {
            if (isDirectMessage) {
              return refuse("People can't be removed from a direct message");
            }
            if (!channelActions?.removeMember) {
              return refuse("You can't remove people from this channel");
            }
            const members = await channelsService.members(channelId);
            const { found, unknown } = takePeople(
              args,
              attachmentMentionNames(html),
              user ? [...members, { id: user.id, name: user.name }] : members
            );
            if (unknown.length > 0) {
              return refuse(`No one named ${unknown[0]} is in this channel`);
            }
            if (found.length === 0) {
              return refuse(`Add a person, e.g. /${name} @Bo`);
            }
            if (found.length > 1) return refuse("Remove one person at a time");
            if (found[0].id === user?.id) {
              return refuse("Use /leave to leave this channel");
            }
            channelActions.removeMember(found[0]);
            return { handled: true };
          }

          // The Rename dialog's checks and call; alone, it opens the dialog.
          // The server decides who may: while the channel loads the page
          // doesn't know yet
          case "rename": {
            if (isDirectMessage) {
              return refuse("Direct messages can't be renamed");
            }
            const newName = args.replace(/^#/, "").trim();
            if (!newName) {
              if (!channelActions?.openRename) {
                return refuse("You can't rename this channel");
              }
              channelActions.openRename();
              return { handled: true };
            }
            if (newName === channelActions?.channelName) {
              return refuse(`This channel is already named #${newName}`);
            }
            if (newName.length < 2) {
              return refuse("Channel name must be at least 2 characters");
            }
            const { channel } = await channelsService.update(channelId, {
              name: newName,
            });
            channelActions?.onRenamed?.(channel);
            return { handled: true };
          }

          // The same dialog as Ctrl/⌘+/
          case "shortcuts":
            openKeyboardShortcuts();
            return { handled: true };

          // The same page as Ctrl/⌘+,
          case "prefs":
            navigate(PREFERENCES_PATH);
            return { handled: true };

          // The invite form admins reach from Settings → Members
          case "invite_people":
            if (!channelActions?.openInvitePeople) {
              return refuse("Only admins can invite people to the organization");
            }
            channelActions.openInvitePeople();
            return { handled: true };

          // Light if dark is showing (Dark, or Match system on a dark
          // device), else Dark. Applied at once and put back on failure, as
          // Preferences → Appearance does
          case "darkmode": {
            if (!user) return { handled: false };
            const previous = user.theme;
            const next = document.documentElement.classList.contains("dark")
              ? "light"
              : "dark";
            setUser({ ...user, theme: next });
            try {
              await usersService.update({ theme: next });
            } catch (error) {
              setUser((current) =>
                current?.theme === next
                  ? { ...current, theme: previous }
                  : current
              );
              throw error;
            }
            return { handled: true };
          }

          // The same page as Ctrl/⌘+Shift+S
          case "saved":
            if (!organizationId) return { handled: false };
            navigate(`/organizations/${organizationId}/saved`);
            return { handled: true };
        }
      } catch (error) {
        if (!reportChannelNotFound(error, channelId)) {
          handleApiError(error, `/${name} failed. Please try again.`);
        }
        return { handled: false };
      }
    },
    [
      channelId,
      botCommands,
      queryClient,
      isDirectMessage,
      canEditTopic,
      onTopicChanged,
      updateUser,
      setAway,
      user,
      setUser,
      organizationId,
      navigate,
      openKeyboardShortcuts,
      paused,
      pausedBySchedule,
      pause,
      resume,
      channelActions,
      only,
    ]
  );

  return {
    commands,
    intercept,
    reminder,
    closeReminder: useCallback(() => setReminder(null), []),
    // The same dialog, empty: the attach menu's Remind me (PCORE-913)
    openReminder: useCallback(() => setReminder({ text: "", at: null }), []),
    remindersListOpen,
    closeRemindersList: useCallback(() => setRemindersListOpen(false), []),
  };
};
