import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import type { DocumentCommentThread } from "../../types";
import type { DocumentAnchor } from "../../lib/utils/documentAnchors";
import { documentCommentsService } from "../../lib/services/documentComments";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  formatFullDateTime,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";
import { cn } from "../../lib/utils/cn";
import { Button, LoadingSpinner } from "../ui";

const BODY_MAX_LENGTH = 4000;
// Phones get 44px rows for every button
const TAP = "max-md:min-h-11";

interface DocumentCommentsPanelProps {
  channelId: number;
  documentId: number;
  threads: DocumentCommentThread[] | undefined;
  isLoading: boolean;
  // Archived, or previewed by someone who hasn't joined: read only
  readOnly: boolean;
  showResolved: boolean;
  onShowResolvedChange: (show: boolean) => void;
  activeThreadId: number | null;
  onActivate: (threadId: number | null) => void;
  // The selection being commented on, from the Comment button
  draft: DocumentAnchor | null;
  onDraftDone: () => void;
  // Refetch after a change of the user's own (others' come over the cable)
  onChanged: () => void;
}

/**
 * The comments on an open document, newest first, as in Google Docs: the
 * quote each thread is anchored to ("Original text changed" once it's
 * gone), its comments, Reply, Resolve or Reopen, and Delete on one's own.
 * A new comment starts from text selected in the document (draft). The
 * side panel on a computer, the sheet on a phone.
 */
