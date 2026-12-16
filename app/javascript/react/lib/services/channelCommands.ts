import api from "../api";

/** A slash command of a bot in the channel */
export interface BotSlashCommand {
  name: string;
  args: string | null;
  hint: string | null;
  bot: { id: number; name: string };
}

export const channelCommandsService = {
  // The commands of the bots in the channel or DM, by name
  list: (channelId: number) =>
    api.get<{ success: true; commands: BotSlashCommand[] }>(
      `/api/v1/channels/${channelId}/commands`,
    ),

  // Sends the command to its bot; no message is posted
  run: (channelId: number, name: string, text: string) =>
    api.post<{
      success: true;
      invocation: { id: number; name: string; bot: { id: number; name: string } };
    }>(`/api/v1/channels/${channelId}/commands/${encodeURIComponent(name)}`, {
      text,
    }),
};
