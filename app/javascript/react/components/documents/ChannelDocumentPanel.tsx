import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, History, MessageSquare, Pencil, Trash2 } from "lucide-react";
import { ApiError } from "../../lib/api";
import { channelDocumentsService } from "../../lib/services/channelDocuments";
import { documentCommentsService } from "../../lib/services/documentComments";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import type { DocumentAnchor } from "../../lib/utils/documentAnchors";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { isNotFoundError } from "../../lib/utils/channelAccess";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { parseHtmlInert } from "../../lib/utils/inertHtml";
import { trixEditableHtml } from "../../lib/utils/trixEditableHtml";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "../../lib/utils/messageSubmission";
import {
  formatFullDateTime,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";
import {
  markSending,
  unmarkSending,
} from "../../lib/utils/trixAttachmentDelete";
import type { TrixEditorElement } from "../../lib/types/trix";
import type { ChannelDocument } from "../../types";
import { TrixEditor } from "../editor";
import { Button, ConfirmDialog, Input, LoadingSpinner } from "../ui";
import { copyToClipboard } from "../../lib/utils/clipboard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { ChannelDocumentHistoryDialog } from "./ChannelDocumentHistoryDialog";
import { DocumentBody } from "./DocumentBody";
import { DocumentCommentsPanel } from "./DocumentCommentsPanel";
import { channelDocumentsQueryKey } from "./queryKeys";

export const channelDocumentQueryKey = (
  channelId: number,
  documentId: number
) => ["channelDocument", channelId, documentId];

export const documentCommentsQueryKey = (
  channelId: number,
  documentId: number
) => ["documentComments", channelId, documentId];

const TITLE_MAX_LENGTH = 120;
// The comments are a side panel from here up, a sheet below
const DESKTOP_QUERY = "(min-width: 768px)";

interface ChannelDocumentPanelProps {
  channelId: number;
  documentId: number;
  organizationId: number;
  // Back to the Docs list
  onBack: () => void;
  // Just made with New document: straight into editing it
  startInEditor?: boolean;
  // Archived, or previewed by someone who hasn't joined: shown, not edited
  readOnly?: boolean;
  readOnlyNote?: string;
  // The comment thread to open (?comment=<id>, from a notification's link)
  openThreadId?: number | null;
}

// The text of an edit that lost to someone else's save, kept for the user
// to copy into the new version
interface UnsavedEdit {
  text: string;
  html: string;
}

/**
 * One of the channel's documents, opened from the Docs tab: a title and a
 * shared body any member can edit, one save at a time. A save names the
 * version the edit started from; if someone saved since, the server answers
 * 409 and the user reloads the new version, keeping their own text to copy.
 * Other members' saves arrive as document_update events with only the
 * version, which offer a reload.
 */
export const ChannelDocumentPanel: React.FC<ChannelDocumentPanelProps> = ({
  channelId,
  documentId,
  organizationId,
  onBack,
  startInEditor = false,
  readOnly = false,
  readOnlyNote,
  openThreadId = null,
}) => {
  const queryClient = useQueryClient();
  const queryKey = channelDocumentQueryKey(channelId, documentId);
  const formRef = useRef<HTMLFormElement | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);

  const {
    data: document,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async () =>
      (await channelDocumentsService.get(channelId, documentId)).document,
    enabled: !!channelId && !!documentId,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  // The version being edited, null while just reading. A new document opens
  // in the editor at version 1, the one it was made at.
  const [editingVersion, setEditingVersion] = useState<number | null>(
    startInEditor && !readOnly ? 1 : null
  );
  // The title field's text while editing; a new one's from the answer that
  // made it, which ChannelDocsPanel puts in the cache
  const [title, setTitle] = useState<string | null>(() =>
    startInEditor
      ? (queryClient.getQueryData<ChannelDocument>(queryKey)?.title ?? null)
      : null
  );
  const [saving, setSaving] = useState(false);
  // The newer version someone saved, from the server's 409
  const [conflict, setConflict] = useState<{
    latest: ChannelDocument;
    mine: UnsavedEdit;
  } | null>(null);
  const [unsaved, setUnsaved] = useState<UnsavedEdit | null>(null);
  // The newest version announced over the cable
  const [announcedVersion, setAnnouncedVersion] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Someone else deleted it while it was open
  const [deletedElsewhere, setDeletedElsewhere] = useState(false);

  // Comments: the side panel on a computer, a sheet on a phone
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(
    openThreadId
  );
  const [showResolved, setShowResolved] = useState(false);
  const [draft, setDraft] = useState<DocumentAnchor | null>(null);
  const [commentsSheetOpen, setCommentsSheetOpen] = useState(
    activeThreadId !== null
  );
  const commentsQueryKey = documentCommentsQueryKey(channelId, documentId);
  const { data: threads, isLoading: commentsLoading } = useQuery({
    // The anchors move with each version
    queryKey: [...commentsQueryKey, showResolved, document?.version ?? 0],
    queryFn: async () =>
      (await documentCommentsService.list(channelId, documentId, showResolved))
        .threads,
    enabled: !!document,
  });
  const refetchComments = () =>
    queryClient.invalidateQueries({ queryKey: commentsQueryKey });

  const openThread = (threadId: number | null) => {
    setActiveThreadId(threadId);
    if (threadId !== null && !isDesktop) setCommentsSheetOpen(true);
  };
  // A notification's link to another thread of the open document
  useEffect(() => {
    if (openThreadId === null) return;
    setActiveThreadId(openThreadId);
    if (!isDesktop) setCommentsSheetOpen(true);
  }, [openThreadId]);
  const startComment = (anchor: DocumentAnchor) => {
    setDraft(anchor);
    setActiveThreadId(null);
    if (!isDesktop) setCommentsSheetOpen(true);
  };

  useNotificationSubscription((data) => {
    if (
      data.type === "document_comment" &&
      data.channel_id === channelId &&
      data.document_id === documentId
    ) {
      refetchComments();
      return;
    }
    if (
      data.type !== "document_update" ||
      data.channel_id !== channelId ||
      data.document_id !== documentId
    )
      return;
    if (data.deleted === true) setDeletedElsewhere(true);
    else if (typeof data.version === "number")
      setAnnouncedVersion((current) => Math.max(current, data.version as number));
  });

  const editing = editingVersion !== null;
  const shownVersion = editing ? editingVersion : (document?.version ?? 0);
  const newerVersionSaved =
    !conflict && !deletedElsewhere && announcedVersion > shownVersion;
  // The title field starts from the document's, once it has loaded
  const titleText = title ?? document?.title ?? "";

  const reload = async () => {
    await refetch();
  };

  // From the latest version, so an edit doesn't start out of date
  const startEditing = async () => {
    const { data: latest } = await refetch();
    if (!latest) return;
    setUnsaved(null);
    setTitle(latest.title);
    setEditingVersion(latest.version);
  };

  const stopEditing = () => {
    setEditingVersion(null);
    setTitle(null);
    setConflict(null);
    // Back on the button that opened the editor
    requestAnimationFrame(() => editButtonRef.current?.focus());
  };

  const trixEditor = () =>
    formRef.current?.querySelector<TrixEditorElement>("trix-editor") ?? null;

  const save = async () => {
    const form = formRef.current;
    if (!form || editingVersion === null || saving) return;
    setSaving(true);
    // The last keystrokes reach Trix's hidden input on the next frame
    await waitForEditorSync();
    const editorElement = trixEditor();
    const { trimmedHtml, content, hasPendingUploads } = buildTrimmedSubmission({
      form,
      contentElement: editorElement,
    });
    if (hasPendingUploads) {
      setSaving(false);
      toast.info(PENDING_UPLOAD_MESSAGE, { id: "pending-upload" });
      return;
    }

    markSending(editorElement);
    try {
      const response = await channelDocumentsService.save(
        channelId,
        documentId,
        // An emptied title keeps the one it had
        { title: titleText.trim() || document?.title || "Untitled", body: trimmedHtml },
        editingVersion
      );
      queryClient.setQueryData(queryKey, response.document);
      queryClient.invalidateQueries({
        queryKey: channelDocumentsQueryKey(channelId),
      });
      toast.success("Document saved");
      stopEditing();
    } catch (error) {
      unmarkSending(editorElement);
      if (error instanceof ApiError && error.status === 409) {
        const latest = (
          error.data as { document?: ChannelDocument } | undefined
        )?.document;
        if (latest) {
          // Trix's own text keeps the line breaks
          const text = editorElement
            ? content
            : (parseHtmlInert(trimmedHtml).textContent ?? "").trim();
          setConflict({ latest, mine: { text, html: trimmedHtml } });
          return;
        }
      }
      toast.error(extractErrorMessage(error, "Couldn't save the document"));
    } finally {
      setSaving(false);
    }
  };

  // Shows the version that won, keeping the user's text to copy from
  const reloadAfterConflict = () => {
    if (!conflict) return;
    queryClient.setQueryData(queryKey, conflict.latest);
    setUnsaved(conflict.mine);
    stopEditing();
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await channelDocumentsService.delete(channelId, documentId);
      queryClient.invalidateQueries({
        queryKey: channelDocumentsQueryKey(channelId),
      });
      toast.success("Document deleted");
      setConfirmingDelete(false);
      onBack();
    } catch (error) {
      toast.error(extractErrorMessage(error, "Couldn't delete the document"));
    } finally {
      setDeleting(false);
    }
  };

  if (isLoading) {
    return <LoadingSpinner text="Loading document..." />;
  }

  if (isError || !document) {
    const gone = isNotFoundError(error);
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-600">
          {gone ? "This document was deleted." : "Couldn't load the document."}
        </p>
        <div className="flex gap-2">
          {!gone && (
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onBack}>
            All docs
          </Button>
        </div>
      </div>
    );
  }

  const isEmpty = !document.body;
  const showComments = !editing;
  const commentsPanel = (
    <DocumentCommentsPanel
      channelId={channelId}
      documentId={documentId}
      threads={threads}
      isLoading={commentsLoading}
      readOnly={readOnly || deletedElsewhere}
      showResolved={showResolved}
      onShowResolvedChange={setShowResolved}
      activeThreadId={activeThreadId}
      onActivate={openThread}
      draft={draft}
      onDraftDone={() => setDraft(null)}
      onChanged={refetchComments}
    />
  );
  const openCount = threads?.filter((thread) => !thread.resolved).length ?? 0;
  const lastEdited = `Last edited by ${document.last_edited_by?.name ?? "a former member"}, ${formatRelativeTime(document.updated_at)}`;

  return (
    <section
      aria-label={document.title}
      data-testid="channel-document"
      className="flex-1 min-h-0 flex"
    >
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 md:px-6 py-4 flex flex-col gap-3">
          {!editing && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start -ml-2"
              onClick={onBack}
              data-phone-back
            >
              <ArrowLeft className="w-4 h-4 mr-1" aria-hidden />
              All docs
            </Button>
          )}
          {editing ? (
            <div>
              <label htmlFor={`document-title-${documentId}`} className="sr-only">
                Title
              </label>
              <Input
                id={`document-title-${documentId}`}
                value={titleText}
                maxLength={TITLE_MAX_LENGTH}
                placeholder="Title"
                autoFocus={startInEditor}
                onFocus={(event) => startInEditor && event.target.select()}
                onChange={(event) => setTitle(event.target.value)}
                className="text-lg md:text-lg font-semibold"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-2">
              {/* A phone has the buttons on a row of their own under it */}
              <div className="min-w-0 flex-1 basis-full md:basis-0">
                <h2
                  className="text-lg font-semibold text-gray-900 break-words"
                  data-testid="document-title"
                >
                  {document.title}
                </h2>
                <p
                  className="text-sm text-gray-500"
                  data-testid="document-last-edited"
                >
                  <time
                    dateTime={document.updated_at}
                    title={formatFullDateTime(document.updated_at)}
                  >
                    {lastEdited}
                  </time>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isDesktop && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCommentsSheetOpen(true)}
                    data-testid="document-comments-open"
                  >
                    <MessageSquare className="w-4 h-4 mr-1" aria-hidden />
                    Comments{openCount > 0 ? ` (${openCount})` : ""}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setHistoryOpen(true)}
                >
                  <History className="w-4 h-4 mr-1" aria-hidden />
                  History
                </Button>
                {!readOnly && document.can_delete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <Trash2 className="w-4 h-4 mr-1" aria-hidden />
                    Delete
                  </Button>
                )}
                {!readOnly && !deletedElsewhere && (
                  <Button
                    ref={editButtonRef}
                    variant="outline"
                    size="sm"
                    onClick={startEditing}
                  >
                    <Pencil className="w-4 h-4 mr-1" aria-hidden />
                    Edit
                  </Button>
                )}
              </div>
            </div>
          )}

          {deletedElsewhere && (
            <div
              role="alert"
              data-testid="document-deleted"
              className="rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900"
            >
              Someone deleted this document.
              {editing && " Your text stays here to copy, but it can't be saved."}
            </div>
          )}

          {readOnly && readOnlyNote && (
            <p role="status" className="text-sm text-gray-600">
              {readOnlyNote}
            </p>
          )}

          {newerVersionSaved && (
            <div
              role="status"
              data-testid="document-update-hint"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
            >
              <span>
                {editing
                  ? "Someone else saved a newer version. Saving yours will ask you to reload."
                  : "Someone saved a newer version of this document."}
              </span>
              {!editing && (
                <Button variant="outline" size="sm" onClick={reload}>
                  Reload
                </Button>
              )}
            </div>
          )}

          {conflict && (
            <div
              role="alert"
              data-testid="document-conflict"
              className="flex flex-col gap-2 rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900"
            >
              <span>
                {conflict.latest.last_edited_by?.name ?? "Someone"} saved this
                document while you were editing, so yours wasn't saved. Reload to
                see their version; your text stays here to copy.
              </span>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={reloadAfterConflict}>
                  Reload
                </Button>
                <CopyTextButton text={conflict.mine.text} html={conflict.mine.html} />
              </div>
            </div>
          )}

          {unsaved && !editing && (
            <div
              data-testid="document-unsaved-copy"
              className="flex flex-col gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2"
            >
              <label
                htmlFor={`document-unsaved-${documentId}`}
                className="text-sm font-medium text-gray-700"
              >
                Your unsaved text
              </label>
              <textarea
                id={`document-unsaved-${documentId}`}
                readOnly
                value={unsaved.text}
                rows={Math.min(8, Math.max(3, unsaved.text.split("\n").length))}
                className="w-full rounded border border-gray-200 bg-white p-2 text-sm text-gray-800"
              />
              <div className="flex flex-wrap gap-2">
                <CopyTextButton text={unsaved.text} html={unsaved.html} />
                <Button variant="ghost" size="sm" onClick={() => setUnsaved(null)}>
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {editing ? (
            <form
              ref={formRef}
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <TrixEditor
                inputId={`channel_document_${documentId}`}
                // The name buildTrimmedSubmission reads the HTML from
                inputName="message[content]"
                placeholder="Write notes, plans or links for this channel…"
                ariaLabel="Document"
                initialContent={trixEditableHtml(document.body ?? "")}
                // A new document's title takes the focus first
                autoFocus={!startInEditor}
                uploadUrl={`/organizations/${organizationId}/files`}
                deleteUrl={`/organizations/${organizationId}/files/__BLOB_ID__`}
                showSendButton={false}
                // The setting is for messages, as Slack's
                emoticons={false}
                className="chat-trix-editor min-h-48"
              />
              <div className="flex gap-2 justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={stopEditing}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving || !!conflict || deletedElsewhere}
                >
                  {saving ? "Saving..." : "Save"}
                </Button>
              </div>
            </form>
          ) : isEmpty ? (
            <div className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600">
              {readOnly
                ? "This document is empty."
                : "Nothing here yet. Edit it to write notes, plans or links for the channel."}
            </div>
          ) : (
            <DocumentBody
              html={document.body ?? ""}
              threads={threads ?? []}
              activeThreadId={activeThreadId}
              onSelectThread={openThread}
              onComment={readOnly || deletedElsewhere ? undefined : startComment}
            />
          )}
        </div>
      </div>

      {showComments && isDesktop && (
        <aside
          aria-label="Comments"
          className="w-80 shrink-0 overflow-y-auto border-l border-gray-200 p-4"
        >
          {commentsPanel}
        </aside>
      )}
      {showComments && !isDesktop && (
        <Dialog open={commentsSheetOpen} onOpenChange={setCommentsSheetOpen}>
          <DialogContent fullScreenOnPhone className="sm:max-w-md">
            <DialogTitle className="pr-8 truncate">{document.title}</DialogTitle>
            <DialogDescription className="sr-only">
              Comments on this document
            </DialogDescription>
            <div className={PHONE_DIALOG_BODY}>{commentsPanel}</div>
          </DialogContent>
        </Dialog>
      )}

      <ChannelDocumentHistoryDialog
        channelId={channelId}
        documentId={documentId}
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />
      <ConfirmDialog
        isOpen={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        variant="danger"
        title="Delete this document?"
        description={`"${document.title}" and its history will be deleted for everyone in the channel.`}
        confirmText="Delete"
        onConfirm={remove}
        isLoading={deleting}
      />
    </section>
  );
};

// Copies the text, and the HTML where the browser allows it, so it pastes
// back into Trix with its formatting. The Android app's WebView refuses
// both, so the text alone goes through copyToClipboard's fallback there.
const CopyTextButton: React.FC<{ text: string; html: string }> = ({
  text,
  html,
}) => {
  const copyRich = async () => {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
      return false;
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return true;
    } catch {
      return false;
    }
  };

  const copy = async () => {
    try {
      if (!(await copyRich())) await copyToClipboard(text);
      toast.success("Your text was copied");
    } catch {
      toast.error("Couldn't copy: select the text and copy it instead");
    }
  };

  return (
    <Button variant="outline" size="sm" onClick={copy}>
      Copy my text
    </Button>
  );
};
