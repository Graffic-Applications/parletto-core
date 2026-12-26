import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Link as LinkIcon, MessageSquare, Share, X } from "lucide-react";
import { toast } from "sonner";
import { SharedFile } from "../../lib/services/files";
import {
  canShareFiles,
  downloadFile,
  fetchShareableFile,
  shareFile,
} from "../../lib/utils/shareFile";
import { copyToClipboard } from "../../lib/utils/clipboard";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { BACKDROP_CLICK_GUARD_MS } from "../messages/MessageBottomSheet";

const ANIMATION_MS = 300;

// Larger files aren't fetched just because the sheet opened (a long press
// on a big video would pull it over mobile data); Share fetches them when
// tapped, or downloads them where the tap is lost
export const PREFETCH_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Hands a file to the share sheet (Save to Files, another app), fetching it
 * first unless it already was; where the browser can't share files, or
 * refuses, it downloads in the same tab instead.
 */
export async function shareOrDownload(file: SharedFile, prepared?: File | null) {
  let shared = prepared ?? null;
  if (!shared && file.url && canShareFiles()) {
    const loading = toast.loading(`Getting ${file.filename}…`);
    try {
      shared = await fetchShareableFile(file.url, file.filename);
    } catch {
      shared = null;
    } finally {
      toast.dismiss(loading);
    }
  }
  if (shared && (await shareFile(shared)) === "shared") return;
  downloadFile(file.download_url, file.filename);
}

// The file's own link, which opens it for anyone who can see its channel
export async function copyFileLink(file: SharedFile) {
  try {
    await copyToClipboard(new URL(file.download_url, window.location.origin).toString());
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
}

interface FileActionsSheetProps {
  /** The file pressed; null when the sheet is closed */
  file: SharedFile | null;
  onClose: () => void;
  onOpenMessage: () => void;
  /** Where to render: inside a Radix dialog, or that dialog takes the taps */
  container?: Element | null;
}

/**
 * A long press on a file in Files, on a phone: Share (Download where the
 * browser can't share files), Open message and Copy link, as in Slack.
 */
export const FileActionsSheet: React.FC<FileActionsSheetProps> = ({
  file,
  onClose,
  onOpenMessage,
  container,
}) => {
  const isOpen = file !== null;
  // The file shown, kept while the sheet slides away
  const [shown, setShown] = useState<SharedFile | null>(file);
  const [isAnimating, setIsAnimating] = useState(false);
  // Fetched as soon as it opens: iOS opens the share sheet only from a tap,
  // and loses the tap across a fetch
  const [prepared, setPrepared] = useState<File | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const sharing = canShareFiles();

  useCloseOnBack(isOpen, onClose);

  // Open: show it and slide it in. Closed: slide it out, then unmount.
  useEffect(() => {
    if (isOpen) {
      setShown(file);
      openedAtRef.current = Date.now();
      const timer = setTimeout(() => setIsAnimating(true), 10);
      return () => clearTimeout(timer);
    }
    setIsAnimating(false);
    const timer = setTimeout(() => setShown(null), ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isOpen, file]);

  useEffect(() => {
    setPrepared(null);
    if (!file?.url || !sharing || file.byte_size > PREFETCH_MAX_BYTES) return;
    let cancelled = false;
    fetchShareableFile(file.url, file.filename)
      .then((shareable) => {
        if (!cancelled) setPrepared(shareable);
      })
      .catch(() => {
        // Share fetches it again when tapped
      });
    return () => {
      cancelled = true;
    };
  }, [file, sharing]);

  const visible = shown !== null;

  // Focus moves into it, and back to the row when it closes
  useEffect(() => {
    if (visible) {
      const active = document.activeElement;
      returnFocusRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
      sheetRef.current?.focus();
      return;
    }
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected) target.focus();
  }, [visible]);

  // Escape closes it, and only it (not the channel details under it)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!shown) return null;

  const slidIn = isAnimating && isOpen;

  const act = (action: () => void) => () => {
    onClose();
    action();
  };

  const actions = [
    {
      icon: sharing ? Share : Download,
      label: sharing ? "Share" : "Download",
      onClick: act(() => void shareOrDownload(shown, prepared)),
    },
    { icon: MessageSquare, label: "Open message", onClick: act(onOpenMessage) },
    { icon: LinkIcon, label: "Copy link", onClick: act(() => void copyFileLink(shown)) },
  ];

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: slidIn ? 1 : 0 }}
        onClick={() => {
          // Not the click that follows the opening long press
          if (Date.now() - openedAtRef.current < BACKDROP_CLICK_GUARD_MS) return;
          onClose();
        }}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-file-actions
        className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[70vh] pb-safe flex flex-col outline-none transition-transform duration-300 ease-out"
        style={{ transform: slidIn ? "translateY(0)" : "translateY(100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-12 h-1 bg-gray-300 rounded-full" />
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pb-2 border-b border-gray-200">
          <h3 id={titleId} className="min-w-0 truncate text-base font-semibold text-gray-900">
            {shown.filename}
          </h3>
          <button
            onClick={onClose}
            className="p-2 -mr-2 text-gray-400 hover:text-gray-600"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 py-1">
          {actions.map(({ icon: Icon, label, onClick }) => (
            <button
              key={label}
              onClick={onClick}
              className="flex items-center gap-3 w-full px-4 py-3 text-left text-gray-900 hover:bg-gray-50 active:bg-gray-100 transition-colors"
            >
              <Icon className="w-5 h-5" />
              <span className="text-base">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </>,
    container ?? document.body
  );
};
