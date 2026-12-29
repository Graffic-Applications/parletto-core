import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AuditEvent, OrganizationMember } from "../../types";
import {
  AUDIT_EVENT_KINDS,
  auditEventsCsvUrl,
  auditEventsService,
} from "../../lib/services/auditEvents";
import { organizationsService } from "../../lib/services/organizations";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { PageHeader } from "../layout/PageHeader";
import { Button } from "../ui";

const selectClass =
  "pl-3 py-2 border border-gray-300 rounded-md text-sm bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

const channelLabel = (event: AuditEvent) => {
  const name = event.metadata.name ?? event.target?.name ?? "a channel";
  return event.metadata.private ? `🔒${name}` : `#${name}`;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// A From or To date. Typing a year makes the input report 0002,
// 0020, 0202 first, so only a cleared field or a four-digit year (from 1000)
// reaches the filter; until then the field keeps what is being typed.
const DateFilter: React.FC<{
  id: string;
  label: string;
  value: string | undefined;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}> = ({ id, label, value, min, max, onChange }) => {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => setDraft(value ?? ""), [value]);

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={draft}
        min={min}
        max={max}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (next === "" || (DATE.test(next) && next >= "1000")) onChange(next);
        }}
        className={selectClass}
      />
    </div>
  );
};

// "expires in 7 days, up to 10 uses" for join_link_created
const joinLinkLimits = (event: AuditEvent) => {
  const expiresIn = event.metadata.expires_in;
  // "7_days" reads as "7 days"
  const expiry =
    !expiresIn || expiresIn === "never" ? "never expires" : `expires in ${expiresIn.replace("_", " ")}`;
  const maxUses = event.metadata.max_uses;
  return typeof maxUses === "number"
    ? `${expiry}, up to ${maxUses} ${maxUses === 1 ? "use" : "uses"}`
    : expiry;
};

