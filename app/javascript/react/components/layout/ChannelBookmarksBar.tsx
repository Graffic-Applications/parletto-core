import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Link2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { ChannelBookmark } from "../../types";
import { isSafeBookmarkUrl } from "../../lib/utils/bookmarkUrl";
import { useChannelBookmarks } from "../../lib/hooks/useChannelBookmarks";
import { useChannelPins } from "../../contexts/ChannelPinsContext";
import { ChannelPinnedPill } from "./ChannelPinnedPill";

export { channelBookmarksQueryKey } from "../../lib/hooks/useChannelBookmarks";

interface ChannelBookmarksBarProps {
  channelId: number;
  // An archived channel's bookmarks open but can't be changed
  readOnly?: boolean;
  onAdd?: () => void;
  onEdit?: (bookmark: ChannelBookmark) => void;
  // A phone's bar: only "N Pinned", whose list opens as a bottom sheet.
  // Its bookmarks are in the channel details.
  pinsOnly?: boolean;
}

const MENU_WIDTH = 208;
// The space between pills: Tailwind's gap-1
const GAP = 4;

type OpenMenu = { top: number; left: number; trigger: HTMLButtonElement } & (
  | { kind: "bookmark"; bookmark: ChannelBookmark }
  | { kind: "overflow" }
);

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum";
const PILL_CLASS =
  "flex items-center gap-1.5 max-w-[14rem] px-2 py-1 text-sm rounded";
const MENU_ITEM_CLASS =
  "w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 focus:bg-gray-100 outline-none transition-colors flex items-center gap-2";

const PillLabel: React.FC<{ title: string }> = ({ title }) => (
  <>
    <Link2 className="w-3.5 h-3.5 shrink-0 text-gray-500" aria-hidden />
    <span className="truncate">{title}</span>
  </>
);

/**
 * The 32px bar under a computer's channel header, as in Slack: the channel's
 * bookmarks as links that open in a new tab, each with a menu to edit, move or
 * remove it. Those that don't fit collapse into a "+N" menu. Members see an
 * "Add bookmark" pill even while there are none; for everyone else the bar
 * is hidden until there is one. It starts with "N Pinned" while something
 * is pinned, which opens the pinned messages. A phone's bar has only that:
 * its bookmarks are in the channel details.
 */
