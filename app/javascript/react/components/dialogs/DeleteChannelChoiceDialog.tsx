import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { Archive, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils/cn";

interface DeleteChannelChoiceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onArchive: () => void;
  onDelete: () => void;
  channelName: string;
  isArchiving?: boolean;
}

export const DeleteChannelChoiceDialog: React.FC<
  DeleteChannelChoiceDialogProps
> = ({
  isOpen,
  onClose,
  onArchive,
  onDelete,
  channelName,
  isArchiving = false,
}) => {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex-shrink-0 w-10 h-10 rounded-full bg-error/10 flex items-center justify-center">
              <Trash2 className="w-5 h-5 text-error" />
            </div>
            <DialogTitle className="text-xl font-semibold text-gray-900">
              Delete Channel
            </DialogTitle>
          </div>
          <DialogDescription className="text-gray-600 pt-2">
            What would you like to do with <strong>{channelName}</strong>?
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-4">
          <button
            onClick={onArchive}
            disabled={isArchiving}
            className={cn(
              "w-full text-left px-4 py-3 text-sm font-medium text-gray-700 bg-white border-2 border-gray-300 rounded-md",
              "hover:bg-gray-50 hover:border-gray-400",
              "focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-parletto-plum",
              "disabled:opacity-50 disabled:cursor-not-allowed transition-colors",
              "flex items-center gap-3"
            )}
          >
            <Archive className="w-5 h-5 text-gray-600" />
            <div className="flex-1">
              <div className="font-semibold">Archive channel</div>
              <div className="text-xs text-gray-500 mt-0.5">
                Keeps the channel searchable, but it won't appear in the channel
                sidebar anymore. This can be undone.
              </div>
            </div>
          </button>

          <button
            onClick={onDelete}
            disabled={isArchiving}
            className={cn(
              "w-full text-left px-4 py-3 text-sm font-medium text-error bg-white border-2 border-error/30 rounded-md",
              "hover:bg-error/10 hover:border-error/40",
              "focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-error",
              "disabled:opacity-50 disabled:cursor-not-allowed transition-colors",
              "flex items-center gap-3"
            )}
          >
            <Trash2 className="w-5 h-5 text-error" />
            <div className="flex-1">
              <div className="font-semibold">Delete channel</div>
              <div className="text-xs text-error mt-0.5">
                Permanently deletes the channel and all its contents. This
                cannot be undone.
              </div>
            </div>
          </button>
        </div>

        <DialogFooter className="flex justify-end sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={isArchiving}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
