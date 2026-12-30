import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlarmClock,
  BarChart3,
  Camera,
  FilePlus,
  FileText,
  Image,
  Mic,
  Paperclip,
  Video,
} from "lucide-react";

// The composer's Create group (PCORE-913), as Slack's "+" menu has it: each
// opens what the composer's own entry point opens. Left out, it isn't offered.
export interface ComposerCreateActions {
  // The poll dialog, as the toolbar's Create poll button
  poll?: () => void;
  // The Remind me dialog, as /remind opens it
  remind?: () => void;
  // A new document in the channel's Docs tab, as its New document button
  document?: () => void;
}

interface AttachMenuProps {
  // The toolbar's attach button, which the menu opens above
  anchor: HTMLElement | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The files picked, for the editor to insert and upload
  onPick: (files: File[]) => void;
  // With a mouse: Upload from your computer and the recorders, in place of
  // the touch choices (PCORE-913)
  desktop?: boolean;
  // Given, the menu offers Record voice clip (desktop only: a phone has the
  // mic button)
  onRecordVoice?: () => void;
  // Given, the menu offers Record video clip (PCORE-893), which the phone's
  // toolbar has no room for
  onRecordVideo?: () => void;
  create?: ComposerCreateActions;
  // Escape: where focus goes back to; the attach button if not given
  onEscape?: () => void;
}

// Viewport offsets of the fixed menu, in px
type MenuPosition = { bottom: number; left: number };

type Choice = "upload" | "media" | "camera" | "file";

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
  upload: { label: "Upload from your computer", icon: Paperclip, multiple: true },
};

const TOUCH_CHOICES: Choice[] = ["media", "camera", "file"];
const DESKTOP_CHOICES: Choice[] = ["upload"];

// True on phones and tablets, where the attach button offers this menu. With
// a mouse the button keeps opening the plain file dialog.
export function prefersAttachMenu(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

// The attach button's menu. On touch devices: Photos & videos, Camera,
// Record video clip, File. With a mouse: Upload from your computer, Record
// voice clip, Record video clip. Both then have the Create group: Poll,
// Remind me, Document. Arrow keys move between the items.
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
  desktop = false,
  onRecordVoice,
  onRecordVideo,
  create,
  onEscape,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef<Partial<Record<Choice, HTMLInputElement | null>>>(
    {}
  );
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const createLabelId = useId();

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
      if (onEscape) onEscape();
      else anchor?.focus();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onOpenChange, anchor, onEscape]);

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

  // With a keyboard (or mouse) the first item takes focus, for the arrow
  // keys. A touch screen leaves it in the editor, so the keyboard stays up.
  useEffect(() => {
    if (!open || !position || !desktop) return;
    menuRef.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
  }, [open, position, desktop]);

  const handleMenuKeyDown = (event: React.KeyboardEvent) => {
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ??
        []),
    ];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  };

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
      className="flex w-full items-center gap-3 text-left px-3 py-2.5 text-sm text-gray-700 hover:bg-gray-100 focus:bg-gray-100 focus:outline-none cursor-pointer"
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

  // Closes the menu, then runs the item's action
  const then = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };

  const choices = desktop ? DESKTOP_CHOICES : TOUCH_CHOICES;
  const recorderItems = [
    ...(desktop && onRecordVoice
      ? [menuItem("voice-clip", "Record voice clip", Mic, then(onRecordVoice))]
      : []),
    ...(onRecordVideo
      ? [menuItem("video-clip", "Record video clip", Video, then(onRecordVideo))]
      : []),
  ];
  const createItems = [
    ...(create?.poll
      ? [menuItem("poll", "Poll", BarChart3, then(create.poll))]
      : []),
    ...(create?.remind
      ? [menuItem("remind", "Remind me", AlarmClock, then(create.remind))]
      : []),
    ...(create?.document
      ? [menuItem("document", "Document", FilePlus, then(create.document))]
      : []),
  ];

  return (
    <>
      {choices.map((choice) => {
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
            onKeyDown={handleMenuKeyDown}
            className="fixed z-50 min-w-52 w-max whitespace-nowrap bg-white rounded-md shadow-lg border border-gray-200 py-1"
          >
            {choices.flatMap((choice) => {
              const { label, icon } = INPUTS[choice];
              const item = menuItem(choice, label, icon, () => choose(choice));
              // On a phone the recorder goes after Camera; with a mouse after
              // Upload
              if (choice !== "camera" && choice !== "upload") return [item];
              return [item, ...recorderItems];
            })}
            {createItems.length > 0 && (
              <div
                role="group"
                aria-labelledby={createLabelId}
                className="border-t border-gray-200 mt-1 pt-1"
              >
                <div
                  id={createLabelId}
                  className="px-3 py-1.5 text-xs font-semibold text-gray-500"
                >
                  Create
                </div>
                {createItems}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};
