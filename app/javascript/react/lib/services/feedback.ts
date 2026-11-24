import api from "../api";
import { FeedbackItem, FeedbackPage } from "../../types";

export interface FeedbackContext {
  page_url: string;
  app_version: string | null;
  revision: string | null;
  user_agent: string;
}

// "Send feedback" from the user menu; the list is for server admins only
// (a 404 for anyone else)
export const feedbackService = {
  create: (body: string, context: FeedbackContext) =>
    api.post<{ feedback: FeedbackItem }>("/api/v1/feedback", {
      body,
      ...context,
    }),
  list: (page = 1) =>
    api.get<FeedbackPage>(`/api/v1/feedback?page=${page}`),
};

// What a report needs: the page, the version and commit as Settings shows
// them (rendered on <body> by the React layout) and the browser
export const feedbackContext = (): FeedbackContext => ({
  page_url: window.location.href,
  app_version: document.body.dataset.parlettoAppVersion || null,
  revision: document.body.dataset.parlettoRevision || null,
  user_agent: navigator.userAgent,
});