export const ChannelBookmarksBar: React.FC<ChannelBookmarksBarProps> = ({
  channelId,
  readOnly = false,
  onAdd,
  onEdit,
  pinsOnly = false,
}) => {
  const channelBookmarks = useChannelBookmarks(channelId, { enabled: !pinsOnly });
  const { remove, move } = channelBookmarks;
  const bookmarks = pinsOnly ? [] : channelBookmarks.bookmarks;
  const pinCount = useChannelPins()?.pins.length ?? 0;
  const editable = !pinsOnly && !readOnly && !!onEdit;
  const canAdd = !pinsOnly && !readOnly && !!onAdd;

  // How many pills fit before the "+N" button, measured from an invisible
  // copy of every pill
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreMeasureRef = useRef<HTMLSpanElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const pinnedRef = useRef<HTMLButtonElement>(null);
  const [visibleCount, setVisibleCount] = useState(Infinity);

  const fit = useCallback(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    // Not laid out (jsdom, a hidden tab): show them all
    if (!nav || !measure || nav.clientWidth === 0) {
      setVisibleCount(Infinity);
      return;
    }
    const style = getComputedStyle(nav);
    const addWidth = addRef.current ? addRef.current.offsetWidth + GAP : 0;
    // "N Pinned" isn't a bookmark, but takes its room
    const pinnedWidth = pinnedRef.current
      ? pinnedRef.current.offsetWidth + GAP
      : 0;
    const available =
      nav.clientWidth -
      parseFloat(style.paddingLeft || "0") -
      parseFloat(style.paddingRight || "0") -
      addWidth -
      pinnedWidth;
    const widths = Array.from(measure.children).map(
      (child) => (child as HTMLElement).offsetWidth,
    );
    const total = widths.reduce((sum, w) => sum + w, 0) + GAP * (widths.length - 1);
    if (total <= available) {
      setVisibleCount(Infinity);
      return;
    }
    const moreWidth = (moreMeasureRef.current?.offsetWidth ?? 40) + GAP;
    let used = 0;
    let count = 0;
    for (const width of widths) {
      const next = used + (count > 0 ? GAP : 0) + width;
      if (next + moreWidth > available) break;
      used = next;
      count += 1;
    }
    setVisibleCount(count);
  }, []);

  useLayoutEffect(fit, [fit, bookmarks, editable, canAdd, pinCount]);

  // The bar mounts once there is something to show
  const barShown = bookmarks.length > 0 || canAdd || pinCount > 0;
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(nav);
    return () => observer.disconnect();
  }, [fit, barShown]);

  // Menus are fixed under their button, in a portal: the channel column
  // slides in with a transform, which would carry a fixed menu along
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
    trigger: HTMLButtonElement,
    which: { kind: "bookmark"; bookmark: ChannelBookmark } | { kind: "overflow" },
  ) => {
    if (menu?.trigger === trigger) {
      setMenu(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    setMenu({
      ...which,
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
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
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
          menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
            [],
        );
        const index = items.indexOf(document.activeElement as HTMLElement);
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

  if (!barShown) return null;

  const shown = bookmarks.slice(0, visibleCount);
  const hidden = bookmarks.slice(shown.length);

  const menuBookmark = menu?.kind === "bookmark" ? menu.bookmark : null;
  const menuIndex = menuBookmark
    ? bookmarks.findIndex((b) => b.id === menuBookmark.id)
    : -1;

  // Moves the open menu's bookmark one place along the bar
  const moveBy = (step: number) => {
    if (!menuBookmark) return;
    closeMenu(true);
    move(menuBookmark, menuIndex + step);
  };

  return (
    <nav
      ref={navRef}
      aria-label={pinsOnly ? "Pinned messages" : "Channel bookmarks"}
      data-testid="channel-bookmarks-bar"
      className={`relative flex items-center gap-1 ${pinsOnly ? "h-11" : "h-8"} px-4 border-b border-gray-200 bg-white overflow-hidden shrink-0`}
    >
      {/* Every pill at its natural width, for fit() */}
      <div
        ref={measureRef}
        aria-hidden
        className="invisible absolute left-0 top-0 flex items-center gap-1 pointer-events-none"
      >
        {bookmarks.map((bookmark) => (
          <span key={bookmark.id} className="flex items-center shrink-0">
            <span className={PILL_CLASS}>
              <PillLabel title={bookmark.title} />
            </span>
            {editable && (
              <span className="p-0.5">
                <ChevronDown className="w-3.5 h-3.5" />
              </span>
            )}
          </span>
        ))}
      </div>
      <span
        ref={moreMeasureRef}
        aria-hidden
        className="invisible absolute left-0 top-0 px-2 py-1 text-sm font-medium pointer-events-none"
      >
        +{bookmarks.length}
      </span>

      <ChannelPinnedPill
        ref={pinnedRef}
        phone={pinsOnly}
        // A finger's 44px on a phone
        className={pinsOnly ? `${PILL_CLASS} h-11` : PILL_CLASS}
      />
      {shown.length > 0 && (
        <ul className="flex items-center gap-1 min-w-0">
          {shown.map((bookmark) => (
            <li
              key={bookmark.id}
              className="group flex items-center shrink-0 rounded hover:bg-gray-100 focus-within:bg-gray-100"
            >
              {isSafeBookmarkUrl(bookmark.url) ? (
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={bookmark.url}
                  className={`${PILL_CLASS} text-gray-700 hover:text-parletto-plum ${FOCUS_RING}`}
                >
                  <PillLabel title={bookmark.title} />
                </a>
              ) : (
                // Never a link: the server only stores http(s), but don't
                // trust it with a javascript: or data: URL
                <span className={`${PILL_CLASS} text-gray-500`}>
                  <PillLabel title={bookmark.title} />
                </span>
              )}
              {editable && (
                <button
                  type="button"
                  aria-label={`Options for bookmark ${bookmark.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menuBookmark?.id === bookmark.id}
                  onClick={(event) =>
                    toggleMenu(event.currentTarget, { kind: "bookmark", bookmark })
                  }
                  className={`flex items-center justify-center rounded p-0.5 text-gray-500 hover:text-parletto-plum opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${
                    menuBookmark?.id === bookmark.id ? "opacity-100" : ""
                  } ${FOCUS_RING}`}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {hidden.length > 0 && (
        <button
          type="button"
          aria-label={`${hidden.length} more ${hidden.length === 1 ? "bookmark" : "bookmarks"}`}
          aria-haspopup="menu"
          aria-expanded={menu?.kind === "overflow"}
          onClick={(event) =>
            toggleMenu(event.currentTarget, { kind: "overflow" })
          }
          className={`shrink-0 rounded px-2 py-1 text-sm font-medium text-gray-600 hover:text-parletto-plum hover:bg-gray-100 ${FOCUS_RING}`}
        >
          +{hidden.length}
        </button>
      )}
      {canAdd && (
        <button
          ref={addRef}
          type="button"
          onClick={onAdd}
          aria-label="Add bookmark"
          title="Add bookmark"
          className={`flex items-center gap-1 shrink-0 rounded px-1.5 py-1 text-sm text-gray-500 hover:text-parletto-plum hover:bg-gray-100 ${FOCUS_RING}`}
        >
          <Plus className="w-4 h-4" aria-hidden />
          {bookmarks.length === 0 && <span>Add bookmark</span>}
        </button>
      )}
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={
              menuBookmark ? `Bookmark ${menuBookmark.title}` : "More bookmarks"
            }
            style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
            className="fixed bg-white rounded-md shadow-lg py-1 z-50 border border-gray-200 max-h-[60vh] overflow-y-auto"
          >
            {menuBookmark ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onEdit?.(menuBookmark);
                  }}
                  className={MENU_ITEM_CLASS}
                >
                  <Pencil className="w-4 h-4" />
                  Edit bookmark
                </button>
                {menuIndex > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => moveBy(-1)}
                    className={MENU_ITEM_CLASS}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Move left
                  </button>
                )}
                {menuIndex >= 0 && menuIndex < bookmarks.length - 1 && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => moveBy(1)}
                    className={MENU_ITEM_CLASS}
                  >
                    <ArrowRight className="w-4 h-4" />
                    Move right
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(true);
                    remove(menuBookmark);
                  }}
                  className={`${MENU_ITEM_CLASS} text-error hover:bg-error/10 focus:bg-error/10`}
                >
                  <Trash2 className="w-4 h-4" />
                  Remove bookmark
                </button>
              </>
            ) : (
              // The bookmarks that didn't fit, in bar order. Edit, move and
              // remove them from the channel details' Bookmarks.
              hidden.map((bookmark) =>
                isSafeBookmarkUrl(bookmark.url) ? (
                  <a
                    key={bookmark.id}
                    role="menuitem"
                    href={bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={bookmark.url}
                    onClick={() => setMenu(null)}
                    className={MENU_ITEM_CLASS}
                  >
                    <PillLabel title={bookmark.title} />
                  </a>
                ) : (
                  <span
                    key={bookmark.id}
                    role="menuitem"
                    tabIndex={-1}
                    className={`${MENU_ITEM_CLASS} text-gray-500`}
                  >
                    <PillLabel title={bookmark.title} />
                  </span>
                ),
              )
            )}
          </div>,
          document.body,
        )}
    </nav>
  );
};
