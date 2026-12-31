import React, { useEffect, useRef, useState } from "react";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import { useLocation } from "react-router-dom";
import type { FocusStatusState } from "../../lib/hooks/useNavigationShortcuts";
import { useSkinTonePicker } from "../../lib/hooks/useSkinTone";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { isStatusActive } from "../../contexts/PresenceContext";
import { usersService } from "../../lib/services/users";
import { DEFAULT_STATUS_EMOJI as DEFAULT_EMOJI } from "../../lib/utils/slashCommands";
import { formatLocaleDateTime, formatTime } from "../../lib/utils/timeFormat";

const inputClassName =
  "w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

// Selects keep the right padding for their chevron (application.css)
const selectClassName =
  "w-full pl-4 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

export const STATUS_TEXT_MAX = 100;

export type StatusExpiry =
  | "never"
  | "30_minutes"
  | "1_hour"
  | "4_hours"
  | "today"
  | "this_week";

export const STATUS_EXPIRY_OPTIONS: { value: StatusExpiry; label: string }[] = [
  { value: "never", label: "Don't clear" },
  { value: "30_minutes", label: "30 minutes" },
  { value: "1_hour", label: "1 hour" },
  { value: "4_hours", label: "4 hours" },
  { value: "today", label: "Today" },
  { value: "this_week", label: "This week" },
];

const PRESETS: { emoji: string; text: string; expiry: StatusExpiry }[] = [
  { emoji: "📅", text: "In a meeting", expiry: "1_hour" },
  { emoji: "🚌", text: "Commuting", expiry: "30_minutes" },
  { emoji: "🤒", text: "Out sick", expiry: "today" },
  { emoji: "🌴", text: "On vacation", expiry: "never" },
];

// When a status set now with this choice should clear. "Today" and "This
// week" end at the member's local midnight; weeks end on Sunday.
export const statusExpiresAt = (
  expiry: StatusExpiry,
  now: Date = new Date()
): Date | null => {
  const minutes = (n: number) => new Date(now.getTime() + n * 60_000);
  switch (expiry) {
    case "30_minutes":
      return minutes(30);
    case "1_hour":
      return minutes(60);
    case "4_hours":
      return minutes(240);
    case "today":
    case "this_week": {
      const end = new Date(now);
      end.setHours(24, 0, 0, 0);
      if (expiry === "this_week") {
        // getDay() is 0 on Sunday: the days still left after today
        const daysLeftAfterToday = (7 - now.getDay()) % 7;
        end.setDate(end.getDate() + daysLeftAfterToday);
      }
      return end;
    }
    default:
      return null;
  }
};

const formatExpiry = (expiresAt: string | null | undefined) => {
  if (!expiresAt) return "Doesn't clear";
  const date = new Date(expiresAt);
  const sameDay = date.toDateString() === new Date().toDateString();
  return `Clears ${
    sameDay
      ? `at ${formatTime(date)}`
      : formatLocaleDateTime(date, {
          weekday: "long",
          hour: "numeric",
          minute: "2-digit",
        })
  }`;
};

