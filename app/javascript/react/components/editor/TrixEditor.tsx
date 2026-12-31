import React, { useContext, useRef } from "react";
import { createPortal } from "react-dom";
import {
  useMentionAutocomplete,
  useSlashCommandAutocomplete,
  useTrixAutoResize,
  useTrixEditor,
  useTrixFileUpload,
  useTrixMarkdownShortcuts,
  useTrixMobileKeyboard,
  useTrixRichContent,
  useTrixShortcuts,
  useTrixToolbar,
} from "../../lib/hooks";
import type { TrixEditorElement } from "../../lib/types/trix";
import {
  MentionAutocompleteDropdown,
  mentionOptionId,
} from "../messages/MentionAutocompleteDropdown";
import { UploadProgress } from "./UploadProgress";
import { PolicyNotice } from "../ui/PolicyNotice";
import {
  AttachMenu,
  prefersAttachMenu,
  type ComposerCreateActions,
} from "./AttachMenu";
import { VoiceRecordButton, VoiceRecordingBar } from "./VoiceRecorder";
import { useVoiceRecorder } from "../../lib/hooks/useVoiceRecorder";
import { voiceRecordingSupported } from "../../lib/utils/voiceClip";
import { VideoRecordButton, VideoRecorderDialog } from "./VideoRecorder";
import { useVideoRecorder } from "../../lib/hooks/useVideoRecorder";
import { videoRecordingSupported } from "../../lib/utils/videoClip";
import { ChannelMentionKeywordsContext } from "../../contexts/ChannelMentionKeywordsContext";
import { isMobileDevice } from "../../lib/utils/browser_detection";
import { useEmojiAutocomplete } from "../../lib/hooks/useEmojiAutocomplete";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import { EMOJI_BUTTON_SELECTOR } from "../../lib/utils/trixToolbarIcons";
import { FORMAT_MENU_QUERY } from "../../lib/utils/trixFormatMenu";
import { ComposerEmojiPicker } from "./ComposerEmojiPicker";
import {
  SLASH_COMMANDS,
  type SlashCommand,
} from "../../lib/utils/slashCommands";

// Stable option ids for the command list
const SLASH_COMMAND_IDS: string[] = SLASH_COMMANDS.map((command) => command.name);

interface TrixEditorProps {
  inputId: string;
  inputName: string;
  placeholder?: string;
  /**
   * Accessible name for the editor (e.g. "Message #General"). The placeholder
   * disappears once text is typed, so it is only the fallback.
   */
  ariaLabel?: string;
  initialContent?: string;
  autoFocus?: boolean;
  channelId?: number;
  disabled?: boolean;
  /**
   * URL used for file uploads (same as trix_file_upload_controller uploadUrl).
   */
  uploadUrl: string;
  /**
   * URL template used for deleting attachments, with __BLOB_ID__ placeholder.
   */
  deleteUrl: string;
  /**
   * Optional URL for mention autocomplete member lookup.
   */
  mentionMembersUrl?: string;
  /**
   * If true, injects the send button template into the toolbar.
   * If not provided, defaults to showing on mobile devices only.
   */
  showSendButton?: boolean;
  /**
   * Optional data attributes for the underlying trix-editor element.
   * (e.g. data-testid or other hooks for tests and styling).
   */
  trixEditorDataAttributes?: Record<string, string>;
  className?: string;
  /**
   * Callback when Enter key is pressed (without Shift) to submit the form.
   */
  onSubmit?: () => void;
  /**
   * Slash commands suggested when "/" starts the message. The
   * form that owns the editor runs them on submit.
   */
  slashCommands?: SlashCommand[];
  /**
   * The composer's own buttons (Create poll, Send later), shown at the end
   * of the toolbar row and sized like its buttons.
   */
  toolbarActions?: React.ReactNode;
  /**
   * Show the mic button, which records a voice clip and sends it as an
   * attachment. Hidden where the browser can't record.
   */
  voiceClips?: boolean;
  /**
   * Show the camera button, which records a video clip and sends it as an
   * attachment. Hidden where the browser can't record video.
   */
  videoClips?: boolean;
  /**
   * Turn typed emoticons into emoji (":) " → "🙂 "), as the user's setting
   * says. On for message composers; off for documents.
   */
  emoticons?: boolean;
  /**
   * The attach menu's Create group: Poll, Remind me, Document (PCORE-913).
   * With any of these, or a recorder, the attach button opens the menu with
   * a mouse too.
   */
  createActions?: ComposerCreateActions;
}

