import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { AtSign, Hash, Lock, MessagesSquare, Search, X } from "lucide-react";
import {
  messageSearchService,
  MessageSearchResult,
} from "../../lib/services/messageSearch";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";
import {
  OPEN_MESSAGE_SEARCH_EVENT,
  OpenMessageSearchDetail,
  removeSearchFilter,
  SearchFilterKey,
} from "../../lib/utils/messageSearchFilters";
import { Button, LoadingSpinner } from "../ui";

// Wait for a pause in typing before asking the server
export const SEARCH_DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;
// The server squishes the query and keeps the first 200 characters
const MAX_QUERY_LENGTH = 200;
const normalize = (text: string) => text.trim().replace(/\s+/g, " ");

const ChannelIcon: React.FC<{ kind: MessageSearchResult["channel"]["kind"] }> = ({ kind }) => {
  const className = "w-3.5 h-3.5 flex-shrink-0";
  if (kind === "direct_message") return <AtSign className={className} />;
  if (kind === "private_channel") return <Lock className={className} />;
  return <Hash className={className} />;
};

interface MessageSearchProps {
  organizationId: number | string;
}

// The filters the box understands, listed while it is focused and (nearly)
// empty (PCORE-205)
const FILTER_HELP: { syntax: string; meaning: string }[] = [
  { syntax: "in:#channel", meaning: "in a channel" },
  { syntax: "in:@name", meaning: "in your DMs with someone" },
  { syntax: "from:name", meaning: "sent by someone" },
  { syntax: "after:YYYY-MM-DD", meaning: "sent after that day" },
  { syntax: "before:YYYY-MM-DD", meaning: "sent before that day" },
  { syntax: "has:link", meaning: "messages with a link" },
];

