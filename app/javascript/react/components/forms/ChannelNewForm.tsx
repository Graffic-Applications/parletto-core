import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { channelsService } from "../../lib/services/channels";
import { Dialog } from "../modals/Dialog";
import { useOrganization } from "../../contexts/OrganizationContext";
import BackButton from "../ui/BackButton";

interface SearchChannel {
  id: number;
  name: string;
  member_count: number;
  is_member: boolean;
  archived: boolean;
}

interface Member {
  id: number;
  name: string;
  email: string;
}

export const ChannelNewForm: React.FC = () => {
  const navigate = useNavigate();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const [searchQuery, setSearchQuery] = useState("");
  const [channels, setChannels] = useState<SearchChannel[]>([]);
  const [loading, setLoading] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const [createdChannelId, setCreatedChannelId] = useState<number | null>(null);
  const [showAddMembersDialog, setShowAddMembersDialog] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Member[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [addingMembers, setAddingMembers] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const memberInputRef = useRef<HTMLInputElement>(null);
  const memberDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Focus search input when component mounts
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  }, []);

  useEffect(() => {
    // Debounce search
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    searchTimeoutRef.current = setTimeout(() => {
      performSearch();
    }, 500);

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchQuery]);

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

  useEffect(() => {
    if (showAddMembersDialog) {
      fetchMembers();
    }
  }, [showAddMembersDialog]);

  const performSearch = async () => {
    const query = searchQuery.trim();
    setLoading(true);
    setShowEmpty(false);

    try {
      const response = await channelsService.search(query);
      setChannels(response.channels || []);
      setShowEmpty(query === "" && response.channels.length === 0);
    } catch (error) {
      console.error("Error searching channels:", error);
      setChannels([]);
      setShowEmpty(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchMembers = async () => {
    try {
      const response = await channelsService.dmMembers();
      setMembers(response);
    } catch (error) {
      console.error("Failed to fetch members:", error);
    }
  };

  const hasExactMatch = (query: string): boolean => {
    return channels.some(
      (channel) => channel.name.toLowerCase() === query.toLowerCase()
    );
  };

  const handleCreateChannel = async (channelName: string) => {
    try {
      const response = await channelsService.create({
        name: channelName,
        kind: "public_channel",
      });

      if (response.success && response.channel) {
        setCreatedChannelId(response.channel.id);
        setShowAddMembersDialog(true);
      } else {
        throw new Error("Failed to create channel");
      }
    } catch (error: unknown) {
      console.error("Error creating channel:", error);
      const maybeError = error as { message?: string; errors?: string[] };
      const errorMessage =
        maybeError.errors?.join(", ") ||
        maybeError.message ||
        "An error occurred while creating the channel. Please try again.";
      alert(errorMessage);
    }
  };

  const handleSelectChannel = async (channel: SearchChannel) => {
    if (channel.is_member) {
      if (currentOrganization) {
        navigate(
          `/organizations/${currentOrganization.id}/channels/${channel.id}`
        );
      } else {
        navigate(`/channels/${channel.id}`);
      }
    } else {
      await handleJoinChannel(channel.id);
    }
  };

  const handleJoinChannel = async (channelId: number) => {
    try {
      await channelsService.join(channelId);
      // Invalidate channels query to refresh sidebar
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      // Invalidate the specific channel query to ensure fresh data
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });

      // Prefetch the channel data to ensure it's available before navigating
      // This prevents race conditions where the membership might not be immediately visible
      let prefetchSuccess = false;
      const maxRetries = 3;
      for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
          await queryClient.prefetchQuery({
            queryKey: ["channel", channelId],
            queryFn: () => channelsService.show(channelId),
          });
          prefetchSuccess = true;
          break;
        } catch (prefetchError) {
          if (attempt < maxRetries - 1) {
            // Wait a bit before retrying (membership might need a moment to be visible)
            await new Promise((resolve) =>
              setTimeout(resolve, 100 * (attempt + 1))
            );
          } else {
            console.error(
              "Failed to prefetch channel after joining:",
              prefetchError
            );
            throw new Error(
              "Failed to load channel after joining. Please try refreshing the page."
            );
          }
        }
      }

      if (!prefetchSuccess) {
        throw new Error(
          "Failed to load channel after joining. Please try refreshing the page."
        );
      }

      // Navigate to the channel to load it in the main content area
      // Use organization-scoped route to maintain current organization context
      if (currentOrganization) {
        navigate(
          `/organizations/${currentOrganization.id}/channels/${channelId}`
        );
      } else {
        navigate(`/channels/${channelId}`);
      }
    } catch (error: unknown) {
      console.error("Error joining channel:", error);
      const maybeError = error as { message?: string };
      const errorMessage =
        maybeError.message ||
        "An error occurred while joining the channel. Please try again.";
      alert(errorMessage);
    }
  };

  const filteredMembers = members.filter(
    (member) =>
      member.name.toLowerCase().includes(memberSearchQuery.toLowerCase()) ||
      member.email.toLowerCase().includes(memberSearchQuery.toLowerCase())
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

  const handleAddMembers = async () => {
    if (!createdChannelId) return;

    setErrors([]);
    setAddingMembers(true);

    try {
      const memberIds = selectedMembers.map((m) => m.id);

      if (memberIds.length === 0) {
        // No members selected, just close and navigate
        setShowAddMembersDialog(false);
        if (currentOrganization) {
          navigate(
            `/organizations/${currentOrganization.id}/channels/${createdChannelId}`
          );
        } else {
          navigate(`/channels/${createdChannelId}`);
        }
        return;
      }

      // Use channelsService to update channel with new members
      await channelsService.update(createdChannelId, { member_ids: memberIds });
      setShowAddMembersDialog(false);
      if (currentOrganization) {
        navigate(
          `/organizations/${currentOrganization.id}/channels/${createdChannelId}`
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

  const handleCloseAddMembersDialog = () => {
    setShowAddMembersDialog(false);
    if (createdChannelId) {
      if (currentOrganization) {
        navigate(
          `/organizations/${currentOrganization.id}/channels/${createdChannelId}`
        );
      } else {
        navigate(`/channels/${createdChannelId}`);
      }
    }
  };

  const shouldShowCreateOption = (): boolean => {
    const query = searchQuery.trim();
    return query.length >= 2 && !hasExactMatch(query);
  };

  return (
    <>
      {/* Search Bar */}
      <div className="bg-white text-gray-900 p-4 flex justify-between items-center border-b border-gray-200 shrink-0">
        <BackButton
          onBack={() => {
            navigate(organizationId ? `/organizations/${organizationId}` : "/");
          }}
        />
        <div className="flex-1">
          <input
            type="text"
            ref={searchInputRef}
            placeholder="Search for channels or create a new one…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
          />
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-4">
          {/* Create Channel Option */}
          {shouldShowCreateOption() && (
            <div
              className="flex items-center justify-between p-3 border-b border-gray-200 hover:bg-gray-100 transition-colors cursor-pointer bg-teal-50"
              onClick={() => handleCreateChannel(searchQuery.trim())}
            >
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-teal-600 font-bold text-sm">+</span>
                  <span className="text-gray-900 font-medium">
                    Create Channel &quot;{searchQuery.trim()}&quot;
                  </span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  Create a new channel with this name
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCreateChannel(searchQuery.trim());
                }}
                className="bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors"
              >
                Create
              </button>
            </div>
          )}

          {/* Existing Channels */}
          {channels.map((channel) => (
            <div
              key={channel.id}
              className="flex items-center justify-between p-3 border-b border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer hover:bg-gray-100"
              onClick={() => handleSelectChannel(channel)}
            >
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-teal-600 font-bold text-sm">#</span>
                  <span className="text-gray-900 font-medium">
                    {channel.name}
                  </span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {channel.member_count || 0} member
                  {channel.member_count !== 1 ? "s" : ""}
                </div>
              </div>
              {channel.is_member ? (
                <span className="text-teal-600 text-sm font-medium">Open</span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleJoinChannel(channel.id);
                  }}
                  className="bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors"
                >
                  Join
                </button>
              )}
            </div>
          ))}
        </div>

        {loading && (
          <div className="text-center text-gray-500 py-4">Searching…</div>
        )}

        {showEmpty && !loading && searchQuery.trim() === "" && (
          <div className="text-center text-gray-500 py-4">
            <p className="text-lg mb-2">No channels found</p>
            <p className="text-sm">
              Try a different search term or create a new channel.
            </p>
          </div>
        )}
      </div>

      {/* Member Addition Dialog */}
      <Dialog
        isOpen={showAddMembersDialog}
        onClose={handleCloseAddMembersDialog}
        title="Add People to Channel"
        size="md"
      >
        <div>
          {errors.length > 0 && (
            <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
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
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Add People (optional)
            </label>
            <div className="relative">
              <div className="relative flex items-center flex-wrap gap-2 px-3 py-2 border border-gray-300 rounded-md focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500 min-h-[42px] bg-white">
                <div className="flex flex-wrap gap-2 items-center">
                  {selectedMembers.map((member) => (
                    <span
                      key={member.id}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-teal-100 text-teal-800 rounded text-sm"
                    >
                      {member.name}
                      <button
                        type="button"
                        onClick={() => removeMember(member.id)}
                        className="hover:text-teal-900"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <input
                  type="text"
                  ref={memberInputRef}
                  placeholder="Type a name…"
                  autoFocus
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  className="flex-1 min-w-[120px] border-0 focus:outline-none p-0"
                />
              </div>
              {memberSearchQuery && filteredMembers.length > 0 && (
                <div
                  ref={memberDropdownRef}
                  className="absolute mt-1 z-[9999] bg-white border border-gray-200 rounded-md shadow-xl max-h-48 overflow-y-auto min-w-48"
                >
                  {filteredMembers.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleMember(member)}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 flex items-center gap-2"
                    >
                      <div className="w-8 h-8 rounded-full bg-teal-600 flex items-center justify-center text-white text-xs">
                        {member.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-sm font-medium text-gray-900">
                          {member.name}
                        </div>
                        <div className="text-xs text-gray-500">
                          {member.email}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3 justify-end pt-4">
            <button
              type="button"
              onClick={handleAddMembers}
              disabled={addingMembers}
              className="bg-teal-600 hover:bg-teal-700 text-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
            >
              {addingMembers ? "Adding..." : "Add People"}
            </button>
            <button
              type="button"
              onClick={handleCloseAddMembersDialog}
              className="bg-gray-500 hover:bg-gray-600 text-white font-medium py-2 px-4 rounded-md transition-colors"
            >
              Skip
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
};
