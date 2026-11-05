import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Search, Users } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import { usePresence } from "../../contexts/PresenceContext";
import { peopleService, Person } from "../../lib/services/people";
import { channelsService } from "../../lib/services/channels";
import { browserTimeZone, localTimeLine } from "../../lib/utils/localTime";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import { UserPopover } from "../ui/UserPopover";
import { GuestBadge } from "../ui/GuestBadge";
import { BotBadge } from "../ui/BotBadge";

export const PEOPLE_SEARCH_PLACEHOLDER = "Search people by name or title";
export const SEARCH_DELAY_MS = 250;

const noMatch = (query: string) => `No one matches “${query}”.`;

/**
 * People (PCORE-255): every member of the current organization, by name,
 * with their title, pronouns, custom status, presence and local time. The
 * search box asks the server, which matches the name or the title. A row
 * opens the user popover; Message opens the DM with them, creating it the
 * first time. The organization's active bots are listed too (PCORE-349),
 * with the BOT badge and only their name and photo; Message shows for a bot
 * only when you share a channel with it (PCORE-296).
 */
export const PeoplePage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const { user: currentUser } = useAuth();
  const { isOnline, statusFor } = usePresence();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const base = `/organizations/${organizationId}`;

  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  useEffect(() => {
    const trimmed = query.trim();
    const timeout = window.setTimeout(
      () => setSearched(trimmed),
      trimmed ? SEARCH_DELAY_MS : 0
    );
    return () => window.clearTimeout(timeout);
  }, [query]);

  // Everyone's clock moves together
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const yourZone = currentUser?.time_zone ?? browserTimeZone();

  const {
    data,
    isLoading,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["people", organizationId, searched],
    queryFn: ({ pageParam }) => peopleService.list(searched, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.has_more ? lastPage.page + 1 : undefined,
    enabled: !!organizationId,
    // The old list stays up while a new search loads
    placeholderData: keepPreviousData,
  });
  const people = (data?.pages ?? []).flatMap((page) => page.people);

  const [openingDmWith, setOpeningDmWith] = useState<number | null>(null);
  const openDm = async (person: Person) => {
    if (!currentUser || openingDmWith) return;
    setOpeningDmWith(person.id);
    try {
      const memberIds = [currentUser.id, person.id];
      const existing = await channelsService.checkExistingDM(memberIds);
      const channelId =
        existing.exists && existing.channel_id
          ? existing.channel_id
          : (await channelsService.createDM({ member_ids: memberIds }))
              .channel_id;
      navigate(`${base}/channels/${channelId}`);
    } catch (error) {
      console.error("Failed to open DM:", error);
      navigate(`${base}/dms/new`, { state: { selectedUserId: person.id } });
    } finally {
      setOpeningDmWith(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton onBack={() => navigate(organizationId ? base : "/")} />
          <ChannelName icon={<Users className="w-4 h-4" />} text="People" />
        </div>
        <div className="relative mt-4">
          <Search
            className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={PEOPLE_SEARCH_PLACEHOLDER}
            aria-label={PEOPLE_SEARCH_PLACEHOLDER}
            className="w-full min-h-11 md:min-h-0 pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-parletto-plum"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">
            People could not be loaded.
          </p>
        ) : people.length > 0 ? (
          <>
            <ul aria-label="People">
              {people.map((person) => {
                const bot = !!person.bot;
                const status = bot ? null : statusFor(person.id);
                const localTime = localTimeLine(
                  person.time_zone,
                  yourZone,
                  now
                );
                const isYou = person.id === currentUser?.id;
                const canMessage = !isYou && (!bot || !!person.can_message);
                return (
                  <li
                    key={person.id}
                    data-person-row={person.id}
                    data-person-bot={bot || undefined}
                    className="flex items-center gap-2 pr-3 border-b border-gray-200"
                  >
                    <UserPopover
                      user={person}
                      openOnClick
                      canMessage={canMessage}
                      className="flex-1 min-w-0"
                    >
                      <button
                        type="button"
                        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-100 transition-colors cursor-pointer"
                      >
                        <span className="relative shrink-0">
                          <span className="w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden">
                            {person.photo_url ? (
                              <img
                                src={person.photo_url}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span aria-hidden="true">
                                {person.name.charAt(0).toUpperCase() || "U"}
                              </span>
                            )}
                          </span>
                          {!bot && isOnline(person.id) && (
                            <OnlineDot className="absolute bottom-0 right-0" />
                          )}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-1.5 text-sm">
                            <span className="font-semibold text-gray-900 truncate">
                              {person.name}
                            </span>
                            {isYou && (
                              <span className="shrink-0 text-gray-500 text-xs">
                                (you)
                              </span>
                            )}
                            {person.pronouns && (
                              <span className="shrink-0 text-gray-500 text-xs">
                                {person.pronouns}
                              </span>
                            )}
                            <StatusEmoji status={status} />
                            {person.guest && <GuestBadge />}
                            {bot && <BotBadge />}
                          </span>
                          {person.title && (
                            <span className="block text-gray-600 text-xs mt-0.5 truncate">
                              {person.title}
                            </span>
                          )}
                          {status?.text && (
                            <span
                              aria-hidden="true"
                              className="block text-gray-700 text-xs mt-0.5 truncate"
                            >
                              {status.text}
                            </span>
                          )}
                          {localTime && (
                            <span className="block text-gray-500 text-xs mt-0.5">
                              {localTime}
                            </span>
                          )}
                          {person.email && (
                            <span className="block text-gray-500 text-xs mt-0.5 truncate">
                              {person.email}
                            </span>
                          )}
                        </span>
                      </button>
                    </UserPopover>
                    {canMessage && (
                      <button
                        type="button"
                        onClick={() => openDm(person)}
                        disabled={openingDmWith !== null}
                        aria-label={`Message ${person.name}`}
                        className="shrink-0 min-h-11 md:min-h-0 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                      >
                        {openingDmWith === person.id ? "Opening..." : "Message"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {hasNextPage && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="min-h-11 md:min-h-0 rounded px-3 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  {isFetchingNextPage ? "Loading..." : "Load more people"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Users className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                {searched ? noMatch(searched) : "No one here yet."}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
