import React, { ReactNode, RefObject, useRef } from "react";
import { ArrowDown, Check, Loader2 } from "lucide-react";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { usePullToRefresh, PullStatus } from "../../lib/hooks/usePullToRefresh";
import { useReducedMotion } from "../../lib/hooks/useReducedMotion";

// Phones only: below the md breakpoint, where the layout is the phone one
export const PULL_TO_REFRESH_QUERY = "(max-width: 767px)";
// Where the content rests while "Updating..." and "Updated" show
const INDICATOR_PX = 44;

const LABELS: Record<PullStatus, string> = {
  idle: "",
  pulling: "Pull to refresh",
  ready: "Release to refresh",
  refreshing: "Updating...",
  done: "Updated",
};

interface PullToRefreshProps {
  // Refetches the screen; the spinner shows until it settles. None: no pull.
  onRefresh?: () => unknown;
  // The scroll container's classes; it is this component's own element
  className?: string;
  // Classes of the element inside it that moves down with the pull
  contentClassName?: string;
  // The scroll container, for a page that needs it too (restored scroll)
  scrollRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * A scroll container a phone can pull down at the top to refresh (PCORE-727):
 * the phone app and an installed web app have no reload button. The content
 * follows the finger and a small "Pull to refresh" / "Updating..." /
 * "Updated" pill shows above it. With reduced motion the content stays
 * still and only the pill shows. On a computer it is a plain scroller.
 */
export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  className = "",
  contentClassName = "",
  scrollRef,
  children,
}) => {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = scrollRef ?? ownRef;
  const isPhone = useMediaQuery(PULL_TO_REFRESH_QUERY);
  // The device's setting or Settings → Appearance → Reduce motion
  const reduceMotion = useReducedMotion().reduced;
  const enabled = isPhone && !!onRefresh;
  const { distance, status } = usePullToRefresh(ref, onRefresh ?? (() => {}), {
    enabled,
  });

  const dragging = status === "pulling" || status === "ready";
  const resting = status === "refreshing" || status === "done";
  const offset = reduceMotion ? 0 : resting ? INDICATOR_PX : distance;
  const Icon =
    status === "refreshing" ? Loader2 : status === "done" ? Check : ArrowDown;

  return (
    <div ref={ref} className={`relative ${className}`} data-pull-to-refresh={status}>
      {/* Only where it can pull, so computers get no empty live region */}
      {enabled && (
        <div
          className="absolute inset-x-0 top-0 z-10 flex items-center justify-center pointer-events-none"
          style={{ height: reduceMotion ? INDICATOR_PX : Math.max(offset, 0) }}
          role="status"
        >
          {status !== "idle" && (
            <span className="flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-600 shadow-sm">
              <Icon
                className={`w-3.5 h-3.5 ${status === "refreshing" ? "animate-spin" : ""} ${
                  status === "ready" && !reduceMotion ? "rotate-180" : ""
                } transition-transform`}
                aria-hidden="true"
              />
              {LABELS[status]}
            </span>
          )}
        </div>
      )}
      <div
        className={contentClassName}
        // No transform at rest: it would make fixed-position menus inside
        // position against this element
        style={{
          transform: offset > 0 ? `translateY(${offset}px)` : undefined,
          transition: dragging || reduceMotion ? undefined : "transform 200ms ease-out",
        }}
      >
        {children}
      </div>
    </div>
  );
};
