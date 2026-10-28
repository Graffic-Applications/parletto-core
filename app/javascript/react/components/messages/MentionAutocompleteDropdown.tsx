import React from "react";
import { createPortal } from "react-dom";
import type { Member } from "../../lib/hooks/useMentionAutocomplete";

interface MentionAutocompleteDropdownProps {
  isOpen: boolean;
  /** id of the listbox; the editor points aria-controls at it. */
  listboxId: string;
  members: Member[];
  selectedIndex: number;
  position: { top: number; bottom: number; left: number; width: number } | null;
  onSelectMember: (member: Member) => void;
}

/** Stable id of a suggestion, for the editor's aria-activedescendant. */
export const mentionOptionId = (listboxId: string, member: Member) =>
  `${listboxId}-option-${member.id}`;

export const MentionAutocompleteDropdown: React.FC<
  MentionAutocompleteDropdownProps
> = ({ isOpen, listboxId, members, selectedIndex, position, onSelectMember }) => {
  if (!isOpen || !position) {
    return null;
  }

  const dropdown = (
    <div
      id={listboxId}
      role="listbox"
      aria-label="Mention suggestions"
      className="fixed z-[9999] bg-white border border-gray-200 rounded-md shadow-xl max-h-48 overflow-y-auto min-w-48"
      style={{
        bottom: `${position.bottom}px`,
        left: `${position.left}px`,
        width: `${position.width}px`,
      }}
    >
      {members.length === 0 ? (
        <div className="px-3 py-2 text-gray-500 text-sm">No members found</div>
      ) : (
        members.map((member, index) => {
          const isSelected = index === selectedIndex;
          return (
            <div
              key={member.id}
              id={mentionOptionId(listboxId, member)}
              role="option"
              aria-selected={isSelected}
              className={`px-3 py-2 text-sm cursor-pointer transition-colors ${
                isSelected
                  ? "bg-parletto-plum text-off-white font-medium"
                  : "hover:bg-gray-100 text-gray-700"
              }`}
              onClick={() => onSelectMember(member)}
              data-mention-keyword={member.keyword}
              data-mention-group={member.group}
            >
              {member.keyword || member.group ? (
                <>
                  <span>@{member.name}</span>
                  <span
                    className={`ml-2 text-xs ${
                      isSelected ? "text-off-white/80" : "text-gray-500"
                    }`}
                  >
                    {member.hint}
                  </span>
                </>
              ) : (
                member.name
              )}
            </div>
          );
        })
      )}
    </div>
  );

  // Render to document.body using portal to avoid clipping from overflow-hidden containers
  return createPortal(dropdown, document.body);
};
