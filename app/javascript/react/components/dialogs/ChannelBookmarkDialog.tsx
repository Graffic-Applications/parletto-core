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
import { channelBookmarksService } from "../../lib/services/channelBookmarks";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  bookmarkHost,
  normalizeBookmarkUrl,
} from "../../lib/utils/bookmarkUrl";
import { ChannelBookmark } from "../../types";

export const BOOKMARK_TITLE_MAX_LENGTH = 80;

interface ChannelBookmarkDialogProps {
  isOpen: boolean;
  onClose: () => void;
  channelId: number;
  // Edits this bookmark; without it the dialog adds one
  bookmark?: ChannelBookmark | null;
  onSaved: (bookmark: ChannelBookmark) => void;
  // A 404 (channel deleted, or the user lost access) goes to the page instead
  onNotFound?: (error: unknown) => boolean;
}

// Adds a bookmark to the channel's bar, or edits one. A URL
// without a scheme gets https://, and an empty title becomes the URL's host.
export const ChannelBookmarkDialog: React.FC<ChannelBookmarkDialogProps> = ({
  isOpen,
  onClose,
  channelId,
  bookmark,
  onSaved,
  onNotFound,
}) => {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const editing = !!bookmark;

  useEffect(() => {
    if (isOpen) {
      setUrl(bookmark?.url ?? "");
      setTitle(bookmark?.title ?? "");
      setError(null);
    }
  }, [isOpen, bookmark]);

  const saveMutation = useMutation({
    mutationFn: (fields: { title: string; url: string }) =>
      bookmark
        ? channelBookmarksService.update(channelId, bookmark.id, fields)
        : channelBookmarksService.create(channelId, fields),
    onSuccess: (data) => onSaved(data.bookmark),
    onError: (err: unknown) => {
      if (onNotFound?.(err)) return;
      setError(extractErrorMessage(err, "Couldn't save the bookmark"));
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = normalizeBookmarkUrl(url);
    if (!normalized) {
      setError("Enter a link that starts with http:// or https://");
      return;
    }
    saveMutation.mutate({
      url: normalized,
      title: title.trim() || bookmarkHost(normalized),
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          noValidate
          className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <DialogHeader>
            <DialogTitle>{editing ? "Edit bookmark" : "Add a bookmark"}</DialogTitle>
            <DialogDescription>
              Keep a doc, dashboard or repo one click away for everyone in
              this channel.
            </DialogDescription>
          </DialogHeader>

          <div className={`py-4 space-y-3 ${PHONE_DIALOG_BODY}`}>
            <div>
              <label
                htmlFor="bookmark-url"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Link
              </label>
              <Input
                id="bookmark-url"
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                placeholder="https://"
                autoFocus
              />
            </div>
            <div>
              <label
                htmlFor="bookmark-title"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Name
              </label>
              <Input
                id="bookmark-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setError(null);
                }}
                maxLength={BOOKMARK_TITLE_MAX_LENGTH}
                placeholder="e.g. Release runbook"
              />
              <p className="text-xs text-gray-500 mt-1">
                {title.length}/{BOOKMARK_TITLE_MAX_LENGTH}. Leave it empty to
                use the site's name.
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm text-error">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="max-sm:gap-2">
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
              {saveMutation.isPending ? "Saving…" : editing ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
