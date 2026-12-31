import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, ShieldCheck, ShieldOff, UserMinus, UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { RemoveChannelMemberDialog } from "./RemoveChannelMemberDialog";
import { channelsService } from "../../lib/services/channels";
import { useAuth } from "../../contexts/AuthContext";
import { usePresence } from "../../contexts/PresenceContext";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import { GuestBadge } from "../ui/GuestBadge";
import { BotBadge } from "../ui/BotBadge";
import { CustomStatus } from "../../types";
import { isMobileDevice } from "../../lib/utils/browser_detection";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

interface ChannelMembersListProps {
  channelId: number;
  // Shown only where the server would accept PATCH member_ids
  onAddPeople?: () => void;
  // For the remove confirmation: "Remove Bo from #design?"
  channelName?: string;
  // The channel's can_remove_members: organization owners and its
  // managers, never in General or a DM (Channel#members_removable_by?)
  canRemoveMembers?: boolean;
  // The channel's can_edit_managers: "Make channel manager" and "Remove as
  // channel manager" on each member (PCORE-980)
  canEditManagers?: boolean;
  // The channel's managers, for "Channel Manager" on the user's own row,
  // which the members endpoint leaves out
  managers?: { id: number }[];
}

interface MemberRowProps {
  name: string;
  // Organization owners only, besides the user's own
  email?: string;
  online?: boolean;
  status?: CustomStatus | null;
  guest?: boolean;
  // Added from Add people like a person
  bot?: boolean;
  // Slack's Channel Managers (PCORE-980)
  manager?: boolean;
  // "Make channel manager" or "Remove as channel manager", where the
  // server would allow it
  onToggleManager?: () => void;
  // "Remove from channel", where the server would allow it
  onRemove?: () => void;
}

