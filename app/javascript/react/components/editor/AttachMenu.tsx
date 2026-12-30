import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, FileText, Image, Video } from "lucide-react";

interface AttachMenuProps {
  // The toolbar's attach button, which the menu opens above
  anchor: HTMLElement | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The files picked, for the editor to insert and upload
  onPick: (files: File[]) => void;
  // Given, the menu offers Record video clip (PCORE-893), which the phone's
  // toolbar has no room for
  onRecordVideo?: () => void;
}

// Viewport offsets of the fixed menu, in px
type MenuPosition = { bottom: number; left: number };

type Choice = "media" | "camera" | "file";

// What each choice asks the platform for. "image/*,video/*" opens the
// Android Photo Picker (recent photos and videos, multi-select) in Chrome and
// in the app's web view, where a plain file input opens the Files app.
// capture opens the camera straight away.
const INPUTS: Record<
  Choice,
  {
    label: string;
    icon: typeof Image;
    accept?: string;
    multiple: boolean;
    capture?: "environment";
  }
> = {
  media: {
    label: "Photos & videos",
    icon: Image,
    accept: "image/*,video/*",
    multiple: true,
  },
  camera: {
    label: "Camera",
    icon: Camera,
    accept: "image/*",
    multiple: false,
    capture: "environment",
  },
  file: { label: "File", icon: FileText, multiple: true },
};

const CHOICES: Choice[] = ["media", "camera", "file"];

// True on phones and tablets, where the attach button offers this menu. With
// a mouse the button keeps opening the plain file dialog.
export function prefersAttachMenu(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

// The attach button's menu on touch devices: Photos & videos, Camera,
// Record video clip, File.
//
// The button sits in the editor's toolbar row, which clips what overflows
// it, so the menu is portalled to the body and placed above the button. The
// file inputs stay mounted while the menu is closed: the picker answers after
// the menu has gone.
export const AttachMenu: React.FC<AttachMenuProps> = ({
  anchor,
  open,
  onOpenChange,
  onPick,
  onRecordVideo,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef<Partial<Record<Choice, HTMLInputElement | null>>>(
    {}
  );
  const [position, setPosition] = useState<MenuPosition | null>(null);

  // Close when touching outside the menu or pressing Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (!anchor?.contains(target) && !menuRef.current?.contains(target))
        onOpenChange(false);
    };
    // Escape is handled here, so an open thread stays open, and focus goes
    // back to the attach button
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onOpenChange(false);
      anchor?.focus();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onOpenChange, anchor]);

  // Above the button, left-aligned with it and kept inside the viewport
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = anchor?.getBoundingClientRect();
      if (!rect) return;
      const { clientHeight } = document.documentElement;
      setPosition({
        bottom: clientHeight - rect.top + 8,
        left: Math.max(8, rect.left),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, anchor]);

  const choose = (choice: Choice) => {
    onOpenChange(false);
    inputRefs.current[choice]?.click();
  };

  const menuItem = (
    key: string,
    label: string,
    Icon: typeof Image,
    onClick: () => void
  ) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-3 text-left px-3 py-2.5 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
    >
      <Icon className="w-4 h-4 text-gray-500" aria-hidden="true" />
      {label}
    </button>
  );

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Picking the same file again must fire change again
    event.target.value = "";
    if (files.length) onPick(files);
  };

  return (
    <>
      {CHOICES.map((choice) => {
        const input = INPUTS[choice];
        return (
          <input
            key={choice}
            ref={(element) => {
              inputRefs.current[choice] = element;
            }}
            type="file"
            hidden
            tabIndex={-1}
            accept={input.accept}
            multiple={input.multiple}
            capture={input.capture}
            onChange={handleChange}
            data-attach-input={choice}
          />
        );
      })}
      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Attach"
            style={position}
            className="fixed z-50 w-52 whitespace-nowrap bg-white rounded-md shadow-lg border border-gray-200 py-1"
          >
            {CHOICES.flatMap((choice) => {
              const { label, icon } = INPUTS[choice];
              const item = menuItem(choice, label, icon, () => choose(choice));
              if (choice !== "camera" || !onRecordVideo) return [item];
              return [
                item,
                menuItem("video-clip", "Record video clip", Video, () => {
                  onOpenChange(false);
                  onRecordVideo();
                }),
              ];
            })}
          </div>,
          document.body,
        )}
    </>
  );
};
