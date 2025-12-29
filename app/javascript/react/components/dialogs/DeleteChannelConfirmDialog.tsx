import React, { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Trash2, ArrowLeft } from "lucide-react";
import { cn } from "../../lib/utils/cn";

interface DeleteChannelConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onBack: () => void;
  channelName: string;
  isDeleting?: boolean;
}

export const DeleteChannelConfirmDialog: React.FC<
  DeleteChannelConfirmDialogProps
> = ({
  isOpen,
  onClose,
  onConfirm,
  onBack,
  channelName,
  isDeleting = false,
}) => {
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const nameMatches = inputValue.trim() === channelName;

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
      setInputValue("");
    }
  }, [isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && nameMatches && !isDeleting) {
      onConfirm();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex-shrink-0 w-10 h-10 rounded-full bg-red-100 flex items-center justify-center">
              <Trash2 className="w-5 h-5 text-red-600" />
            </div>
            <DialogTitle className="text-xl font-semibold text-gray-900">
              Permanently Delete Channel
            </DialogTitle>
          </div>
          <DialogDescription className="text-gray-600 pt-2">
            This will permanently delete <strong>{channelName}</strong> and all
            its contents. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <div className="py-4">
          <p className="text-sm text-gray-600 mb-4">
            To confirm, please type <strong>{channelName}</strong> below:
          </p>
          <Input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={channelName}
            disabled={isDeleting}
            className={cn(
              "w-full",
              !nameMatches &&
                inputValue.trim() !== "" &&
                "border-red-500 focus:ring-red-500"
            )}
          />
        </div>

        <DialogFooter className="flex justify-end gap-3 sm:justify-end">
          <Button variant="outline" onClick={onBack} disabled={isDeleting}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          <Button
            variant="danger"
            onClick={onConfirm}
            disabled={!nameMatches || isDeleting}
          >
            {isDeleting ? (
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
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4 mr-2" />
                Delete Channel
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
