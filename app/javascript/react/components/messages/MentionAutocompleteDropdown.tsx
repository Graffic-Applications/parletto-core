import React from "react";
import { createPortal } from "react-dom";
import { Megaphone, Users } from "lucide-react";
import type { Member } from "../../lib/hooks/useMentionAutocomplete";
import { UserAvatar } from "../ui/UserAvatar";

/**
 * A suggestion: a member, @channel/@here, a user group or a
 * slash command. Those with a hint show it after the name.
 */
export type SuggestionItem = Pick<
  Member,
  "id" | "name" | "hint" | "group" | "bot" | "addable" | "photo_url"
> & {
  keyword?: string;
  /** Shown after the name, e.g. "[text]" for a slash command */
  args?: string;
  /** A bot's slash command: the bot's name, on the right */
  botName?: string;
  /** An emoji suggestion's emoji or image, before the name */
  glyph?: React.ReactNode;
};

interface MentionAutocompleteDropdownProps<T extends SuggestionItem> {
  isOpen: boolean;
  /** id of the listbox; the editor points aria-controls at it. */
  listboxId: string;
  members: T[];
  selectedIndex: number;
  position: { top: number; bottom: number; left: number; width: number } | null;
  onSelectMember: (member: T) => void;
  /** Typed before each name with a hint: "@" or "/" */
  trigger?: string;
  ariaLabel?: string;
  /** The @ list: a photo or icon before each name */
  showAvatars?: boolean;
}

/** Stable id of a suggestion, for the editor's aria-activedescendant. */
export const mentionOptionId = (listboxId: string, member: SuggestionItem) =>
  `${listboxId}-option-${member.id}`;

/**
 * Before a suggestion in the @ list: a person's photo or initial, or a
 * group's or @channel/@here's icon in the same circle, so the names line up.
 */
const SuggestionAvatar: React.FC<{
  member: SuggestionItem;
  isSelected: boolean;
}> = ({ member, isSelected }) => {
  if (member.keyword || member.group) {
    const Icon = member.keyword ? Megaphone : Users;
    return (
      <span
        className="w-6 h-6 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <Icon className="w-3.5 h-3.5" />
      </span>
    );
  }
  return (
    <UserAvatar
      name={member.name}
      photoUrl={member.photo_url}
      size="sm"
      // Plum on the plum highlight would vanish
      className={isSelected ? "ring-1 ring-off-white/70" : ""}
    />
  );
};

export const MentionAutocompleteDropdown = <T extends SuggestionItem>({
  isOpen,
  listboxId,
  members,
  selectedIndex,
  position,
  onSelectMember,
  trigger = "@",
  ariaLabel = "Mention suggestions",
  showAvatars = false,
}: MentionAutocompleteDropdownProps<T>) => {
  if (!isOpen || !position) {
    return null;
  }

  const dropdown = (
    <div
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel}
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
          const label =
            member.hint || member.botName ? (
              // A bot's command has the bot's name on the right
              <span
                className={member.botName ? "flex items-baseline" : undefined}
              >
                <span className={member.botName ? "shrink-0" : undefined}>
                  {trigger}
                  {member.name}
                  {member.args && ` ${member.args}`}
                </span>
                <span
                  className={`ml-2 text-xs ${
                    isSelected ? "text-off-white/80" : "text-gray-500"
                  }`}
                >
                  {member.hint}
                </span>
                {member.botName && (
                  <span
                    className={`ml-auto pl-2 shrink-0 text-xs ${
                      isSelected ? "text-off-white/80" : "text-gray-500"
                    }`}
                    data-testid="command-bot-name"
                  >
                    {member.botName}
                  </span>
                )}
              </span>
            ) : (
              <>
                {member.glyph && (
                  <span className="inline-flex w-5 mr-2 justify-center" aria-hidden="true">
                    {member.glyph}
                  </span>
                )}
                {member.name}
                {/* A bot in the channel */}
                {member.bot && (
                  <span
                    className="ml-2 px-1 py-px rounded bg-gray-200 text-gray-600 text-[0.625rem] font-semibold tracking-wide"
                    data-testid="bot-badge"
                  >
                    BOT
                  </span>
                )}
                {/* Mentioning them adds them to the channel */}
                {member.addable && (
                  <span
                    className={`ml-2 text-xs ${
                      isSelected ? "text-off-white/80" : "text-gray-500"
                    }`}
                    data-testid="mention-addable"
                  >
                    Not in channel, will be added
                  </span>
                )}
              </>
            );
          return (
            <div
              key={member.id}
              id={mentionOptionId(listboxId, member)}
              role="option"
              aria-selected={isSelected}
              className={`px-3 py-2 text-sm cursor-pointer transition-colors ${
                showAvatars ? "flex items-center gap-2 " : ""
              }${
                isSelected
                  ? "bg-parletto-plum text-off-white font-medium"
                  : "hover:bg-gray-100 text-gray-700"
              }`}
              // Keep the focus (and caret) in the editor: a blurred Trix
              // editor can lose the caret when the pick sets its range
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelectMember(member)}
              data-mention-keyword={member.keyword}
              data-mention-group={member.group}
            >
              {showAvatars ? (
                <>
                  <SuggestionAvatar member={member} isSelected={isSelected} />
                  <span className="min-w-0">{label}</span>
                </>
              ) : (
                label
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
