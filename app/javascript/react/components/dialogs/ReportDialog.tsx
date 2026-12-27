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
import { contentReportsService } from "../../lib/services/contentReports";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { ApiError } from "../../lib/api";

// ContentReport::REASON_LENGTH on the server
export const REPORT_REASON_MAX_LENGTH = 1000;

interface ReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  // A message, or a person when messageId is left out
  messageId?: number;
  user: { id: number; name: string };
}

// "Report message" and "Report user": an optional reason, sent to the
// organization's owners. The reported person isn't told.
export const ReportDialog: React.FC<ReportDialogProps> = ({
  isOpen,
  onClose,
  messageId,
  user,
}) => {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason("");
      setError(null);
    }
  }, [isOpen]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    try {
      const trimmed = reason.trim();
      if (messageId) {
        await contentReportsService.reportMessage(messageId, trimmed);
      } else {
        await contentReportsService.reportUser(user.id, trimmed);
      }
      toast.success("Thanks. The organization's admins will review it.");
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "You've sent a lot of reports this hour. Try again later."
          : extractErrorMessage(err, "Couldn't send the report")
      );
    } finally {
      setSending(false);
    }
  };

  const title = messageId ? "Report message" : `Report ${user.name}`;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {messageId
                ? `The organization's admins will see this message from ${user.name} and your reason.`
                : `The organization's admins will see your report about ${user.name}.`}{" "}
              {user.name} isn't told.
            </DialogDescription>
          </DialogHeader>

          <div className={`py-4 ${PHONE_DIALOG_BODY}`}>
            <label
              htmlFor="report-reason"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Reason (optional)
            </label>
            <textarea
              id="report-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              maxLength={REPORT_REASON_MAX_LENGTH}
              rows={4}
              autoFocus
              placeholder="Spam, harassment, something else…"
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
              disabled={sending}
              className="max-md:h-11"
            >
              {sending ? "Sending…" : "Report"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
