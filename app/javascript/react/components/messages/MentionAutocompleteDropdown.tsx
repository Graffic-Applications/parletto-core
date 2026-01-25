import React from "react";
import { createPortal } from "react-dom";

interface Member {
  id: number;
  name: string;
  email: string;
}

interface MentionAutocompleteDropdownProps {
  isOpen: boolean;
  members: Member[];
  selectedIndex: number;
  position: { top: number; bottom: number; left: number; width: number } | null;
  onSelectMember: (member: Member) => void;
}

export const MentionAutocompleteDropdown: React.FC<
  MentionAutocompleteDropdownProps
> = ({ isOpen, members, selectedIndex, position, onSelectMember }) => {
  if (!isOpen || !position) {
    return null;
  }

  const dropdown = (
    <div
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
              className={`px-3 py-2 text-sm cursor-pointer transition-colors ${
                isSelected
                  ? "bg-parletto-plum text-off-white font-medium"
                  : "hover:bg-gray-100 text-gray-700"
              }`}
              onClick={() => onSelectMember(member)}
            >
              {member.name}
            </div>
          );
        })
      )}
    </div>
  );

  // Render to document.body using portal to avoid clipping from overflow-hidden containers
  return createPortal(dropdown, document.body);
};