export const DocumentCommentsPanel: React.FC<DocumentCommentsPanelProps> = ({
  channelId,
  documentId,
  threads,
  isLoading,
  readOnly,
  showResolved,
  onShowResolvedChange,
  activeThreadId,
  onActivate,
  draft,
  onDraftDone,
  onChanged,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);

  // The active thread scrolls into view, e.g. from a click on its highlight
  useEffect(() => {
    if (activeThreadId === null) return;
    listRef.current
      ?.querySelector(`[data-thread-card="${activeThreadId}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeThreadId, threads]);

  return (
    <div className="flex flex-col gap-3 min-h-0" data-testid="document-comments">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">Comments</h3>
        <label className={cn("flex items-center gap-2 text-sm text-gray-600", TAP)}>
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(event) => onShowResolvedChange(event.target.checked)}
            className="h-4 w-4"
          />
          Show resolved
        </label>
      </div>

      {draft && !readOnly && (
        <NewCommentForm
          channelId={channelId}
          documentId={documentId}
          draft={draft}
          onDone={(threadId) => {
            onDraftDone();
            if (threadId) {
              onChanged();
              onActivate(threadId);
            }
          }}
        />
      )}

      <div ref={listRef} className="flex flex-col gap-3">
        {isLoading ? (
          <LoadingSpinner text="Loading comments..." />
        ) : !threads?.length ? (
          !draft && (
            <p className="text-sm text-gray-500" data-testid="document-comments-empty">
              {readOnly
                ? "No comments yet."
                : "No comments yet. Select text in the document to comment on it."}
            </p>
          )
        ) : (
          threads.map((thread) => (
            <ThreadCard
              key={thread.id}
              channelId={channelId}
              documentId={documentId}
              thread={thread}
              readOnly={readOnly}
              active={thread.id === activeThreadId}
              onActivate={() => onActivate(thread.id)}
              onChanged={onChanged}
            />
          ))
        )}
      </div>
    </div>
  );
};

const NewCommentForm: React.FC<{
  channelId: number;
  documentId: number;
  draft: DocumentAnchor;
  onDone: (threadId?: number) => void;
}> = ({ channelId, documentId, draft, onDone }) => {
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);

  const post = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!body.trim() || posting) return;
    setPosting(true);
    try {
      const { thread } = await documentCommentsService.create(
        channelId,
        documentId,
        draft,
        body.trim()
      );
      onDone(thread.id);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Couldn't post the comment"));
      setPosting(false);
    }
  };

  return (
    <form
      onSubmit={post}
      data-testid="new-document-comment"
      className="flex flex-col gap-2 rounded-md border border-yellow-300 bg-yellow-50/60 p-3"
    >
      <Quote text={draft.quoted_text} />
      <label htmlFor={`new-comment-${documentId}`} className="sr-only">
        Comment
      </label>
      <textarea
        id={`new-comment-${documentId}`}
        autoFocus
        value={body}
        maxLength={BODY_MAX_LENGTH}
        rows={3}
        placeholder="Add a comment. @Full Name mentions someone."
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) post(event);
          if (event.key === "Escape") onDone();
        }}
        className="w-full rounded border border-gray-300 bg-white p-2 text-base md:text-sm text-gray-900"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" className={TAP} onClick={() => onDone()}>
          Cancel
        </Button>
        <Button type="submit" size="sm" className={TAP} disabled={!body.trim() || posting}>
          {posting ? "Posting..." : "Comment"}
        </Button>
      </div>
    </form>
  );
};

const Quote: React.FC<{ text: string; changed?: boolean }> = ({ text, changed }) => (
  <div className="flex flex-col gap-1">
    {changed && (
      <span
        className="self-start rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600"
        data-testid="comment-text-changed"
      >
        Original text changed
      </span>
    )}
    <blockquote
      className={cn(
        "border-l-4 pl-2 text-sm italic text-gray-700 line-clamp-3 break-words",
        changed ? "border-gray-300 line-through decoration-gray-400" : "border-yellow-400"
      )}
    >
      {text}
    </blockquote>
  </div>
);

const ThreadCard: React.FC<{
  channelId: number;
  documentId: number;
  thread: DocumentCommentThread;
  readOnly: boolean;
  active: boolean;
  onActivate: () => void;
  onChanged: () => void;
}> = ({ channelId, documentId, thread, readOnly, active, onActivate, onChanged }) => {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      toast.error(extractErrorMessage(error, failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reply.trim() || busy) return;
    const sent = await run(
      () => documentCommentsService.reply(channelId, documentId, thread.id, reply.trim()),
      "Couldn't post the reply"
    );
    if (sent) setReply("");
  };

  const toggleResolved = () =>
    run(
      () => documentCommentsService.setResolved(channelId, documentId, thread.id, !thread.resolved),
      thread.resolved ? "Couldn't reopen the thread" : "Couldn't resolve the thread"
    );

  return (
    <article
      data-thread-card={thread.id}
      data-testid="document-comment-thread"
      aria-label={`Comment on “${thread.quoted_text.slice(0, 40)}”`}
      onClick={onActivate}
      className={cn(
        "flex flex-col gap-2 rounded-md border bg-white p-3 cursor-pointer",
        active ? "border-yellow-400 ring-2 ring-yellow-200" : "border-gray-200",
        thread.resolved && "opacity-75"
      )}
    >
      <Quote text={thread.quoted_text} changed={!thread.anchored} />
      <ol className="flex flex-col gap-2">
        {thread.comments.map((comment) => (
          <li key={comment.id} className="flex flex-col" data-testid="document-comment">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-900 truncate">
                {comment.author?.name ?? "A former member"}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <time
                  className="text-xs text-gray-500"
                  dateTime={comment.created_at}
                  title={formatFullDateTime(comment.created_at)}
                >
                  {formatRelativeTime(comment.created_at)}
                </time>
                {comment.can_delete && !readOnly && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn("h-7 w-7 p-0", TAP, "max-md:w-11")}
                    aria-label="Delete comment"
                    title="Delete comment"
                    disabled={busy}
                    onClick={(event) => {
                      event.stopPropagation();
                      run(
                        () =>
                          documentCommentsService.deleteComment(
                            channelId,
                            documentId,
                            thread.id,
                            comment.id
                          ),
                        "Couldn't delete the comment"
                      );
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden />
                  </Button>
                )}
              </span>
            </div>
            <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{comment.body}</p>
          </li>
        ))}
      </ol>
      {thread.resolved && (
        <p className="text-xs text-gray-500">
          Resolved{thread.resolved_by ? ` by ${thread.resolved_by.name}` : ""}
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-col gap-2" onClick={(event) => event.stopPropagation()}>
          {active && !thread.resolved && (
            <form onSubmit={sendReply} className="flex flex-col gap-2">
              <label htmlFor={`reply-${thread.id}`} className="sr-only">
                Reply
              </label>
              <textarea
                id={`reply-${thread.id}`}
                value={reply}
                maxLength={BODY_MAX_LENGTH}
                rows={2}
                placeholder="Reply"
                onChange={(event) => setReply(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) sendReply(event);
                }}
                className="w-full rounded border border-gray-300 p-2 text-base md:text-sm text-gray-900"
              />
              {reply.trim() && (
                <Button type="submit" size="sm" className={cn("self-end", TAP)} disabled={busy}>
                  Reply
                </Button>
              )}
            </form>
          )}
          <Button
            variant="ghost"
            size="sm"
            className={cn("self-start -ml-2", TAP)}
            disabled={busy}
            onClick={toggleResolved}
          >
            {thread.resolved ? (
              <RotateCcw className="w-4 h-4 mr-1" aria-hidden />
            ) : (
              <Check className="w-4 h-4 mr-1" aria-hidden />
            )}
            {thread.resolved ? "Reopen" : "Resolve"}
          </Button>
        </div>
      )}
    </article>
  );
};
