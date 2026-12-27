import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { channelsService } from "@/lib/services/channels";
import { useNavigate } from "react-router-dom";
import { BotBadge } from "../ui/BotBadge";
import { usePickerKeys } from "@/lib/hooks/usePickerKeys";

interface Member {
  id: number;
  name: string;
  // Organization owners only: everyone else searches by name
  email?: string;
  // An active bot of the organization, added like a person
  bot?: boolean;
}

export default function AddPeopleToChannelDialog({
  showAddMembersDialog,
  setShowAddMembersDialog,
  createdChannelId,
  currentOrganizationId,
  existingMemberIds = [],
  onMembersAdded,
}: {
  showAddMembersDialog: boolean;
  setShowAddMembersDialog: (isOpen: boolean) => void;
  createdChannelId: number | null;
  currentOrganizationId?: number;
  // People already in the channel, left out of the suggestions
  existingMemberIds?: number[];
  // Set when adding to an existing channel: the dialog closes and calls this
  // instead of navigating to the channel
  onMembersAdded?: () => void;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Member[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [addingMembers, setAddingMembers] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const memberInputRef = useRef<HTMLInputElement>(null);
  const memberDropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  // The people come from the DM list, guests included. The bots come from
  // the channel's addable members, which lists the active bots
  // outside it to someone who may add members, as for an @mention.
  const fetchMembers = useCallback(async () => {
    try {
      const [people, channelMembers] = await Promise.all([
        channelsService.dmMembers(),
        createdChannelId
          ? channelsService.members(createdChannelId, { includeAddable: true })
          : Promise.resolve([]),
      ]);
      const bots = channelMembers.filter(
        (member) => member.bot && member.addable
      );
      setMembers(
        [...people, ...bots].sort((a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase())
        )
      );
    } catch (error) {
      console.error("Failed to fetch members:", error);
    }
  }, [createdChannelId]);

  useEffect(() => {
    if (showAddMembersDialog) {
      setSelectedMembers([]);
      setMemberSearchQuery("");
      setErrors([]);
      fetchMembers();
    }
  }, [showAddMembersDialog, fetchMembers]);

  useEffect(() => {
    // Close member dropdown when clicking outside
    const handleClickOutside = (event: MouseEvent) => {
      if (
        memberDropdownRef.current &&
        !memberDropdownRef.current.contains(event.target as Node) &&
        memberInputRef.current &&
        !memberInputRef.current.contains(event.target as Node)
      ) {
        setMemberSearchQuery("");
      }
    };

    if (showAddMembersDialog) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }
  }, [showAddMembersDialog]);

  // Someone already picked shows as a chip, not as a suggestion
  const filteredMembers = members.filter(
    (member) =>
      !existingMemberIds.includes(member.id) &&
      !selectedMembers.some((m) => m.id === member.id) &&
      (member.name.toLowerCase().includes(memberSearchQuery.toLowerCase()) ||
        member.email?.toLowerCase().includes(memberSearchQuery.toLowerCase()))
  );

  const toggleMember = (member: Member) => {
    setSelectedMembers((prev) => {
      if (prev.some((m) => m.id === member.id)) {
        return prev.filter((m) => m.id !== member.id);
      } else {
        return [...prev, member];
      }
    });
    setMemberSearchQuery("");
  };

  const removeMember = (memberId: number) => {
    setSelectedMembers((prev) => prev.filter((m) => m.id !== memberId));
  };

  const suggestions = memberSearchQuery ? filteredMembers : [];
  const { activeIndex, onKeyDown } = usePickerKeys({
    options: suggestions,
    onPick: toggleMember,
    onRemoveLast: () => setSelectedMembers((prev) => prev.slice(0, -1)),
    query: memberSearchQuery,
  });

  const handleAddMembers = async () => {
    if (!createdChannelId) return;

    setErrors([]);
    setAddingMembers(true);

    try {
      const memberIds = selectedMembers.map((m) => m.id);

      if (onMembersAdded) {
        await channelsService.update(createdChannelId, {
          member_ids: memberIds,
        });
        setShowAddMembersDialog(false);
        onMembersAdded();
        return;
      }

      // Use channelsService to update channel with new members
      await channelsService.update(createdChannelId, { member_ids: memberIds });
      setShowAddMembersDialog(false);
      if (currentOrganizationId) {
        navigate(
          `/organizations/${currentOrganizationId}/channels/${createdChannelId}`
        );
      } else {
        navigate(`/channels/${createdChannelId}`);
      }
    } catch (error: unknown) {
      console.error("Error adding members:", error);
      const maybeError = error as { message?: string; errors?: unknown };
      const errorMessages = maybeError.errors || [
        maybeError.message ||
          "An error occurred while adding members. Please try again.",
      ];
      setErrors(Array.isArray(errorMessages) ? errorMessages : [errorMessages]);
    } finally {
      setAddingMembers(false);
    }
  };

  return (
    <Dialog open={showAddMembersDialog} onOpenChange={setShowAddMembersDialog}>
      <DialogContent fullScreenOnPhone>
        <DialogHeader>
          <DialogTitle>Add People to Channel</DialogTitle>
        </DialogHeader>
        <div className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col">
          <div className={PHONE_DIALOG_BODY}>
            {errors.length > 0 && (
              <div className="bg-error/10 border border-error/40 text-error px-4 py-3 rounded mb-4">
                <h3 className="font-semibold mb-2">
                  Please fix the following errors:
                </h3>
                <ul className="list-disc list-inside">
                  {errors.map((error, index) => (
                    <li key={index}>{error}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <label
                htmlFor="add-people-search"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Add People (optional)
              </label>
              <div className="relative">
                <div className="relative flex items-center flex-wrap gap-2 px-3 py-2 border border-gray-300 rounded-md focus-within:border-parletto-plum focus-within:ring-2 focus-within:ring-parletto-plum min-h-[42px] bg-white">
                  <div className="flex flex-wrap gap-2 items-center">
                    {selectedMembers.map((member) => (
                      <span
                        key={member.id}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-parletto-plum/10 text-parletto-plum rounded text-sm"
                      >
                        {member.name}
                        {member.bot && <BotBadge />}
                        <button
                          type="button"
                          onClick={() => removeMember(member.id)}
                          aria-label={`Remove ${member.name}`}
                          // A 44px target on a phone, inside the chip
                          className="hover:text-parletto-plum/90 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-w-11 max-md:min-h-11 max-md:-my-2.5 max-md:-mr-2"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <input
                    type="text"
                    id="add-people-search"
                    ref={memberInputRef}
                    placeholder="Type a name…"
                    autoFocus
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    onKeyDown={onKeyDown}
                    className="flex-1 min-w-[120px] border-0 focus:outline-none p-0"
                  />
                </div>
                {suggestions.length > 0 && (
                  <div
                    ref={memberDropdownRef}
                    aria-label="People and bots to add"
                    // A phone lists them under the field, in the scrolling body
                    className="absolute mt-1 z-9999 bg-white border border-gray-200 rounded-md shadow-xl max-h-48 overflow-y-auto min-w-48 max-md:static max-md:max-h-none max-md:shadow-none"
                  >
                    {suggestions.map((member, index) => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => toggleMember(member)}
                        aria-current={index === activeIndex ? "true" : undefined}
                        className={`w-full text-left px-4 py-2 hover:bg-gray-50 flex items-center gap-2 ${
                          index === activeIndex ? "bg-gray-100" : ""
                        }`}
                      >
                        <div className="w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-xs">
                          {member.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="text-sm font-medium text-gray-900 flex items-center gap-1.5">
                            {member.name}
                            {member.bot && <BotBadge />}
                          </div>
                          {member.email && (
                            <div className="text-xs text-gray-500">
                              {member.email}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex gap-3 justify-end pt-4">
            <button
              type="button"
              onClick={handleAddMembers}
              // Nobody picked yet: a typed name alone adds no one (Skip
              // opens the channel without adding anyone)
              disabled={addingMembers || selectedMembers.length === 0}
              className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50 min-h-11 md:min-h-0"
            >
              {addingMembers ? "Adding..." : "Add People"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddMembersDialog(false)}
              className="bg-gray-500 hover:bg-gray-600 text-white font-medium py-2 px-4 rounded-md transition-colors min-h-11 md:min-h-0"
            >
              {onMembersAdded ? "Cancel" : "Skip"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
