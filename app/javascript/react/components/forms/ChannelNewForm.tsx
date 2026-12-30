import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  channelsService,
  DirectMessageSearchResult,
} from "../../lib/services/channels";
import {
  QUICK_SWITCHER_INPUT_ID,
  QuickSwitcherState,
  useQuickSwitcherShortcutHint,
} from "../../lib/hooks/useQuickSwitcherShortcut";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import BackButton from "../ui/BackButton";
import AddPeopleToChannelDialog from "./AddPeopleToChannelDialog";
import {
  extractErrorMessage,
  handleApiError,
} from "../../lib/utils/errorHandling";
import { CHANNEL_TOPIC_MAX_LENGTH } from "../dialogs/ChannelTopicDialog";

interface SearchChannel {
  id: number;
  name: string;
  description?: string | null;
  member_count: number;
  is_member: boolean;
  archived: boolean;
  score?: number;
}

// One row of the quick switcher: a channel or one of the user's DMs
type SearchResult =
  | { kind: "channel"; channel: SearchChannel }
  | { kind: "dm"; dm: DirectMessageSearchResult };

const RESULTS_LISTBOX_ID = "quick-switcher-results";
const CREATE_HINT_ID = "quick-switcher-create-hint";

const resultOptionId = (result: SearchResult) =>
  result.kind === "channel"
    ? `${RESULTS_LISTBOX_ID}-channel-${result.channel.id}`
    : `${RESULTS_LISTBOX_ID}-dm-${result.dm.id}`;

const resultScore = (result: SearchResult) =>
  (result.kind === "channel" ? result.channel.score : result.dm.score) ?? 0;

// Best match first; sort is stable, so channels lead DMs on equal scores.
const mergeResults = (
  channels: SearchChannel[],
  directMessages: DirectMessageSearchResult[],
): SearchResult[] =>
  [
    ...channels.map((channel) => ({ kind: "channel" as const, channel })),
    ...directMessages.map((dm) => ({ kind: "dm" as const, dm })),
  ].sort((a, b) => resultScore(b) - resultScore(a));

