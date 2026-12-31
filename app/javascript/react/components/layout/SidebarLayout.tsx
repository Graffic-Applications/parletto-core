import React, { ReactNode, useState, useEffect, useRef } from "react";
import { useLocation, Link } from "react-router-dom";
import {
  motion,
  AnimatePresence,
  useReducedMotionConfig,
} from "framer-motion";
import { ArrowLeft, ChevronDown, ChevronRight, Pencil } from "lucide-react";
import { useLongPress } from "../../lib/hooks/useLongPress";
import { SidebarRowMenu, SidebarRowMenuItem } from "./SidebarRowMenu";
import { PullToRefresh, PULL_TO_REFRESH_QUERY } from "../ui/PullToRefresh";
import { CANCEL_PULL_EVENT } from "../../lib/hooks/usePullToRefresh";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { useEdgeSwipeBack } from "../../lib/hooks/useEdgeSwipeBack";
import { inIOSShell } from "../../lib/utils/nativeShell";

// Touch screens in the phone layout, where the content slides over the
// sidebar: a swipe from the left edge goes back (PCORE-867)
const EDGE_SWIPE_QUERY = "(max-width: 767px) and (pointer: coarse)";

export interface SidebarNavItem {
  icon: React.ComponentType<{ className?: string }> | ReactNode;
  label: string;
  // Shown right after the label, e.g. a DM partner's status emoji
  afterLabel?: ReactNode;
  to: string;
  isActive: (pathname: string) => boolean;
  badge?: number | string;
  // What the badge counts, read after the number by screen readers. Unread
  // messages by default; any other count is a gray badge, not an unread one.
  badgeLabel?: { one: string; other: string };
  // The badge counts messages that mention the user: plum like an unread
  // badge, read as mentions
  mentions?: boolean;
  // A bold label, for something new to look at, e.g. Threads with new replies
  unread?: boolean;
  // An unsent draft waits here: a pencil at the row's right end, as in
  // Slack, unless there's a badge to show (PCORE-921)
  draft?: boolean;
  // A channel or DM the user muted: a dimmed name, listed after the
  // section's other rows as in Slack (PCORE-841)
  muted?: boolean;
  // Only on phones (hidden from md up)
  mobileOnly?: boolean;
  // Opened by a right click or a long press on the row, e.g. "Mark as read".
  // Without items the row keeps the browser's own menu.
  menuItems?: SidebarRowMenuItem[];
  // On a phone a long press calls this (e.g. a bottom sheet) in place of
  // opening menuItems
  onPhoneLongPress?: () => void;
  // A full page load, for a page served outside this app (a host's own page)
  reloadDocument?: boolean;
}

export interface SidebarSection {
  title: string;
  // React key, when the title may not be unique (a user's own section)
  key?: string;
  // A user's own section, marked data-custom-sidebar-section
  customSectionId?: number;
  // Collapsible: the title is a button that hides and shows the rows
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  // Unread in the rows, shown on the header while collapsed
  collapsedBadge?: number;
  // What collapsedBadge counts, for screen readers. Unread messages by default
  collapsedBadgeLabel?: { one: string; other: string };
  // A bold title while collapsed, for unread rows with no badge
  collapsedUnread?: boolean;
  headerAction?: ReactNode;
  items?: SidebarNavItem[];
  loading?: ReactNode;
  empty?: ReactNode;
}

export interface SidebarConfig {
  backButton?: {
    type: "link" | "button";
    to?: string;
    onClick?: () => void;
  };
  // Accessible name of the sidebar's <nav>, so screen readers list it by name
  navLabel?: string;
  // Shown above the sections, outside their scroll area so a popover from it isn't clipped
  header?: ReactNode;
  sections?: SidebarSection[];
  footer?: ReactNode;
  // Pulling the list down on a phone refetches it (PCORE-727)
  onPullToRefresh?: () => unknown;
}

interface SidebarLayoutProps {
  config: SidebarConfig;
  children: ReactNode;
  /**
   * Function that determines, from the current location, if we should show
   * the main content on mobile.
   * When true, the sidebar slides out and content slides in.
   * When false, the sidebar is shown.
   * Default: always show content (sidebar slides out immediately)
   */
  shouldShowContent?: () => boolean;
}

