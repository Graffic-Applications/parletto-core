import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AuditEvent } from "../../types";
import { auditEventsService } from "../../lib/services/auditEvents";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { PageHeader } from "../layout/PageHeader";
import { Button } from "../ui";

const channelLabel = (event: AuditEvent) => {
  const name = event.metadata.name ?? event.target?.name ?? "a channel";
  return event.metadata.private ? `🔒${name}` : `#${name}`;
};

// What happened, after the actor's name: "removed Bob"
export const describeAuditEvent = (event: AuditEvent): string => {
  const target = event.target?.name ?? "someone";
  switch (event.action) {
    // PCORE-264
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
      // PCORE-252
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
    // PCORE-276
    case "two_factor_required":
      return "required two-factor sign-in";
    case "two_factor_requirement_removed":
      return "stopped requiring two-factor sign-in";
    // PCORE-282
    case "two_factor_enabled":
      return "turned on two-factor sign-in";
    case "two_factor_disabled":
      return "turned off two-factor sign-in";
    case "password_changed":
      return "changed their password";
    default:
      return event.action;
  }
};

// Organization settings → Audit log (PCORE-233), for admins: who joined, left,
// was removed or changed role, channel create, archive and delete, message
// retention changes, bots created and revoked (PCORE-254) and outgoing
// webhooks created and deleted (PCORE-272), welcome message changes
// (PCORE-259), the two-factor requirement (PCORE-276) and members' two-factor
// sign-in and password changes (PCORE-282), newest first
export const OrganizationSettingsAuditLogPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await auditEventsService.list();
        setEvents(response.audit_events);
        setNextBefore(response.has_more ? response.next_before : null);
      } catch (error) {
        console.error("Failed to load the audit log:", error);
        setLoadError("Failed to load the audit log. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const loadOlder = async () => {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await auditEventsService.list(nextBefore);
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

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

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

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          {events.length === 0 && !loadError ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              Nothing has happened yet.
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
