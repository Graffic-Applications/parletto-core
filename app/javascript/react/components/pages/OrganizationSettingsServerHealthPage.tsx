import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ServerHealth, ServerHealthStatus } from "../../types";
import { serverHealthService } from "../../lib/services/serverHealth";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { PageHeader } from "../layout/PageHeader";
import { FeedbackSection } from "../forms/FeedbackSection";

const DOT: Record<ServerHealthStatus, { className: string; label: string }> = {
  ok: { className: "bg-green-500", label: "OK" },
  warn: { className: "bg-amber-500", label: "Warning" },
  fail: { className: "bg-red-500", label: "Failed" },
};

// "Checked just now" for the first minute, then "Checked 5 minutes ago"
const checkedLabel = (checkedAt: string, now: number) =>
  now - new Date(checkedAt).getTime() < 60_000
    ? "Checked just now"
    : `Checked ${formatRelativeTime(checkedAt)}`;

// Organization settings → Server health, for server admins:
// bin/rails parletto:doctor's checks, one row each with a green, amber or red
// dot and, for a warning or failure, a link to the docs on fixing it, then
// the feedback people sent
export const OrganizationSettingsServerHealthPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (refresh: boolean) => {
    setLoadError(null);
    try {
      setHealth(await serverHealthService.get(refresh));
      setNow(Date.now());
    } catch (error) {
      console.error("Failed to load server health:", error);
      setLoadError("Failed to run the checks. Please try again.");
    }
  }, []);

  useEffect(() => {
    load(false).finally(() => setLoading(false));
  }, [organizationId, load]);

  // Keeps "Checked 5 minutes ago" current
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const runAgain = async () => {
    setRunning(true);
    await load(true);
    setRunning(false);
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Running checks...</div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Server health"
          description="The checks bin/rails parletto:doctor runs: email, notifications, storage, backups, the database, background jobs and whether a newer version is out."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        {loadError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            {loadError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          {health ? (
            <div className="text-sm text-gray-600">
              <span className="font-medium text-gray-900">
                Parletto v{health.version}
                {health.revision ? ` (${health.revision})` : ""}
              </span>
              <span className="mx-2" aria-hidden="true">
                ·
              </span>
              <span>{checkedLabel(health.checked_at, now)}</span>
            </div>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={runAgain}
            disabled={running}
            className="px-3 py-1.5 text-sm rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {running ? "Running checks..." : "Run checks again"}
          </button>
        </div>

        {health && (
          <ul
            className="bg-white rounded-lg shadow-sm border border-gray-200 divide-y divide-gray-200"
            aria-label="Checks"
          >
            {health.checks.map((check, index) => (
              <li
                key={`${check.name}-${index}`}
                className="px-5 py-3 flex items-start gap-3"
              >
                <span
                  role="img"
                  aria-label={DOT[check.status].label}
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[check.status].className}`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-gray-900">
                    {check.name}
                  </div>
                  <p className="text-sm text-gray-600 break-words">
                    {check.message}
                  </p>
                  {check.status !== "ok" && check.docs_url && (
                    <a
                      href={check.docs_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-block text-sm text-parletto-plum hover:underline"
                    >
                      How to fix
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <FeedbackSection />
      </div>
    </div>
  );
};
