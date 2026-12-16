import api from "../api";
import { ButtonChoice, MessageButton } from "../../types";

export interface ButtonClickResponse {
  success: true;
  message_id: number;
  buttons: MessageButton[] | null;
  button_choices: ButtonChoice[];
}

export const messageButtonsService = {
  // Records the viewer's choice; choosing another button replaces it
  click: (channelId: number, messageId: number, buttonId: string) =>
    api.post<ButtonClickResponse>(
      `/api/v1/channels/${channelId}/messages/${messageId}/buttons/${encodeURIComponent(buttonId)}`,
      {}
    ),
};