export const ChannelNewForm: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const [searchQuery, setSearchQuery] = useState("");
  const [channels, setChannels] = useState<SearchChannel[]>([]);
  const [directMessages, setDirectMessages] = useState<
    DirectMessageSearchResult[]
  >([]);
  // Highlighted result; Enter opens it, so the first match by default
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  // Optional topic for the channel being created
  const [newDescription, setNewDescription] = useState("");
  const [createdChannelId, setCreatedChannelId] = useState<number | null>(null);
  const [showAddMembersDialog, setShowAddMembersDialog] = useState(false);
  // Why the server refused the name, e.g. a private channel already has it
  const [createError, setCreateError] = useState<string | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const shortcut = useQuickSwitcherShortcutHint();
  // The query the shown results answer, and the latest request, so an older
  // response can't replace a newer one
  const searchedQueryRef = useRef<string | null>(null);
  const searchRequestRef = useRef(0);

  useEffect(() => {
    setCreateError(null);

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

  // A channel made private leaves the list for everyone outside it
  useNotificationSubscription((data) => {
    if (data.type !== "channel_updated" || data.channel_kind !== "private_channel") return;
    setChannels((current) =>
      current.filter((channel) => channel.id !== data.channel_id || channel.is_member)
    );
  });

  const performSearch = async (): Promise<SearchResult[]> => {
    const query = searchQuery.trim();
    const request = ++searchRequestRef.current;
    setLoading(true);
    setShowEmpty(false);

    try {
      const response = await channelsService.search(query);
      const found = response.channels || [];
      const foundDms = response.direct_messages || [];
      if (request !== searchRequestRef.current) return [];
      searchedQueryRef.current = query;
      setChannels(found);
      setDirectMessages(foundDms);
      setActiveIndex(0);
      setShowEmpty(query === "" && found.length === 0 && foundDms.length === 0);
      return mergeResults(found, foundDms);
    } catch (error) {
      console.error("Error searching channels:", error);
      if (request !== searchRequestRef.current) return [];
      searchedQueryRef.current = query;
      setChannels([]);
      setDirectMessages([]);
      setShowEmpty(true);
      return [];
    } finally {
      if (request === searchRequestRef.current) setLoading(false);
    }
  };

  const results = mergeResults(channels, directMessages);
  const activeResult = results[activeIndex];

  // Same comparison as the server: case and runs of whitespace don't matter.
  // Search leaves out private channels, so the server can still refuse a name.
  const normalizeName = (name: string): string =>
    name.trim().replace(/\s+/g, " ").toLowerCase();

  const hasExactMatch = (query: string): boolean => {
    return channels.some(
      (channel) => normalizeName(channel.name) === normalizeName(query),
    );
  };

  const handleCreateChannel = async (channelName: string) => {
    setCreateError(null);
    try {
      const response = await channelsService.create({
        name: channelName,
        description: newDescription.trim() || undefined,
        private: isPrivate,
      });

      if (response.success && response.channel) {
        setCreatedChannelId(response.channel.id);
        setShowAddMembersDialog(true);
      } else {
        throw new Error("Failed to create channel");
      }
    } catch (error: unknown) {
      console.error("Error creating channel:", error);
      setCreateError(
        extractErrorMessage(
          error,
          "An error occurred while creating the channel. Please try again.",
        ),
      );
    }
  };

  // Opens it, or its read-only preview when the user isn't a member yet:
  // the row's Join button is what joins
  const handleSelectChannel = (channel: SearchChannel) => {
    if (currentOrganization) {
      navigate(
        `/organizations/${currentOrganization.id}/channels/${channel.id}`,
      );
    } else {
      navigate(`/channels/${channel.id}`);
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
              setTimeout(resolve, 100 * (attempt + 1)),
            );
          } else {
            console.error(
              "Failed to prefetch channel after joining:",
              prefetchError,
            );
            throw new Error(
              "Failed to load channel after joining. Please try refreshing the page.",
            );
          }
        }
      }

      if (!prefetchSuccess) {
        throw new Error(
          "Failed to load channel after joining. Please try refreshing the page.",
        );
      }

      // Navigate to the channel to load it in the main content area
      // Use organization-scoped route to maintain current organization context
      if (currentOrganization) {
        navigate(
          `/organizations/${currentOrganization.id}/channels/${channelId}`,
        );
      } else {
        navigate(`/channels/${channelId}`);
      }
    } catch (error: unknown) {
      console.error("Error joining channel:", error);
      handleApiError(
        error,
        "An error occurred while joining the channel. Please try again.",
      );
    }
  };

  const openResult = (result: SearchResult) => {
    if (result.kind === "channel") {
      handleSelectChannel(result.channel);
    } else if (currentOrganization) {
      navigate(`/organizations/${currentOrganization.id}/channels/${result.dm.id}`);
    } else {
      navigate(`/channels/${result.dm.id}`);
    }
  };

  const closeSearch = () => {
    const from = (location.state as QuickSwitcherState | null)
      ?.quickSwitcherFrom;
    navigate(from ?? (organizationId ? `/organizations/${organizationId}` : "/"));
  };

  const handleSearchKeyDown = async (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => (index + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (searchedQueryRef.current === searchQuery.trim()) {
        if (activeResult) openResult(activeResult);
        return;
      }
      // Typed faster than the debounce: search now and open the best match
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      const fresh = await performSearch();
      if (fresh[0]) openResult(fresh[0]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeSearch();
    }
  };

  // Guests are added to channels; they don't create them
  const isGuest = currentOrganization?.user_role === "guest";

  const shouldShowCreateOption = (): boolean => {
    const query = searchQuery.trim();
    return !isGuest && query.length >= 2 && !hasExactMatch(query);
  };

  // Until the name is long enough for the create row, say how to create one
  const showCreateHint = !isGuest && searchQuery.trim().length < 2;

  return (
    <>
      {/* Search Bar */}
      <div className="bg-white text-gray-900 p-4 flex justify-between items-center border-b border-gray-200 shrink-0">
        <BackButton
          onBack={() => {
            navigate(organizationId ? `/organizations/${organizationId}` : "/");
          }}
        />
        <div className="flex-1 relative">
          <input
            type="text"
            ref={searchInputRef}
            id={QUICK_SWITCHER_INPUT_ID}
            role="combobox"
            aria-label="Search channels and direct messages"
            aria-keyshortcuts={shortcut.ariaKeyShortcuts}
            aria-describedby={showCreateHint ? CREATE_HINT_ID : undefined}
            aria-autocomplete="list"
            aria-expanded={results.length > 0}
            aria-controls={RESULTS_LISTBOX_ID}
            aria-activedescendant={
              activeResult ? resultOptionId(activeResult) : undefined
            }
            onKeyDown={handleSearchKeyDown}
            placeholder={
              isGuest
                ? "Search your channels and direct messages…"
                : "Search or type a new channel name…"
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full px-3 py-2 md:pr-16 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
            autoFocus
          />
          {/* The shortcut that brings you back here, desktop only */}
          <kbd
            aria-hidden="true"
            className="hidden md:inline absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[0.625rem] font-mono border rounded px-1 text-gray-400"
          >
            {shortcut.kbd}
          </kbd>
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-4">
          {showCreateHint && (
            <div
              id={CREATE_HINT_ID}
              className="flex items-center gap-2 p-3 border-b border-gray-200 cursor-text"
              onClick={() => searchInputRef.current?.focus()}
            >
              <span className="text-parletto-plum font-bold text-sm">+</span>
              <div>
                <div className="text-gray-900 font-medium">
                  Type a name to create a channel
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  Or search to open a channel or direct message
                </div>
              </div>
            </div>
          )}

          {/* Create Channel Option */}
          {shouldShowCreateOption() && (
            <div
              className="flex items-center justify-between max-md:flex-col max-md:items-stretch max-md:gap-3 p-3 border-b border-gray-200 hover:bg-gray-100 transition-colors cursor-pointer bg-parletto-plum/10"
              onClick={() => handleCreateChannel(searchQuery.trim())}
            >
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-parletto-plum font-bold text-sm">
                    +
                  </span>
                  <span className="text-gray-900 font-medium">
                    Create Channel &quot;{searchQuery.trim()}&quot;
                  </span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  Create a new channel with this name
                </div>
                <label
                  className="inline-flex items-center gap-2 mt-2 max-md:flex max-md:min-h-11 max-md:mt-1 text-sm text-gray-700 cursor-pointer"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="rounded border-gray-300 text-parletto-plum focus:ring-parletto-plum"
                  />
                  Make this channel private
                </label>
                <div onClick={(e) => e.stopPropagation()} className="mt-2">
                  <label
                    htmlFor="new-channel-description"
                    className="block text-sm text-gray-700"
                  >
                    Description (optional)
                  </label>
                  <input
                    id="new-channel-description"
                    type="text"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleCreateChannel(searchQuery.trim());
                      }
                    }}
                    maxLength={CHANNEL_TOPIC_MAX_LENGTH}
                    placeholder="What is this channel for?"
                    className="mt-1 w-full max-w-md px-2 py-1 min-h-11 md:min-h-0 text-sm border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                  />
                </div>
                {createError && (
                  <p role="alert" className="text-sm text-error mt-2">
                    {createError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCreateChannel(searchQuery.trim());
                }}
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-1.5 px-3 min-h-11 md:min-h-0 rounded-md transition-colors"
              >
                Create
              </button>
            </div>
          )}

          {/* Channels and DMs; the input points at the highlighted one */}
          <div
            id={RESULTS_LISTBOX_ID}
            role="listbox"
            aria-label="Channels and direct messages"
          >
            {results.map((result, index) => {
              const isActive = index === activeIndex;
              const rowClass = `flex items-center justify-between p-3 border-b border-gray-200 transition-colors cursor-pointer ${
                isActive ? "bg-gray-100" : "hover:bg-gray-50"
              }`;

              if (result.kind === "dm") {
                const { dm } = result;
                return (
                  <div
                    key={`dm-${dm.id}`}
                    id={resultOptionId(result)}
                    role="option"
                    aria-selected={isActive}
                    className={rowClass}
                    onClick={() => openResult(result)}
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-parletto-plum font-bold text-sm">
                          @
                        </span>
                        <span className="text-gray-900 font-medium">
                          {dm.name}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 mt-1">
                        Direct message
                      </div>
                    </div>
                    <span className="text-parletto-plum text-sm font-medium">
                      Open
                    </span>
                  </div>
                );
              }

              const { channel } = result;
              return (
                <div
                  key={`channel-${channel.id}`}
                  id={resultOptionId(result)}
                  role="option"
                  aria-selected={isActive}
                  className={rowClass}
                  onClick={() => handleSelectChannel(channel)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-parletto-plum font-bold text-sm">
                        #
                      </span>
                      <span className="text-gray-900 font-medium">
                        {channel.name}
                      </span>
                    </div>
                    {channel.description && (
                      <div
                        className="text-sm text-gray-600 mt-0.5 truncate"
                        title={channel.description}
                      >
                        {channel.description}
                      </div>
                    )}
                    <div className="text-xs text-gray-500 mt-1">
                      {channel.member_count || 0} member
                      {channel.member_count !== 1 ? "s" : ""}
                    </div>
                  </div>
                  {channel.is_member ? (
                    <span className="text-parletto-plum text-sm font-medium">
                      Open
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleJoinChannel(channel.id);
                      }}
                      // A 44px target on a phone: joining is its own action,
                      // apart from the row that opens the preview
                      className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors max-md:min-h-11"
                    >
                      Join
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {loading && (
          <div className="text-center text-gray-500 py-4">Searching…</div>
        )}

        {showEmpty && !loading && searchQuery.trim() === "" && (
          <div className="text-center text-gray-500 py-4">
            <p className="text-lg mb-2">No channels found</p>
            <p className="text-sm">
              {isGuest
                ? "As a guest you see the channels you've been added to."
                : "Try a different search term or create a new channel."}
            </p>
          </div>
        )}
      </div>

      <AddPeopleToChannelDialog
        showAddMembersDialog={showAddMembersDialog}
        setShowAddMembersDialog={(isOpen: boolean) => {
          setShowAddMembersDialog(isOpen);
          if (createdChannelId && !isOpen) {
            if (currentOrganization) {
              navigate(
                `/organizations/${currentOrganization.id}/channels/${createdChannelId}`,
              );
            } else {
              navigate(`/channels/${createdChannelId}`);
            }
          }
        }}
        createdChannelId={createdChannelId}
        currentOrganizationId={currentOrganization?.id}
      />
    </>
  );
};
