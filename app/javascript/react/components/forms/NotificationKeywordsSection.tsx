import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import {
  NOTIFICATION_KEYWORDS_MAX,
  NOTIFICATION_KEYWORD_MAX_LENGTH,
  NotificationKeyword,
  notificationKeywordsService,
} from "../../lib/services/notificationKeywords";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

/**
 * Notification keywords (PCORE-253): words that notify the user like an
 * @mention when someone writes them in a channel the user is in. The
 * signed-in user's list is kept in step so messages highlight them at once.
 */
export const NotificationKeywordsSection: React.FC = () => {
  const { setUser } = useAuth();
  const [keywords, setKeywords] = useState<NotificationKeyword[] | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    notificationKeywordsService
      .list()
      .then((response) => {
        if (!cancelled) setKeywords(response.notification_keywords);
      })
      .catch(() => {
        if (!cancelled) setKeywords([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const store = (next: NotificationKeyword[]) => {
    const sorted = [...next].sort((a, b) => a.keyword.localeCompare(b.keyword));
    setKeywords(sorted);
    setUser((current) =>
      current
        ? { ...current, notification_keywords: sorted.map((k) => k.keyword) }
        : current
    );
  };

  const atLimit = (keywords?.length ?? 0) >= NOTIFICATION_KEYWORDS_MAX;

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const keyword = draft.trim();
    if (!keyword || !keywords || atLimit) return;

    setSaving(true);
    setError(null);
    try {
      const response = await notificationKeywordsService.create(keyword);
      store([...keywords, response.notification_keyword]);
      setDraft("");
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't add the keyword."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (keyword: NotificationKeyword) => {
    if (!keywords) return;
    try {
      await notificationKeywordsService.destroy(keyword.id);
      store(keywords.filter((k) => k.id !== keyword.id));
    } catch {
      toast.error("Couldn't remove the keyword. Please try again.");
    }
  };

  return (
    <section
      aria-labelledby="notification-keywords-heading"
      className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
    >
      <h3
        id="notification-keywords-heading"
        className="text-lg font-semibold text-gray-900 mb-2"
      >
        Keywords
      </h3>
      <p className="text-sm text-gray-600 mb-4">
        Messages with these words notify you like an @mention, in channels
        you haven't muted. Whole words only, upper or lower case.
      </p>

      <form onSubmit={add} className="flex flex-wrap items-start gap-2">
        <label htmlFor="notification_keyword" className="sr-only">
          New keyword
        </label>
        <input
          id="notification_keyword"
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          maxLength={NOTIFICATION_KEYWORD_MAX_LENGTH}
          placeholder="deploy, your nickname…"
          disabled={!keywords || atLimit || saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "notification_keyword_error" : undefined}
          className="flex-1 min-w-[12rem] rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-parletto-plum disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!keywords || atLimit || saving || !draft.trim()}
          className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
        >
          Add keyword
        </button>
      </form>
      {error && (
        <p
          id="notification_keyword_error"
          role="alert"
          className="text-sm text-error mt-2"
        >
          {error}
        </p>
      )}

      {keywords && keywords.length > 0 && (
        <ul aria-label="Your keywords" className="flex flex-wrap gap-2 mt-4">
          {keywords.map((keyword) => (
            <li
              key={keyword.id}
              className="inline-flex items-center gap-1 rounded-full bg-gray-100 pl-3 pr-1 py-1 text-sm text-gray-800"
            >
              <span>{keyword.keyword}</span>
              <button
                type="button"
                onClick={() => remove(keyword)}
                aria-label={`Remove keyword ${keyword.keyword}`}
                className="rounded-full p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {keywords && (
        <p className="text-xs text-gray-500 mt-3">
          {atLimit
            ? `You have the most keywords you can add (${NOTIFICATION_KEYWORDS_MAX}). Remove one to add another.`
            : `${keywords.length} of ${NOTIFICATION_KEYWORDS_MAX} keywords`}
        </p>
      )}
    </section>
  );
};
