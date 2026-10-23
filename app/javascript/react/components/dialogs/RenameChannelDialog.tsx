import React, { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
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
import { channelsService } from "../../lib/services/channels";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { Channel } from "../../types";

interface RenameChannelDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  currentName: string;
  onRenamed: (channel: Channel) => void;
  // A 404 (channel deleted, or the user lost access) goes to the page instead
  onNotFound?: (error: unknown) => boolean;
}

export const RenameChannelDialog: React.FC<RenameChannelDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  currentName,
  onRenamed,
  onNotFound,
}) => {
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(currentName);
      setError(null);
    }
  }, [isOpen, currentName]);

  const renameMutation = useMutation({
    mutationFn: (newName: string) =>
      channelsService.update(channelId, { name: newName }),
    onSuccess: (data) => onRenamed(data.channel),
    onError: (err: unknown) => {
      if (onNotFound?.(err)) return;
      setError(extractErrorMessage(err, "Failed to rename channel"));
    },
  });

  const trimmed = name.trim();
  const unchanged = trimmed === currentName;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (unchanged) {
      onClose();
      return;
    }
    if (trimmed.length < 2) {
      setError("Channel name must be at least 2 characters");
      return;
    }
    renameMutation.mutate(trimmed);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Rename channel</DialogTitle>
            <DialogDescription>
              Everyone in the channel will see the new name.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <label
              htmlFor="rename-channel-name"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Channel name
            </label>
            <Input
              id="rename-channel-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              maxLength={100}
              autoFocus
            />
            {error && (
              <p role="alert" className="text-sm text-error mt-2">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={renameMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={renameMutation.isPending}>
              {renameMutation.isPending ? "Renaming…" : "Rename"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
