import React, { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { channelsService } from "../../lib/services/channels";
import { useAuth } from "../../contexts/AuthContext";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import type { Channel } from "../../types";

const NAME_MAX = 100;

/**
 * The name offered for the new channel, as Slack suggests one: its
 * members' first names, "Ana, Bo, Cy"
 */
export const suggestedChannelName = (members: Array<{ name: string }>) =>
  members
    .map((member) => member.name.trim().split(/\s+/)[0])
    .filter(Boolean)
    .join(", ")
    .slice(0, NAME_MAX)
    .trim();

interface ConvertToChannelDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  // The group DM's other people (the API leaves out the viewer), whose
  // first names, after the user's own, prefill the name
  members: Array<{ id: number; name: string }>;
  onConverted: (channel: Channel) => void;
  // A 404 (the user lost access) goes to the page instead
  onNotFound?: (error: unknown) => boolean;
}

/**
 * A group DM's "Convert to a private channel" (Slack's, PCORE-842): a name,
 * prefilled, and what happens. Everyone stays and so does the history;
 * it can't be undone. Full screen on a phone.
 */
export const ConvertToChannelDialog: React.FC<ConvertToChannelDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  members,
  onConverted,
  onNotFound,
}) => {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const suggestion = suggestedChannelName([
    ...(user ? [user] : []),
    ...members.filter((member) => member.id !== user?.id),
  ]);

  useEffect(() => {
    if (isOpen) {
      setName(suggestion);
      setError(null);
    }
    // Only as it opens: members refetching mustn't overwrite what was typed
  }, [isOpen]);

  const convertMutation = useMutation({
    mutationFn: (newName: string) =>
      channelsService.convertToChannel(channelId, newName),
    onSuccess: (data) => onConverted(data.channel),
    onError: (err: unknown) => {
      if (onNotFound?.(err)) return;
      setError(extractErrorMessage(err, "Failed to convert to a channel"));
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError("Channel name must be at least 2 characters");
      return;
    }
    convertMutation.mutate(trimmed);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent fullScreenOnPhone className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="contents">
          {/* On a phone this part scrolls and the buttons stay at the bottom */}
          <div className={`grid content-start gap-4 ${PHONE_DIALOG_BODY}`}>
            <DialogHeader className="text-left">
              <DialogTitle>Convert to a private channel</DialogTitle>
              <DialogDescription>
                Everyone in this conversation becomes a member. Messages and
                files stay. This can't be undone.
              </DialogDescription>
            </DialogHeader>

            <div>
              <label
                htmlFor="convert-channel-name"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Channel name
              </label>
              <Input
                id="convert-channel-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                maxLength={NAME_MAX}
                autoFocus
              />
              {error && (
                <p role="alert" className="text-sm text-error mt-2">
                  {error}
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="flex justify-end gap-3 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={convertMutation.isPending}
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={convertMutation.isPending}
              className="max-md:h-11"
            >
              {convertMutation.isPending ? "Converting…" : "Convert"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