// Search box for the sidebar. Typing opens a panel of matching messages from
// the user's channels and DMs; picking one opens that message, in its thread
// when it is a reply. Filters show as removable chips above the matches
// (PCORE-200, PCORE-205).
export const MessageSearch: React.FC<MessageSearchProps> = ({ organizationId }) => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(normalize(input)), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  // "Search in this channel" in a channel header fills in the box (PCORE-200)
  useEffect(() => {
    const onOpen = (event: Event) => {
      const { query: text } = (event as CustomEvent<OpenMessageSearchDetail>).detail;
      setInput(text);
      setOpen(true);
      const box = inputRef.current;
      if (!box) return;
      // On a phone the sidebar may still be sliding in; don't scroll to it
      box.focus({ preventScroll: true });
      // After React has put the text in, so the caret lands at its end
      requestAnimationFrame(() => box.setSelectionRange(text.length, text.length));
    };
    window.addEventListener(OPEN_MESSAGE_SEARCH_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MESSAGE_SEARCH_EVENT, onOpen);
  }, []);

  // Close when clicking anywhere outside the box and its panel
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const enabled = query.length >= MIN_QUERY_LENGTH;
  // The newest 50 matches first; "Load older" fetches the next page by cursor
  const { data, isFetching, isError, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useInfiniteQuery({
      queryKey: ["messageSearch", organizationId, query],
      queryFn: ({ pageParam }) =>
        pageParam ? messageSearchService.search(query, pageParam) : messageSearchService.search(query),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (lastPage) => (lastPage.has_more ? lastPage.next_before ?? undefined : undefined),
      enabled,
      staleTime: 30_000,
    });

  const openResult = (result: MessageSearchResult) => {
    navigate(
      messagePath(
        organizationId,
        result.channel.id,
        result.id,
        result.thread_root_id
      )
    );
    setOpen(false);
  };

  const clear = () => {
    setInput("");
    setQuery("");
    setOpen(false);
  };

  const removeFilter = (key: SearchFilterKey) => {
    setInput((current) => removeSearchFilter(current, key));
    inputRef.current?.focus();
  };

  const showPanel = open && normalize(input).length >= MIN_QUERY_LENGTH;
  const showHelp = open && !showPanel;
  const results = data?.pages.flatMap((page) => page.messages) ?? [];
  const resultsQuery = data?.pages[0]?.query;
  // Hide results for an older query while the new one is debouncing or loading
  const resultsCurrent = enabled && resultsQuery === normalize(input);
  const filters = resultsCurrent ? data?.pages[0]?.filters : undefined;
  const chips: { key: SearchFilterKey; label: string }[] = [];
  if (filters?.channel) chips.push({ key: "in", label: `in #${filters.channel.name}` });
  if (filters?.dm) chips.push({ key: "in", label: `in @${filters.dm}` });
  if (filters?.from) chips.push({ key: "from", label: `from ${filters.from}` });
  if (filters?.after) chips.push({ key: "after", label: `after ${filters.after}` });
  if (filters?.before) chips.push({ key: "before", label: `before ${filters.before}` });
  if (filters?.has_link) chips.push({ key: "has", label: "has link" });

  return (
    <div ref={containerRef} className="relative px-4 pb-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="search"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") clear();
          }}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="Search messages (in:, from:)"
          aria-label="Search messages"
          className="w-full rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-10 md:pr-7 text-sm text-gray-900 placeholder:text-gray-400 focus:border-parletto-plum focus:bg-white focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {input && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 -mr-3.5 p-3.5 md:mr-0 md:p-0 text-gray-400 hover:text-gray-600"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {showHelp && (
        <div
          role="note"
          aria-label="Search filters help"
          className="absolute left-4 right-4 md:right-auto md:w-80 top-full z-30 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-lg"
        >
          <p className="pb-1.5 text-xs font-medium text-gray-500">Narrow your search</p>
          <dl className="space-y-1 text-xs">
            {FILTER_HELP.map((item) => (
              <div key={item.syntax} className="flex gap-2">
                <dt className="font-mono text-gray-900">{item.syntax}</dt>
                <dd className="text-gray-500">{item.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {showPanel && (
        <div
          role="region"
          aria-label="Message search results"
          className="absolute left-4 right-4 md:right-auto md:w-96 top-full z-30 max-h-[70vh] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg"
        >
          {chips.length > 0 && (
            <ul aria-label="Search filters" className="flex flex-wrap gap-1.5 px-4 pt-3 pb-1">
              {chips.map((chip) => (
                <li
                  key={chip.key}
                  className="inline-flex items-center gap-1 rounded-full bg-parletto-plum/10 pl-2.5 pr-1 py-0.5 text-xs font-medium text-parletto-plum"
                >
                  {chip.label}
                  <button
                    type="button"
                    onClick={() => removeFilter(chip.key)}
                    aria-label={`Remove filter ${chip.label}`}
                    className="rounded-full p-0.5 hover:bg-parletto-plum/20"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {isError && !isFetchNextPageError ? (
            <p className="px-4 py-6 text-sm text-gray-600 text-center">
              Search failed. Try again.
            </p>
          ) : !resultsCurrent || (isFetching && results.length === 0) ? (
            <div className="px-4 py-6">
              <LoadingSpinner text="Searching..." size="sm" />
            </div>
          ) : results.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">
              No messages match &ldquo;{resultsQuery}&rdquo;.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {results.map((result) => (
                <li key={result.id}>
                  <button
                    type="button"
                    onClick={() => openResult(result)}
                    className="w-full text-left px-4 py-2 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
                  >
                    <div className="flex items-center gap-1 text-xs text-gray-500">
                      <ChannelIcon kind={result.channel.kind} />
                      <span className="truncate">{result.channel.name}</span>
                      {result.thread_root_id && (
                        <span className="flex items-center gap-0.5 flex-shrink-0">
                          · <MessagesSquare className="w-3 h-3" /> in thread
                        </span>
                      )}
                      <span className="ml-auto flex-shrink-0">
                        {formatRelativeTime(result.created_at)}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-gray-900">{result.user.name}</div>
                    <p className="text-sm text-gray-700 line-clamp-2 break-words">{result.excerpt}</p>
                  </button>
                </li>
              ))}
              {hasNextPage && (
                <li className="px-4 py-2 text-center">
                  {isFetchNextPageError && (
                    <p className="pb-1 text-xs text-gray-600">Couldn&rsquo;t load older matches.</p>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                  >
                    {isFetchingNextPage ? "Loading..." : "Load older"}
                  </Button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
