import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Archive, ArrowLeft, AtSign, Clock, File as FileIcon, Hash, Lock, MessagesSquare, Search, X } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import {
  channelsService,
  ChannelSearchResult,
  DirectMessageSearchResult,
} from "../../lib/services/channels";
import { peopleService, Person } from "../../lib/services/people";
import { useOpenDirectMessage } from "../../lib/hooks/useOpenDirectMessage";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import {
  messageSearchService,
  MessageSearchResult,
} from "../../lib/services/messageSearch";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";
import {
  clearRecentSearches,
  forgetSearch,
  readRecentSearches,
  rememberSearch,
} from "../../lib/utils/recentSearches";
import {
  OPEN_MESSAGE_SEARCH_EVENT,
  OpenMessageSearchDetail,
  removeSearchFilter,
  SearchFilterKey,
  SearchHasValue,
} from "../../lib/utils/messageSearchFilters";
import { Button, LoadingSpinner } from "../ui";
import { BotBadge } from "../ui/BotBadge";
import { GuestBadge } from "../ui/GuestBadge";
import { UserAvatar } from "../ui/UserAvatar";
import type { PeopleState } from "../pages/PeoplePage";

// Wait for a pause in typing before asking the server
export const SEARCH_DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;
// The server squishes the query and keeps the first 200 characters
const MAX_QUERY_LENGTH = 200;
const normalize = (text: string) => text.trim().replace(/\s+/g, " ");
// How many channels and people the box shows above the messages
export const DIRECTORY_LIMIT = 5;
// A filter narrows messages only, so the box then lists no channels or people
const hasFilter = (text: string) => /(^|\s)(in|from|before|after|has):\S/i.test(text);
// Rows the arrow keys move between
const OPTION_SELECTOR = "[data-search-option]";
const SECTION_HEADING = "px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500";
const DIRECTORY_ROW =
  "w-full flex items-center gap-2 text-left px-4 py-2 min-h-11 md:min-h-0 text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none disabled:opacity-60";

// A channel or one of the user's DMs, best match first; channels lead DMs
// on equal scores, as in the quick switcher
type PlaceResult =
  | { kind: "channel"; channel: ChannelSearchResult }
  | { kind: "dm"; dm: DirectMessageSearchResult };

const placeScore = (place: PlaceResult) =>
  (place.kind === "channel" ? place.channel.score : place.dm.score) ?? 0;

const ChannelIcon: React.FC<{ kind: MessageSearchResult["channel"]["kind"] }> = ({ kind }) => {
  const className = "w-3.5 h-3.5 flex-shrink-0";
  if (kind === "direct_message") return <AtSign className={className} />;
  if (kind === "private_channel") return <Lock className={className} />;
  return <Hash className={className} />;
};

// The searched words in a result, marked (case-insensitive), as Slack bolds
// them. `text` is the query without its filters, as the server matched it.
export const highlightTerms = (value: string, text: string | undefined): React.ReactNode => {
  const words = Array.from(new Set((text ?? "").toLowerCase().split(/\s+/).filter(Boolean)))
    // Longest first, so "plans" wins over "plan"
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (words.length === 0) return value;
  // Split with a capture group: the odd parts are the matches
  return value.split(new RegExp(`(${words.join("|")})`, "i")).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="search-highlight">
        {part}
      </mark>
    ) : (
      part
    )
  );
};

interface MessageSearchProps {
  organizationId: number | string;
  // Full-screen search (MessageSearchOverlay): starts open with this text,
  // and onClose ends it, also once a result is opened
  initialQuery?: string;
  onClose?: () => void;
}