// What happened, after the actor's name: "removed Bob"
export const describeAuditEvent = (event: AuditEvent): string => {
  const target = event.target?.name ?? "someone";
  switch (event.action) {
    case "member_invited": {
      const email = event.metadata.email ?? "someone";
      if (event.metadata.role !== "guest") return `invited ${email}`;
      const channels = (event.metadata.channels ?? [])
        .map((c) => (c.private ? `🔒${c.name}` : `#${c.name}`))
        .join(", ");
      return channels
        ? `invited ${email} as a guest to ${channels}`
        : `invited ${email} as a guest`;
    }
    case "member_joined":
      if (event.metadata.role === "guest")
        return "joined as a guest through an invitation";
      return event.metadata.via === "link"
        ? "joined through an invite link"
        : "joined through an invitation";
    case "member_left":
      return event.metadata.account_deleted
        ? "left by deleting their account"
        : "left the organization";
    case "member_removed":
      return `removed ${target}`;
    case "member_role_changed":
      // Owners are shown as admins, as on the Members page
      if (event.metadata.to === "owner") return `made ${target} an admin`;
      if (event.metadata.to === "guest") return `made ${target} a guest`;
      return `made ${target} a member`;
    case "channel_created":
      return `created ${channelLabel(event)}`;
    case "channel_archived":
      return `archived ${channelLabel(event)}`;
    case "channel_deleted":
      return `deleted ${channelLabel(event)}`;
    case "message_retention_changed":
      return typeof event.metadata.to === "number"
        ? `set message retention to ${event.metadata.to} days`
        : "set messages to be kept forever";
    case "bot_created":
      return `created the bot ${event.metadata.name ?? target}`;
    case "bot_revoked":
      return `revoked the bot ${event.metadata.name ?? target}`;
    case "outgoing_webhook_created":
      return `created the outgoing webhook ${event.metadata.name ?? target}`;
    case "outgoing_webhook_deleted":
      return `deleted the outgoing webhook ${event.metadata.name ?? target}`;
    case "welcome_message_changed":
      if (!event.metadata.to_on) return "turned off the welcome message";
      return event.metadata.from_on ? "edited the welcome message" : "turned on the welcome message";
    case "two_factor_required":
      return "required two-factor sign-in";
    case "two_factor_requirement_removed":
      return "stopped requiring two-factor sign-in";
    case "two_factor_enabled":
      return "turned on two-factor sign-in";
    case "two_factor_disabled":
      return "turned off two-factor sign-in";
    case "password_changed":
      return "changed their password";
    case "incoming_webhook_created":
    case "incoming_webhook_deleted": {
      const verb = event.action === "incoming_webhook_created" ? "created" : "deleted";
      const name = event.metadata.name ?? target;
      const channel = event.metadata.channel_name;
      return channel
        ? `${verb} the incoming webhook ${name} for #${channel}`
        : `${verb} the incoming webhook ${name}`;
    }
    case "organization_exported":
      return "exported the organization";
    case "organization_imported":
      return "imported data into the organization";
    case "audit_log_exported": {
      const rows = event.metadata.rows ?? 0;
      return `downloaded the audit log as CSV (${rows} ${rows === 1 ? "row" : "rows"})`;
    }
    case "join_link_created":
      return `created a join link (${joinLinkLimits(event)})`;
    case "join_link_revoked":
      return "revoked a join link";
    case "channel_member_added":
    case "channel_member_removed": {
      const channel = `#${event.metadata.channel_name ?? event.target?.name ?? "a channel"}`;
      const user = event.metadata.user_name ?? "someone";
      if (event.action === "channel_member_added") return `added ${user} to ${channel}`;
      return event.metadata.self ? `left ${channel}` : `removed ${user} from ${channel}`;
    }
    case "message_deleted_by_owner": {
      const where = event.metadata.channel_name
        ? `in #${event.metadata.channel_name}`
        : "in a direct message";
      return event.metadata.app_message || !event.target
        ? `deleted an app message ${where}`
        : `deleted a message by ${target} ${where}`;
    }
    case "channel_converted":
      return `converted a group message to ${channelLabel(event)}`;
    case "channel_unarchived":
      return `unarchived ${channelLabel(event)}`;
    case "member_invitation_rescinded":
      return `rescinded the invitation for ${event.metadata.email ?? "someone"}`;
    case "member_invitation_declined":
      return "declined the invitation to join";
    case "organization_renamed":
      return `renamed the organization from "${event.metadata.from ?? ""}" to "${event.metadata.to ?? ""}"`;
    case "organization_icon_changed":
      return event.metadata.removed ? "removed the organization icon" : "changed the organization icon";
    // A rename, the posting restriction, join and leave lines, making it
    // private, or several on one row
    case "channel_updated": {
      const changes = event.metadata.changes ?? {};
      const prefix = event.metadata.private ? "🔒" : "#";
      const parts: string[] = [];
      if (changes.name) parts.push(`renamed ${prefix}${changes.name[0]} to ${prefix}${changes.name[1]}`);
      if (changes.only_owners_can_post) {
        parts.push(
          changes.only_owners_can_post[1]
            ? `made ${channelLabel(event)} owners-only for posting`
            : `let everyone post in ${channelLabel(event)}`
        );
      }
      if (changes.join_leave_messages_enabled) {
        parts.push(
          changes.join_leave_messages_enabled[1]
            ? `showed join and leave messages in ${channelLabel(event)}`
            : `hid join and leave messages in ${channelLabel(event)}`
        );
      }
      // Named as it was: public until this change
      if (changes.kind) parts.push(`made #${event.metadata.name ?? event.target?.name ?? "a channel"} private`);
      return parts.length ? parts.join(" and ") : `changed ${channelLabel(event)}`;
    }
    default:
      return event.action;
  }
};