// md breakpoint. Phone layout when there is no window (e.g. server rendering).
function isDesktopWidth() {
  return typeof window !== "undefined" && window.innerWidth >= 768;
}

export const SidebarLayout: React.FC<SidebarLayoutProps> = ({
  config,
  children,
  shouldShowContent = () => true,
}) => {
  const location = useLocation();
  // Known on the first render, so on desktop the content pane mounts at rest
  // instead of starting the phone slide-in from the right
  const [isDesktop, setIsDesktop] = useState(isDesktopWidth);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  // Reduce motion (MotionConfig in App): the content pane mounts in place,
  // as on desktop, instead of starting off-screen for a frame
  const reduceMotion = useReducedMotionConfig() ?? false;
  const atRest = isDesktop || reduceMotion;

  useEffect(() => {
    const checkScreenSize = () => {
      setIsDesktop(isDesktopWidth());
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  // Whether the content pane shows follows the current location alone, so any
  // navigation (a search result, a header link, a redirect) slides it in on
  // mobile, not only a tap on a sidebar row
  const showContent = shouldShowContent();

  // Not in the iOS app, whose web view swipes back from the edge itself
  const contentRef = useRef<HTMLElement>(null);
  const touchPhone = useMediaQuery(EDGE_SWIPE_QUERY);
  useEdgeSwipeBack({
    enabled: touchPhone && showContent && !inIOSShell(),
    contentRef,
  });

  // Slide forward when the content appears, back when the sidebar returns.
  // Set while rendering so the first frame of the slide already uses it.
  const [prevShowContent, setPrevShowContent] = useState(showContent);
  if (showContent !== prevShowContent) {
    setPrevShowContent(showContent);
    setDirection(showContent ? "forward" : "back");
  }

  // Animation variants for React Navigation-like slide
  const slideVariants = {
    enter: (direction: "forward" | "back") => ({
      x: direction === "forward" ? "100%" : "-100%",
    }),
    center: {
      x: 0,
    },
    exit: (direction: "forward" | "back") => ({
      x: direction === "forward" ? "-100%" : "100%",
    }),
  };

  const transition = {
    type: "tween" as const,
    ease: [0.4, 0.0, 0.2, 1] as const, // Custom easing for native feel
    duration: 0.3,
  };

  const sidebar = (
    <aside className="w-full md:w-64 bg-white text-gray-700 flex flex-col shrink-0 border-r border-gray-200 h-full">
      {config.header && <div className="pt-4">{config.header}</div>}
      <PullToRefresh
        onRefresh={config.onPullToRefresh}
        className={`flex-1 flex flex-col overflow-y-auto pb-4 ${config.header ? "" : "pt-4"}`}
        contentClassName="flex-1 flex flex-col"
      >
        <nav className="flex-1 flex flex-col" aria-label={config.navLabel}>
          {config.backButton && (
            <div className="px-4">
              {config.backButton.type === "link" && config.backButton.to ? (
                <Link
                  to={config.backButton.to}
                  className="flex items-center gap-2 px-0 py-2 text-sm text-gray-600 hover:text-gray-900 hover:underline rounded-md transition-colors mb-4 w-full"
                  title="Go back"
                >
                  <ArrowLeft className="w-5 h-5" />
                  <span>Back</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={config.backButton.onClick}
                  className="flex items-center gap-2 px-0 py-2 text-sm text-gray-600 hover:text-gray-900 hover:underline rounded-md transition-colors mb-4 w-full"
                  title="Go back"
                >
                  <ArrowLeft className="w-5 h-5" />
                  <span>Back</span>
                </button>
              )}
            </div>
          )}

          {config.sections && config.sections.length > 0 && (
            <div className="flex-1 flex flex-col gap-4">
              {config.sections.map((section) => (
                <div
                  key={section.key ?? section.title}
                  data-custom-sidebar-section={section.customSectionId}
                >
                  <div className="flex items-center justify-between px-4 py-2">
                    {section.onToggleCollapsed ? (
                      <SectionToggle section={section} />
                    ) : (
                      <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                        {section.title}
                      </div>
                    )}
                    {section.headerAction}
                  </div>
                  {section.collapsed ? null : section.loading ? (
                    section.loading
                  ) : section.items && section.items.length > 0 ? (
                    <SectionItems items={section.items} />
                  ) : section.empty ? (
                    section.empty
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {config.footer && (
            <div className="px-4 pt-4 border-t border-gray-200 mt-auto">
              {config.footer}
            </div>
          )}
        </nav>
      </PullToRefresh>
    </aside>
  );

  // min-w-0: next to the organizations sidebar, don't grow past the viewport
  // when the content is wide (e.g. the channel column beside the thread panel)
  return (
    <div className="h-full flex flex-col w-full min-w-0">
      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar - Full width on mobile, fixed width on desktop. Above the content on
            desktop, where they sit side by side, so the search panel can overlap it */}
        <motion.div
          className="md:w-64 md:relative absolute inset-0 w-full h-full shrink-0 z-10 md:z-30"
          animate={{
            x: showContent && !isDesktop ? "-100%" : 0,
          }}
          transition={reduceMotion ? { duration: 0 } : transition}
        >
          {sidebar}
        </motion.div>

        {/* Main Content - Slides in on mobile when content should be shown */}
        {showContent || isDesktop ? (
          <AnimatePresence mode="wait" custom={direction}>
            <motion.main
              ref={contentRef}
              key={location.pathname}
              custom={direction}
              variants={slideVariants}
              initial={atRest ? "center" : "enter"}
              animate="center"
              exit={atRest ? "center" : "exit"}
              transition={atRest ? { duration: 0 } : transition}
              className="flex-1 flex flex-col overflow-hidden bg-white md:relative absolute inset-0 w-full h-full z-20"
            >
              {children}
            </motion.main>
          </AnimatePresence>
        ) : null}
      </div>
    </div>
  );
};

// The title of a collapsible section, as a button that hides and shows its
// rows. The title stays the button's whole text, so it reads and
// matches like a plain title.
function SectionToggle({ section }: { section: SidebarSection }) {
  const Chevron = section.collapsed ? ChevronRight : ChevronDown;
  const badge = section.collapsed ? section.collapsedBadge ?? 0 : 0;
  const bold = section.collapsed && !!section.collapsedUnread;

  return (
    <button
      type="button"
      aria-expanded={!section.collapsed}
      onClick={section.onToggleCollapsed}
      className="flex items-center gap-1 min-h-11 md:min-h-0 -my-1.5 md:my-0 -ml-1 pl-1 pr-2 min-w-0 rounded text-gray-500 hover:text-gray-700 hover:bg-gray-50 cursor-pointer"
    >
      <Chevron className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span
        className={`text-xs uppercase tracking-wider truncate ${
          bold ? "font-bold text-gray-900" : "font-semibold"
        }`}
        data-section-unread={bold || undefined}
      >
        {section.title}
      </span>
      {badge > 0 && (
        <span className="bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center ml-1">
          {badge > 99 ? "99+" : badge}
          <span className="sr-only">
            {" "}
            {badge === 1
              ? section.collapsedBadgeLabel?.one ?? "unread message"
              : section.collapsedBadgeLabel?.other ?? "unread messages"}
          </span>
        </span>
      )}
    </button>
  );
}

// Muted rows go last, each part keeping its order
function mutedLast(items: SidebarNavItem[]) {
  return [
    ...items.filter((item) => !item.muted),
    ...items.filter((item) => item.muted),
  ];
}

function SectionItems({ items }: { items: SidebarNavItem[] }) {
  const location = useLocation();

  return (
    <ul className="space-y-1 flex-1">
      {mutedLast(items).map((item) => (
        <SidebarRow
          key={item.to}
          item={item}
          isActive={item.isActive(location.pathname)}
        />
      ))}
    </ul>
  );
}

const renderIcon = (icon: SidebarNavItem["icon"], className: string) => {
  if (React.isValidElement(icon)) {
    return icon;
  }
  // It's a component type
  const IconComponent = icon as React.ComponentType<{ className?: string }>;
  return <IconComponent className={className} />;
};

function SidebarRow({
  item,
  isActive,
}: {
  item: SidebarNavItem;
  isActive: boolean;
}) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const hasMenu = !!item.menuItems?.length;
  // Nothing to count is no badge, never a pill reading 0
  const hasBadge =
    item.badge !== undefined && item.badge !== 0 && item.badge !== "";

  // The sidebar's phone layout, the one whose list pulls to refresh
  const phone = useMediaQuery(PULL_TO_REFRESH_QUERY);

  // Touch screens: a long press opens the menu (on a phone the row's sheet),
  // and the tap that follows is swallowed so it doesn't also open the channel
  const longPress = useLongPress({
    onLongPress: (e) => {
      // The rest of this touch is no pull to refresh
      linkRef.current?.dispatchEvent(new Event(CANCEL_PULL_EVENT, { bubbles: true }));
      if (phone && item.onPhoneLongPress) {
        item.onPhoneLongPress();
        return;
      }
      const point = "touches" in e ? e.touches[0] : e;
      if (point) setMenuAt({ x: point.clientX, y: point.clientY });
    },
  });

  const menuHandlers = hasMenu
    ? {
        onTouchStart: longPress.onTouchStart,
        onTouchEnd: longPress.onTouchEnd,
        onTouchCancel: longPress.onTouchCancel,
        onTouchMove: longPress.onTouchMove,
        onContextMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          // The context menu key (or Shift+F10) has no pointer: open below the row
          if (e.clientX === 0 && e.clientY === 0 && linkRef.current) {
            const rect = linkRef.current.getBoundingClientRect();
            setMenuAt({ x: rect.left + 16, y: rect.bottom });
          } else {
            setMenuAt({ x: e.clientX, y: e.clientY });
          }
        },
      }
    : {};

  return (
    <li
      className={item.mobileOnly ? "md:hidden" : undefined}
      data-sidebar-mobile-only={item.mobileOnly || undefined}
    >
      <Link
        ref={linkRef}
        to={item.to}
        reloadDocument={item.reloadDocument}
        data-sidebar-row
        data-sidebar-muted={item.muted || undefined}
        aria-current={isActive ? "page" : undefined}
        className={`flex items-center px-4 py-2 min-h-11 md:min-h-0 text-sm transition-colors ${
          isActive
            ? "bg-parletto-plum/10 text-parletto-plum border-r-2 border-parletto-plum font-semibold"
            : "text-gray-700 hover:bg-gray-50"
        } ${
          // Keep a long press from selecting text or opening the iOS link preview
          hasMenu ? "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]" : ""
        }`}
        {...menuHandlers}
      >
        {renderIcon(item.icon, "w-5 h-5 mr-3 max-md:shrink-0")}
        {/* On a phone a long name ends in an ellipsis on one line, as in
            Slack, leaving room for the badge; the desktop sidebar wraps it.
            Muted is one step lighter than read; a muted one with a mention
            is bold like any unread one, and keeps its badge. */}
        <span
          data-sidebar-label
          data-sidebar-unread={item.unread || undefined}
          className={`max-md:min-w-0 max-md:truncate ${
            item.unread
              ? `font-bold ${isActive ? "" : "text-gray-900"}`
              : item.muted && !isActive
                ? "text-gray-500"
                : ""
          }`}
        >
          {item.label}
        </span>
        {item.muted && <span className="sr-only">, muted</span>}
        {item.afterLabel}
        {item.draft && !hasBadge && (
          <span
            className="ml-auto pl-2 inline-flex shrink-0 text-gray-400"
            title="Draft"
            aria-label="Draft"
            role="img"
            data-testid="draft-marker"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        )}
        {hasBadge && (
          <span
            className={`${
              item.badgeLabel
                ? "bg-gray-200 text-gray-700"
                : "bg-parletto-plum text-off-white"
            } text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2 max-md:shrink-0`}
          >
            {typeof item.badge === "number" && item.badge > 99
              ? "99+"
              : item.badge}
            <span className="sr-only">
              {" "}
              {item.mentions
                ? item.badge === 1
                  ? "mention"
                  : "mentions"
                : item.badge === 1
                  ? item.badgeLabel?.one ?? "unread message"
                  : item.badgeLabel?.other ?? "unread messages"}
            </span>
          </span>
        )}
      </Link>
      {hasMenu && menuAt && (
        <SidebarRowMenu
          label={`${item.label} options`}
          items={item.menuItems!}
          position={menuAt}
          onClose={(restoreFocus) => {
            setMenuAt(null);
            if (restoreFocus) linkRef.current?.focus();
          }}
        />
      )}
    </li>
  );
}
