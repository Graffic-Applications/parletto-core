import React, { useRef } from "react";
import { FileText, MessageSquare } from "lucide-react";

export type ChannelView = "messages" | "canvas";

export const CANVAS_TAB_PARAM = "tab";

const TABS: { view: ChannelView; label: string; Icon: typeof FileText }[] = [
  { view: "messages", label: "Messages", Icon: MessageSquare },
  { view: "canvas", label: "Canvas", Icon: FileText },
];

export const channelViewPanelId = (view: ChannelView) =>
  `channel-view-${view}`;
export const channelViewTabId = (view: ChannelView) =>
  `channel-view-tab-${view}`;

interface ChannelViewTabsProps {
  view: ChannelView;
  onChange: (view: ChannelView) => void;
}

/**
 * Messages | Canvas under the channel header. Tabs in the WAI-ARIA way:
 * one tab stop, the arrow keys, Home and End move between them.
 */
export const ChannelViewTabs: React.FC<ChannelViewTabsProps> = ({
  view,
  onChange,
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
      className="flex items-center gap-1 px-2 md:px-4 border-b border-gray-200 bg-white shrink-0"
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
            className={`flex items-center gap-1.5 px-3 min-h-11 md:min-h-9 text-sm border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum rounded-t ${
              selected
                ? "border-parletto-plum text-parletto-plum font-medium"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            <Icon className="w-4 h-4" aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
};
