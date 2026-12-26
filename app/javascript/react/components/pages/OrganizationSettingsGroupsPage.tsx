import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { UserGroup } from "../../types";
import { organizationsService } from "../../lib/services/organizations";
import { botsService } from "../../lib/services/bots";
import { userGroupsService } from "../../lib/services/userGroups";
import { useOrganization } from "../../contexts/OrganizationContext";
import { PageHeader } from "../layout/PageHeader";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { BotBadge } from "../ui/BotBadge";

const errorText = (err: unknown, fallback: string) => {
  const maybeErr = err as { errors?: unknown; message?: string };
  if (Array.isArray(maybeErr.errors)) return maybeErr.errors.join(", ");
  if (maybeErr.errors) return String(maybeErr.errors);
  return maybeErr.message || fallback;
};

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

// A person of the organization, or one of its active bots
interface GroupMember {
  id: number;
  name: string;
  email?: string;
  bot?: boolean;
}

interface GroupFormDialogProps {
  open: boolean;
  group: UserGroup | null;
  members: GroupMember[];
  onClose: () => void;
  onSaved: () => void;
}

// Create a group, or edit one: handle, display name and members
const GroupFormDialog: React.FC<GroupFormDialogProps> = ({
  open,
  group,
  members,
  onClose,
  onSaved,
}) => {
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [memberIds, setMemberIds] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setHandle(group?.handle ?? "");
    setName(group?.name ?? "");
    setMemberIds(new Set(group?.member_ids ?? []));
    setFilter("");
    setError(null);
  }, [open, group]);

  const shownMembers = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return members;
    return members.filter(
      (member) =>
        member.name.toLowerCase().includes(query) ||
        member.email?.toLowerCase().includes(query)
    );
  }, [members, filter]);

  const toggleMember = (id: number) => {
    setMemberIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const data = {
      handle: handle.trim().replace(/^@/, ""),
      name: name.trim(),
      member_ids: Array.from(memberIds),
    };
    try {
      if (group) {
        await userGroupsService.update(group.id, data);
        toast.success(`Saved @${data.handle}`);
      } else {
        await userGroupsService.create(data);
        toast.success(`Created @${data.handle}`);
      }
      onSaved();
    } catch (err) {
      setError(errorText(err, "Failed to save the group. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg" fullScreenOnPhone>
        <DialogHeader>
          <DialogTitle>{group ? `Edit @${group.handle}` : "New group"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="space-y-4 max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <div className={`space-y-4 ${PHONE_DIALOG_BODY}`}>
            {error && (
              <div
                role="alert"
                className="bg-error/10 border border-error/40 text-error px-4 py-3 rounded text-sm"
              >
                {error}
              </div>
            )}
            <div>
              <label
                htmlFor="user-group-handle"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Handle
              </label>
              <div className="flex items-center">
                <span className="px-3 py-2 border border-r-0 border-gray-300 rounded-l-md bg-gray-50 text-gray-500">
                  @
                </span>
                <input
                  id="user-group-handle"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className={`${inputClass} rounded-l-none`}
                  placeholder="designers"
                  autoComplete="off"
                  required
                />
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Lowercase letters, numbers, hyphens and underscores.
              </p>
            </div>
            <div>
              <label
                htmlFor="user-group-name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Display name
              </label>
              <input
                id="user-group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                placeholder="Design team"
                required
              />
            </div>
            <fieldset>
              <legend className="block text-sm font-medium text-gray-700 mb-2">
                Members ({memberIds.size})
              </legend>
              <input
                type="search"
                aria-label="Filter members"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className={`${inputClass} mb-2`}
                placeholder="Filter members"
              />
              <div
                aria-label="People and bots in the group"
                // A phone scrolls the whole form instead of a list inside it
                className="md:max-h-56 md:overflow-y-auto border border-gray-200 rounded-md divide-y divide-gray-100"
              >
                {shownMembers.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-gray-500">No members found</p>
                ) : (
                  shownMembers.map((member) => (
                    <label
                      key={member.id}
                      className="flex items-center gap-3 px-3 py-2 min-h-11 md:min-h-0 text-sm cursor-pointer hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={memberIds.has(member.id)}
                        onChange={() => toggleMember(member.id)}
                        className="accent-parletto-plum"
                      />
                      <span className="min-w-0 truncate text-gray-900">
                        {member.name}
                      </span>
                      {member.bot && <BotBadge />}
                      {member.email && (
                        <span className="min-w-0 truncate text-gray-500">
                          {member.email}
                        </span>
                      )}
                    </label>
                  ))
                )}
              </div>
            </fieldset>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-11 md:min-h-0 text-sm font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 min-h-11 md:min-h-0 rounded-md text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? "Saving..." : "Save group"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// Organization settings → User groups, for admins
export const OrganizationSettingsGroupsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserGroup | null>(null);
  const [deleting, setDeleting] = useState<UserGroup | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const orgId = organizationId
    ? parseInt(organizationId)
    : currentOrganization?.id;

  const fetchGroups = async () => {
    const response = await userGroupsService.list();
    setGroups(response.user_groups);
  };

  useEffect(() => {
    if (!orgId) return;
    const load = async () => {
      try {
        // The active bots can be members too, listed with the people
        const [, membersResponse, botsResponse] = await Promise.all([
          fetchGroups(),
          organizationsService.getMembers(orgId),
          botsService.list(),
        ]);
        const bots = botsResponse.bots.map((bot) => ({
          id: bot.user_id,
          name: bot.name,
          bot: true,
        }));
        setMembers(
          [...membersResponse.members, ...bots].sort((a, b) =>
            a.name.toLowerCase().localeCompare(b.name.toLowerCase())
          )
        );
      } catch (error) {
        console.error("Failed to load user groups:", error);
        setLoadError("Failed to load user groups. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [orgId]);

  const memberNames = useMemo(
    () => new Map(members.map((member) => [member.id, member.name])),
    [members]
  );

  const openForm = (group: UserGroup | null) => {
    setEditing(group);
    setFormOpen(true);
  };

  const handleSaved = async () => {
    setFormOpen(false);
    await fetchGroups();
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    try {
      await userGroupsService.destroy(deleting.id);
      toast.success(`Deleted @${deleting.handle}`);
      setDeleting(null);
      await fetchGroups();
    } catch (err) {
      toast.error(errorText(err, "Failed to delete the group."));
    } finally {
      setDeletePending(false);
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
          title="User groups"
          description="Mention everyone in a group at once with @handle, such as @designers."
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
          <div className="px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900">Groups</h3>
              <p className="text-sm text-gray-500 mt-1">
                A group mention notifies its members who are in the channel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openForm(null)}
              className="shrink-0 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
            >
              New group
            </button>
          </div>

          {groups.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">No groups yet.</p>
          ) : (
            <ul className="divide-y divide-gray-200" aria-label="User groups">
              {groups.map((group) => {
                const names = group.member_ids
                  .map((id) => memberNames.get(id))
                  .filter(Boolean)
                  .join(", ");
                return (
                  <li
                    key={group.id}
                    className="px-6 py-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-gray-900">
                          @{group.handle}
                        </span>
                        <span className="text-sm text-gray-500 truncate">
                          {group.name}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 truncate">
                        {group.member_count}{" "}
                        {group.member_count === 1 ? "member" : "members"}
                        {names && `: ${names}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openForm(group)}
                        aria-label={`Edit @${group.handle}`}
                        className="px-3 py-1 text-sm text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(group)}
                        aria-label={`Delete @${group.handle}`}
                        className="px-3 py-1 text-sm text-error border border-error/40 rounded-md hover:bg-error/10"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <GroupFormDialog
        open={formOpen}
        group={editing}
        members={members}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        variant="danger"
        title={deleting ? `Delete @${deleting.handle}?` : "Delete group?"}
        description="Messages that mentioned it keep their mentions."
        confirmText="Delete group"
        onConfirm={handleDelete}
        isLoading={deletePending}
      />
    </div>
  );
};