export const TrixEditor: React.FC<TrixEditorProps> = ({
  inputId,
  inputName,
  placeholder,
  ariaLabel,
  initialContent,
  autoFocus,
  channelId,
  disabled = false,
  uploadUrl,
  deleteUrl,
  mentionMembersUrl,
  showSendButton,
  trixEditorDataAttributes,
  className,
  onSubmit,
  slashCommands,
  toolbarActions,
  voiceClips = false,
  videoClips = false,
  emoticons = true,
  createActions,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canRecord] = React.useState(voiceRecordingSupported);
  const showVoiceClips = voiceClips && canRecord && !disabled;
  const [canRecordVideo] = React.useState(videoRecordingSupported);
  const showVideoClips = videoClips && canRecordVideo && !disabled;
  // On touch devices the attach menu offers it: a phone's toolbar row has no
  // room for another button
  const [videoClipInAttachMenu] = React.useState(prefersAttachMenu);

  // Automatically show send button on mobile if not explicitly set
  const isMobile = isMobileDevice();
  const shouldShowSendButton =
    showSendButton !== undefined ? showSendButton : isMobile;

  const { editorRef, loadContent } = useTrixEditor({
    containerRef,
    enabled: !disabled,
    initialContent,
    autoFocus,
  });

  // Ensure trix-editor loads initial content when provided
  React.useEffect(() => {
    if (initialContent) {
      loadContent(initialContent);
    }
  }, [initialContent, loadContent]);

  // Toolbar customisation and send button injection
  const { actionsSlot } = useTrixToolbar({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    sendButtonTemplateSelector: shouldShowSendButton
      ? "[data-trix-send-button-template]"
      : "", // no-op if not showing
    withActionsSlot:
      !!toolbarActions ||
      showVoiceClips ||
      (showVideoClips && !videoClipInAttachMenu),
    withEmojiButton: !disabled,
  });

  // File uploads
  const uploadState = useTrixFileUpload({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    uploadUrl,
    deleteUrl,
    scope: inputId,
  });

  // Keyboard GIFs and stickers, pasted and dropped images: into the uploads
  useTrixRichContent({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    disabled,
  });

  // On touch devices the attach button opens a menu (Photos & videos,
  // Camera, File) instead of Trix's plain file dialog, which on Android is
  // the Files app. With a mouse it opens one too where there is more than
  // the dialog to offer (Upload from your computer, the recorders, Create),
  // as Slack's "+" does (PCORE-913). Trix opens its dialog on mousedown, so
  // that is stopped too.
  const hasCreateActions =
    !!createActions &&
    Object.values(createActions).some((action) => action !== undefined);
  const desktopAttachMenu =
    !disabled && (showVoiceClips || showVideoClips || hasCreateActions);
  const desktopAttachMenuRef = useRef(desktopAttachMenu);
  desktopAttachMenuRef.current = desktopAttachMenu;
  const [attachMenuOpen, setAttachMenuOpen] = React.useState(false);
  const [attachMenuDesktop, setAttachMenuDesktop] = React.useState(false);
  const [attachButton, setAttachButton] = React.useState<HTMLElement | null>(
    null
  );
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || disabled) return;
    const attachButtonOf = (event: Event) =>
      prefersAttachMenu() || desktopAttachMenuRef.current
        ? (event.target as Element | null)?.closest?.<HTMLElement>(
            ".trix-button--icon-attach"
          )
        : null;
    const handleMouseDown = (event: Event) => {
      if (!attachButtonOf(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const handleClick = (event: Event) => {
      const button = attachButtonOf(event);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      setAttachButton(button);
      setAttachMenuDesktop(!prefersAttachMenu());
      setAttachMenuOpen((open) => !open);
    };
    container.addEventListener("mousedown", handleMouseDown, true);
    container.addEventListener("click", handleClick, true);
    return () => {
      container.removeEventListener("mousedown", handleMouseDown, true);
      container.removeEventListener("click", handleClick, true);
    };
  }, [disabled]);
  // Trix keeps its buttons out of the tab order; an attach button with a
  // menu joins it, so Tab reaches the menu. The toolbar is set up once the
  // actions slot is in. A phone's toolbar is the format menu's to order.
  React.useEffect(() => {
    if (!desktopAttachMenu || !actionsSlot || videoClipInAttachMenu) return;
    const button = containerRef.current?.querySelector<HTMLElement>(
      ".trix-button--icon-attach"
    );
    if (!button) return;
    button.tabIndex = 0;
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    setAttachButton(button);
    return () => {
      button.tabIndex = -1;
      button.removeAttribute("aria-haspopup");
      button.removeAttribute("aria-expanded");
    };
  }, [desktopAttachMenu, actionsSlot, videoClipInAttachMenu]);
  React.useEffect(() => {
    if (!attachButton) return;
    attachButton.setAttribute("aria-haspopup", "menu");
    attachButton.setAttribute("aria-expanded", String(attachMenuOpen));
  }, [attachButton, attachMenuOpen]);
  const insertPickedFiles = React.useCallback(
    (files: File[]) => {
      const editorElement = editorRef.current as TrixEditorElement | null;
      // The menu took focus; the user goes on typing in the editor, after
      // the files
      editorElement?.focus();
      editorElement?.editor?.insertFiles?.(files);
    },
    [editorRef]
  );
  // Cmd/Ctrl+U: the menu's Upload from your computer (File on a phone), the
  // plain multi-file chooser. Its input is mounted while the menu is closed.
  const openFileChooser = React.useCallback(() => {
    setAttachMenuOpen(false);
    containerRef.current
      ?.querySelector<HTMLInputElement>(
        "input[data-attach-input='upload'], input[data-attach-input='file']"
      )
      ?.click();
  }, []);

  // The emoji button opens the picker, which inserts at the caret the
  // editor had when the button was pressed. The button keeps the editor's
  // focus on mousedown, as Trix's own buttons do. On a phone the editor lets
  // go of it, so the keyboard makes way for the picker.
  const [emojiPickerOpen, setEmojiPickerOpen] = React.useState(false);
  const [emojiButton, setEmojiButton] = React.useState<HTMLElement | null>(
    null
  );
  const emojiRangeRef = useRef<[number, number] | null>(null);
  const [onPhone, setOnPhone] = React.useState(false);
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || disabled) return;
    const emojiButtonOf = (event: Event) =>
      (event.target as Element | null)?.closest?.<HTMLElement>(
        EMOJI_BUTTON_SELECTOR
      );
    const handleMouseDown = (event: Event) => {
      if (emojiButtonOf(event)) event.preventDefault();
    };
    const handleClick = (event: Event) => {
      const button = emojiButtonOf(event);
      if (!button) return;
      event.preventDefault();
      const editorElement = editorRef.current as TrixEditorElement | null;
      const range = editorElement?.editor?.getSelectedRange();
      if (range) emojiRangeRef.current = [range[0], range[1]];
      const phone =
        typeof window.matchMedia === "function" &&
        window.matchMedia(FORMAT_MENU_QUERY).matches;
      setOnPhone(phone);
      if (phone) editorElement?.blur();
      setEmojiButton(button);
      setEmojiPickerOpen((open) => !open);
    };
    container.addEventListener("mousedown", handleMouseDown, true);
    container.addEventListener("click", handleClick, true);
    return () => {
      container.removeEventListener("mousedown", handleMouseDown, true);
      container.removeEventListener("click", handleClick, true);
    };
  }, [disabled, editorRef]);
  const insertPickedEmoji = React.useCallback(
    (emoji: string) => {
      setEmojiPickerOpen(false);
      const editorElement = editorRef.current as TrixEditorElement | null;
      const editor = editorElement?.editor;
      if (!editorElement || !editor) return;
      // Focus first: a range set on a blurred editor snaps the caret back
      editorElement.focus();
      if (emojiRangeRef.current) editor.setSelectedRange(emojiRangeRef.current);
      editor.insertString(emoji);
      // The next pick goes after this one
      emojiRangeRef.current = null;
    },
    [editorRef]
  );

  // Escape in the picker: back to the editor, where the caret was
  const restoreEditorFocus = React.useCallback(() => {
    const editorElement = editorRef.current as TrixEditorElement | null;
    if (!editorElement?.editor) return;
    editorElement.focus();
    if (emojiRangeRef.current) {
      editorElement.editor.setSelectedRange(emojiRangeRef.current);
    }
  }, [editorRef]);

  // Block sending while an upload is in flight: the submit path re-checks the
  // editor (see hasPendingAttachments); this keeps the send button in sync.
  const hasPendingUploads = uploadState.pendingUploads > 0;
  React.useEffect(() => {
    const sendButton = containerRef.current?.querySelector<HTMLButtonElement>(
      "[data-trix-send-button]"
    );
    if (!sendButton) return;
    sendButton.disabled = hasPendingUploads;
    sendButton.title = hasPendingUploads ? "Uploading…" : "";
    sendButton.classList.toggle("opacity-50", hasPendingUploads);
    sendButton.classList.toggle("cursor-not-allowed", hasPendingUploads);
  }, [hasPendingUploads]);

  // Voice and video clips: a finished recording goes in as a file, through
  // the same upload as any attachment, and the message is sent once it has
  // uploaded (with whatever was typed). A failed upload removes the
  // attachment, so nothing is sent.
  const micButtonRef = useRef<HTMLButtonElement | null>(null);
  const [voiceAnnouncement, setVoiceAnnouncement] = React.useState("");
  const stopWaitingForClipRef = useRef<(() => void) | null>(null);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const sendClip = React.useCallback(
    (file: File, announcement: string) => {
      const editorElement = editorRef.current as TrixEditorElement | null;
      const editor = editorElement?.editor;
      if (!editorElement || !editor?.insertFiles) return;
      setVoiceAnnouncement(announcement);
      stopWaitingForClipRef.current?.();
      const check = () => {
        const attachment = editor
          .getDocument()
          .getAttachments?.()
          .find((candidate) => candidate.file === file);
        if (attachment && !attachment.getAttributes().url) return;
        stopWaiting();
        if (!attachment) return;
        // After the upload hook's own listeners have seen the change
        setTimeout(() => {
          if (onSubmitRef.current) onSubmitRef.current();
          else containerRef.current?.closest("form")?.requestSubmit();
        }, 0);
      };
      const stopWaiting = () => {
        editorElement.removeEventListener("trix-change", check);
        stopWaitingForClipRef.current = null;
      };
      stopWaitingForClipRef.current = stopWaiting;
      editor.insertFiles([file]);
      editorElement.addEventListener("trix-change", check);
    },
    [editorRef]
  );
  React.useEffect(() => () => stopWaitingForClipRef.current?.(), []);
  const sendVoiceClip = React.useCallback(
    (file: File) => sendClip(file, "Sending voice clip"),
    [sendClip]
  );
  const voiceRecorder = useVoiceRecorder({ onRecorded: sendVoiceClip });
  React.useEffect(() => {
    if (voiceRecorder.status === "recording") {
      setVoiceAnnouncement("Recording voice clip. Press Escape to cancel.");
    }
  }, [voiceRecorder.status]);
  const closeVoiceRecording = React.useCallback(
    (how: "sent" | "cancelled" | "dismissed") => {
      if (how === "sent") {
        (editorRef.current as HTMLElement | null)?.focus();
      } else {
        if (how === "cancelled") setVoiceAnnouncement("Voice clip cancelled");
        // Once the mic button is enabled again
        focusMicRef.current = true;
      }
    },
    [editorRef]
  );
  const focusMicRef = useRef(false);
  React.useEffect(() => {
    if (voiceRecorder.status !== "idle" || !focusMicRef.current) return;
    focusMicRef.current = false;
    micButtonRef.current?.focus();
  });

  // Video clips (PCORE-893): recorded in a sheet, sent the same way
  const sendVideoClip = React.useCallback(
    (file: File) => sendClip(file, "Sending video clip"),
    [sendClip]
  );
  const videoRecorder = useVideoRecorder({ onRecorded: sendVideoClip });
  const closeVideoRecording = React.useCallback(
    (how: "sent" | "cancelled") => {
      if (how === "sent") {
        (editorRef.current as HTMLElement | null)?.focus();
      } else {
        setVoiceAnnouncement("Video clip discarded");
      }
    },
    [editorRef]
  );

  // Auto-resize
  useTrixAutoResize({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
  });

  // Mobile keyboard positioning
  useTrixMobileKeyboard({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
  });

  // Mention autocomplete
  const offerMentionKeywords = useContext(ChannelMentionKeywordsContext);
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl:
      mentionMembersUrl ||
      // With the people and bots a mention adds
      (channelId
        ? `/api/v1/channels/${channelId}/members?include_addable=true`
        : ""),
    channelId,
    editorRef: editorRef as React.RefObject<HTMLElement | null>,
    enabled: !disabled && !!(mentionMembersUrl || channelId),
    offerKeywords: offerMentionKeywords,
  });

  // ":thu" suggests 👍, and the organization's custom emoji and aliases
  const { emojis: imageEmojis, aliases: emojiAliases } = useCustomEmoji();
  const customEmojis = React.useMemo(
    () => [...imageEmojis, ...emojiAliases],
    [imageEmojis, emojiAliases]
  );
  const emojiAutocomplete = useEmojiAutocomplete({
    editorRef: editorRef as React.RefObject<HTMLElement | null>,
    customEmojis,
    enabled: !disabled,
  });
  const emojiItems = React.useMemo(
    () =>
      emojiAutocomplete.suggestions.map((emoji) => ({
        ...emoji,
        name: `:${emoji.name}:`,
        glyph: emoji.imageUrl ? (
          <img src={emoji.imageUrl} alt="" className="custom-emoji" />
        ) : (
          emoji.char
        ),
      })),
    [emojiAutocomplete.suggestions]
  );

  const slashAutocomplete = useSlashCommandAutocomplete({
    editorRef: editorRef as React.RefObject<HTMLElement | null>,
    commands: slashCommands,
    enabled: !disabled,
  });
  const commandItems = React.useMemo(
    () =>
      slashAutocomplete.filteredCommands.map((command) => {
        // A bot's command: after the built-ins, by its place in the list
        const builtIn = SLASH_COMMAND_IDS.indexOf(command.name);
        return {
          ...command,
          id:
            builtIn >= 0
              ? builtIn
              : SLASH_COMMAND_IDS.length + (slashCommands?.indexOf(command) ?? 0),
        };
      }),
    [slashAutocomplete.filteredCommands, slashCommands]
  );

  // The editor acts as the combobox for the suggestion list: while a list
  // is shown it points at it and at the highlighted option; otherwise these
  // attributes are left off. aria-expanded is a string because React writes a
  // boolean true as an empty attribute on custom elements.
  const mentionListboxId = `${inputId}-mention-suggestions`;
  const commandListboxId = `${inputId}-command-suggestions`;
  const emojiListboxId = `${inputId}-emoji-suggestions`;
  const emojiListShown =
    emojiAutocomplete.isOpen && !!emojiAutocomplete.position;
  const activeEmoji = emojiItems[emojiAutocomplete.selectedIndex];
  const mentionListShown =
    mentionAutocomplete.isOpen && !!mentionAutocomplete.position;
  const commandListShown =
    slashAutocomplete.isOpen && !!slashAutocomplete.position;
  const activeMention =
    mentionAutocomplete.filteredMembers[mentionAutocomplete.selectedIndex];
  const activeCommand = commandItems[slashAutocomplete.selectedIndex];
  const mentionAriaProps = mentionListShown
    ? {
        "aria-expanded": "true" as const,
        "aria-controls": mentionListboxId,
        "aria-activedescendant": activeMention
          ? mentionOptionId(mentionListboxId, activeMention)
          : undefined,
      }
    : commandListShown
      ? {
          "aria-expanded": "true" as const,
          "aria-controls": commandListboxId,
          "aria-activedescendant": activeCommand
            ? mentionOptionId(commandListboxId, activeCommand)
            : undefined,
        }
      : emojiListShown
        ? {
            "aria-expanded": "true" as const,
            "aria-controls": emojiListboxId,
            "aria-activedescendant": activeEmoji
              ? mentionOptionId(emojiListboxId, activeEmoji)
              : undefined,
          }
        : {};

  // Keyboard shortcuts (Enter to submit, Shift+Enter for list items)
  useTrixShortcuts({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    onSubmit,
    isAutocompleteOpen:
      mentionAutocomplete.isOpen ||
      slashAutocomplete.isOpen ||
      emojiAutocomplete.isOpen,
    disabled,
    onAttachFiles: openFileChooser,
  });

  // "```", "1. ", "* " and "- " start a code block or list; ":) " → "🙂 "
  useTrixMarkdownShortcuts({
    editorRef: editorRef as React.RefObject<TrixEditorElement | null>,
    disabled,
    emoticons,
  });

  return (
    <div
      ref={containerRef}
      className="relative rounded-sm overflow-hidden"
      data-uploading={hasPendingUploads || undefined}
    >
      {/* Above the toolbar's attach button, which the policy refused */}
      {uploadState.policyNotice && (
        <PolicyNotice
          reason={uploadState.policyNotice}
          onDismiss={uploadState.dismissPolicyNotice}
          className="m-2"
        />
      )}
      <input type="hidden" name={inputName} id={inputId} />
      <trix-editor
        input={inputId}
        placeholder={placeholder}
        // Trix adds the same role once it connects; set here, the label is
        // valid from the first render
        role="textbox"
        aria-label={ariaLabel || placeholder}
        {...mentionAriaProps}
        className={className || "chat-trix-editor"}
        contentEditable={!disabled}
        ref={editorRef as React.RefObject<TrixEditorElement | null>}
        {...(trixEditorDataAttributes || {})}
      />

      {/* Mention autocomplete dropdown */}
      <MentionAutocompleteDropdown
        isOpen={mentionAutocomplete.isOpen}
        listboxId={mentionListboxId}
        members={mentionAutocomplete.filteredMembers}
        selectedIndex={mentionAutocomplete.selectedIndex}
        position={mentionAutocomplete.position}
        onSelectMember={mentionAutocomplete.selectMember}
        showAvatars
      />

      <MentionAutocompleteDropdown
        isOpen={slashAutocomplete.isOpen}
        listboxId={commandListboxId}
        members={commandItems}
        selectedIndex={slashAutocomplete.selectedIndex}
        position={slashAutocomplete.position}
        onSelectMember={slashAutocomplete.selectCommand}
        trigger="/"
        ariaLabel="Command suggestions"
      />

      <MentionAutocompleteDropdown
        isOpen={emojiAutocomplete.isOpen}
        listboxId={emojiListboxId}
        members={emojiItems}
        selectedIndex={emojiAutocomplete.selectedIndex}
        position={emojiAutocomplete.position}
        onSelectMember={(item) =>
          emojiAutocomplete.selectEmoji(
            emojiAutocomplete.suggestions[item.id]
          )
        }
        ariaLabel="Emoji suggestions"
      />

      <ComposerEmojiPicker
        open={emojiPickerOpen}
        anchor={emojiButton}
        onOpenChange={setEmojiPickerOpen}
        onEscape={restoreEditorFocus}
        onPick={insertPickedEmoji}
        autoFocusSearch={!onPhone}
      />

      {shouldShowSendButton && (
        <template data-trix-send-button-template>
          {/* Template exists for selector, but button is created programmatically in useTrixToolbar */}
        </template>
      )}

      {actionsSlot &&
        (toolbarActions ||
          showVoiceClips ||
          (showVideoClips && !videoClipInAttachMenu)) &&
        createPortal(
          <>
            {showVoiceClips && (
              <VoiceRecordButton ref={micButtonRef} recorder={voiceRecorder} />
            )}
            {showVideoClips && !videoClipInAttachMenu && (
              <VideoRecordButton
                recorder={videoRecorder}
                disabled={voiceRecorder.status !== "idle"}
              />
            )}
            {toolbarActions}
          </>,
          actionsSlot
        )}

      {showVoiceClips && (
        <VoiceRecordingBar
          recorder={voiceRecorder}
          onClose={closeVoiceRecording}
        />
      )}
      {showVideoClips && (
        <VideoRecorderDialog
          recorder={videoRecorder}
          onClose={closeVideoRecording}
        />
      )}
      {(showVoiceClips || showVideoClips) && (
        <div className="sr-only" role="status" aria-live="polite">
          {voiceAnnouncement}
        </div>
      )}

      <AttachMenu
        anchor={attachButton}
        open={attachMenuOpen}
        onOpenChange={setAttachMenuOpen}
        onPick={insertPickedFiles}
        desktop={attachMenuDesktop}
        onRecordVoice={
          showVoiceClips && voiceRecorder.status === "idle"
            ? () => void voiceRecorder.start()
            : undefined
        }
        onRecordVideo={
          showVideoClips && voiceRecorder.status === "idle"
            ? () => void videoRecorder.open()
            : undefined
        }
        create={disabled ? undefined : createActions}
        // Escape with a mouse or keyboard: back to the editor
        onEscape={
          attachMenuDesktop
            ? () => (editorRef.current as HTMLElement | null)?.focus()
            : undefined
        }
      />

      <UploadProgress
        isVisible={uploadState.isUploading || hasPendingUploads}
        progress={uploadState.progress}
        position={uploadState.progressPosition}
      />
    </div>
  );
};
