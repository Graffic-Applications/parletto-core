import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, Input } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import {
  MAX_POLL_OPTION_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_POLL_QUESTION_LENGTH,
  MIN_POLL_OPTIONS,
  POLL_DURATIONS,
  pollsService,
} from "../../lib/services/polls";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

interface CreatePollDialogProps {
  channelId: number;
  isOpen: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

const emptyOptions = () => Array.from({ length: MIN_POLL_OPTIONS }, () => "");

export const CreatePollDialog: React.FC<CreatePollDialogProps> = ({
  channelId,
  isOpen,
  onClose,
  onCreated,
}) => {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(emptyOptions);
  const [durationMinutes, setDurationMinutes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filledOptions = options.map((o) => o.trim()).filter(Boolean);
  const canSubmit =
    question.trim().length > 0 &&
    filledOptions.length >= MIN_POLL_OPTIONS &&
    !submitting;

  const reset = () => {
    setQuestion("");
    setOptions(emptyOptions());
    setDurationMinutes(null);
    setError(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const updateOption = (index: number, value: string) => {
    setOptions((prev) => prev.map((o, i) => (i === index ? value : o)));
  };

  const removeOption = (index: number) => {
    setOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await pollsService.create(channelId, {
        question: question.trim(),
        options: filledOptions,
        ...(durationMinutes !== null && { duration_minutes: durationMinutes }),
      });
      reset();
      onCreated?.();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to create poll. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="max-w-lg max-h-[calc(100dvh-2rem)] max-md:max-h-none overflow-y-auto"
        fullScreenOnPhone
      >
        <DialogHeader>
          <DialogTitle>Create a poll</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4 max-md:flex-1 max-md:min-h-0"
          onSubmit={handleSubmit}
        >
          <div className={`flex flex-col gap-4 ${PHONE_DIALOG_BODY}`}>
            <div className="flex flex-col gap-1">
              <label htmlFor="poll_question" className="text-sm font-medium text-gray-700">
                Question
              </label>
              <Input
                id="poll_question"
                value={question}
                maxLength={MAX_POLL_QUESTION_LENGTH}
                placeholder="What should we ask?"
                onChange={(e) => setQuestion(e.target.value)}
                autoFocus
              />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium text-gray-700 mb-1">
                Options
              </legend>
              {options.map((option, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    aria-label={`Option ${index + 1}`}
                    value={option}
                    maxLength={MAX_POLL_OPTION_LENGTH}
                    placeholder={`Option ${index + 1}`}
                    onChange={(e) => updateOption(index, e.target.value)}
                  />
                  {options.length > MIN_POLL_OPTIONS && (
                    <button
                      type="button"
                      onClick={() => removeOption(index)}
                      className="p-1 text-gray-500 hover:text-gray-900 cursor-pointer max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-w-11 max-md:min-h-11"
                      aria-label={`Remove option ${index + 1}`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {options.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() => setOptions((prev) => [...prev, ""])}
                  className="self-start inline-flex items-center gap-1 max-md:min-h-11 text-sm text-parletto-plum hover:text-parletto-plum/90 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add option
                </button>
              )}
            </fieldset>
            <div className="flex flex-col gap-1">
              <label htmlFor="poll_duration" className="text-sm font-medium text-gray-700">
                Closes after
              </label>
              <select
                id="poll_duration"
                value={durationMinutes ?? ""}
                onChange={(e) =>
                  setDurationMinutes(e.target.value === "" ? null : Number(e.target.value))
                }
                className="h-10 w-full rounded-md border border-gray-300 bg-white pl-3 text-base md:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum focus-visible:ring-offset-2"
              >
                {POLL_DURATIONS.map(({ label, minutes }) => (
                  <option key={label} value={minutes ?? ""}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {error && (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              onClick={close}
              variant="ghost"
              size="sm"
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!canSubmit}
              className="max-md:h-11"
            >
              {submitting ? "Posting…" : "Post poll"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
