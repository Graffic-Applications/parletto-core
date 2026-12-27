import React, { useEffect, useState } from "react";
import { Check, FolderInput } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { Button, Input } from "../ui";
import { CustomSidebarSection } from "../../types";

// Same limit as the server
const MAX_NAME_LENGTH = 40;

interface SectionNameDialogProps {
  isOpen: boolean;
  title: string;
  confirmText: string;
  initialName?: string;
  // Resolves to whether it worked; the dialog stays open if not
  onSubmit: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** "New section" and "Rename section" */
export const SectionNameDialog: React.FC<SectionNameDialogProps> = ({
  isOpen,
  title,
  confirmText,
  initialName = "",
  onSubmit,
  onClose,
}) => {
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) setName(initialName);
  }, [isOpen, initialName]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const ok = await onSubmit(name.trim());
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Only you see your sections.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4 max-md:flex-1 max-md:min-h-0"
          onSubmit={handleSubmit}
        >
          <div className={`flex flex-col gap-1 ${PHONE_DIALOG_BODY}`}>
            <label
              htmlFor="sidebar_section_name"
              className="text-sm font-medium text-gray-700"
            >
              Section name
            </label>
            <Input
              id="sidebar_section_name"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              placeholder="e.g. Projects"
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter className="flex justify-end gap-3 max-sm:gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || submitting}
              className="max-md:h-11"
            >
              {confirmText}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

interface MoveToSectionDialogProps {
  // The channel or DM being moved, null when closed
  channel: { id: number; name: string; sidebar_section_id?: number | null } | null;
  sections: CustomSidebarSection[];
  onMove: (sectionId: number) => void;
  // Creates a section and moves the channel into it
  onCreateAndMove: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** "Move to section…" from a sidebar row's menu */
export const MoveToSectionDialog: React.FC<MoveToSectionDialogProps> = ({
  channel,
  sections,
  onMove,
  onCreateAndMove,
  onClose,
}) => {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (channel) setName("");
  }, [channel]);

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const ok = await onCreateAndMove(name.trim());
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={!!channel} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto max-md:max-h-none max-md:overflow-y-visible"
        fullScreenOnPhone
      >
        <DialogHeader>
          <DialogTitle>Move {channel?.name} to a section</DialogTitle>
          <DialogDescription>
            Only you see your sections.
          </DialogDescription>
        </DialogHeader>
        {/* On a phone the sections scroll and the new section field stays
            at the bottom, above the keyboard */}
        {sections.length > 0 && (
          <ul
            className={`flex flex-col gap-1 ${PHONE_DIALOG_BODY}`}
            aria-label="Your sections"
          >
            {sections.map((section) => {
              const current = section.id === channel?.sidebar_section_id;
              return (
                <li key={section.id}>
                  <button
                    type="button"
                    disabled={current}
                    aria-current={current ? "true" : undefined}
                    onClick={() => {
                      onMove(section.id);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 min-h-11 md:min-h-0 rounded-md text-left text-sm text-gray-700 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum disabled:cursor-default disabled:text-gray-500 cursor-pointer"
                  >
                    {current ? (
                      <Check className="w-4 h-4 text-parletto-plum" aria-hidden="true" />
                    ) : (
                      <FolderInput className="w-4 h-4 text-gray-500" aria-hidden="true" />
                    )}
                    <span className="truncate">{section.name}</span>
                    {current && <span className="sr-only">(current section)</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <form className="flex flex-col gap-2" onSubmit={handleCreate}>
          <label
            htmlFor="move_to_new_section_name"
            className="text-sm font-medium text-gray-700"
          >
            {sections.length > 0 ? "Or a new section" : "New section"}
          </label>
          <div className="flex gap-2">
            <Input
              id="move_to_new_section_name"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              placeholder="e.g. Projects"
              onChange={(e) => setName(e.target.value)}
              autoFocus={sections.length === 0}
            />
            <Button
              type="submit"
              disabled={!name.trim() || submitting}
              className="max-md:h-11 max-md:shrink-0"
            >
              Create and move
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
