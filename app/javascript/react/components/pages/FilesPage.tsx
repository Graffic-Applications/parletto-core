import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Files, X } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { filesService, SharedFileType } from "../../lib/services/files";
import { peopleService } from "../../lib/services/people";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { SharedFileRow } from "../files/SharedFileRow";

export { formatFileSize } from "../files/SharedFileRow";

export const PERSON_FILTER_PLACEHOLDER = "Shared by anyone";
export const PERSON_SEARCH_DELAY_MS = 250;

const TYPE_OPTIONS: { value: SharedFileType | ""; label: string }[] = [
  { value: "", label: "All types" },
  { value: "images", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "audio", label: "Audio" },
  { value: "documents", label: "Documents" },
];

/**
 * Files: every file shared in the channels and DMs the user is in, newest
 * first, like Slack's Files. Filters narrow it to one channel or DM, the
 * files one person shared, or a type. A row opens the file's message (in its
 * thread for a reply); its name downloads the file.
 */
export const FilesPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const base = `/organizations/${organizationId}`;

  const { data: channels = [] } = useChannels();
  const { data: directMessages = [] } = useDirectMessages();

  const [channelId, setChannelId] = useState<number | undefined>();
  const [type, setType] = useState<SharedFileType | undefined>();
  const [person, setPerson] = useState<{ id: number; name: string } | null>(
    null
  );

  // The person filter searches the People directory as you type
  const [personQuery, setPersonQuery] = useState("");
  const [personSearched, setPersonSearched] = useState("");
  useEffect(() => {
    const trimmed = personQuery.trim();
    const timeout = window.setTimeout(
      () => setPersonSearched(trimmed),
      PERSON_SEARCH_DELAY_MS
    );
    return () => window.clearTimeout(timeout);
  }, [personQuery]);
  const { data: personMatches } = useQuery({
    queryKey: ["people", organizationId, personSearched],
    queryFn: () => peopleService.list(personSearched),
    enabled: !!organizationId && !!personSearched && !person,
  });
  const suggestions =
    personSearched && !person
      ? (personMatches?.people ?? []).filter((p) => !p.bot).slice(0, 8)
      : [];

  const filters = { channelId, userId: person?.id, type };
  const {
    data,
    isLoading,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["files", organizationId, filters],
    queryFn: ({ pageParam }) => filesService.list(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more ? (lastPage.next_before ?? undefined) : undefined,
    enabled: !!organizationId,
    // The old list stays up while a new filter loads
    placeholderData: keepPreviousData,
  });
  const files = (data?.pages ?? []).flatMap((page) => page.files);
  const filtered = !!(channelId || person || type);

  const selectClass =
    "min-h-11 md:min-h-0 pl-3 py-2 border border-gray-300 rounded-lg text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-parletto-plum";

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-4 py-1.5 md:p-6 border-b border-gray-200 bg-white" data-page-header>
        <div className="flex flex-row items-center gap-2">
          <BackButton onBack={() => navigate(organizationId ? base : "/")} />
          <ChannelName icon={<Files className="w-4 h-4" />} text="Files" />
        </div>
        <div className="mt-1 mb-1.5 md:mt-4 md:mb-0 flex flex-wrap gap-2">
          <select
            aria-label="Channel"
            value={channelId ?? ""}
            onChange={(e) =>
              setChannelId(e.target.value ? Number(e.target.value) : undefined)
            }
            className={selectClass}
          >
            <option value="">All channels and DMs</option>
            {channels.length > 0 && (
              <optgroup label="Channels">
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
              </optgroup>
            )}
            {directMessages.length > 0 && (
              <optgroup label="Direct messages">
                {directMessages.map((dm) => (
                  <option key={dm.id} value={dm.id}>
                    {dm.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {person ? (
            <span className="inline-flex items-center gap-1 min-h-11 md:min-h-0 pl-3 pr-1 py-1 border border-parletto-plum rounded-lg text-sm text-parletto-plum bg-white">
              Shared by {person.name}
              <button
                type="button"
                onClick={() => {
                  setPerson(null);
                  setPersonQuery("");
                }}
                aria-label={`Clear shared by ${person.name}`}
                className="inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 p-1 rounded hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </span>
          ) : (
            <div className="relative">
              <input
                type="search"
                role="combobox"
                aria-expanded={suggestions.length > 0}
                aria-controls="files-person-suggestions"
                aria-autocomplete="list"
                value={personQuery}
                onChange={(e) => setPersonQuery(e.target.value)}
                placeholder={PERSON_FILTER_PLACEHOLDER}
                aria-label="Shared by"
                className={`${selectClass} w-48`}
              />
              {suggestions.length > 0 && (
                <ul
                  id="files-person-suggestions"
                  role="listbox"
                  aria-label="People"
                  className="absolute z-10 mt-1 w-64 max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg"
                >
                  {suggestions.map((match) => (
                    <li key={match.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        onClick={() =>
                          setPerson({ id: match.id, name: match.name })
                        }
                        className="w-full text-left px-3 py-2 min-h-11 md:min-h-0 text-sm text-gray-900 hover:bg-gray-100 cursor-pointer"
                      >
                        {match.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <select
            aria-label="Type"
            value={type ?? ""}
            onChange={(e) =>
              setType((e.target.value || undefined) as SharedFileType | undefined)
            }
            className={selectClass}
          >
            {TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">
            Files could not be loaded.
          </p>
        ) : files.length > 0 ? (
          <>
            <ul aria-label="Files">
              {files.map((file) => (
                <SharedFileRow
                  key={file.id}
                  file={file}
                  organizationId={organizationId as number}
                />
              ))}
            </ul>
            {hasNextPage && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="min-h-11 md:min-h-0 rounded px-3 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  {isFetchingNextPage ? "Loading..." : "Load more files"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Files className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">
                {filtered
                  ? "No files match these filters."
                  : "No files yet. Files shared in your channels and direct messages show up here."}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
