import React, { useRef } from "react";
import { FileText, MessageSquare } from "lucide-react";

export type ChannelView = "messages" | "docs";

export const CHANNEL_VIEW_PARAM = "tab";
// The open document under the Docs tab (?tab=docs&doc=<id>)
export const DOCUMENT_PARAM = "doc";
// A comment thread to open in it (&comment=<id>), from a notification
export const COMMENT_PARAM = "comment";

const TABS: { view: ChannelView; label: string; Icon: typeof FileText }[] = [
  { view: "messages", label: "Messages", Icon: MessageSquare },
  { view: "docs", label: "Docs", Icon: FileText },
];

export const channelViewPanelId = (view: ChannelView) =>
  `channel-view-${view}`;
export const channelViewTabId = (view: ChannelView) =>
  `channel-view-tab-${view}`;

interface ChannelViewTabsProps {
  view: ChannelView;
  onChange: (view: ChannelView) => void;
  // A computer's: at the right of the header row, where Slack has them,
  // underlined on the header's own border; a phone's are a row under it
  inHeader?: boolean;
}

/**
 * Messages | Docs. Tabs in the WAI-ARIA way: one tab stop, the arrow
 * keys, Home and End move between them.
 */
export const ChannelViewTabs: React.FC<ChannelViewTabsProps> = ({
  view,
  onChange,
  inHeader = false,
}) => {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = TABS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onChange(TABS[next].view);
    tabRefs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Channel views"
      className={
        inHeader
          ? // Through the header's padding to its bottom border
            "flex items-stretch gap-1 self-stretch -my-4 shrink-0"
          : "flex items-center gap-1 px-2 md:px-4 border-b border-gray-200 bg-white shrink-0"
      }
    >
      {TABS.map(({ view: tabView, label, Icon }, index) => {
        const selected = view === tabView;
        return (
          <button
            key={tabView}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={channelViewTabId(tabView)}
            aria-selected={selected}
            aria-controls={channelViewPanelId(tabView)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tabView)}
            onKeyDown={(event) => onKeyDown(event, index)}
            title={inHeader ? label : undefined}
            className={`flex items-center gap-1.5 px-3 ${
              inHeader ? "@max-lg:px-2" : "min-h-11 md:min-h-9"
            } text-sm border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum rounded-t ${
              selected
                ? "border-parletto-plum text-parletto-plum font-medium"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            <Icon className="w-4 h-4" aria-hidden />
            {/* In a narrow header (next to the thread panel) only the icons,
                so the channel's name keeps the room */}
            <span className={inHeader ? "@max-lg:sr-only" : undefined}>
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
