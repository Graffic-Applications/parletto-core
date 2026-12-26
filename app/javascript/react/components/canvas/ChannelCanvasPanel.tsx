import React, { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { History, Pencil } from "lucide-react";
import { ApiError } from "../../lib/api";
import { channelCanvasService } from "../../lib/services/channelCanvas";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import {
  isNotFoundError,
  reportChannelNotFound,
} from "../../lib/utils/channelAccess";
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
import type { ChannelCanvas } from "../../types";
import { TrixEditor } from "../editor";
import { Button, LoadingSpinner } from "../ui";
import { copyToClipboard } from "../../lib/utils/clipboard";
import { ChannelCanvasHistoryDialog } from "./ChannelCanvasHistoryDialog";

export const channelCanvasQueryKey = (channelId: number) => [
  "channelCanvas",
  channelId,
];

interface ChannelCanvasPanelProps {
  channelId: number;
  organizationId: number;
  // Archived, or previewed by someone who hasn't joined: shown, not edited
  readOnly?: boolean;
  readOnlyNote?: string;
}

// The text of an edit that lost to someone else's save, kept for the user
// to copy into the new version
interface UnsavedEdit {
  text: string;
  html: string;
}

/**
 * The channel's Canvas tab: one shared document any member can edit, one
 * save at a time. A save names the version the edit started from; if
 * someone saved since, the server answers 409 and the user reloads the new
 * version, keeping their own text to copy. Other members' saves arrive as
 * canvas_update events with only the version, which offer a reload.
 */
export const ChannelCanvasPanel: React.FC<ChannelCanvasPanelProps> = ({
  channelId,
  organizationId,
  readOnly = false,
  readOnlyNote,
}) => {
  const queryClient = useQueryClient();
  const queryKey = channelCanvasQueryKey(channelId);
  const formRef = useRef<HTMLFormElement | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);

  const {
    data: canvas,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async () => (await channelCanvasService.get(channelId)).canvas,
    enabled: !!channelId,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  // The version being edited, null while just reading
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  // The newer version someone saved, from the server's 409
  const [conflict, setConflict] = useState<{
    latest: ChannelCanvas;
    mine: UnsavedEdit;
  } | null>(null);
  const [unsaved, setUnsaved] = useState<UnsavedEdit | null>(null);
  // The newest version announced over the cable
  const [announcedVersion, setAnnouncedVersion] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);

  useNotificationSubscription((data) => {
    if (
      data.type === "canvas_update" &&
      data.channel_id === channelId &&
      typeof data.version === "number"
    )
      setAnnouncedVersion((current) => Math.max(current, data.version as number));
  });

  const editing = editingVersion !== null;
  const shownVersion = editing ? editingVersion : (canvas?.version ?? 0);
  const newerVersionSaved = !conflict && announcedVersion > shownVersion;

  const reload = async () => {
    await refetch();
  };

  // From the latest version, so an edit doesn't start out of date
  const startEditing = async () => {
    const { data: latest } = await refetch();
    if (!latest) return;
    setUnsaved(null);
    setEditingVersion(latest.version);
  };

  const stopEditing = () => {
    setEditingVersion(null);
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
      const response = await channelCanvasService.save(
        channelId,
        trimmedHtml,
        editingVersion
      );
      queryClient.setQueryData(queryKey, response.canvas);
      toast.success("Canvas saved");
      stopEditing();
    } catch (error) {
      unmarkSending(editorElement);
      if (error instanceof ApiError && error.status === 409) {
        const latest = (error.data as { canvas?: ChannelCanvas } | undefined)
          ?.canvas;
        if (latest) {
          // Trix's own text keeps the line breaks
          const text = editorElement
            ? content
            : (parseHtmlInert(trimmedHtml).textContent ?? "").trim();
          setConflict({ latest, mine: { text, html: trimmedHtml } });
          return;
        }
      }
      if (!reportChannelNotFound(error, channelId)) {
        toast.error(extractErrorMessage(error, "Couldn't save the canvas"));
      }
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

  if (isLoading) {
    return <LoadingSpinner text="Loading canvas..." />;
  }

  if (isError || !canvas) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-600">Couldn't load the canvas.</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const isEmpty = canvas.version === 0;
  const lastEdited =
    canvas.updated_at &&
    `Last edited by ${canvas.last_edited_by?.name ?? "a former member"}, ${formatRelativeTime(canvas.updated_at)}`;

  return (
    <section
      aria-label="Canvas"
      data-testid="channel-canvas"
      className="flex-1 min-h-0 overflow-y-auto"
    >
      <div className="max-w-3xl mx-auto px-4 md:px-6 py-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-500" data-testid="canvas-last-edited">
            {lastEdited ? (
              <time
                dateTime={canvas.updated_at ?? undefined}
                title={formatFullDateTime(canvas.updated_at!)}
              >
                {lastEdited}
              </time>
            ) : (
              "No one has written in this canvas yet"
            )}
          </p>
          {!editing && (
            <div className="flex items-center gap-2">
              {!isEmpty && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setHistoryOpen(true)}
                >
                  <History className="w-4 h-4 mr-1" aria-hidden />
                  History
                </Button>
              )}
              {!readOnly && (
                <Button
                  ref={editButtonRef}
                  variant="outline"
                  size="sm"
                  onClick={startEditing}
                >
                  <Pencil className="w-4 h-4 mr-1" aria-hidden />
                  Edit canvas
                </Button>
              )}
            </div>
          )}
        </div>

        {readOnly && readOnlyNote && (
          <p role="status" className="text-sm text-gray-600">
            {readOnlyNote}
          </p>
        )}

        {newerVersionSaved && (
          <div
            role="status"
            data-testid="canvas-update-hint"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
          >
            <span>
              {editing
                ? "Someone else saved a newer version. Saving yours will ask you to reload."
                : "Someone saved a newer version of this canvas."}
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
            data-testid="canvas-conflict"
            className="flex flex-col gap-2 rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900"
          >
            <span>
              {conflict.latest.last_edited_by?.name ?? "Someone"} saved this
              canvas while you were editing, so yours wasn't saved. Reload to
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
            data-testid="canvas-unsaved-copy"
            className="flex flex-col gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2"
          >
            <label
              htmlFor={`canvas-unsaved-${channelId}`}
              className="text-sm font-medium text-gray-700"
            >
              Your unsaved text
            </label>
            <textarea
              id={`canvas-unsaved-${channelId}`}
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
              inputId={`channel_canvas_${channelId}`}
              // The name buildTrimmedSubmission reads the HTML from
              inputName="message[content]"
              placeholder="Write notes, plans or links for this channel…"
              ariaLabel="Canvas"
              initialContent={trixEditableHtml(canvas.body)}
              autoFocus
              uploadUrl={`/organizations/${organizationId}/files`}
              deleteUrl={`/organizations/${organizationId}/files/__BLOB_ID__`}
              showSendButton={false}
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
              <Button type="submit" size="sm" disabled={saving || !!conflict}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          </form>
        ) : isEmpty ? (
          <div className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600">
            {readOnly
              ? "This channel has no canvas."
              : "Keep notes, plans and links for everyone in this channel here."}
          </div>
        ) : (
          <div
            data-testid="canvas-body"
            className="prose prose-sm max-w-none"
            dangerouslySetInnerHTML={{ __html: canvas.body }}
          />
        )}
      </div>

      <ChannelCanvasHistoryDialog
        channelId={channelId}
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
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
