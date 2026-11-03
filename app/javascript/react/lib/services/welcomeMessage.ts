import api from "../api";

// The note shown once to people who join the current organization
// (PCORE-259), owners only. message is null when it is off.
export interface WelcomeMessage {
  success: true;
  message: string | null;
  max_length: number;
}

export const welcomeMessageService = {
  show: () => api.get<WelcomeMessage>("/api/v1/welcome_message"),

  update: (message: string) =>
    api.patch<WelcomeMessage>("/api/v1/welcome_message", { message }),
};
