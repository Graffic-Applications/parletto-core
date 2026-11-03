import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Insights } from "../../types";
import { insightsService } from "../../lib/services/insights";
import { PageHeader } from "../layout/PageHeader";

const Stat: React.FC<{ label: string; value: string; detail?: string }> = ({
  label,
  value,
  detail,
}) => (
  <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-5 py-4">
    <dt className="text-sm text-gray-600">{label}</dt>
    <dd className="mt-1 text-2xl font-semibold text-gray-900">{value}</dd>
    {detail && <dd className="mt-1 text-xs text-gray-500">{detail}</dd>}
  </div>
);

// Organization settings → Insights (PCORE-256), for admins: for the last 7 or
// 30 days, who posted out of all members, how many messages, the busiest
// channels (quiet ones last, at 0) and who joined
export const OrganizationSettingsInsightsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [insights, setInsights] = useState<Insights | null>(null);
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setInsights(await insightsService.get());
      } catch (error) {
        console.error("Failed to load insights:", error);
        setLoadError("Failed to load insights. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [organizationId]);

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  const period = insights?.windows.find((w) => w.days === days);
  const memberCount = insights?.member_count ?? 0;
  const busiest = Math.max(1, ...(period?.top_channels ?? []).map((c) => c.messages));
  const activeShare =
    period && memberCount > 0
      ? `${Math.round((period.active_members / memberCount) * 100)}% of members posted`
      : undefined;

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Insights"
          description="See whether your team is using Parletto: who posted, how much, and which channels have gone quiet."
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

        {insights && period && (
          <>
            <div
              className="inline-flex rounded-lg border border-gray-200 bg-white p-1 mb-6"
              role="group"
              aria-label="Period"
            >
              {insights.windows.map((w) => (
                <button
                  key={w.days}
                  type="button"
                  aria-pressed={w.days === days}
                  onClick={() => setDays(w.days)}
                  className={`px-3 py-1.5 text-sm rounded-md ${
                    w.days === days
                      ? "bg-parletto-plum text-white"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  Last {w.days} days
                </button>
              ))}
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
              <Stat
                label="Active members"
                value={`${period.active_members} of ${memberCount}`}
                detail={activeShare}
              />
              <Stat
                label="Messages posted"
                value={period.messages.toLocaleString()}
              />
              <Stat
                label="New members"
                value={period.new_members.toLocaleString()}
              />
            </dl>

            <h2 className="text-lg font-semibold text-gray-900 mb-1">
              Top channels
            </h2>
            <p className="text-sm text-gray-500 mb-3">
              Messages per channel. Archived channels and direct messages
              aren't included.
            </p>
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
              {period.top_channels.length === 0 ? (
                <p className="px-6 py-4 text-sm text-gray-500">
                  No channels yet.
                </p>
              ) : (
                <ol className="divide-y divide-gray-200" aria-label="Top channels">
                  {period.top_channels.map((channel) => (
                    <li key={channel.id} className="px-6 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-gray-900 min-w-0 truncate">
                          {channel.private ? "🔒" : "#"}
                          {channel.name}
                        </span>
                        <span className="shrink-0 text-sm text-gray-600">
                          {channel.messages === 1
                            ? "1 message"
                            : `${channel.messages.toLocaleString()} messages`}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-gray-100" aria-hidden="true">
                        <div
                          className="h-1.5 rounded-full bg-parletto-plum/40"
                          style={{ width: `${(channel.messages / busiest) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
