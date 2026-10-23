import api from "../api";
import { Message, Poll } from "../../types";

export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;
export const MAX_POLL_QUESTION_LENGTH = 300;
export const MAX_POLL_OPTION_LENGTH = 100;

// Durations offered when creating a poll, in minutes (null: no end)
export const POLL_DURATIONS: { label: string; minutes: number | null }[] = [
  { label: "No end", minutes: null },
  { label: "15 minutes", minutes: 15 },
  { label: "1 hour", minutes: 60 },
  { label: "1 day", minutes: 24 * 60 },
  { label: "3 days", minutes: 3 * 24 * 60 },
  { label: "1 week", minutes: 7 * 24 * 60 },
];

export const pollsService = {
  create: (channelId: number, data: { question: string; options: string[]; duration_minutes?: number }) =>
    api.post<{ success: true; message: Message }>(
      `/api/v1/channels/${channelId}/polls`,
      { poll: data }
    ),

  vote: (channelId: number, pollId: number, optionId: number) =>
    api.post<{ success: true; poll: Poll }>(
      `/api/v1/channels/${channelId}/polls/${pollId}/vote`,
      { option_id: optionId }
    ),
};
