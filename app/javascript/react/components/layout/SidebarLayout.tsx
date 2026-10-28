import React, { ReactNode, useState, useEffect } from "react";
import { useLocation, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft } from "lucide-react";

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
  // Only on phones (hidden from md up)
  mobileOnly?: boolean;
}

export interface SidebarSection {
  title: string;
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
  // instead of starting the phone slide-in from the right (PCORE-192)
  const [isDesktop, setIsDesktop] = useState(isDesktopWidth);
  const [direction, setDirection] = useState<"forward" | "back">("forward");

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
  // mobile, not only a tap on a sidebar row (PCORE-173)
  const showContent = shouldShowContent();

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
      <div className={`flex-1 flex flex-col overflow-y-auto pb-4 ${config.header ? "" : "pt-4"}`}>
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
              {config.sections.map((section, index) => (
                <div key={index}>
                  <div className="flex items-center justify-between px-4 py-2">
                    <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      {section.title}
                    </div>
                    {section.headerAction}
                  </div>
                  {section.loading ? (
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
      </div>
    </aside>
  );

  // min-w-0: next to the organizations sidebar, don't grow past the viewport
  // when the content is wide (e.g. the channel column beside the thread panel)
  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh flex flex-col w-full min-w-0">
      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar - Full width on mobile, fixed width on desktop. Above the content on
            desktop, where they sit side by side, so the search panel can overlap it */}
        <motion.div
          className="md:w-64 md:relative absolute inset-0 w-full h-full shrink-0 z-10 md:z-30"
          animate={{
            x: showContent && !isDesktop ? "-100%" : 0,
          }}
          transition={transition}
        >
          {sidebar}
        </motion.div>

        {/* Main Content - Slides in on mobile when content should be shown */}
        {showContent || isDesktop ? (
          <AnimatePresence mode="wait" custom={direction}>
            <motion.main
              key={location.pathname}
              custom={direction}
              variants={slideVariants}
              initial={isDesktop ? "center" : "enter"}
              animate="center"
              exit={isDesktop ? "center" : "exit"}
              transition={isDesktop ? { duration: 0 } : transition}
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

function SectionItems({ items }: { items: SidebarNavItem[] }) {
  const location = useLocation();

  const renderIcon = (icon: SidebarNavItem["icon"], className: string) => {
    if (React.isValidElement(icon)) {
      return icon;
    }
    // It's a component type
    const IconComponent = icon as React.ComponentType<{ className?: string }>;
    return <IconComponent className={className} />;
  };
  return (
    <ul className="space-y-1 flex-1">
      {items.map((item) => {
        const isActive = item.isActive(location.pathname);
        return (
          <li key={item.to} className={item.mobileOnly ? "md:hidden" : undefined}>
            <Link
              to={item.to}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center px-4 py-2 min-h-11 md:min-h-0 text-sm transition-colors ${
                isActive
                  ? "bg-parletto-plum/10 text-parletto-plum border-r-2 border-parletto-plum font-semibold"
                  : "text-gray-700 hover:bg-gray-50"
              }`}
            >
              {renderIcon(item.icon, "w-5 h-5 mr-3")}
              {item.label}
              {item.afterLabel}
              {item.badge !== undefined && (
                <span
                  className={`${
                    item.badgeLabel
                      ? "bg-gray-200 text-gray-700"
                      : "bg-parletto-plum text-off-white"
                  } text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2`}
                >
                  {typeof item.badge === "number" && item.badge > 99
                    ? "99+"
                    : item.badge}
                  <span className="sr-only">
                    {" "}
                    {item.badge === 1
                      ? item.badgeLabel?.one ?? "unread message"
                      : item.badgeLabel?.other ?? "unread messages"}
                  </span>
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
