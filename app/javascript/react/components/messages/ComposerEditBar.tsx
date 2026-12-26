import React from "react";
import { Pencil, X } from "lucide-react";

/**
 * Above the composer while it edits a message (phones, useComposerEdit):
 * "Editing message" and a × that goes back to the draft, as in Slack.
 */
export const ComposerEditBar: React.FC<{ onCancel: () => void }> = ({
  onCancel,
}) => (
  <div
    data-testid="composer-edit-bar"
    className="flex items-center gap-2 pl-4 pr-1 text-xs font-medium text-gray-700 bg-gray-50 border-b border-gray-200"
  >
    <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span className="flex-1">Editing message</span>
    <button
      type="button"
      onClick={onCancel}
      className="flex items-center justify-center min-w-11 min-h-11 rounded-full text-gray-500 hover:bg-gray-200 cursor-pointer"
      aria-label="Cancel editing"
      title="Cancel"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);
