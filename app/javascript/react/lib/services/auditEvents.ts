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

// All optional; the page keeps them in the URL as ?kind=&actor_id=&from=&to=.
// from and to (PCORE-311) are YYYY-MM-DD, whole days in UTC, inclusive.
export interface AuditEventFilters {
  kind?: AuditEventKind;
  actorId?: number;
  from?: string;
  to?: string;
}

// The query params for the filters, shared by every audit log request
export const auditEventFilterParams = ({ kind, actorId, from, to }: AuditEventFilters) => ({
  ...(kind ? { kind } : {}),
  ...(actorId ? { actor_id: actorId } : {}),
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

// The whole filtered log as a CSV download (PCORE-291). A plain link: the
// session cookie carries auth.
export const auditEventsCsvUrl = (filters: AuditEventFilters = {}) => {
  const query = new URLSearchParams(
    Object.entries(auditEventFilterParams(filters)).map(([k, v]) => [k, String(v)])
  ).toString();
  return `/api/v1/audit_events.csv${query ? `?${query}` : ""}`;
};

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
