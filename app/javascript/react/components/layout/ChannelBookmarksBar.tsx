import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { ChannelBookmark } from "../../types";
import { channelBookmarksService } from "../../lib/services/channelBookmarks";
import { isSafeBookmarkUrl } from "../../lib/utils/bookmarkUrl";
import {
  isNotFoundError,
  reportChannelNotFound,
} from "../../lib/utils/channelAccess";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";

export const channelBookmarksQueryKey = (channelId: number) => [
  "channelBookmarks",
  channelId,
];

interface ChannelBookmarksBarProps {
  channelId: number;
  // An archived channel's bookmarks open but can't be changed
  readOnly?: boolean;
  onAdd?: () => void;
  onEdit?: (bookmark: ChannelBookmark) => void;
}

const MENU_WIDTH = 192;

interface OpenMenu {
  bookmark: ChannelBookmark;
  top: number;
  left: number;
  trigger: HTMLButtonElement;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum";

/**
 * The bar under the channel header (PCORE-246): the channel's bookmarks as
 * links that open in a new tab, each with a menu to edit or remove it. Hidden
 * while the channel has none; "Add bookmark" is then in the header menu.
 * Refetched whenever a member changes a bookmark.
 */
export const ChannelBookmarksBar: React.FC<ChannelBookmarksBarProps> = ({
  channelId,
  readOnly = false,
  onAdd,
  onEdit,
}) => {
  const queryClient = useQueryClient();
  const queryKey = channelBookmarksQueryKey(channelId);

  const { data: bookmarks = [] } = useQuery({
    queryKey,
    queryFn: async () =>
      (await channelBookmarksService.list(channelId)).bookmarks,
    enabled: !!channelId,
    // A 404 means the channel is gone or the user isn't a member, which the
    // channel page shows itself
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: channelBookmarksQueryKey(channelId),
      }),
    [queryClient, channelId],
  );

  useNotificationSubscription((data) => {
    if (data.type === "bookmark_update" && data.channel_id === channelId)
      refresh();
  });

  const remove = async (bookmark: ChannelBookmark) => {
    try {
      await channelBookmarksService.remove(channelId, bookmark.id);
      toast.success("Bookmark removed");
    } catch (error) {
      if (!reportChannelNotFound(error, channelId)) {
        toast.error(extractErrorMessage(error, "Couldn't remove the bookmark"));
      }
    }
    await refresh();
  };

  // The bar scrolls sideways, which would clip a menu inside it, so the
  // menu is fixed under its button, in a portal: the channel column slides
  // in with a transform, which would carry a fixed menu along
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  triggerRef.current = menu?.trigger ?? null;

  const closeMenu = useCallback((returnFocus: boolean) => {
    const trigger = triggerRef.current;
    setMenu(null);
    if (returnFocus) trigger?.focus();
  }, []);

  const toggleMenu = (
    bookmark: ChannelBookmark,
    trigger: HTMLButtonElement,
  ) => {
    if (menu?.bookmark.id === bookmark.id) {
      setMenu(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    setMenu({
      bookmark,
      trigger,
      top: rect.bottom + 4,
      left: Math.max(
        8,
        Math.min(
          rect.left,
          document.documentElement.clientWidth - MENU_WIDTH - 8,
        ),
      ),
    });
  };

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !menu.trigger.contains(target))
        closeMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeMenu(true);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
        );
        const index = items.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(index + step + items.length) % items.length]?.focus();
        event.preventDefault();
      }
    };
    const onResize = () => closeMenu(false);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [menu, closeMenu]);

  if (bookmarks.length === 0) return null;

  const editable = !readOnly && !!onEdit;

  return (
    <nav
      aria-label="Channel bookmarks"
      data-testid="channel-bookmarks-bar"
      onScroll={() => menu && closeMenu(false)}
      className="flex items-center gap-1 px-2 md:px-4 py-1 border-b border-gray-200 bg-white overflow-x-auto shrink-0"
    >
      <ul className="flex items-center gap-1 shrink-0">
        {bookmarks.map((bookmark) => {
          const safe = isSafeBookmarkUrl(bookmark.url);
          return (
            <li
              key={bookmark.id}
              className="group flex items-center shrink-0 rounded hover:bg-gray-100 focus-within:bg-gray-100"
            >
              {safe ? (
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={bookmark.url}
                  className={`flex items-center gap-1.5 max-w-[14rem] px-2 py-1 min-h-11 md:min-h-0 text-sm text-gray-700 hover:text-parletto-plum rounded ${FOCUS_RING}`}
                >
                  <Link2
                    className="w-3.5 h-3.5 shrink-0 text-gray-500"
                    aria-hidden
                  />
                  <span className="truncate">{bookmark.title}</span>
                </a>
              ) : (
                // Never a link: the server only stores http(s), but don't
                // trust it with a javascript: or data: URL
                <span className="flex items-center gap-1.5 max-w-[14rem] px-2 py-1 text-sm text-gray-500">
                  <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{bookmark.title}</span>
                </span>
              )}
              {editable && (
                <button
                  type="button"
                  aria-label={`Options for bookmark ${bookmark.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menu?.bookmark.id === bookmark.id}
                  onClick={(event) => toggleMenu(bookmark, event.currentTarget)}
                  className={`flex items-center justify-center rounded min-h-11 min-w-8 md:min-h-0 md:min-w-0 md:p-0.5 text-gray-500 hover:text-parletto-plum md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 ${
                    menu?.bookmark.id === bookmark.id ? "md:opacity-100" : ""
                  } ${FOCUS_RING}`}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && onAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label="Add bookmark"
          title="Add bookmark"
          className={`flex items-center justify-center shrink-0 rounded min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:p-1 text-gray-500 hover:text-parletto-plum hover:bg-gray-100 ${FOCUS_RING}`}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Bookmark ${menu.bookmark.title}`}
            style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
            className="fixed bg-white rounded-md shadow-lg py-1 z-50 border border-gray-200"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const { bookmark } = menu;
                setMenu(null);
                onEdit?.(bookmark);
              }}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 focus:bg-gray-100 outline-none transition-colors flex items-center gap-2"
            >
              <Pencil className="w-4 h-4" />
              Edit bookmark
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const { bookmark } = menu;
                closeMenu(true);
                remove(bookmark);
              }}
              className="w-full text-left px-4 py-2 text-sm text-error hover:bg-error/10 focus:bg-error/10 outline-none transition-colors flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Remove bookmark
            </button>
          </div>,
          document.body,
        )}
    </nav>
  );
};
