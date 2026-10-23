import React, { ReactNode, useState, useEffect, useRef } from "react";
import { useLocation, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft } from "lucide-react";

export interface SidebarNavItem {
  icon: React.ComponentType<{ className?: string }> | ReactNode;
  label: string;
  to: string;
  isActive: (pathname: string) => boolean;
  badge?: number | string;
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
  // Shown above the sections, outside their scroll area so a popover from it isn't clipped
  header?: ReactNode;
  sections?: SidebarSection[];
  footer?: ReactNode;
}

interface SidebarLayoutProps {
  config: SidebarConfig;
  children: ReactNode;
  /**
   * Function that determines if we should show the main content on mobile.
   * When true, the sidebar slides out and content slides in.
   * When false, the sidebar is shown.
   * Default: always show content (sidebar slides out immediately)
   */
  shouldShowContent?: () => boolean;
}

export const SidebarLayout: React.FC<SidebarLayoutProps> = ({
  config,
  children,
  shouldShowContent = () => true,
}) => {
  const location = useLocation();
  const [isDesktop, setIsDesktop] = useState(false);
  const prevLocationRef = useRef<string>("");
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [hasNavigated, setHasNavigated] = useState(false);

  useEffect(() => {
    const checkScreenSize = () => {
      setIsDesktop(window.innerWidth >= 768); // md breakpoint
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  // Track navigation direction for animation and user navigation
  useEffect(() => {
    const prevPath = prevLocationRef.current;
    const currentPath = location.pathname;

    // Use a ref to track previous shouldShow state
    const prevShouldShow = prevPath ? shouldShowContent() : false;
    const currentShouldShow = shouldShowContent();

    // Detect navigation when shouldShowContent changes from false to true
    if (!prevShouldShow && currentShouldShow) {
      setHasNavigated(true);
    }

    if (!prevShouldShow && currentShouldShow) {
      setDirection("forward");
    } else if (prevShouldShow && !currentShouldShow) {
      setDirection("back");
    }

    prevLocationRef.current = currentPath;
  }, [location.pathname, shouldShowContent]);

  // On mobile, only show content if user has explicitly navigated to a page
  // On desktop, always show content if shouldShowContent returns true
  const showContent = isDesktop
    ? shouldShowContent()
    : hasNavigated && shouldShowContent();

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
        <nav className="flex-1 flex flex-col">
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
                    <SectionItems
                      items={section.items}
                      onClick={() => {
                        // Mark as navigated when user clicks a nav item (mobile only)
                        if (!isDesktop) {
                          setHasNavigated(true);
                        }
                      }}
                    />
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

function SectionItems({
  items,
  onClick,
}: {
  items: SidebarNavItem[];
  onClick: () => void;
}) {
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
          <li key={item.to}>
            <Link
              to={item.to}
              onClick={onClick}
              className={`flex items-center px-4 py-2 text-sm transition-colors ${
                isActive
                  ? "bg-parletto-plum/10 text-parletto-plum border-r-2 border-parletto-plum font-semibold"
                  : "text-gray-700 hover:bg-gray-50"
              }`}
            >
              {renderIcon(item.icon, "w-5 h-5 mr-3")}
              {item.label}
              {item.badge !== undefined && (
                <span
                  className="bg-parletto-plum text-off-white text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2"
                >
                  {typeof item.badge === "number" && item.badge > 99
                    ? "99+"
                    : item.badge}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
