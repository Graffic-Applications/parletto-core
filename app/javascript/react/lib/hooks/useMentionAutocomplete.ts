import { useEffect, useRef, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TrixAttachment, TrixEditorElement } from "../types/trix";
import { organizationHeaders } from "../utils/tabOrganization";

export interface Member {
  id: number;
  name: string;
  email: string;
  /** Set on the @channel and @here suggestions */
  keyword?: "channel" | "here";
  /** Set on a user group suggestion: its handle */
  group?: string;
  /** A bot in the channel, shown with a BOT badge */
  bot?: boolean;
  /** Not in the channel: mentioning them adds them */
  addable?: boolean;
  /** Their photo, shown beside the name; null without one */
  photo_url?: string | null;
  hint?: string;
}

interface UserGroupJson {
  id: number;
  handle: string;
  name: string;
  member_count: number;
}

/**
 * A user group as a suggestion: picking it inserts "@handle". Ids below
 * -1000 keep groups apart from the keywords and members in option ids.
 */
export const userGroupSuggestion = (group: UserGroupJson): Member => ({
  id: -1000 - group.id,
  name: group.handle,
  email: "",
  group: group.handle,
  hint: `${group.name} · ${group.member_count} ${
    group.member_count === 1 ? "member" : "members"
  }`,
});

export const USER_GROUPS_URL = "/api/v1/user_groups";

/** Shared by every list of user groups; user_groups_changed refetches it */
export const USER_GROUPS_QUERY_KEY = ["userGroups"];

/** A list older than this is refetched when "@" opens it */
export const MENTION_LIST_MAX_AGE_MS = 60_000;

/**
 * Under the channel's ["channelMembers", channelId], so whatever refetches
 * its Members list (a push, Add people) refetches the suggestions too. A
 * list of no channel (the new-DM composer) is the organization's members.
 */
export const mentionMembersQueryKey = (
  membersUrl: string,
  channelId?: number
) =>
  channelId
    ? ["channelMembers", channelId, "mention", membersUrl]
    : ["mentionMembers", membersUrl];

const NO_SUGGESTIONS: Member[] = [];

export const fetchMentionList = async <T>(url: string): Promise<T> => {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...organizationHeaders() },
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new Error(`Failed to load ${url}, status: ${response.status}`);
  }
  return response.json();
};

const groupSuggestions = (data: { user_groups?: UserGroupJson[] }) =>
  Array.isArray(data?.user_groups)
    ? data.user_groups.map(userGroupSuggestion)
    : NO_SUGGESTIONS;

/**
 * @channel and @here, offered after the members and user groups in channels
 * (not DMs), so the first person is the default pick and one Enter or a
 * stray tap doesn't notify everyone. Their negative ids keep them apart
 * from members in option ids.
 */
export const MENTION_KEYWORDS: Member[] = [
  {
    id: -1,
    name: "channel",
    email: "",
    keyword: "channel",
    hint: "Notify everyone in this channel",
  },
  {
    id: -2,
    name: "here",
    email: "",
    keyword: "here",
    hint: "Notify everyone online",
  },
];

/**
 * The suggestions whose name contains +query+: those where it starts a word
 * first, then the rest, each in +candidates+' order (people, groups,
 * keywords). "@cha" puts @channel above a Richard; "@c" keeps Carol above
 * @channel.
 */
export const rankMentionMatches = (candidates: Member[], query: string) => {
  const needle = query.toLowerCase();
  const wordStarts: Member[] = [];
  const inside: Member[] = [];
  candidates.forEach((member) => {
    const name = member.name.toLowerCase();
    if (!name.includes(needle)) return;
    const startsWord = name
      .split(/[\s._-]+/)
      .some((word) => word.startsWith(needle));
    (startsWord ? wordStarts : inside).push(member);
  });
  return [...wordStarts, ...inside];
};

interface UseMentionAutocompleteOptions {
  membersUrl: string;
  /** The channel the members are of, when there is one */
  channelId?: number;
  editorRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  /** Offer the user groups, @channel and @here after the members */
  offerKeywords?: boolean;
}

