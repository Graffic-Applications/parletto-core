import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Plus } from "lucide-react";
import { channelDocumentsService } from "../../lib/services/channelDocuments";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import {
  isNotFoundError,
  reportChannelNotFound,
} from "../../lib/utils/channelAccess";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  formatFullDateTime,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";
import { Button, LoadingSpinner } from "../ui";
import {
  ChannelDocumentPanel,
  channelDocumentQueryKey,
} from "./ChannelDocumentPanel";
import { channelDocumentsQueryKey } from "./queryKeys";

interface ChannelDocsPanelProps {
  channelId: number;
  organizationId: number;
  // The document open under the tab (?doc=<id>), null for the list
  openDocumentId: number | null;
  onOpenDocument: (documentId: number | null) => void;
  // The comment thread to open in it (?comment=<id>)
  openThreadId?: number | null;
  // Archived, or previewed by someone who hasn't joined: shown, not edited
  readOnly?: boolean;
  readOnlyNote?: string;
  // The composer's Create → Document: make one at once, as New document
  // does, then onCreateRequestHandled (PCORE-913)
  createRequested?: boolean;
  onCreateRequestHandled?: () => void;
}

/**
 * The channel's Docs tab, like Slack's canvases in a channel: the list of
 * the channel's documents, oldest first, with New document; opening one
 * shows it (ChannelDocumentPanel) with a way back to the list. Members'
 * changes arrive as document_update events, which refetch the list.
 */
export const ChannelDocsPanel: React.FC<ChannelDocsPanelProps> = ({
  channelId,
  organizationId,
  openDocumentId,
  onOpenDocument,
  openThreadId = null,
  readOnly = false,
  readOnlyNote,
  createRequested = false,
  onCreateRequestHandled,
}) => {
  const queryClient = useQueryClient();
  const queryKey = channelDocumentsQueryKey(channelId);
  const [creating, setCreating] = useState(false);
  // The one just made here, which opens in the editor
  const [createdId, setCreatedId] = useState<number | null>(null);

  const {
    data: documents,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async () =>
      (await channelDocumentsService.list(channelId)).documents,
    enabled: !!channelId,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  useNotificationSubscription((data) => {
    if (data.type === "document_update" && data.channel_id === channelId)
      queryClient.invalidateQueries({ queryKey });
  });

  const create = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const { document } = await channelDocumentsService.create(
        channelId,
        "Untitled"
      );
      queryClient.setQueryData(
        channelDocumentQueryKey(channelId, document.id),
        document
      );
      queryClient.invalidateQueries({ queryKey });
      setCreatedId(document.id);
      onOpenDocument(document.id);
    } catch (error) {
      if (!reportChannelNotFound(error, channelId)) {
        toast.error(extractErrorMessage(error, "Couldn't make the document"));
      }
    } finally {
      setCreating(false);
    }
  };

  // Once per request, also when Strict Mode runs the effect twice
  const handledRequest = useRef(false);
  const createRef = useRef(create);
  createRef.current = create;
  useEffect(() => {
    if (!createRequested) {
      handledRequest.current = false;
      return;
    }
    if (handledRequest.current) return;
    handledRequest.current = true;
    onCreateRequestHandled?.();
    if (!readOnly) void createRef.current();
  }, [createRequested, onCreateRequestHandled, readOnly]);

  if (openDocumentId !== null) {
    return (
      <ChannelDocumentPanel
        key={openDocumentId}
        channelId={channelId}
        documentId={openDocumentId}
        organizationId={organizationId}
        onBack={() => onOpenDocument(null)}
        startInEditor={openDocumentId === createdId}
        readOnly={readOnly}
        readOnlyNote={readOnlyNote}
        openThreadId={openThreadId}
      />
    );
  }

  if (isLoading) {
    return <LoadingSpinner text="Loading docs..." />;
  }

  if (isError || !documents) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-600">Couldn't load the docs.</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-label="Docs"
      data-testid="channel-docs"
      className="flex-1 min-h-0 overflow-y-auto"
    >
      <div className="max-w-3xl mx-auto px-4 md:px-6 py-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">Docs</h2>
          {!readOnly && (
            <Button size="sm" onClick={create} disabled={creating}>
              <Plus className="w-4 h-4 mr-1" aria-hidden />
              New document
            </Button>
          )}
        </div>

        {readOnly && readOnlyNote && (
          <p role="status" className="text-sm text-gray-600">
            {readOnlyNote}
          </p>
        )}

        {documents.length === 0 ? (
          <div className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600">
            {readOnly
              ? "This channel has no docs."
              : "Keep notes, plans and links for everyone in this channel in docs."}
          </div>
        ) : (
          <ul
            aria-label="Channel docs"
            className="divide-y divide-gray-100 rounded-md border border-gray-200"
          >
            {documents.map((document) => (
              <li key={document.id}>
                <button
                  type="button"
                  onClick={() => onOpenDocument(document.id)}
                  className="w-full flex items-start gap-3 text-left px-3 py-3 min-h-11 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-parletto-plum"
                >
                  <FileText
                    className="w-5 h-5 mt-0.5 shrink-0 text-gray-500"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900">
                      {document.title}
                    </span>
                    <time
                      dateTime={document.updated_at}
                      title={formatFullDateTime(document.updated_at)}
                      className="block text-xs text-gray-500"
                    >
                      Last edited by{" "}
                      {document.last_edited_by?.name ?? "a former member"},{" "}
                      {formatRelativeTime(document.updated_at)}
                    </time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
