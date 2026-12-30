import React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

interface MediaToggleProps {
  collapsed: boolean;
  // What shows: a file's name, "2 images" or a link's domain
  summary: string;
  // What the tooltip hides or shows: "2 images", "preview"
  noun: string;
  onToggle: () => void;
}

/**
 * Slack's collapse chevron before a message's images, video or link
 * preview (PCORE-903). Shown, it appears on hover or focus, on a computer
 * only (a phone hides it from the long-press sheet); hidden, the block is
 * this one line, "▸ 2 images · Show".
 */
export const MediaToggle: React.FC<MediaToggleProps> = ({
  collapsed,
  summary,
  noun,
  onToggle,
}) => (
  <div
    className={`not-prose flex items-center min-w-0 text-gray-500 ${
      collapsed
        ? "text-sm my-1"
        : "text-xs h-5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:hidden"
    }`}
    data-media-toggle={collapsed ? "collapsed" : "expanded"}
  >
    <button
      type="button"
      aria-expanded={!collapsed}
      title={`${collapsed ? "Show" : "Hide"} ${noun}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={`inline-flex items-center gap-1 min-w-0 max-w-full rounded hover:text-gray-700 cursor-pointer ${
        collapsed ? "pointer-coarse:min-h-11" : ""
      }`}
    >
      {collapsed ? (
        <ChevronRight className="w-[1em] h-[1em] shrink-0" aria-hidden="true" />
      ) : (
        <ChevronDown className="w-[1em] h-[1em] shrink-0" aria-hidden="true" />
      )}
      <span className="truncate">{summary}</span>
      {collapsed && (
        <>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 text-parletto-plum hover:underline">Show</span>
        </>
      )}
    </button>
  </div>
);
