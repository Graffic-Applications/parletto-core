import api from "../api";
import { AuditEvent } from "../../types";

// The audit log's "Kind" filter (PCORE-289), the keys of AuditEvent::KINDS
export const AUDIT_EVENT_KINDS = [
  { value: "membership", label: "Membership" },
  { value: "channels", label: "Channels" },
  { value: "security", label: "Security" },
  { value: "integrations", label: "Integrations" },
  { value: "settings", label: "Settings" },
] as const;

export type AuditEventKind = (typeof AUDIT_EVENT_KINDS)[number]["value"];

// Both optional; the page keeps them in the URL as ?kind=&actor_id=
export interface AuditEventFilters {
  kind?: AuditEventKind;
  actorId?: number;
}

// The query params for the filters, shared by every audit log request
export const auditEventFilterParams = ({ kind, actorId }: AuditEventFilters) => ({
  ...(kind ? { kind } : {}),
  ...(actorId ? { actor_id: actorId } : {}),
});

// The current organization's audit log (PCORE-233), owners only. Pass the
// previous page's next_before to get older events within the same filters.
export const auditEventsService = {
  list: (filters: AuditEventFilters = {}, before?: string) =>
    api.get<{
      audit_events: AuditEvent[];
      has_more: boolean;
      next_before: string | null;
    }>("/api/v1/audit_events", {
      ...auditEventFilterParams(filters),
      ...(before ? { before } : {}),
    }),
};
