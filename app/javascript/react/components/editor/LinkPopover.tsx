import React from "react";

interface LinkPopoverProps {
  isOpen: boolean;
  anchorRect: DOMRect | null;
  initialUrl?: string | null;
  initialText?: string;
  onApply: (url: string, text: string) => void;
  onUnlink?: () => void;
  onClose: () => void;
}

export const LinkPopover: React.FC<LinkPopoverProps> = ({
  isOpen,
  anchorRect,
  initialUrl,
  initialText,
  onApply,
  onUnlink,
  onClose,
}) => {
  const [url, setUrl] = React.useState(initialUrl || "");
  const [text, setText] = React.useState(initialText || "");

  React.useEffect(() => {
    setUrl(initialUrl || "");
    setText(initialText || "");
  }, [initialUrl, initialText]);

  React.useEffect(() => {
    if (!isOpen) return;

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !anchorRect) return null;

  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  const margin = 8;

  let top = anchorRect.top - 160; // approximate height
  let left = anchorRect.left;

  if (left + 320 > viewportWidth - margin) {
    left = viewportWidth - 320 - margin;
  } else if (left < margin) {
    left = margin;
  }

  if (top < margin) {
    top = anchorRect.bottom + 8;
    if (top + 160 > viewportHeight - margin) {
      top = margin;
    }
  } else if (top + 160 > viewportHeight - margin) {
    top = viewportHeight - 160 - margin;
  }

  return (
    <div
      className="fixed bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-50 min-w-[300px] flex flex-col"
      style={{ top, left }}
      data-trix-link-popover
    >
      <div className="flex flex-col gap-3">
        <label
          className="text-sm font-medium text-gray-700"
          htmlFor="trix-link-text"
        >
          Link text
        </label>
        <input
          id="trix-link-text"
          type="text"
          className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <label
          className="text-sm font-medium text-gray-700"
          htmlFor="trix-link-url"
        >
          URL
        </label>
        <input
          id="trix-link-url"
          type="url"
          className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      <div className="flex gap-2 mt-3">
        <button
          type="button"
          className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-1.5 px-4 rounded-md transition-colors text-sm"
          onClick={() => onApply(url, text)}
        >
          {initialUrl ? "Update Link" : "Add Link"}
        </button>
        {onUnlink && (
          <button
            type="button"
            className="bg-gray-200 hover:bg-gray-300 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm"
            onClick={onUnlink}
          >
            Unlink
          </button>
        )}
        <button
          type="button"
          className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-1.5 px-4 rounded-md transition-colors text-sm"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
