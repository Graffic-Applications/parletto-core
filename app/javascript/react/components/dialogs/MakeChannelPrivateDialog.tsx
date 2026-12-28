import React from "react";
import { Lock } from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";

interface MakeChannelPrivateDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  channelName: string;
  isSaving?: boolean;
}

/**
 * Confirms "Change to a private channel" (Slack's): what changes, and that
 * it can't be undone, since a private channel never goes public again
 */
export const MakeChannelPrivateDialog: React.FC<MakeChannelPrivateDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  channelName,
  isSaving = false,
}) => (
  <ConfirmDialog
    isOpen={isOpen}
    onClose={onClose}
    icon={<Lock className="w-5 h-5" />}
    title={`Change #${channelName} to a private channel?`}
    description="Only its current members will see it and its history."
    confirmText="Change to private"
    onConfirm={onConfirm}
    isLoading={isSaving}
  >
    <ul className="list-disc pl-5 space-y-1 text-sm text-gray-600">
      <li>Everyone else loses it: they can't find it, join it or open links to it.</li>
      <li>Members keep everything, and can still add people.</li>
      <li>It can't be made public again.</li>
    </ul>
  </ConfirmDialog>
);