// Organization settings → Audit log, for admins: who joined, left,
// was removed or changed role, channel create, archive and delete, message
// retention changes, bots created and revoked and outgoing
// webhooks created and deleted, welcome message changes,
// the two-factor requirement and members' two-factor
// sign-in and password changes, newest first. Filtered by kind
// and member through ?kind=&actor_id=; "Download CSV" takes the
// same filters and is itself logged, as are invite
// links created and revoked.
// People added to or removed from private channels too,
// owners deleting other people's messages, channels
// unarchived and invitations rescinded, the organization
// renamed or its icon changed, and channels renamed or made
// owners-only for posting.
// From and To narrow it to a date range, as ?from=&to=.
export const OrganizationSettingsAuditLogPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const kindParam = searchParams.get("kind");
  const kind = AUDIT_EVENT_KINDS.find((k) => k.value === kindParam)?.value;
  const actorId = Number(searchParams.get("actor_id")) || undefined;
  // A date from <input type="date">; the API rejects anything else
  const dateParam = (name: string) => {
    const value = searchParams.get(name) ?? "";
    return DATE.test(value) ? value : undefined;
  };
  const from = dateParam("from");
  const to = dateParam("to");
  const dated = Boolean(from || to);
  const filtered = Boolean(kind || actorId || dated);
  const [members, setMembers] = useState<OrganizationMember[] | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Which filters the list shows, so a page that arrives after they change is dropped
  const filterKey = `${kind ?? ""}:${actorId ?? ""}:${from ?? ""}:${to ?? ""}`;
  const currentFilterKey = useRef(filterKey);
  currentFilterKey.current = filterKey;

  useEffect(() => {
    if (!organizationId) return;
    organizationsService
      .getMembers(Number(organizationId))
      .then((response) => setMembers(response.members))
      .catch((error) => console.error("Failed to load members:", error));
  }, [organizationId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setEvents([]);
    setNextBefore(null);
    const load = async () => {
      try {
        const response = await auditEventsService.list({ kind, actorId, from, to });
        if (cancelled) return;
        setEvents(response.audit_events);
        setNextBefore(response.has_more ? response.next_before : null);
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load the audit log:", error);
        setLoadError("Failed to load the audit log. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [organizationId, kind, actorId, from, to]);

  const loadOlder = async () => {
    if (!nextBefore || loadingOlder) return;
    const requestedFor = filterKey;
    setLoadingOlder(true);
    try {
      const response = await auditEventsService.list(
        { kind, actorId, from, to },
        nextBefore
      );
      if (currentFilterKey.current !== requestedFor) return;
      setEvents((current) => {
        const seen = new Set(current.map((e) => e.id));
        return [
          ...current,
          ...response.audit_events.filter((e) => !seen.has(e.id)),
        ];
      });
      setNextBefore(response.has_more ? response.next_before : null);
    } catch (error) {
      console.error("Failed to load older audit log entries:", error);
    } finally {
      setLoadingOlder(false);
    }
  };

  const setFilter = (
    name: "kind" | "actor_id" | "from" | "to",
    value: string
  ) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true }
    );
  };

  const actorMissing =
    actorId !== undefined &&
    members !== null &&
    !members.some((m) => m.id === actorId);

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Audit log"
          description="Who joined, left, was removed or changed role, and which channels were created, archived or deleted."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        {loadError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            {loadError}
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-4">
          {/* min-w-0 max-w-full let a long member name shrink the select
              to the screen instead of the select widening the page */}
          <div className="min-w-0 max-w-full">
            <label
              htmlFor="audit-log-kind"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Kind
            </label>
            <select
              id="audit-log-kind"
              value={kind ?? ""}
              onChange={(e) => setFilter("kind", e.target.value)}
              className={selectClass}
            >
              <option value="">All</option>
              {AUDIT_EVENT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 max-w-full">
            <label
              htmlFor="audit-log-member"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Member
            </label>
            <select
              id="audit-log-member"
              value={actorId ?? ""}
              onChange={(e) => setFilter("actor_id", e.target.value)}
              className={selectClass}
            >
              <option value="">All members</option>
              {(members ?? []).map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
              {/* Linked to someone who has since left */}
              {actorMissing && <option value={actorId}>Former member</option>}
            </select>
          </div>
          <DateFilter
            id="audit-log-from"
            label="From"
            value={from}
            max={to}
            onChange={(value) => setFilter("from", value)}
          />
          <DateFilter
            id="audit-log-to"
            label="To"
            value={to}
            min={from}
            onChange={(value) => setFilter("to", value)}
          />
          <div className="flex items-end">
            <Button asChild variant="outline">
              <a href={auditEventsCsvUrl({ kind, actorId, from, to })} download>
                Download CSV
              </a>
            </Button>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          {loading ? (
            <p className="px-6 py-4 text-sm text-gray-600">Loading...</p>
          ) : events.length === 0 && !loadError ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              {dated
                ? "No events in this range."
                : filtered
                  ? "No events of this kind yet."
                  : "Nothing has happened yet."}
            </p>
          ) : (
            <ul className="divide-y divide-gray-200" aria-label="Audit log">
              {events.map((event) => (
                <li
                  key={event.id}
                  className="px-6 py-3 flex items-center justify-between gap-3"
                >
                  <p className="text-sm text-gray-900 min-w-0">
                    <span className="font-medium">{event.actor.name}</span>{" "}
                    {describeAuditEvent(event)}
                  </p>
                  <time
                    dateTime={event.created_at}
                    className="shrink-0 text-xs text-gray-500"
                  >
                    {formatLocaleString(event.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
          {nextBefore && (
            <div className="flex justify-center p-4 border-t border-gray-200">
              <Button
                variant="outline"
                size="sm"
                onClick={loadOlder}
                disabled={loadingOlder}
              >
                {loadingOlder ? "Loading..." : "Load older"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
