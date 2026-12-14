import { useEffect, useRef, useState, useCallback } from "react";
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

/**
 * @channel and @here, offered above the members in channels (not DMs). Their
 * negative ids keep them apart from members in option ids.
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

interface UseMentionAutocompleteOptions {
  membersUrl: string;
  editorRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  /** Offer @channel, @here and the user groups above the members */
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
    editorRef,
    enabled = true,
    offerKeywords = false,
  } = options;

  const [members, setMembers] = useState<Member[]>([]);
  const [groups, setGroups] = useState<Member[]>([]);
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

  // Load members
  useEffect(() => {
    if (!enabled || !membersUrl) return;

    const loadMembers = async () => {
      try {
        const response = await fetch(membersUrl, {
          headers: {
            Accept: "application/json",
            ...organizationHeaders(),
          },
          credentials: "same-origin",
        });
        if (response.ok) {
          const data = await response.json();
          setMembers(data);
        } else {
          console.error("Failed to load members, status:", response.status);
        }
      } catch (error) {
        console.error("Failed to load members:", error);
      }
    };

    loadMembers();
  }, [membersUrl, enabled]);

  // Load the organization's user groups, offered with the keywords
  useEffect(() => {
    if (!enabled || !offerKeywords) return;

    let cancelled = false;
    const loadGroups = async () => {
      try {
        const response = await fetch(USER_GROUPS_URL, {
          headers: { Accept: "application/json", ...organizationHeaders() },
          credentials: "same-origin",
        });
        if (!response.ok) return;
        const data = await response.json();
        const list: UserGroupJson[] = Array.isArray(data?.user_groups)
          ? data.user_groups
          : [];
        if (!cancelled) setGroups(list.map(userGroupSuggestion));
      } catch (error) {
        console.error("Failed to load user groups:", error);
      }
    };

    loadGroups();
    return () => {
      cancelled = true;
    };
  }, [enabled, offerKeywords]);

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
        ? [...MENTION_KEYWORDS, ...groups, ...members]
        : members;
      const filtered = searchQuery
        ? candidates.filter((member) =>
            member.name.toLowerCase().includes(searchQuery.toLowerCase())
          )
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
