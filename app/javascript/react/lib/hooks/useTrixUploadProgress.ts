import { useState, useCallback, RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";

function findToolbarForEditor(editor: HTMLElement): HTMLElement | null {
  let toolbar = editor.previousElementSibling as HTMLElement | null;
  if (toolbar && toolbar.tagName === "TRIX-TOOLBAR") {
    return toolbar;
  }
  toolbar = editor.parentElement?.querySelector("trix-toolbar") || null;
  return toolbar;
}

export interface UseTrixUploadProgressReturn {
  isUploading: boolean;
  progress: number;
  progressPosition: { bottom: number; left: number } | null;
  showProgress: (percent: number) => void;
  hideProgress: () => void;
}

/**
 * Hook to track upload progress for Trix file uploads
 */
export function useTrixUploadProgress(
  editorRef: RefObject<TrixEditorElement | null>
): UseTrixUploadProgressReturn {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressPosition, setProgressPosition] = useState<{
    bottom: number;
    left: number;
  } | null>(null);

  const showProgress = useCallback(
    (percent: number) => {
      const editor = editorRef.current as unknown as HTMLElement | null;
      if (!editor) return;

      const toolbar = findToolbarForEditor(editor);
      if (!toolbar) return;

      const rect = toolbar.getBoundingClientRect();
      const bottom = window.innerHeight - rect.top + 8;
      const left = rect.left;

      setIsUploading(true);
      setProgress(Math.min(100, Math.max(0, percent)));
      setProgressPosition({ bottom, left });
    },
    [editorRef]
  );

  const hideProgress = useCallback(() => {
    setIsUploading(false);
    setProgress(0);
    setProgressPosition(null);
  }, []);

  return {
    isUploading,
    progress,
    progressPosition,
    showProgress,
    hideProgress,
  };
}