interface UseMentionAutocompleteReturn {
  isOpen: boolean;
  filteredMembers: Member[];
  selectedIndex: number;
  query: string;
  position: { top: number; bottom: number; left: number; width: number } | null;
  selectMember: (member: Member) => void;
  navigateDown: () => void;
  navigateUp: () => void;
  close: () => void;
}

export const useMentionAutocomplete = (
  options: UseMentionAutocompleteOptions
): UseMentionAutocompleteReturn => {
  const {
    membersUrl,
    channelId,
    editorRef,
    enabled = true,
    offerKeywords = false,
  } = options;

  const [filteredMembers, setFilteredMembers] = useState<Member[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<{
    top: number;
    bottom: number;
    left: number;
    width: number;
  } | null>(null);

  const handleEditorChangeRef = useRef<() => void | undefined>(undefined);
  const handleKeydownRef =
    useRef<(e: KeyboardEvent) => void | undefined>(undefined);
  const handleBlurRef = useRef<() => void | undefined>(undefined);

  // The members, shared by the composers of the channel. A
  // channel_members_changed or organization_members_changed push, Add
  // people and coming back to the app refetch them (NotificationsContext,
  // ForegroundRefresher), so someone who just joined can be mentioned
  // without a reload (PCORE-652)
  const membersQuery = useQuery({
    queryKey: mentionMembersQueryKey(membersUrl, channelId),
    queryFn: () => fetchMentionList<Member[]>(membersUrl),
    enabled: enabled && !!membersUrl,
  });
  const members = membersQuery.data ?? NO_SUGGESTIONS;

  // The organization's user groups, offered with the keywords
  const groupsQuery = useQuery({
    queryKey: USER_GROUPS_QUERY_KEY,
    queryFn: () => fetchMentionList<{ user_groups?: UserGroupJson[] }>(USER_GROUPS_URL),
    select: groupSuggestions,
    enabled: enabled && offerKeywords,
  });
  const groups = groupsQuery.data ?? NO_SUGGESTIONS;

  // A safety net for a push that never came: opening the list on data older
  // than a minute refetches it. The list shows what it has meanwhile and
  // takes in the new members when they arrive (the effect below).
  const refetchMembers = membersQuery.refetch;
  const membersUpdatedAt = membersQuery.dataUpdatedAt;
  const refetchGroups = groupsQuery.refetch;
  const groupsUpdatedAt = groupsQuery.dataUpdatedAt;
  useEffect(() => {
    if (!isOpen) return;
    const now = Date.now();
    if (enabled && membersUrl && now - membersUpdatedAt > MENTION_LIST_MAX_AGE_MS) {
      refetchMembers();
    }
    if (enabled && offerKeywords && now - groupsUpdatedAt > MENTION_LIST_MAX_AGE_MS) {
      refetchGroups();
    }
    // Only on opening: the timestamps change when the refetch lands
  }, [isOpen]);

  const calculatePosition = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return null;

    // Find the parent container with position: relative (the editor container)
    const parentContainer = editor.closest(".relative") as HTMLElement | null;
    if (!parentContainer) return null;

    const containerRect = parentContainer.getBoundingClientRect();

    // Find the Trix toolbar - it's typically a previous sibling of the editor
    let toolbar = editor.previousElementSibling as HTMLElement | null;
    if (!toolbar || toolbar.tagName !== "TRIX-TOOLBAR") {
      toolbar = editor.parentElement?.querySelector(
        "trix-toolbar"
      ) as HTMLElement | null;
    }

    let toolbarRect: DOMRect;
    if (toolbar) {
      toolbarRect = toolbar.getBoundingClientRect();
    } else {
      // Fallback: use container position
      toolbarRect = {
        top: containerRect.top,
        left: containerRect.left,
        width: containerRect.width,
        bottom: containerRect.top,
        right: containerRect.right,
        height: 0,
        x: containerRect.left,
        y: containerRect.top,
        toJSON: () => ({}),
      } as DOMRect;
    }

    // Calculate positions relative to viewport (for fixed positioning via portal)
    // Position dropdown above the toolbar (bottom of dropdown aligned to top of toolbar)
    // bottom is distance from bottom of viewport
    const bottomFromViewport = window.innerHeight - toolbarRect.top;
    // Use container's left edge to align with the editor container
    const leftFromViewport = containerRect.left;

    return {
      top: 0, // Not used when using bottom positioning
      bottom: bottomFromViewport, // Bottom of dropdown aligns with top of toolbar
      left: leftFromViewport,
      width: Math.max(containerRect.width, 200),
    };
  }, [editorRef]);

  const filterMembers = useCallback(
    (searchQuery: string) => {
      const candidates = offerKeywords
        ? [...members, ...groups, ...MENTION_KEYWORDS]
        : members;
      const filtered = searchQuery
        ? rankMentionMatches(candidates, searchQuery)
        : candidates;
      setFilteredMembers(filtered);
      setSelectedIndex(filtered.length > 0 ? 0 : -1);
    },
    [members, groups, offerKeywords]
  );

  // Members or groups that arrive after the list opened join it: "@desi"
  // typed before the groups loaded showed "No members found"
  useEffect(() => {
    if (isOpen) filterMembers(query);
  }, [isOpen, query, filterMembers]);

  const handleEditorChange = useCallback(() => {
    const editor = editorRef.current as TrixEditorElement | null;
    if (!editor || !editor.editor) return;

    try {
      const document = editor.editor.getDocument();
      const text = document.toString();
      const selection = editor.editor.getSelectedRange();

      if (!selection || selection.length < 1) {
        setIsOpen(false);
        return;
      }

      const beforeCursor = text.substring(0, selection[0]);
      const mentionMatch = beforeCursor.match(/@([\w-]*)$/);

      if (mentionMatch) {
        const newQuery = mentionMatch[1] || "";
        setQuery(newQuery);
        setIsOpen(true);
        filterMembers(newQuery);
        const pos = calculatePosition();
        setPosition(pos);
      } else {
        setIsOpen(false);
      }
    } catch (error) {
      console.error("Error in handleEditorChange:", error);
      setIsOpen(false);
    }
  }, [editorRef, filterMembers, calculatePosition]);

  const insertMention = useCallback(
    (username: string) => {
      const editor = editorRef.current as TrixEditorElement | null;
      if (!editor || !editor.editor) return;

      const document = editor.editor.getDocument();
      const text = document.toString();
      const selection = editor.editor.getSelectedRange();

      const beforeCursor = text.substring(0, selection[0]);
      const mentionMatch = beforeCursor.match(/@([\w-]*)$/);

      if (mentionMatch) {
        const startPos = selection[0] - mentionMatch[0].length;
        const endPos = selection[0];

        // Select the @query text
        editor.editor.setSelectedRange([startPos, endPos]);

        // Use Trix Attachment to preserve the mention class
        // This is a workaround because Trix strips custom attributes during HTML conversion
        // Create the HTML string directly to avoid document.createElement issues
        const mentionHTML = `<span class="mention">@${username}</span>`;

        const attachmentCtor = window.Trix?.Attachment;
        if (!attachmentCtor) {
          // Fallback: insert HTML directly if Attachment API unavailable
          editor.editor.insertHTML?.(mentionHTML);
          setIsOpen(false);
          return;
        }

        const attachment: TrixAttachment = new attachmentCtor({
          content: mentionHTML,
          contentType: "text/x-mention", // Custom content type to identify mentions
        });

        editor.editor.insertAttachment(attachment);

        // Add a space after the mention, in the same task: a key typed
        // before a deferred insert landed between the mention and the space.
        // insertString leaves the caret after the space.
        editor.editor.insertString(" ");
      }

      setIsOpen(false);
    },
    [editorRef]
  );

  const selectMember = useCallback(
    (member: Member) => {
      insertMention(member.name);
    },
    [insertMention]
  );

  const navigateDown = useCallback(() => {
    setSelectedIndex((prev) => {
      if (prev < filteredMembers.length - 1) {
        return prev + 1;
      }
      return prev;
    });
  }, [filteredMembers.length]);

  const navigateUp = useCallback(() => {
    setSelectedIndex((prev) => {
      if (prev > 0) {
        return prev - 1;
      }
      return prev;
    });
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setSelectedIndex(-1);
  }, []);

  const handleKeydown = useCallback(
    (event: KeyboardEvent) => {
      if (!isOpen) {
        // Check for @ key press
        if (event.key === "@" && editorRef.current) {
          // The latest handler, not this render's: a late frame filtered
          // with the groups from before they loaded
          requestAnimationFrame(() => {
            handleEditorChangeRef.current?.();
          });
        }
        return;
      }

      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          event.stopPropagation();
          navigateDown();
          break;
        case "ArrowUp":
          event.preventDefault();
          event.stopPropagation();
          navigateUp();
          break;
        case "Enter":
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          if (selectedIndex >= 0 && selectedIndex < filteredMembers.length) {
            selectMember(filteredMembers[selectedIndex]);
          }
          break;
        case "Escape":
          event.preventDefault();
          event.stopPropagation();
          close();
          break;
        case "Tab":
          if (selectedIndex >= 0) {
            event.preventDefault();
            event.stopPropagation();
            selectMember(filteredMembers[selectedIndex]);
          }
          break;
      }
    },
    [
      isOpen,
      selectedIndex,
      filteredMembers,
      navigateDown,
      navigateUp,
      selectMember,
      close,
    ]
  );

  const handleBlur = useCallback(() => {
    setTimeout(() => {
      close();
    }, 150);
  }, [close]);

  // The listeners call the latest handlers through refs. Re-adding them on
  // every change could leave an old one behind (a pending trix-initialize or
  // retry from an earlier render) that filters with stale members or groups.
  handleEditorChangeRef.current = handleEditorChange;
  handleKeydownRef.current = handleKeydown;
  handleBlurRef.current = handleBlur;

  // Setup event listeners
  useEffect(() => {
    if (!enabled) return;

    const editor = editorRef.current as TrixEditorElement | null;
    if (!editor) return;

    const onChange = () => handleEditorChangeRef.current?.();
    const onKeydown = (event: KeyboardEvent) =>
      handleKeydownRef.current?.(event);
    const onBlur = () => handleBlurRef.current?.();

    let disposed = false;
    let attached = false;
    let attempts = 0;
    const maxAttempts = 50;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const checkEditor = () => {
      if (disposed || attached) return;
      if (editor.editor) {
        attached = true;
        editor.addEventListener("trix-change", onChange);
        editor.addEventListener("trix-selection-change", onChange);
        editor.addEventListener("keydown", onKeydown, { capture: true });
        editor.addEventListener("blur", onBlur);
      } else if (attempts < maxAttempts) {
        attempts++;
        retry = setTimeout(checkEditor, 100);
      }
    };

    const onInitialize = () => {
      retry = setTimeout(checkEditor, 100);
    };

    if (editor.editor) {
      checkEditor();
    } else {
      editor.addEventListener("trix-initialize", onInitialize, { once: true });
    }

    return () => {
      disposed = true;
      clearTimeout(retry);
      editor.removeEventListener("trix-initialize", onInitialize);
      editor.removeEventListener("trix-change", onChange);
      editor.removeEventListener("trix-selection-change", onChange);
      editor.removeEventListener("keydown", onKeydown, { capture: true });
      editor.removeEventListener("blur", onBlur);
    };
  }, [enabled, editorRef]);

  return {
    isOpen,
    filteredMembers,
    selectedIndex,
    query,
    position,
    selectMember,
    navigateDown,
    navigateUp,
    close,
  };
};
