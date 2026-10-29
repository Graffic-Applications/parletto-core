import api from "../api";
import { AuditEvent } from "../../types";

// The current organization's audit log (PCORE-233), owners only. Pass the
// previous page's next_before to get older events.
export const auditEventsService = {
  list: (before?: string) =>
    api.get<{
      audit_events: AuditEvent[];
      has_more: boolean;
      next_before: string | null;
    }>("/api/v1/audit_events", before ? { before } : undefined),
};
