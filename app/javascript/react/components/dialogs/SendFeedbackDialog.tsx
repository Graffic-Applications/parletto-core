import React, { useEffect, useState } from "react";
import { toast } from "sonner";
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
import {
  feedbackContext,
  feedbackService,
} from "../../lib/services/feedback";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { ApiError } from "../../lib/api";

// FeedbackItem::BODY_LENGTH on the server
export const FEEDBACK_MIN_LENGTH = 2;
export const FEEDBACK_MAX_LENGTH = 4000;

interface SendFeedbackDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

// "Send feedback" in the user menu, as Slack's Help → Send feedback: one box,
// sent with the page, the app version and the browser. Server admins read it
// in Settings → Server health.
export const SendFeedbackDialog: React.FC<SendFeedbackDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setBody("");
      setError(null);
    }
  }, [isOpen]);

  const trimmed = body.trim();
  const canSend = trimmed.length >= FEEDBACK_MIN_LENGTH && !sending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    setSending(true);
    try {
      await feedbackService.create(trimmed, feedbackContext());
      toast.success("Thanks, your feedback is in.");
      onClose();
    } catch (err) {
      // 5 an hour; the text stays in the box for later
      setError(
        err instanceof ApiError && err.status === 429
          ? "You've sent a lot of feedback this hour. Try again later."
          : extractErrorMessage(err, "Couldn't send your feedback")
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <DialogHeader>
            <DialogTitle>Send feedback</DialogTitle>
            <DialogDescription>
              Tell us what broke or what you wish Parletto did. We attach the
              page you are on and your app version.
            </DialogDescription>
          </DialogHeader>

          <div className={`py-4 ${PHONE_DIALOG_BODY}`}>
            <label htmlFor="feedback-body" className="sr-only">
              Feedback
            </label>
            <textarea
              id="feedback-body"
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setError(null);
              }}
              required
              minLength={FEEDBACK_MIN_LENGTH}
              maxLength={FEEDBACK_MAX_LENGTH}
              rows={6}
              autoFocus
              className="w-full px-3 py-2 border border-gray-300 rounded-md bg-white text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
            />
            {error && (
              <p role="alert" className="text-sm text-error mt-2">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="max-sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={sending}
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canSend}
              className="max-md:h-11"
            >
              {sending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
