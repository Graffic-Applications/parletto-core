import api from "../api";
import { Message, Poll } from "../../types";

export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;
export const MAX_POLL_QUESTION_LENGTH = 300;
export const MAX_POLL_OPTION_LENGTH = 100;

export const pollsService = {
  create: (channelId: number, data: { question: string; options: string[] }) =>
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
