import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ContentReport } from "../../types";
import {
  ContentReportStatus,
  contentReportsService,
} from "../../lib/services/contentReports";
import { organizationsService } from "../../lib/services/organizations";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { messagePath } from "../../lib/utils/messageLinks";
import { PageHeader } from "../layout/PageHeader";
import { Button, ConfirmDialog } from "../ui";

type PendingAction =
  | { kind: "delete"; report: ContentReport }
  | { kind: "remove"; report: ContentReport };

const where = (message: NonNullable<ContentReport["message"]>) =>
  message.channel_kind === "dm"
    ? "in a direct message"
    : `in ${message.channel_kind === "private_channel" ? "🔒" : "#"}${message.channel_name}`;

// Organization settings → Reports, for admins: the messages and people
// members reported, open or resolved, newest first. Admins delete the
// message or remove the member with the powers they already have, then mark
// the report resolved; deleting the message resolves it. New reports arrive
// as a toast (ContentReportNotifier), which refreshes this list.
export const OrganizationSettingsReportsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ContentReportStatus>("open");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [working, setWorking] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["contentReports", organizationId, status],
    queryFn: () => contentReportsService.list(status),
    enabled: !!organizationId,
  });
  const reports = data?.reports ?? [];

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["contentReports"] });

  const setReportStatus = async (
    report: ContentReport,
    next: ContentReportStatus
  ) => {
    try {
      await contentReportsService.setStatus(report.id, next);
      toast.success(next === "resolved" ? "Report resolved" : "Report reopened");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Couldn't update the report"));
    }
    await refresh();
  };

  const confirmPending = async () => {
    if (!pending || !organizationId) return;
    setWorking(true);
    try {
      if (pending.kind === "delete") {
        await contentReportsService.deleteMessage(pending.report.id);
        toast.success("Message deleted and report resolved");
      } else {
        await organizationsService.removeMember(
          Number(organizationId),
          pending.report.reported_user.id
        );
        toast.success(`Removed ${pending.report.reported_user.name}`);
      }
      setPending(null);
    } catch (error) {
      toast.error(
        extractErrorMessage(
          error,
          pending.kind === "delete"
            ? "Couldn't delete the message"
            : "Couldn't remove them"
        )
      );
    } finally {
      setWorking(false);
    }
    await refresh();
  };

  const tabClass = (tab: ContentReportStatus) =>
    `px-3 py-1.5 text-sm rounded-md cursor-pointer ${
      status === tab
        ? "bg-parletto-plum text-off-white"
        : "text-gray-700 hover:bg-gray-100"
    }`;

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Reports"
          description="Messages and people members reported to the organization's admins. The people reported aren't told."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        <div role="tablist" aria-label="Report status" className="mb-4 flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={status === "open"}
            className={tabClass("open")}
            onClick={() => setStatus("open")}
          >
            Open{data && status === "open" ? ` (${data.open_count})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={status === "resolved"}
            className={tabClass("resolved")}
            onClick={() => setStatus("resolved")}
          >
            Resolved
          </button>
        </div>

        {isError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            Failed to load the reports. Please try again.
          </div>
        )}

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          {isLoading ? (
            <p className="px-6 py-4 text-sm text-gray-600">Loading...</p>
          ) : reports.length === 0 && !isError ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              {status === "open" ? "No open reports." : "No resolved reports yet."}
            </p>
          ) : (
            <ul className="divide-y divide-gray-200" aria-label="Reports">
              {reports.map((report) => {
                const message = report.message;
                const reported = report.reported_user;
                return (
                  <li
                    key={report.id}
                    className="px-6 py-4"
                    data-report-id={report.id}
                  >
                    <p className="text-sm text-gray-900">
                      <strong>{report.reporter.name}</strong>{" "}
                      {message ? "reported a message from" : "reported"}{" "}
                      <strong>{reported.name}</strong>
                      {reported.role === null && (
                        <span className="text-gray-500"> (no longer a member)</span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {formatLocaleString(report.created_at)}
                      {report.resolved_by &&
                        report.resolved_at &&
                        ` · Resolved by ${report.resolved_by.name}, ${formatLocaleString(report.resolved_at)}`}
                    </p>
                    {report.reason && (
                      <p className="mt-2 text-sm text-gray-700 whitespace-pre-wrap break-words">
                        <span className="font-medium">Reason:</span> {report.reason}
                      </p>
                    )}
                    {message && (
                      <blockquote className="mt-2 border-l-4 border-gray-300 pl-3 text-sm text-gray-700 break-words">
                        <p className="whitespace-pre-wrap">
                          {message.excerpt || "(no text)"}
                        </p>
                        <footer className="text-xs text-gray-500 mt-1">
                          {where(message)} · {formatLocaleString(message.created_at)}
                          {message.deleted && " · Deleted"}
                          {!message.deleted && message.channel_kind !== "dm" && organizationId && (
                            <>
                              {" · "}
                              <Link
                                className="text-parletto-plum hover:underline"
                                to={messagePath(
                                  organizationId,
                                  message.channel_id,
                                  message.id,
                                  message.thread_root_id
                                )}
                              >
                                View message
                              </Link>
                            </>
                          )}
                        </footer>
                      </blockquote>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {message && !message.deleted && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setPending({ kind: "delete", report })}
                        >
                          Delete message
                        </Button>
                      )}
                      {reported.role !== null && reported.role !== "owner" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPending({ kind: "remove", report })}
                        >
                          Remove from organization
                        </Button>
                      )}
                      {report.status === "open" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void setReportStatus(report, "resolved")}
                        >
                          Mark resolved
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void setReportStatus(report, "open")}
                        >
                          Reopen
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={pending !== null}
        onClose={() => setPending(null)}
        variant="danger"
        title={
          pending?.kind === "delete"
            ? "Delete this message?"
            : `Remove ${pending?.report.reported_user.name ?? ""} from the organization?`
        }
        description={
          pending?.kind === "delete"
            ? "It is deleted for everyone, and the report is marked resolved."
            : "They lose access to every channel and DM here. Mark the report resolved afterwards."
        }
        confirmText={pending?.kind === "delete" ? "Delete message" : "Remove"}
        onConfirm={() => void confirmPending()}
        isLoading={working}
      />
    </div>
  );
};
