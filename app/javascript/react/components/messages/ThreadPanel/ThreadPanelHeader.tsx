import React from "react";
import { X, MessageSquareMore, ArrowLeft, Search } from "lucide-react";

interface ThreadPanelHeaderProps {
  onClose: () => void;
  onBack: () => void;
  isMobile: boolean;
  // Phones only: opens the full-screen search
  onSearch?: () => void;
}

export const ThreadPanelHeader: React.FC<ThreadPanelHeaderProps> = ({
  onClose,
  onBack,
  isMobile,
  onSearch,
}) => {
  return (
    <div className="px-3 py-1.5 md:p-3 border-b border-gray-200 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-2">
        {/* Back arrow - mobile only */}
        {isMobile && (
          <button
            onClick={onBack}
            className="inline-flex md:hidden items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -ml-2.5 -mr-0.5"
            aria-label="Back"
            type="button"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className="flex items-center gap-2 text-parletto-plum font-semibold text-sm">
          <MessageSquareMore className="w-4 h-4" />
          <span>Thread</span>
        </div>
      </div>
      {/* Search - mobile only */}
      {isMobile && onSearch && (
        <button
          onClick={onSearch}
          className="inline-flex md:hidden items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -mr-2.5"
          title="Search"
          aria-label="Search"
          type="button"
        >
          <Search className="w-5 h-5" />
        </button>
      )}
      {/* Close button - desktop only */}
      {!isMobile && (
        <button
          className="hidden md:inline-flex text-gray-500 hover:text-gray-700 cursor-pointer"
          onClick={onClose}
          type="button"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      )}
    </div>
  );
};
