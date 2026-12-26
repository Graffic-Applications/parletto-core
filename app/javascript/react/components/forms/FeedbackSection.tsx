import React, { useCallback, useEffect, useState } from "react";
import { FeedbackItem } from "../../types";
import { feedbackService } from "../../lib/services/feedback";
import { formatRelativeTime, formatLocaleString } from "../../lib/utils/dateFormatting";

// Settings → Server health, below the checks: what people sent with "Send
// feedback" anywhere on the server, newest first, 50 at a time. Read only.
export const FeedbackSection: React.FC = () => {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async (nextPage: number) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await feedbackService.list(nextPage);
      setItems((current) =>
        nextPage === 1 ? data.feedback : [...current, ...data.feedback]
      );
      setPage(nextPage);
      setHasMore(data.has_more);
    } catch (error) {
      console.error("Failed to load feedback:", error);
      setLoadError("Failed to load the feedback. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(1);
  }, [load]);

  return (
    <section aria-labelledby="feedback-heading" className="mt-8">
      <h2
        id="feedback-heading"
        className="text-lg font-semibold text-gray-900 mb-1"
      >
        Feedback
      </h2>
      <p className="text-sm text-gray-600 mb-4">
        What people sent with Send feedback in their account menu, with the
        page they were on and their app version.
      </p>

      {loadError && (
        <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
          {loadError}
        </div>
      )}

      {items.length === 0 && !loading && !loadError ? (
        <p className="text-sm text-gray-500">No feedback yet.</p>
      ) : (
        <ul
          className="bg-white rounded-lg shadow-sm border border-gray-200 divide-y divide-gray-200"
          aria-label="Feedback"
        >
          {items.map((item) => (
            <li key={item.id} className="px-5 py-3">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-medium text-gray-900">
                  {item.user.name}
                </span>
                <span className="text-gray-500">{item.user.email}</span>
                {item.organization && (
                  <span className="text-gray-500">
                    in {item.organization.name}
                  </span>
                )}
                <time
                  dateTime={item.created_at}
                  title={formatLocaleString(item.created_at)}
                  className="text-gray-500"
                >
                  {formatRelativeTime(item.created_at)}
                </time>
              </div>
              <p className="mt-1 text-sm text-gray-900 whitespace-pre-wrap break-words">
                {item.body}
              </p>
              <div className="mt-1 text-xs text-gray-500 break-all">
                {item.page_url && (
                  <a
                    href={item.page_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {item.page_url}
                  </a>
                )}
                {item.app_version && (
                  <span className={item.page_url ? "ml-2" : undefined}>
                    v{item.app_version}
                    {item.revision ? ` (${item.revision})` : ""}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {loading && (
        <div className="mt-3 text-sm text-gray-600">Loading feedback...</div>
      )}
      {hasMore && !loading && (
        <button
          type="button"
          onClick={() => load(page + 1)}
          className="mt-3 px-3 py-1.5 text-sm rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
        >
          Show older feedback
        </button>
      )}
    </section>
  );
};
