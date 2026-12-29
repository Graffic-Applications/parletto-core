/**
 * Organization settings → Audit log lists the events newest first
 * as "<actor> <what happened>" and loads older pages with the cursor.
 * The Kind and Member selects refetch with the filters, which live
 * in the URL.
 * So do the From and To dates.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import {
  OrganizationSettingsAuditLogPage,
  describeAuditEvent,
} from "../../../app/javascript/react/components/pages/OrganizationSettingsAuditLogPage";
import { auditEventsService } from "../../../app/javascript/react/lib/services/auditEvents";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { AuditEvent } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/auditEvents", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/services/auditEvents"),
  auditEventsService: { list: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listMock = auditEventsService.list as jest.Mock;
const getMembersMock = organizationsService.getMembers as jest.Mock;

const event = (id: number, overrides: Partial<AuditEvent> = {}): AuditEvent => ({
  id,
  action: "member_removed",
  actor: { id: 1, name: "Ada" },
  target: { type: "User", id: 100 + id, name: `Member ${id}` },
  metadata: {},
  created_at: new Date().toISOString(),
  ...overrides,
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("describeAuditEvent", () => {
  it.each<[Partial<AuditEvent>, string]>([
    [{ action: "member_joined", metadata: { via: "invitation" } }, "joined through an invitation"],
    [{ action: "member_joined", metadata: { via: "link" } }, "joined through an invite link"],
    [{ action: "member_joined", metadata: { via: "invitation", role: "guest" } }, "joined as a guest through an invitation"],
    [{ action: "member_invited", target: null, metadata: { email: "bo@example.com", role: "member" } }, "invited bo@example.com"],
    [
      { action: "member_invited", target: null, metadata: { email: "bo@example.com", role: "guest", channels: [{ name: "design", private: false }, { name: "secret", private: true }] } },
      "invited bo@example.com as a guest to #design, 🔒secret",
    ],
    [{ action: "member_left" }, "left the organization"],
    [{ action: "member_left", metadata: { account_deleted: true } }, "left by deleting their account"],
    [{ action: "member_removed" }, "removed Member 1"],
    [{ action: "member_role_changed", metadata: { from: "member", to: "owner" } }, "made Member 1 an admin"],
    [{ action: "member_role_changed", metadata: { from: "owner", to: "member" } }, "made Member 1 a member"],
    [{ action: "channel_created", metadata: { name: "launch", private: false } }, "created #launch"],
    [{ action: "channel_archived", metadata: { name: "secret", private: true } }, "archived 🔒secret"],
    [{ action: "channel_deleted", metadata: { name: "old" } }, "deleted #old"],
    [{ action: "message_retention_changed", target: null, metadata: { from: null, to: 90 } }, "set message retention to 90 days"],
    [{ action: "message_retention_changed", target: null, metadata: { from: 30, to: null } }, "set messages to be kept forever"],
    [{ action: "welcome_message_changed", target: null, metadata: { from_on: false, to_on: true } }, "turned on the welcome message"],
    [{ action: "welcome_message_changed", target: null, metadata: { from_on: true, to_on: true } }, "edited the welcome message"],
    [{ action: "welcome_message_changed", target: null, metadata: { from_on: true, to_on: false } }, "turned off the welcome message"],
    [{ action: "bot_created", metadata: { name: "CI bot" } }, "created the bot CI bot"],
    [{ action: "bot_revoked", metadata: { name: "CI bot" } }, "revoked the bot CI bot"],
    [{ action: "outgoing_webhook_created", metadata: { name: "Echo" } }, "created the outgoing webhook Echo"],
    [{ action: "outgoing_webhook_deleted", metadata: { name: "Echo" } }, "deleted the outgoing webhook Echo"],
    [{ action: "two_factor_enabled", target: null, metadata: {} }, "turned on two-factor sign-in"],
    [{ action: "two_factor_disabled", target: null, metadata: {} }, "turned off two-factor sign-in"],
    [{ action: "password_changed", target: null, metadata: {} }, "changed their password"],
    [{ action: "incoming_webhook_created", metadata: { name: "CI", channel_name: "deploys" } }, "created the incoming webhook CI for #deploys"],
    [{ action: "incoming_webhook_deleted", metadata: { name: "CI", channel_name: "deploys" } }, "deleted the incoming webhook CI for #deploys"],
    [{ action: "incoming_webhook_deleted", metadata: { name: "CI" } }, "deleted the incoming webhook CI"],
    [{ action: "organization_exported", target: null, metadata: {} }, "exported the organization"],
    [{ action: "organization_imported", target: null, metadata: {} }, "imported data into the organization"],
    [{ action: "audit_log_exported", target: null, metadata: { format: "csv", rows: 57, filters: {} } }, "downloaded the audit log as CSV (57 rows)"],
    [{ action: "audit_log_exported", target: null, metadata: { format: "csv", rows: 1, filters: { kind: "security" } } }, "downloaded the audit log as CSV (1 row)"],
    [{ action: "join_link_created", metadata: { expires_in: "7_days", max_uses: 10 } }, "created a join link (expires in 7 days, up to 10 uses)"],
    [{ action: "join_link_created", metadata: { expires_in: "1_day", max_uses: 1 } }, "created a join link (expires in 1 day, up to 1 use)"],
    [{ action: "join_link_created", metadata: { expires_in: "never", max_uses: null } }, "created a join link (never expires)"],
    [{ action: "join_link_revoked", metadata: { uses: 3, max_uses: 10, expires_at: null } }, "revoked a join link"],
    [
      { action: "channel_member_added", target: { type: "Channel", id: 5, name: "finance" }, metadata: { channel_name: "finance", user_name: "Alice", user_id: 7, self: false } },
      "added Alice to #finance",
    ],
    [
      { action: "channel_member_removed", target: { type: "Channel", id: 5, name: "finance" }, metadata: { channel_name: "finance", user_name: "Alice", user_id: 7, self: false } },
      "removed Alice from #finance",
    ],
    [
      { action: "channel_member_removed", target: { type: "Channel", id: 5, name: "finance" }, metadata: { channel_name: "finance", user_name: "Ada", user_id: 1, self: true } },
      "left #finance",
    ],
    [{ action: "message_deleted_by_owner", target: { type: "User", id: 3, name: "Bob" }, metadata: { message_id: 9, channel_id: 2, channel_name: "general", author_id: 3, app_message: false, thread_reply: false } }, "deleted a message by Bob in #general"],
    [{ action: "message_deleted_by_owner", target: { type: "User", id: 3, name: "Bob" }, metadata: { message_id: 9, channel_id: 4, channel_name: null, author_id: 3, app_message: false, thread_reply: true } }, "deleted a message by Bob in a direct message"],
    [{ action: "message_deleted_by_owner", target: null, metadata: { message_id: 9, channel_id: 2, channel_name: "deploys", author_id: null, app_message: true, thread_reply: false } }, "deleted an app message in #deploys"],
    [{ action: "channel_unarchived", metadata: { name: "old-project", private: false } }, "unarchived #old-project"],
    [{ action: "channel_unarchived", metadata: { name: "secret", private: true } }, "unarchived 🔒secret"],
    [
      { action: "member_invitation_rescinded", target: null, metadata: { email: "alice@example.com", role: "member" } },
      "rescinded the invitation for alice@example.com",
    ],
    [
      { action: "organization_renamed", target: null, metadata: { from: "Acme", to: "Acme Corp" } },
      'renamed the organization from "Acme" to "Acme Corp"',
    ],
    [{ action: "organization_icon_changed", target: null, metadata: { removed: false } }, "changed the organization icon"],
    [{ action: "organization_icon_changed", target: null, metadata: { removed: true } }, "removed the organization icon"],
    [{ action: "channel_updated", metadata: { name: "launch", private: false, changes: { name: ["plans", "launch"] } } }, "renamed #plans to #launch"],
    [{ action: "channel_updated", metadata: { name: "secret", private: true, changes: { name: ["hush", "secret"] } } }, "renamed 🔒hush to 🔒secret"],
    [{ action: "channel_updated", metadata: { name: "news", private: false, changes: { only_owners_can_post: [false, true] } } }, "made #news owners-only for posting"],
    [{ action: "channel_updated", metadata: { name: "news", private: false, changes: { only_owners_can_post: [true, false] } } }, "let everyone post in #news"],
    [
      { action: "channel_updated", metadata: { name: "news", private: false, changes: { name: ["general", "news"], only_owners_can_post: [false, true] } } },
      "renamed #general to #news and made #news owners-only for posting",
    ],
    [{ action: "channel_updated", metadata: { name: "news", private: false, changes: { join_leave_messages_enabled: [true, false] } } }, "hid join and leave messages in #news"],
    [{ action: "channel_updated", metadata: { name: "news", private: false, changes: { join_leave_messages_enabled: [false, true] } } }, "showed join and leave messages in #news"],
    [{ action: "channel_updated", metadata: { name: "news", private: true, changes: { kind: ["public_channel", "private_channel"] } } }, "made #news private"],
    [{ action: "channel_converted", metadata: { name: "launch", private: true } }, "converted a group message to 🔒launch"],
  ])("%o reads as %s", (overrides, text) => {
    expect(describeAuditEvent(event(1, overrides))).toBe(text);
  });
});

describe("OrganizationSettingsAuditLogPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  let search = "";
  const LocationProbe = () => {
    search = useLocation().search;
    return null;
  };

  const render = async (query = "") => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[`/organizations/7/settings/audit-log${query}`]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/audit-log"
              element={<><OrganizationSettingsAuditLogPage /><LocationProbe /></>}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const loadOlderButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) => /Load older|Loading/.test(b.textContent || ""));
  const rows = () => container.querySelectorAll("ul[aria-label='Audit log'] li");
  const select = (id: string) => container.querySelector<HTMLSelectElement>(`#${id}`)!;
  // React tracks input values, so set it through the native setter
  const typeDate = async (id: string, value: string) => {
    await act(async () => {
      const el = container.querySelector<HTMLInputElement>(`#${id}`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };
  const choose = async (id: string, value: string) => {
    await act(async () => {
      const el = select(id);
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    listMock.mockReset();
    getMembersMock.mockReset();
    getMembersMock.mockResolvedValue({
      members: [
        { id: 1, name: "Ada", email: "ada@example.com", role: "owner", joined_at: "" },
        { id: 12, name: "Bo", email: "bo@example.com", role: "member", joined_at: "" },
      ],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the title and entries, and loads older pages until exhausted", async () => {
    listMock
      .mockResolvedValueOnce({ audit_events: [event(3), event(2)], has_more: true, next_before: "cursor-1" })
      .mockResolvedValueOnce({ audit_events: [event(1)], has_more: false, next_before: null });
    await render();

    expect(container.textContent).toContain("Audit log");
    expect(listMock).toHaveBeenCalledWith({ kind: undefined, actorId: undefined });
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain("Ada removed Member 3");

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(listMock).toHaveBeenLastCalledWith({ kind: undefined, actorId: undefined }, "cursor-1");
    expect(rows()).toHaveLength(3);
    expect(rows()[2].textContent).toContain("Ada removed Member 1");
    expect(loadOlderButton()).toBeUndefined();
  });

  it("says so when nothing has happened yet", async () => {
    listMock.mockResolvedValueOnce({ audit_events: [], has_more: false, next_before: null });
    await render();

    expect(container.textContent).toContain("Nothing has happened yet.");
    expect(loadOlderButton()).toBeUndefined();
  });

  it("lists the organization's members and the kinds in the selects", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render();

    expect(getMembersMock).toHaveBeenCalledWith(7);
    expect(Array.from(select("audit-log-kind").options).map((o) => o.text)).toEqual([
      "All", "Membership", "Channels", "Security", "Integrations", "Settings",
    ]);
    expect(Array.from(select("audit-log-member").options).map((o) => o.text)).toEqual(["All members", "Ada", "Bo"]);
  });

  it("refetches with the chosen filters, puts them in the URL and resets the cursor", async () => {
    listMock
      .mockResolvedValueOnce({ audit_events: [event(3), event(2)], has_more: true, next_before: "cursor-1" })
      .mockResolvedValueOnce({ audit_events: [event(9, { action: "password_changed", target: null })], has_more: true, next_before: "cursor-s" })
      .mockResolvedValueOnce({ audit_events: [], has_more: false, next_before: null })
      .mockResolvedValueOnce({ audit_events: [event(8, { action: "password_changed", actor: { id: 12, name: "Bo" } })], has_more: false, next_before: null })
      .mockResolvedValueOnce({ audit_events: [], has_more: false, next_before: null });
    await render();

    await choose("audit-log-kind", "security");
    expect(listMock).toHaveBeenLastCalledWith({ kind: "security", actorId: undefined });
    expect(search).toBe("?kind=security");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("Ada changed their password");

    await act(async () => loadOlderButton()!.click());
    await flush();
    expect(listMock).toHaveBeenLastCalledWith({ kind: "security", actorId: undefined }, "cursor-s");

    await choose("audit-log-member", "12");
    expect(listMock).toHaveBeenLastCalledWith({ kind: "security", actorId: 12 });
    expect(search).toBe("?kind=security&actor_id=12");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("Bo changed their password");
    expect(loadOlderButton()).toBeUndefined();

    await choose("audit-log-kind", "");
    expect(listMock).toHaveBeenLastCalledWith({ kind: undefined, actorId: 12 });
    expect(search).toBe("?actor_id=12");
  });

  it("reads the filters from the URL", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render("?kind=security&actor_id=12");

    expect(listMock).toHaveBeenCalledWith({ kind: "security", actorId: 12 });
    expect(select("audit-log-kind").value).toBe("security");
    expect(select("audit-log-member").value).toBe("12");
  });

  it("ignores an unknown kind in the URL", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render("?kind=everything");

    expect(listMock).toHaveBeenCalledWith({ kind: undefined, actorId: undefined });
    expect(select("audit-log-kind").value).toBe("");
  });

  it("links Download CSV with the current filters", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    const link = () =>
      Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Download CSV")!;

    await render();
    expect(link().getAttribute("href")).toBe("/api/v1/audit_events.csv");
    expect(link().hasAttribute("download")).toBe(true);

    await choose("audit-log-kind", "security");
    expect(link().getAttribute("href")).toBe("/api/v1/audit_events.csv?kind=security");

    await choose("audit-log-member", "12");
    expect(link().getAttribute("href")).toBe("/api/v1/audit_events.csv?kind=security&actor_id=12");

    await choose("audit-log-kind", "");
    expect(link().getAttribute("href")).toBe("/api/v1/audit_events.csv?actor_id=12");
  });

  it("says so when a filter matches nothing", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render("?kind=integrations");

    expect(container.textContent).toContain("No events of this kind yet.");
    expect(container.textContent).not.toContain("Nothing has happened yet.");
  });

  it("refetches with From and To, puts them in the URL and the CSV link", async () => {
    listMock
      .mockResolvedValueOnce({ audit_events: [event(3), event(2)], has_more: false, next_before: null })
      .mockResolvedValueOnce({ audit_events: [event(2)], has_more: true, next_before: "cursor-d" })
      .mockResolvedValue({ audit_events: [event(1)], has_more: false, next_before: null });
    const link = () =>
      Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Download CSV")!;
    await render("?kind=membership");

    // The input reports partial years while one is typed
    await typeDate("audit-log-from", "0202-10-01");
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(search).toBe("?kind=membership");

    await typeDate("audit-log-from", "2026-10-01");
    expect(listMock).toHaveBeenLastCalledWith({ kind: "membership", actorId: undefined, from: "2026-10-01", to: undefined });
    expect(search).toBe("?kind=membership&from=2026-10-01");
    expect(rows()).toHaveLength(1);

    await act(async () => loadOlderButton()!.click());
    await flush();
    expect(listMock).toHaveBeenLastCalledWith({ kind: "membership", actorId: undefined, from: "2026-10-01" }, "cursor-d");

    await typeDate("audit-log-to", "2026-10-31");
    expect(listMock).toHaveBeenLastCalledWith({ kind: "membership", actorId: undefined, from: "2026-10-01", to: "2026-10-31" });
    expect(search).toBe("?kind=membership&from=2026-10-01&to=2026-10-31");
    expect(link().getAttribute("href")).toBe("/api/v1/audit_events.csv?kind=membership&from=2026-10-01&to=2026-10-31");

    await typeDate("audit-log-from", "");
    expect(search).toBe("?kind=membership&to=2026-10-31");
    expect(listMock).toHaveBeenLastCalledWith({ kind: "membership", actorId: undefined, from: undefined, to: "2026-10-31" });
  });

  it("reads the dates from the URL and ignores ones that aren't dates", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render("?from=2026-10-01&to=october");

    expect(listMock).toHaveBeenCalledWith({ kind: undefined, actorId: undefined, from: "2026-10-01", to: undefined });
    expect(container.querySelector<HTMLInputElement>("#audit-log-from")!.value).toBe("2026-10-01");
    expect(container.querySelector<HTMLInputElement>("#audit-log-to")!.value).toBe("");
  });

  it("says so when a date range matches nothing", async () => {
    listMock.mockResolvedValue({ audit_events: [], has_more: false, next_before: null });
    await render("?kind=integrations&to=2026-10-31");

    expect(container.textContent).toContain("No events in this range.");
    expect(container.textContent).not.toContain("No events of this kind yet.");
  });
});