// The filters the box understands, listed while it is focused and (nearly)
// empty. Tapping one types its start into the box (insert), so a phone
// needn't switch keyboards for the : # @
const FILTER_HELP: { syntax: string; meaning: string; insert: string }[] = [
  { syntax: "in:#channel", meaning: "in a channel", insert: "in:#" },
  { syntax: "in:@name", meaning: "in your DMs with someone", insert: "in:@" },
  { syntax: "from:name", meaning: "sent by someone", insert: "from:" },
  { syntax: "after:YYYY-MM-DD", meaning: "sent after that day", insert: "after:" },
  { syntax: "before:YYYY-MM-DD", meaning: "sent before that day", insert: "before:" },
  { syntax: "on:YYYY-MM-DD", meaning: "sent that day", insert: "on:" },
  { syntax: "during:YYYY-MM", meaning: "sent that month (or YYYY, year)", insert: "during:" },
  { syntax: "is:thread", meaning: "replies in threads", insert: "is:thread " },
  { syntax: "has:link", meaning: "messages with a link", insert: "has:link " },
  { syntax: "has:file", meaning: "messages with a file", insert: "has:file " },
  { syntax: "has:image", meaning: "messages with an image", insert: "has:image " },
  { syntax: "has:pin", meaning: "pinned messages", insert: "has:pin " },
  { syntax: "has:reaction", meaning: "messages with a reaction", insert: "has:reaction " },
];

// Shortcuts under the empty box, as on Slack's search start screen. A filter
// that takes a value gets no space after it, so the value is typed straight
// on (`from: ana` would be searched as text)
export const START_CHIPS: { label: string; insert: string }[] = [
  { label: "from:", insert: "from:" },
  { label: "in:", insert: "in:" },
  { label: "has:link", insert: "has:link " },
  { label: "has:file", insert: "has:file " },
  { label: "is:thread", insert: "is:thread " },
  { label: "before:", insert: "before:" },
];

// Buttons next to the box keep its focus, so a phone keeps its keyboard up
const keepBoxFocus = (event: React.MouseEvent) => event.preventDefault();

