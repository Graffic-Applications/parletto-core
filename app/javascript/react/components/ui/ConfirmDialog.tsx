import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "./dialog";
import { Button } from "./Button";
import { cn } from "../../lib/utils/cn";

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  icon?: React.ReactNode;
  variant?: "default" | "danger";
  title: string;
  description?: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  isLoading?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  /** Fill the screen on a phone, buttons at the bottom (see DialogContent) */
  fullScreenOnPhone?: boolean;
  /** Opens with the confirm button focused, so Enter confirms */
  focusConfirm?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  icon,
  variant = "default",
  title,
  description,
  confirmText = "Confirm",
  cancelText = "Cancel",
  onConfirm,
  isLoading = false,
  disabled = false,
  children,
  fullScreenOnPhone = false,
  focusConfirm = false,
}) => {
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  const handleConfirm = () => {
    if (!isLoading && !disabled) {
      onConfirm();
    }
  };

  const iconBgColor = variant === "danger" ? "bg-error/10" : "bg-parletto-plum/10";
  const iconTextColor = variant === "danger" ? "text-error" : "text-parletto-plum";

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        fullScreenOnPhone={fullScreenOnPhone}
        onOpenAutoFocus={
          focusConfirm
            ? (event) => {
                event.preventDefault();
                confirmRef.current?.focus();
              }
            : undefined
        }
      >
        {/* On a phone this part scrolls and the buttons stay at the bottom */}
        <div
          className={
            fullScreenOnPhone ? `grid content-start gap-4 ${PHONE_DIALOG_BODY}` : "contents"
          }
        >
          <DialogHeader className={fullScreenOnPhone ? "text-left" : undefined}>
            <div className="flex items-center gap-3">
              {icon && (
                <div
                  className={cn(
                    "shrink-0 w-10 h-10 rounded-full flex items-center justify-center",
                    iconBgColor
                  )}
                >
                  <div className={iconTextColor}>{icon}</div>
                </div>
              )}
              <DialogTitle className="text-xl font-semibold text-gray-900">
                {title}
              </DialogTitle>
            </div>
            {description && (
              <DialogDescription className="text-gray-600 pt-2">
                {description}
              </DialogDescription>
            )}
          </DialogHeader>

          {children && <div className="py-4">{children}</div>}
        </div>

        <DialogFooter className="flex justify-end gap-3 sm:justify-end">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isLoading || disabled}
            className={fullScreenOnPhone ? "max-md:h-11" : undefined}
          >
            {cancelText}
          </Button>
          <Button
            ref={confirmRef}
            variant={variant === "danger" ? "danger" : "default"}
            onClick={handleConfirm}
            disabled={isLoading || disabled}
            className={fullScreenOnPhone ? "max-md:h-11" : undefined}
          >
            {isLoading ? (
              <>
                <svg
                  className="animate-spin h-4 w-4 mr-2"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                Loading...
              </>
            ) : (
              confirmText
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
