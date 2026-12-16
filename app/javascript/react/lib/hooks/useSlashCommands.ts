import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { ApiError } from "../api";
import { channelsService } from "../services/channels";
import { channelCommandsService } from "../services/channelCommands";
import { usersService } from "../services/users";
import { reportChannelNotFound } from "../utils/channelAccess";
import { handleApiError } from "../utils/errorHandling";
import {
  DEFAULT_STATUS_EMOJI,
  meHtml,
  parseSlashCommand,
  parseStatusArgs,
  shrugHtml,
  SLASH_COMMANDS,
  stripLeadingText,
  type SlashCommand,
} from "../utils/slashCommands";
import type { InterceptResult } from "./useMessageSubmission";
import type { Channel } from "../../types";

// "Sent /deploy to Deploybot" goes quickly, like "Scheduled for ..."
const BOT_COMMAND_TOAST_MS = 2000;

/** The cache key of a channel's bot commands, refetched on bot_commands_changed */
export const channelCommandsQueryKey = (channelId: number) => [
  "channelCommands",
  channelId,
];

interface UseSlashCommandsOptions {
  channelId: number;
  isDirectMessage?: boolean;
  /** The channel's topic may be changed by this user */
  canEditTopic?: boolean;
  onTopicChanged?: (channel: Channel) => void;
  /** Off in an archived channel: no bot commands are fetched */
  enabled?: boolean;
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
  isDirectMessage = false,
  canEditTopic = false,
  onTopicChanged,
  enabled = true,
}: UseSlashCommandsOptions) => {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();

  const { data: botCommands } = useQuery({
    queryKey: channelCommandsQueryKey(channelId),
    queryFn: async () =>
      (await channelCommandsService.list(channelId)).commands,
    enabled,
    staleTime: 5 * 60 * 1000,
  });

  const commands = useMemo<SlashCommand[]>(
    () => [
      ...SLASH_COMMANDS.filter(
        (command) => command.name !== "topic" || canEditTopic
      ),
      ...(botCommands ?? []).map((command) => ({
        name: command.name,
        args: command.args ?? undefined,
        hint: command.hint ?? "",
        botName: command.bot.name,
      })),
    ],
    [canEditTopic, botCommands]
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
      if (parsed.type === "message") return { send: html };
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

          case "away":
            await updateUser(
              { presence_visible: false },
              "You appear away: others no longer see when you're online"
            );
            return { handled: true };

          case "active":
            await updateUser(
              { presence_visible: true },
              "Others can see when you're online"
            );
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
      user?.name,
    ]
  );

  return { commands, intercept };
};
