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
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { Channel } from "../../types";

export const CHANNEL_TOPIC_MAX_LENGTH = 250;

interface ChannelTopicDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  currentTopic: string;
  onSaved: (channel: Channel) => void;
  // A 404 (channel deleted, or the user lost access) goes to the page instead
  onNotFound?: (error: unknown) => boolean;
}

// Sets, changes or clears a channel's topic (its description). Saving an empty
// topic clears it.
export const ChannelTopicDialog: React.FC<ChannelTopicDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  currentTopic,
  onSaved,
  onNotFound,
}) => {
  const [topic, setTopic] = useState(currentTopic);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTopic(currentTopic);
      setError(null);
    }
  }, [isOpen, currentTopic]);

  const saveMutation = useMutation({
    mutationFn: (description: string) =>
      channelsService.update(channelId, { description }),
    onSuccess: (data) => onSaved(data.channel),
    onError: (err: unknown) => {
      if (onNotFound?.(err)) return;
      setError(extractErrorMessage(err, "Failed to save the topic"));
    },
  });

  const trimmed = topic.trim();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (trimmed === currentTopic) {
      onClose();
      return;
    }
    saveMutation.mutate(trimmed);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      {/* Full screen on a phone, so the field and Save stay above the
          keyboard (PCORE-822) */}
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <DialogHeader>
            <DialogTitle>
              {currentTopic ? "Edit topic" : "Set a topic"}
            </DialogTitle>
            <DialogDescription>
              Say what this channel is for. Everyone who can see the channel
              will see the topic.
            </DialogDescription>
          </DialogHeader>

          <div className={`py-4 ${PHONE_DIALOG_BODY}`}>
            <label
              htmlFor="channel-topic"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Topic
            </label>
            <Input
              id="channel-topic"
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                setError(null);
              }}
              maxLength={CHANNEL_TOPIC_MAX_LENGTH}
              placeholder="e.g. Planning the next release"
              autoFocus
            />
            <p className="text-xs text-gray-500 mt-1">
              {topic.length}/{CHANNEL_TOPIC_MAX_LENGTH}. Leave it empty to
              remove the topic.
            </p>
            {error && (
              <p role="alert" className="text-sm text-error mt-2">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="flex-row justify-end gap-2 sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saveMutation.isPending}
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending}
              className="max-md:h-11"
            >
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
