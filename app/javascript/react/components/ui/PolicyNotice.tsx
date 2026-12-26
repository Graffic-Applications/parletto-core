import * as React from "react";
import { Info, X } from "lucide-react";
import { cn } from "../../lib/utils/cn";

export interface PolicyNoticeProps {
  /** The host's reason, shown exactly as given (policyDenial) */
  reason: string;
  onDismiss: () => void;
  className?: string;
}

/**
 * Why a host's upload or membership policy refused something, next to the
 * control that was refused. It stays until dismissed: on a phone a toast is
 * gone before a two-sentence reason can be read.
 */
export const PolicyNotice: React.FC<PolicyNoticeProps> = ({
  reason,
  onDismiss,
  className,
}) => (
  <div
    role="status"
    data-policy-notice
    className={cn(
      "flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-ink-black",
      className
    )}
  >
    <Info className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
    <p className="min-w-0 flex-1 break-words text-sm">{reason}</p>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss"
      className="-m-2 shrink-0 rounded p-2 text-gray-500 hover:text-gray-700"
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  </div>
);
