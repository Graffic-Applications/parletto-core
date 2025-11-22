import React, { useEffect, useRef } from "react";
import { cn } from "../../lib/utils/cn";

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  position?: "center" | "bottom";
  showCloseButton?: boolean;
  onBackdropClick?: () => void;
  className?: string;
  contentClassName?: string;
}

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  children,
  size = "md",
  position = "center",
  showCloseButton = true,
  onBackdropClick,
  className = "",
  contentClassName = "",
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (isOpen) {
      dialogRef.current?.showModal();
    } else {
      dialogRef.current?.close();
    }
  }, [isOpen]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      if (onBackdropClick) {
        onBackdropClick();
      } else {
        onClose();
      }
    }
  };

  const sizeClasses = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-4xl",
    full: "max-w-full",
  };

  // Don't render if not open - this prevents the dialog from being in the DOM when closed
  if (!isOpen) return null;

  const dialogClassName = cn(position === "bottom" && "bottom-positioned");
  const containerClassName = cn(
    "bg-white rounded-lg shadow-xl w-full",
    sizeClasses[size],
    "mx-4",
    "flex flex-col",
    "max-h-[90vh]",
    className
  );

  return (
    <dialog
      ref={dialogRef}
      className={dialogClassName}
      onClick={handleBackdropClick}
    >
      <div className={containerClassName}>
        {title && (
          <div className="flex justify-between items-center p-6 border-b border-gray-200 flex-shrink-0">
            <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
            {showCloseButton && (
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600 text-2xl font-bold transition-colors"
                aria-label="Close"
              >
                ×
              </button>
            )}
          </div>
        )}
        <div className={cn(
          title && "p-6",
          "overflow-y-auto flex-1 min-h-0",
          contentClassName
        )}>{children}</div>
      </div>
    </dialog>
  );
};
