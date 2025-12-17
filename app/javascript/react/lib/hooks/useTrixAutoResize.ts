import { useEffect } from "react";
import type { RefObject } from "react";
import type { TrixEditorElement } from "../types/trix";

export interface UseTrixAutoResizeOptions {
  editorRef: RefObject<TrixEditorElement | null>;
  minHeight?: number;
  maxHeight?: number;
}

export const useTrixAutoResize = (options: UseTrixAutoResizeOptions) => {
  const { editorRef, minHeight = 40, maxHeight = 512 } = options;

  useEffect(() => {
    const editorElement = editorRef.current as unknown as
      | (TrixEditorElement & HTMLElement)
      | null;
    if (!editorElement) return;

    const resize = () => {
      const el = editorRef.current as unknown as HTMLElement | null;
      if (!el) return;

      // Reset height to auto to measure content height
      el.style.height = "auto";

      const scrollHeight = el.scrollHeight;
      const newHeight = Math.max(minHeight, Math.min(scrollHeight, maxHeight));
      el.style.height = `${newHeight}px`;
    };

    const handleAttachmentAdd = () => {
      // Initial resize
      resize();

      // After DOM updates, check for images and resize again when they load
      setTimeout(() => {
        const el = editorRef.current as unknown as HTMLElement | null;
        if (!el) return;

        const images = el.querySelectorAll<HTMLImageElement>("img");
        if (images.length === 0) {
          setTimeout(resize, 100);
          return;
        }

        let loadedCount = 0;
        const totalImages = images.length;
        let allLoaded = false;

        const checkAndResize = () => {
          if (allLoaded) return;
          loadedCount += 1;
          if (loadedCount === totalImages) {
            allLoaded = true;
            setTimeout(resize, 50);
          }
        };

        images.forEach((img) => {
          if (img.complete && img.naturalHeight > 0) {
            checkAndResize();
          } else {
            img.addEventListener("load", checkAndResize, { once: true });
            img.addEventListener("error", checkAndResize, { once: true });
          }
        });

        // Fallbacks in case some load events are missed
        setTimeout(resize, 300);
        setTimeout(resize, 800);
      }, 50);
    };

    const onInitialize = () => {
      resize();
    };

    editorElement.addEventListener("trix-change", resize);
    editorElement.addEventListener("trix-initialize", onInitialize);
    editorElement.addEventListener("trix-attachment-add", handleAttachmentAdd);

    // Initial resize after mount
    setTimeout(resize, 100);

    return () => {
      editorElement.removeEventListener("trix-change", resize);
      editorElement.removeEventListener("trix-initialize", onInitialize);
      editorElement.removeEventListener(
        "trix-attachment-add",
        handleAttachmentAdd
      );
    };
  }, [editorRef, minHeight, maxHeight]);
};