// Search box for the sidebar. Typing opens a panel of matching messages from
// the user's channels and DMs; picking one opens that message, in its thread
// when it is a reply. Filters show as removable chips above the matches.
// Plain text also lists, above the messages, the channels and DMs the user
// can open and the people (bots too) of the organization; picking a person
// opens the DM with them.
export const MessageSearch: React.FC<MessageSearchProps> = ({ organizationId, initialQuery = "", onClose }) => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const overlay = !!onClose;
  const [input, setInput] = useState(initialQuery);
  const [query, setQuery] = useState(() => normalize(initialQuery));
  const [open, setOpen] = useState(overlay);
  // Leaving the panel: the overlay closes, the sidebar box only hides it
  const dismiss = () => (onClose ? onClose() : setOpen(false));
  const { user: currentUser } = useAuth();
  const userId = currentUser?.id;

  // The searches run in this organization on this device, newest first
  const [recents, setRecents] = useState<string[]>([]);
  useEffect(() => {
    setRecents(userId === undefined ? [] : readRecentSearches(userId, organizationId));
  }, [userId, organizationId]);
  // A search counts once it is run (Enter, a result opened, a recent
  // tapped), not at every pause in typing
  const remember = (text: string) => {
    if (userId === undefined || normalize(text).length < MIN_QUERY_LENGTH) return;
    setRecents(rememberSearch(userId, organizationId, text));
  };
  const forget = (text: string) => {
    if (userId !== undefined) setRecents(forgetSearch(userId, organizationId, text));
    inputRef.current?.focus({ preventScroll: true });
  };
  const forgetAll = () => {
    if (userId !== undefined) setRecents(clearRecentSearches(userId, organizationId));
    inputRef.current?.focus({ preventScroll: true });
  };

  // The overlay opens with the keyboard up and the caret after the prefill
  useLayoutEffect(() => {
    if (!overlay) return;
    const box = inputRef.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, [overlay]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(normalize(input)), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  // "Search in this channel" in a channel header fills in the box
  useEffect(() => {
    if (overlay) return;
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
  }, [overlay]);

  // Close when clicking anywhere outside the box and its panel
  useEffect(() => {
    if (!open || overlay) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, overlay]);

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

  // Channels and people for plain text, from the quick switcher's
  // and the People page's endpoints
  const directoryEnabled = enabled && !hasFilter(query);
  const placesQuery = useQuery({
    queryKey: ["topSearchPlaces", organizationId, query],
    queryFn: () => channelsService.search(query, { includePrivate: true }),
    enabled: directoryEnabled,
    staleTime: 30_000,
  });
  const peopleQuery = useQuery({
    queryKey: ["topSearchPeople", organizationId, query],
    queryFn: () => peopleService.list(query),
    enabled: directoryEnabled,
    staleTime: 30_000,
  });
  const { openDm, openingDmWith } = useOpenDirectMessage(organizationId);

  const openPlace = (place: PlaceResult) => {
    remember(input);
    const id = place.kind === "channel" ? place.channel.id : place.dm.id;
    navigate(`/organizations/${organizationId}/channels/${id}`);
    dismiss();
  };

  // A person opens your DM with them; yourself, or a bot you share no
  // channel with, opens on the People page
  const openPerson = async (person: Person) => {
    remember(input);
    const canMessage = person.id !== currentUser?.id && (!person.bot || !!person.can_message);
    if (canMessage) {
      await openDm(person.id);
    } else {
      const state: PeopleState = { peopleQuery: person.name };
      navigate(`/organizations/${organizationId}/people`, { state });
    }
    dismiss();
  };

  // Up and Down move between the rows, Up from the first one back to the box
  const moveFocus = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const options = Array.from(
      containerRef.current?.querySelectorAll<HTMLElement>(OPTION_SELECTOR) ?? []
    );
    if (options.length === 0) return;
    event.preventDefault();
    const index = options.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") {
      options[Math.min(index + 1, options.length - 1)].focus();
    } else if (index <= 0) {
      inputRef.current?.focus();
    } else {
      options[index - 1].focus();
    }
  };

  const openResult = (result: MessageSearchResult) => {
    remember(input);
    navigate(
      messagePath(
        organizationId,
        result.channel.id,
        result.id,
        result.thread_root_id
      )
    );
    dismiss();
  };

  // The overlay stays open for the next search, the box focused
  const clear = () => {
    setInput("");
    setQuery("");
    if (overlay) inputRef.current?.focus({ preventScroll: true });
    else setOpen(false);
  };

  // A filter from the help, after what is already in the box
  const insertFilter = (text: string) => {
    const before = input.trimEnd();
    const next = before ? `${before} ${text}` : text;
    setInput(next);
    setOpen(true);
    const box = inputRef.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    // After React has put the text in, so the caret lands at its end
    requestAnimationFrame(() => box.setSelectionRange(next.length, next.length));
  };

  // A recent search runs again at once, without the typing pause
  const runRecent = (text: string) => {
    setInput(text);
    setQuery(text);
    setOpen(true);
    remember(text);
    const box = inputRef.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    requestAnimationFrame(() => box.setSelectionRange(text.length, text.length));
  };

  const removeFilter = (key: SearchFilterKey, hasValue?: SearchHasValue) => {
    setInput((current) => removeSearchFilter(current, key, hasValue));
    inputRef.current?.focus();
  };

  const showPanel = open && normalize(input).length >= MIN_QUERY_LENGTH;
  const showHelp = open && !showPanel;
  // Slack's start screen: recent searches and shortcuts, for an empty box only
  const showStart = showHelp && normalize(input) === "";
  const results = data?.pages.flatMap((page) => page.messages) ?? [];
  const resultsQuery = data?.pages[0]?.query;
  const resultsText = data?.pages[0]?.text;
  // Hide results for an older query while the new one is debouncing or loading
  const resultsCurrent = enabled && resultsQuery === normalize(input);
  const filters = resultsCurrent ? data?.pages[0]?.filters : undefined;
  const chips: { key: SearchFilterKey; hasValue?: SearchHasValue; label: string }[] = [];
  if (filters?.channel) chips.push({ key: "in", label: `in #${filters.channel.name}` });
  if (filters?.dm) chips.push({ key: "in", label: `in @${filters.dm}` });
  if (filters?.from) chips.push({ key: "from", label: `from ${filters.from}` });
  if (filters?.after) chips.push({ key: "after", label: `after ${filters.after}` });
  if (filters?.before) chips.push({ key: "before", label: `before ${filters.before}` });
  if (filters?.on) chips.push({ key: "on", label: `on ${filters.on}` });
  if (filters?.during) chips.push({ key: "during", label: `during ${filters.during}` });
  if (filters?.is_thread) chips.push({ key: "is", label: "in threads" });
  if (filters?.has_link) chips.push({ key: "has", hasValue: "link", label: "has link" });
  if (filters?.has_file) chips.push({ key: "has", hasValue: "file", label: "has file" });
  if (filters?.has_image) chips.push({ key: "has", hasValue: "image", label: "has image" });
  if (filters?.has_pin) chips.push({ key: "has", hasValue: "pin", label: "has pin" });
  if (filters?.has_reaction) chips.push({ key: "has", hasValue: "reaction", label: "has reaction" });

  // Only for the text in the box, not one still debouncing
  const directoryCurrent = directoryEnabled && query === normalize(input);
  const people = directoryCurrent ? (peopleQuery.data?.people ?? []).slice(0, DIRECTORY_LIMIT) : [];
  // A one-to-one DM is already there as the person
  const personNames = new Set(people.map((person) => person.name));
  const places: PlaceResult[] = directoryCurrent
    ? [
        ...(placesQuery.data?.channels ?? []).map((channel) => ({ kind: "channel" as const, channel })),
        ...(placesQuery.data?.direct_messages ?? [])
          .filter((dm) => !personNames.has(dm.name))
          .map((dm) => ({ kind: "dm" as const, dm })),
      ]
        .sort((a, b) => placeScore(b) - placeScore(a))
        .slice(0, DIRECTORY_LIMIT)
    : [];
  const showDirectory = places.length > 0 || people.length > 0;

  return (
    <div
      ref={containerRef}
      className={overlay ? "flex flex-col h-full min-h-0" : "relative px-4 pb-3"}
    >
      <div className={overlay ? "flex items-center gap-1 px-2 py-1.5 border-b border-gray-200 shrink-0" : undefined}>
        {overlay && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className={overlay ? "relative flex-1 min-w-0" : "relative"}>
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
              if (event.key === "Escape") {
                // Taken here, so it doesn't also mark the channel read
                event.preventDefault();
                if (onClose) onClose();
                else clear();
              } else if (event.key === "Enter") {
                remember(input);
              } else {
                moveFocus(event);
              }
            }}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="Search (in:, from:)"
            aria-label="Search people, channels and messages"
            // 16px in the overlay, or iOS zooms in on focus
            className={`w-full rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-10 md:pr-7 ${
              overlay ? "text-base" : "text-sm"
            } text-gray-900 placeholder:text-gray-400 focus:border-parletto-plum focus:bg-white focus:outline-none [&::-webkit-search-cancel-button]:hidden`}
          />
          {input && (
            <button
              type="button"
              onMouseDown={keepBoxFocus}
              onClick={clear}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 -mr-3.5 p-3.5 md:mr-0 md:p-0 text-gray-400 hover:text-gray-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {showHelp && (
        <div
          role="group"
          aria-label="Search filters help"
          onKeyDown={moveFocus}
          className={
            overlay
              ? "flex-1 min-h-0 overflow-y-auto py-3"
              : "absolute left-4 right-4 md:right-auto md:w-80 top-full z-30 max-h-[70vh] overflow-y-auto rounded-lg border border-gray-200 bg-white py-3 shadow-lg"
          }
        >
          {showStart && recents.length > 0 && (
            <div className="pb-2">
              <div className="flex items-center justify-between pl-4 pr-1">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Recent</h3>
                <button
                  type="button"
                  onMouseDown={keepBoxFocus}
                  onClick={forgetAll}
                  aria-label="Clear recent searches"
                  className="px-3 min-h-11 md:min-h-0 md:py-1 text-xs text-gray-500 hover:text-parletto-plum cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <ul aria-label="Recent searches">
                {recents.map((text) => (
                  <li key={text} className="flex items-center hover:bg-gray-50 focus-within:bg-gray-50">
                    <button
                      type="button"
                      data-search-option
                      onMouseDown={keepBoxFocus}
                      onClick={() => runRecent(text)}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left pl-4 py-1.5 min-h-11 md:min-h-0 text-sm text-gray-900 focus:outline-none cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" aria-hidden="true" />
                      <span className="truncate">{text}</span>
                    </button>
                    <button
                      type="button"
                      onMouseDown={keepBoxFocus}
                      onClick={() => forget(text)}
                      aria-label={`Forget search ${text}`}
                      className="flex-shrink-0 inline-flex items-center justify-center w-11 h-11 md:w-8 md:h-7 text-gray-400 hover:text-gray-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {showStart && (
            <ul aria-label="Search shortcuts" className="flex flex-wrap gap-2 px-4 pb-3">
              {START_CHIPS.map((chip) => (
                <li key={chip.label}>
                  <button
                    type="button"
                    onMouseDown={keepBoxFocus}
                    onClick={() => insertFilter(chip.insert)}
                    className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-3 min-h-11 md:min-h-0 md:py-1 font-mono text-xs text-gray-700 hover:border-parletto-plum hover:text-parletto-plum cursor-pointer"
                  >
                    {chip.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="px-4 pb-1.5 text-xs font-medium text-gray-500">Narrow your search</p>
          {FILTER_HELP.map((item) => (
            <button
              key={item.syntax}
              type="button"
              data-search-option
              onMouseDown={keepBoxFocus}
              onClick={() => insertFilter(item.insert)}
              className="w-full flex gap-2 text-left px-4 py-0.5 min-h-11 md:min-h-0 items-center text-xs hover:bg-gray-50 focus:bg-gray-50 focus:outline-none cursor-pointer"
            >
              <span className="font-mono text-gray-900">{item.syntax}</span>
              <span className="text-gray-500">{item.meaning}</span>
            </button>
          ))}
        </div>
      )}

      {showPanel && (
        <div
          role="region"
          aria-label="Search results"
          onKeyDown={(event) => {
            if (event.key === "Escape") event.preventDefault();
            if (event.key === "Escape" && onClose) {
              onClose();
            } else if (event.key === "Escape") {
              clear();
              inputRef.current?.focus();
            } else {
              moveFocus(event);
            }
          }}
          className={
            overlay
              ? "flex-1 min-h-0 overflow-y-auto"
              : "absolute left-4 right-4 md:right-auto md:w-96 top-full z-30 max-h-[70vh] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg"
          }
        >
          {chips.length > 0 && (
            // On a phone each ✕ gets a 44px tap area, room for it below
            <ul aria-label="Search filters" className="flex flex-wrap gap-1.5 px-4 pt-3 pb-3 md:pb-1">
              {chips.map((chip) => (
                <li
                  key={chip.hasValue ? `${chip.key}:${chip.hasValue}` : chip.key}
                  className="inline-flex items-center gap-1 rounded-full bg-parletto-plum/10 pl-2.5 pr-1 py-0.5 text-xs font-medium text-parletto-plum"
                >
                  {chip.label}
                  <button
                    type="button"
                    onClick={() => removeFilter(chip.key, chip.hasValue)}
                    aria-label={`Remove filter ${chip.label}`}
                    className="relative rounded-full p-0.5 hover:bg-parletto-plum/20 after:absolute after:-inset-3.5 md:after:hidden"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {places.length > 0 && (
            <>
              <h3 className={SECTION_HEADING}>Channels</h3>
              <ul aria-label="Channels">
                {places.map((place) => (
                  <li key={place.kind === "channel" ? `channel-${place.channel.id}` : `dm-${place.dm.id}`}>
                    <button
                      type="button"
                      onClick={() => openPlace(place)}
                      data-search-option
                      className={DIRECTORY_ROW}
                    >
                      {place.kind === "channel" ? (
                        <>
                          <ChannelIcon kind={place.channel.kind} />
                          <span className="truncate font-medium text-gray-900">{place.channel.name}</span>
                          {place.channel.archived && (
                            <span className="flex items-center gap-0.5 flex-shrink-0 text-xs text-gray-500">
                              <Archive className="w-3 h-3" /> archived
                            </span>
                          )}
                          {!place.channel.is_member && (
                            <span className="ml-auto flex-shrink-0 text-xs text-gray-500">Not joined</span>
                          )}
                        </>
                      ) : (
                        <>
                          <ChannelIcon kind="direct_message" />
                          <span className="truncate font-medium text-gray-900">{place.dm.name}</span>
                          <span className="ml-auto flex-shrink-0 text-xs text-gray-500">Direct message</span>
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {people.length > 0 && (
            <>
              <h3 className={SECTION_HEADING}>People</h3>
              <ul aria-label="People">
                {people.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      onClick={() => openPerson(person)}
                      disabled={openingDmWith !== null}
                      data-search-option
                      className={DIRECTORY_ROW}
                    >
                      <span className="w-5 h-5 flex-shrink-0 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-[0.625rem] font-semibold overflow-hidden">
                        {person.photo_url ? (
                          <img src={person.photo_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <span aria-hidden="true">{person.name.charAt(0).toUpperCase() || "U"}</span>
                        )}
                      </span>
                      <span className="truncate font-medium text-gray-900">{person.name}</span>
                      {person.id === currentUser?.id && (
                        <span className="flex-shrink-0 text-xs text-gray-500">(you)</span>
                      )}
                      {person.guest && <GuestBadge />}
                      {person.bot && <BotBadge />}
                      {person.title && (
                        <span className="ml-auto truncate text-xs text-gray-500">{person.title}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {showDirectory && <h3 className={SECTION_HEADING}>Messages</h3>}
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
                    data-search-option
                    className="w-full flex items-start gap-2 text-left px-4 py-2 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
                  >
                    <UserAvatar name={result.user.name} photoUrl={result.user.photo_url} size="lg" className="mt-0.5" />
                    <div className="flex-1 min-w-0">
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
                      {result.excerpt && (
                        <p className="text-sm text-gray-700 line-clamp-2 break-words">
                          {highlightTerms(result.excerpt, resultsText)}
                        </p>
                      )}
                      {/* Its files as chips, not ActionText's "[report.pdf]" */}
                      {result.files && result.files.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {result.files.map((file) => (
                            <span
                              key={file.id}
                              data-testid="search-result-file"
                              className="flex items-center gap-1 max-w-full rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs text-gray-700"
                            >
                              <FileIcon className="w-3 h-3 flex-shrink-0 text-gray-500" aria-hidden="true" />
                              <span className="truncate">{highlightTerms(file.filename, resultsText)}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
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

interface MessageSearchOverlayProps {
  organizationId: number | string;
  initialQuery: string;
  onClose: () => void;
}

// The search on a phone's channel, DM or thread header: the sidebar's box
// and results full-screen over the conversation, which stays mounted
// underneath so closing returns to the same place. Portalled to the body: the
// channel column slides in with a transform, which would pin a fixed overlay
// to the column instead of the screen. Above the thread panel (z-50), and the
// app's back gesture closes it.
export const MessageSearchOverlay: React.FC<MessageSearchOverlayProps> = ({
  organizationId,
  initialQuery,
  onClose,
}) => {
  useCloseOnBack(true, onClose);
  return createPortal(
    <div
      data-search-overlay
      data-back-swipe-surface
      className="fixed inset-0 bottom-[var(--keyboard-inset,0px)] z-[60] bg-white text-gray-900 p-safe flex flex-col"
    >
      <MessageSearch organizationId={organizationId} initialQuery={initialQuery} onClose={onClose} />
    </div>,
    document.body
  );
};
