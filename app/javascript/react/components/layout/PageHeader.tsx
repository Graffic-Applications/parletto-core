import React, { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

interface PageHeaderProps {
  title: string;
  description?: string;
  onBack?: () => void;
  backAriaLabel?: string;
  children?: ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  onBack,
  backAriaLabel = "Go back",
  children,
}) => {
  return (
    <div className="mb-6">
      <div className="flex flex-col items-center md:items-start gap-1">
        <div className="flex items-center md:items-start gap-2 w-full">
          {/* Back button - only show on mobile when onBack is provided */}
          {onBack && (
            <button
              onClick={onBack}
              data-phone-back
              className="md:hidden relative inline-flex items-center justify-center rounded p-1.5 after:absolute after:-inset-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
              aria-label={backAriaLabel}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h2 className="flex-1 text-lg font-semibold text-gray-900 text-center md:text-left">
            {title}
          </h2>
          <div className="h-8 w-8 md:hidden" />
        </div>
        {description && (
          <div className="hidden md:block">
            <p className="text-gray-600 text-xs text-center md:text-left">
              {description}
            </p>
          </div>
        )}
      </div>
      {children && <div className="flex items-center">{children}</div>}
    </div>
  );
};