const MemberRow: React.FC<MemberRowProps> = ({
  name,
  email,
  online,
  status,
  guest,
  bot,
  manager,
  onToggleManager,
  onRemove,
}) => (
  <li className="flex items-center gap-3 py-2">
    <div className="relative w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-xs shrink-0">
      {name.charAt(0).toUpperCase()}
      {online && <OnlineDot className="absolute -bottom-0.5 -right-0.5" />}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5 text-sm font-medium text-gray-900">
        <span className="truncate">{name}</span>
        <StatusEmoji status={status ?? null} />
        {guest && <GuestBadge />}
        {bot && <BotBadge />}
      </div>
      {manager && (
        <div className="text-xs text-gray-500 truncate">Channel Manager</div>
      )}
      {email && <div className="text-xs text-gray-500 truncate">{email}</div>}
    </div>
    {onToggleManager && (
      <button
        type="button"
        onClick={onToggleManager}
        aria-label={
          manager
            ? `Remove ${name} as channel manager`
            : `Make ${name} channel manager`
        }
        title={manager ? "Remove as channel manager" : "Make channel manager"}
        className="shrink-0 p-1.5 rounded text-gray-500 hover:text-parletto-plum hover:bg-gray-100 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-w-11 max-md:min-h-11 max-md:-my-1.5"
      >
        {manager ? (
          <ShieldOff className="w-4 h-4" />
        ) : (
          <ShieldCheck className="w-4 h-4" />
        )}
      </button>
    )}
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${name} from channel`}
        title="Remove from channel"
        className="shrink-0 p-1.5 rounded text-gray-500 hover:text-error hover:bg-error/10 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-w-11 max-md:min-h-11 max-md:-my-1.5"
      >
        <UserMinus className="w-4 h-4" />
      </button>
    )}
  </li>
);

/**
 * The channel's members with Find members, Add people and Remove from
 * channel: in the Members dialog and the channel details' Members tab.
 * Fetches only while active; renderSummary places "12 members".
 */
export const ChannelMembersList: React.FC<
  ChannelMembersListProps & {
    active: boolean;
    renderSummary: (summary: string) => React.ReactNode;
    // The dialog scrolls the list and focuses Find members; a tab panel
    // scrolls itself and leaves focus on its tab
    embedded?: boolean;
  }
> = ({
  active,
  renderSummary,
  embedded = false,
  channelId,
  onAddPeople,
  channelName,
  canRemoveMembers = false,
  canEditManagers = false,
  managers,
}) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<{ id: number; name: string } | null>(
    null
  );
  const { isOnline, statusFor } = usePresence();
  // The endpoint lists everyone but the current user
  const { data: members = [], isLoading } = useQuery({
    queryKey: ["channelMembers", channelId],
    queryFn: () => channelsService.members(channelId),
    enabled: active,
  });

  const count = members.length + (user ? 1 : 0);

  // "Find members": the loaded list, narrowed by name or email
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!active) setQuery("");
  }, [active]);
  const needle = query.trim().toLowerCase();
  const matches = (person: { name: string; email?: string }) =>
    person.name.toLowerCase().includes(needle) ||
    !!person.email?.toLowerCase().includes(needle);
  const showUser = !!user && (!needle || matches(user));
  const shownMembers = needle ? members.filter(matches) : members;
  const shownCount = shownMembers.length + (showUser ? 1 : 0);
  const mobile = isMobileDevice();

  const managerMutation = useMutation({
    mutationFn: ({ id, manager }: { id: number; name: string; manager: boolean }) =>
      channelsService.setManager(channelId, id, manager),
    onSuccess: (_data, { name, manager }) => {
      queryClient.invalidateQueries({ queryKey: ["channelMembers", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      toast.success(
        manager
          ? `${name} is now a channel manager`
          : `${name} is no longer a channel manager`
      );
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error, "Failed to change channel managers"));
    },
  });

  return (
    <>
      {renderSummary(
        isLoading
          ? "Loading members…"
          : `${needle ? `${shownCount} of ` : ""}${count} ${count === 1 ? "member" : "members"}`
      )}

      {onAddPeople && (
        <Button variant="outline" onClick={onAddPeople} className="w-full max-md:h-11">
          <UserPlus className="w-4 h-4 mr-2" />
          Add people
        </Button>
      )}

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoFocus={!mobile && !embedded}
          placeholder="Find members"
          aria-label="Find members"
          className="w-full min-h-11 md:min-h-0 rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-parletto-plum focus:bg-white focus:outline-none"
        />
      </div>

      {needle && !isLoading && shownCount === 0 ? (
        <p className="py-2 text-sm text-gray-500">
          No one matches &quot;{query.trim()}&quot;
        </p>
      ) : (
        <ul
          aria-label="Channel members"
          className={`divide-y divide-gray-100 ${embedded ? "" : `max-h-80 overflow-y-auto max-md:max-h-none ${PHONE_DIALOG_BODY}`}`}
        >
          {user && showUser && (
            <MemberRow
              name={`${user.name} (you)`}
              email={user.email}
              manager={!!managers?.some((manager) => manager.id === user.id)}
              online={isOnline(user.id)}
              status={statusFor(user.id)}
            />
          )}
          {shownMembers.map((member) => (
            <MemberRow
              key={member.id}
              name={member.name}
              email={member.email}
              guest={member.guest}
              bot={member.bot}
              manager={member.manager}
              online={isOnline(member.id)}
              status={statusFor(member.id)}
              onToggleManager={
                canEditManagers && !member.guest && !member.bot
                  ? () =>
                      managerMutation.mutate({
                        id: member.id,
                        name: member.name,
                        manager: !member.manager,
                      })
                  : undefined
              }
              onRemove={
                canRemoveMembers && member.id !== user?.id
                  ? () => setRemoving({ id: member.id, name: member.name })
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      <RemoveChannelMemberDialog
        channelId={channelId}
        channelName={channelName}
        person={removing}
        onClose={() => setRemoving(null)}
      />
    </>
  );
};

interface ChannelMembersDialogProps extends ChannelMembersListProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ChannelMembersDialog: React.FC<ChannelMembersDialogProps> = ({
  isOpen,
  onClose,
  ...listProps
}) => (
  <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
    <DialogContent
      className="sm:max-w-md"
      fullScreenOnPhone
      // On phones the keyboard would cover the list, so nothing takes focus
      onOpenAutoFocus={
        isMobileDevice() ? (event) => event.preventDefault() : undefined
      }
    >
      <ChannelMembersList
        {...listProps}
        active={isOpen}
        renderSummary={(summary) => (
          <DialogHeader>
            <DialogTitle>Members</DialogTitle>
            <DialogDescription>{summary}</DialogDescription>
          </DialogHeader>
        )}
      />
    </DialogContent>
  </Dialog>
);
