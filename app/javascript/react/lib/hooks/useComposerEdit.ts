import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Message } from "../../types";
import type { TrixEditorElement } from "../types/trix";
import { messagesService } from "../services/messages";
import {
  dismissUnresolvedMentions,
  showUnresolvedMentions,
} from "../unresolvedMentions";
import { setSendButtonEditing } from "../utils/trixToolbarIcons";
import type { SubmitOverrides } from "./useMessageSubmission";

// The phone layout, as for the long-press message sheet (Message.tsx)
const PHONE_LAYOUT_QUERY = "(max-width: 639.98px)";

/**
 * On a phone, editing a message loads it into the conversation's composer,
 * as in Slack, instead of opening the edit dialog over the messages
 * (PCORE-764). The desktop keeps the dialog.
 */
export const editsInComposer = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(PHONE_LAYOUT_QUERY).matches;

export interface ComposerEdit {
  message: Message;
  /** The message as saved */
  onSaved: (message: Message) => void;
}

export type ComposerScope = "channel" | "thread";

/** A channel's composer, or a thread's (by its root message) */
export const composerKey = (scope: ComposerScope, id: number) =>
  `${scope}:${id}`;

const composers = new Map<string, (edit: ComposerEdit) => void>();

/**
 * Hands the message to the composer under `key`. False when no composer is
 * open there, so the caller opens the edit dialog instead.
 */
export function startComposerEdit(key: string, edit: ComposerEdit): boolean {
  const open = composers.get(key);
  if (!open) return false;
  open(edit);
  return true;
}

interface UseComposerEditOptions {
  /** null: this composer takes no edits (archived channel, no conversation) */
  key: string | null;
  channelId: number;
  formRef: React.RefObject<HTMLFormElement | null>;
}

type SubmitForm = (overrides?: SubmitOverrides) => Promise<void>;

export interface UseComposerEditReturn {
  /** The message being edited, null while composing */
  editing: Message | null;
  /**
   * Saves the composer's content as the message's new content, through the
   * composer's useMessageSubmission (which needs the draft, so comes later)
   */
  saveEdit: (submitForm: SubmitForm) => Promise<void>;
  /** Leaves the edit; the draft comes back */
  cancelEdit: () => void;
}

/**
 * The composer's "Editing message" mode. While a message is being edited
 * the composer pauses its draft (pass `editing` to useDraft as a null key):
 * pausing writes out what was typed, and resuming loads it back, so the
 * edit's text is never saved as a draft.
 */
export function useComposerEdit({
  key,
  channelId,
  formRef,
}: UseComposerEditOptions): UseComposerEditReturn {
  const [edit, setEdit] = useState<ComposerEdit | null>(null);
  const editing = edit?.message ?? null;

  useEffect(() => {
    if (!key) return;
    composers.set(key, setEdit);
    return () => {
      if (composers.get(key) === setEdit) composers.delete(key);
      // An edit belongs to its conversation
      setEdit(null);
    };
  }, [key]);

  // Runs after useDraft has paused (effects clean up before they run again),
  // so the draft is saved before the message replaces it
  const editingId = editing?.id;
  const contentRef = useRef("");
  contentRef.current = editing?.content ?? "";
  useEffect(() => {
    if (editingId === undefined) return;
    const editor = formRef.current?.querySelector(
      "trix-editor"
    ) as TrixEditorElement | null;
    if (!editor) return;
    const load = () => {
      const trix = editor.editor;
      if (!trix) return;
      trix.loadHTML(contentRef.current);
      const length = trix.getDocument().getLength?.() ?? 0;
      // The length counts Trix's trailing newline. Focus first: a range set
      // on an unfocused editor leaves the caret at the start
      const end = Math.max(length - 1, 0);
      editor.focus();
      trix.setSelectedRange([end, end]);
    };
    if (editor.editor) load();
    else editor.addEventListener("trix-initialize", load, { once: true });
    return () => editor.removeEventListener("trix-initialize", load);
  }, [editingId, formRef]);

  // The send button saves: a check mark, named "Save"
  useEffect(() => {
    const sendButton = formRef.current?.querySelector<HTMLButtonElement>(
      "[data-trix-send-button]"
    );
    if (sendButton) setSendButtonEditing(sendButton, editingId !== undefined);
  }, [editingId, formRef]);

  const editRef = useRef(edit);
  editRef.current = edit;

  const saveEdit = useCallback(async (submitForm: SubmitForm) => {
    const current = editRef.current;
    if (!current) return;
    const trix = formRef.current?.querySelector<TrixEditorElement>(
      "trix-editor"
    )?.editor;
    const doc = trix?.getDocument();
    if (
      doc &&
      doc.toString().trim() === "" &&
      (doc.getAttachments?.().length ?? 0) === 0
    ) {
      toast.error("Message content cannot be empty");
      return;
    }
    await submitForm({
      onSubmit: async (content) => {
        dismissUnresolvedMentions();
        const response = await messagesService.update(
          channelId,
          current.message.id,
          { content }
        );
        if (!response.success || !response.message) {
          return { success: false };
        }
        current.onSaved(response.message);
        showUnresolvedMentions(
          response.message.id,
          response.unresolved_mentions
        );
        return { success: true };
      },
      onSuccess: () => setEdit(null),
      editedFrom: current.message.content,
    });
  }, [channelId, formRef]);

  const cancelEdit = useCallback(() => setEdit(null), []);

  return { editing, saveEdit, cancelEdit };
}
