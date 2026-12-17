import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AnalyticsDay, OrganizationAnalytics } from "../../types";
import { analyticsService } from "../../lib/services/analytics";
import { PageHeader } from "../layout/PageHeader";
import { formatFileSize } from "./FilesPage";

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

// One color per kind of conversation, in a fixed order, with its own dark step
const SERIES: { key: "public" | "private" | "dms"; label: string; color: string }[] = [
  { key: "public", label: "Public channels", color: "bg-[#2a78d6] dark:bg-[#3987e5]" },
  { key: "private", label: "Private channels", color: "bg-[#eb6834] dark:bg-[#d95926]" },
  { key: "dms", label: "Direct messages", color: "bg-[#1baf7a] dark:bg-[#199e70]" },
];

const dayTotal = (day: AnalyticsDay) => day.public + day.private + day.dms;

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

// "Dec 17", for the UTC day the server counted
const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

// Stacked bars, one per day, oldest on the left; a tooltip for the hovered
// day and the same numbers as a table for screen readers and on request
const MessagesChart: React.FC<{ days: AnalyticsDay[] }> = ({ days }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const busiest = Math.max(1, ...days.map(dayTotal));
  const totals = SERIES.map((s) => days.reduce((sum, d) => sum + d[s.key], 0));
  const active = hovered === null ? null : days[hovered];

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-5 py-4 mb-8">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 mb-4 text-sm text-gray-600" aria-label="Legend">
        {SERIES.map((s, i) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={`inline-block h-2.5 w-2.5 rounded-sm ${s.color}`} aria-hidden="true" />
            {s.label}
            <span className="text-gray-900 font-medium">{totals[i].toLocaleString()}</span>
          </li>
        ))}
      </ul>

      <div className="relative" aria-hidden="true">
        <div className="h-5 mb-1 text-xs text-gray-600">
          {active && (
            <span>
              <span className="font-medium text-gray-900">{dayLabel(active.date)}</span>
              {" · "}
              {SERIES.map((s) => `${s.label}: ${active[s.key].toLocaleString()}`).join(" · ")}
            </span>
          )}
        </div>
        <div
          className="flex items-end gap-[2px] h-40 border-b border-gray-200"
          onMouseLeave={() => setHovered(null)}
        >
          {days.map((day, i) => {
            const total = dayTotal(day);
            return (
              <div
                key={day.date}
                className={`flex-1 h-full flex items-end ${hovered === i ? "bg-gray-100" : ""}`}
                onMouseEnter={() => setHovered(i)}
                data-testid="analytics-day"
              >
                <div
                  className="w-full flex flex-col-reverse gap-[2px] rounded-t-[4px] overflow-hidden"
                  style={{ height: `${(total / busiest) * 100}%` }}
                >
                  {SERIES.map((s) =>
                    day[s.key] > 0 ? (
                      <div
                        key={s.key}
                        className={s.color}
                        style={{ flexGrow: day[s.key], flexBasis: 0, minHeight: 1 }}
                      />
                    ) : null
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex justify-between mt-1 text-xs text-gray-500">
          <span>{days.length > 0 && dayLabel(days[0].date)}</span>
          <span>{days.length > 0 && dayLabel(days[days.length - 1].date)}</span>
        </div>
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-gray-600">Show as a table</summary>
        <table className="mt-2 w-full text-left text-sm" aria-label="Messages per day">
          <thead className="text-gray-600">
            <tr>
              <th className="py-1 font-medium">Day (UTC)</th>
              {SERIES.map((s) => (
                <th key={s.key} className="py-1 font-medium text-right">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-gray-900">
            {days.map((day) => (
              <tr key={day.date} className="border-t border-gray-100">
                <td className="py-1">{day.date}</td>
                {SERIES.map((s) => (
                  <td key={s.key} className="py-1 text-right">
                    {day[s.key].toLocaleString()}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
};

// Organization settings → Analytics, for admins: how many members were
// active, messages per day by kind of conversation, the busiest channels
// and the files shared. Counts only, never what anyone wrote.
export const OrganizationSettingsAnalyticsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState<OrganizationAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setAnalytics(await analyticsService.get());
      } catch (error) {
        console.error("Failed to load analytics:", error);
        setLoadError("Failed to load analytics. Please try again.");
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

  const members = analytics?.members;
  const activeStat = (days: string, label: string) => {
    const count = members?.active[days] ?? 0;
    const total = members?.total ?? 0;
    return (
      <Stat
        label={label}
        value={`${count.toLocaleString()} of ${total.toLocaleString()}`}
        detail={total > 0 ? `${Math.round((count / total) * 100)}% posted or read` : undefined}
      />
    );
  };
  const busiest = Math.max(1, ...(analytics?.top_channels ?? []).map((c) => c.messages));

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Analytics"
          description="How your team uses Parletto: who's active, how much gets said and where. Counts only, never what anyone wrote."
          onBack={() => {
            navigate(organizationId ? `/organizations/${organizationId}/settings` : "/");
          }}
          backAriaLabel="Back to organization"
        />

        {loadError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            {loadError}
          </div>
        )}

        {analytics && members && (
          <>
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Members</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8" aria-label="Members">
              <Stat
                label="Members"
                value={members.total.toLocaleString()}
                detail={`${(members.new["30"] ?? 0).toLocaleString()} joined in the last 30 days`}
              />
              {activeStat("1", "Active today")}
              {activeStat("7", "Active in 7 days")}
              {activeStat("30", "Active in 30 days")}
            </dl>

            <h2 className="text-lg font-semibold text-gray-900 mb-1">Messages per day</h2>
            <p className="text-sm text-gray-500 mb-3">
              The last {analytics.days} days, in UTC. Direct messages are only ever a total.
            </p>
            <MessagesChart days={analytics.messages_per_day} />

            <h2 className="text-lg font-semibold text-gray-900 mb-1">Top channels</h2>
            <p className="text-sm text-gray-500 mb-3">
              Messages per channel in the last {analytics.days} days. Private channels are listed
              only if you're in them.
            </p>
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
              {analytics.top_channels.length === 0 ? (
                <p className="px-6 py-4 text-sm text-gray-500">No messages in channels yet.</p>
              ) : (
                <ol className="divide-y divide-gray-200" aria-label="Top channels">
                  {analytics.top_channels.map((channel) => (
                    <li key={channel.id} className="px-6 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-gray-900 min-w-0 truncate">
                          {channel.private ? "🔒" : "#"}
                          {channel.name}
                        </span>
                        <span className="shrink-0 text-sm text-gray-600">
                          {plural(channel.messages, "message", "messages")}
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

            <h2 className="text-lg font-semibold text-gray-900 mb-3">Files</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8" aria-label="Files">
              <Stat
                label="Files shared"
                value={analytics.files.shared.toLocaleString()}
                detail={`${analytics.files.shared_recent.toLocaleString()} in the last ${analytics.days} days`}
              />
              <Stat
                label="Storage used"
                value={formatFileSize(analytics.files.bytes)}
                detail="Files in messages, each counted once"
              />
            </dl>
          </>
        )}
      </div>
    </div>
  );
};