// The "Set a status" section of Settings → About Me: one emoji,
// up to 100 characters and when to clear it. Others see it next to the
// member's name through the presence channel.
export const CustomStatusSection: React.FC = () => {
  const emojiTheme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  // Starts on the user's skin tone; a change is saved for every picker
  const skinTonePicker = useSkinTonePicker();
  const { user, refreshUser } = useAuth();
  const [emoji, setEmoji] = useState<string>(DEFAULT_EMOJI);
  const [text, setText] = useState("");
  const [expiry, setExpiry] = useState<StatusExpiry>("never");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const focusStatus = !!(location.state as FocusStatusState | null)?.focusStatus;

  // Opened from the phone's You sheet (/user/settings/about#status), or
  // with Mod+Shift+Y, which puts the caret in the text as Slack does
  useEffect(() => {
    if (window.location.hash === "#status") {
      sectionRef.current?.scrollIntoView?.({ block: "start" });
    }
    if (focusStatus) textRef.current?.focus({ preventScroll: true });
  }, [location.key, focusStatus]);

  const current =
    user &&
    isStatusActive({
      emoji: user.status_emoji ?? null,
      text: user.status_text ?? null,
      expires_at: user.status_expires_at ?? null,
    })
      ? user
      : null;

  // Start from the current status, so editing it doesn't retype it
  useEffect(() => {
    if (!current) return;
    setEmoji(current.status_emoji || DEFAULT_EMOJI);
    setText(current.status_text || "");
  }, [current?.status_emoji, current?.status_text]);

  useEffect(() => {
    if (!pickerOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [pickerOpen]);

  const save = async (
    values: {
      status_emoji: string | null;
      status_text: string | null;
      status_expires_at: string | null;
    },
    message: string
  ) => {
    setSaving(true);
    setError(null);
    try {
      await usersService.update(values);
      await refreshUser();
      toast.success(message);
    } catch (err: unknown) {
      const maybeErr = err as { data?: { errors?: unknown }; message?: string };
      const errors = maybeErr.data?.errors;
      setError(
        Array.isArray(errors)
          ? errors.join(", ")
          : maybeErr.message || "Failed to save your status"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Say what you're up to, e.g. \"In a meeting\".");
      return;
    }
    save(
      {
        status_emoji: emoji,
        status_text: trimmed,
        status_expires_at: statusExpiresAt(expiry)?.toISOString() ?? null,
      },
      "Status set"
    );
  };

  const handleClear = async () => {
    await save(
      { status_emoji: null, status_text: null, status_expires_at: null },
      "Status cleared"
    );
    setEmoji(DEFAULT_EMOJI);
    setText("");
    setExpiry("never");
  };

  return (
    <section
      ref={sectionRef}
      id="status"
      aria-labelledby="custom-status-heading"
      className="mt-10 pt-6 border-t border-gray-200"
    >
      <h2
        id="custom-status-heading"
        className="text-lg font-semibold text-gray-900"
      >
        Set a status
      </h2>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        Let people know what you're up to. Your status shows next to your name
        in every organization.
      </p>

      {current && (
        <div
          className="flex items-center justify-between gap-3 mb-6 p-3 rounded-md bg-gray-50 border border-gray-200"
          data-testid="current-status"
        >
          <div className="min-w-0">
            <div className="text-sm text-gray-900 break-words">
              <span aria-hidden="true" className="mr-2">
                {current.status_emoji || DEFAULT_EMOJI}
              </span>
              <span className="sr-only">Your status: </span>
              {current.status_text}
            </div>
            <div className="text-xs text-gray-500 mt-0.5">
              {formatExpiry(current.status_expires_at)}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClear}
            disabled={saving}
            className="shrink-0 min-h-11 md:min-h-0 text-sm font-medium text-parletto-plum hover:underline disabled:opacity-50"
          >
            Clear status
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-6" aria-label="Suggested statuses" role="group">
        {PRESETS.map((preset) => (
          <button
            key={preset.text}
            type="button"
            onClick={() => {
              setEmoji(preset.emoji);
              setText(preset.text);
              setExpiry(preset.expiry);
              setError(null);
            }}
            className="px-3 py-1 min-h-11 md:min-h-0 rounded-full border border-gray-200 text-sm text-gray-700 hover:bg-gray-50"
          >
            <span aria-hidden="true" className="mr-1">
              {preset.emoji}
            </span>
            {preset.text}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label
            htmlFor="status_text"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            What's your status?
          </label>
          <div className="flex items-start gap-2">
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                onClick={() => setPickerOpen((open) => !open)}
                aria-label={`Status emoji: ${emoji}. Choose another`}
                aria-expanded={pickerOpen}
                className="h-10 w-10 max-md:h-11 max-md:w-11 flex items-center justify-center text-xl border border-gray-300 rounded-md hover:bg-gray-50"
              >
                {emoji}
              </button>
              {pickerOpen && (
                <div className="absolute top-full left-0 mt-2 z-50">
                  <EmojiPicker
                    theme={emojiTheme}
                    onEmojiClick={(data: EmojiClickData) => {
                      setEmoji(data.emoji);
                      setPickerOpen(false);
                    }}
                    autoFocusSearch={false}
                    {...skinTonePicker}
                    previewConfig={{ showPreview: false }}
                    width={350}
                    height={400}
                  />
                </div>
              )}
            </div>
            <div className="flex-1">
              <input
                ref={textRef}
                id="status_text"
                type="text"
                value={text}
                maxLength={STATUS_TEXT_MAX}
                onChange={(e) => setText(e.target.value)}
                placeholder="In a meeting"
                className={inputClassName}
                aria-describedby="status_text_count"
              />
              <p id="status_text_count" className="text-xs text-gray-500 mt-1">
                {text.length}/{STATUS_TEXT_MAX}
              </p>
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="status_expiry"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Clear after
          </label>
          <select
            id="status_expiry"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value as StatusExpiry)}
            className={selectClassName}
          >
            {STATUS_EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={saving || !user}
            className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-6 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Saving..." : "Save status"}
          </button>
        </div>
      </form>
    </section>
  );
};
