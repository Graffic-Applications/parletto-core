import React from "react";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Trash2 } from "lucide-react";

interface DeleteMessageDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isDeleting?: boolean;
}

export const DeleteMessageDialog: React.FC<DeleteMessageDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  isDeleting = false,
}) => {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      onClose={onClose}
      icon={<Trash2 className="w-5 h-5" />}
      variant="danger"
      title="Delete Message"
      description="Are you sure you want to delete this message? This action cannot be undone. The deleted message will be replaced by a deleted message indicator."
      confirmText="Delete Message"
      onConfirm={onConfirm}
      isLoading={isDeleting}
    />
  );
};
