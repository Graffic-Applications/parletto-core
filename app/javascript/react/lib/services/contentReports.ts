import api from "../api";
import { ContentReport } from "../../types";

export type ContentReportStatus = "open" | "resolved";

export interface ContentReportsResponse {
  success: true;
  reports: ContentReport[];
  open_count: number;
  page: number;
  per_page: number;
  has_more: boolean;
}

// "Report message" and "Report user": members send them, the organization's
// owners list and resolve them
export const contentReportsService = {
  reportMessage: (messageId: number, reason: string) =>
    api.post<{ success: true }>("/api/v1/reports", {
      message_id: messageId,
      reason,
    }),

  reportUser: (userId: number, reason: string) =>
    api.post<{ success: true }>("/api/v1/reports", {
      user_id: userId,
      reason,
    }),

  list: (status: ContentReportStatus, page = 1) =>
    api.get<ContentReportsResponse>(
      `/api/v1/reports?status=${status}&page=${page}`
    ),

  setStatus: (reportId: number, status: ContentReportStatus) =>
    api.patch<{ success: true; report: ContentReport }>(
      `/api/v1/reports/${reportId}`,
      { status }
    ),

  // Deletes the reported message, wherever it is, and resolves the report
  deleteMessage: (reportId: number) =>
    api.delete<{ success: true; report: ContentReport }>(
      `/api/v1/reports/${reportId}/message`
    ),
};
