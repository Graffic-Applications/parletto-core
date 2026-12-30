import React from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Link2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { ChannelBookmark } from "../../types";
import { bookmarkHost, isSafeBookmarkUrl } from "../../lib/utils/bookmarkUrl";
import { useChannelBookmarks } from "../../lib/hooks/useChannelBookmarks";

interface ChannelBookmarksSectionProps {
  channelId: number;
  // Each left out where the user may not do it (an archived channel, a
  // preview): then the list only opens links
  onAdd?: () => void;
  onEdit?: (bookmark: ChannelBookmark) => void;
}

const iconButtonClass =
  "flex items-center justify-center shrink-0 rounded min-h-11 min-w-11 md:min-h-8 md:min-w-8 text-gray-500 hover:text-parletto-plum hover:bg-gray-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum";

/**
 * The channel details' Bookmarks: every bookmark with Edit and Remove, and
 * Add bookmark. A phone has no bar under the header, so this is where it
 * sees and changes them; a computer gets Move up and down here too, for
 * the ones that didn't fit in the bar.
 */
export const ChannelBookmarksSection: React.FC<ChannelBookmarksSectionProps> = ({
  channelId,
  onAdd,
  onEdit,
}) => {
  const { bookmarks, remove, move } = useChannelBookmarks(channelId);

  if (bookmarks.length === 0 && !onAdd) return null;

  return (
    <section aria-labelledby="channel-details-bookmarks" className="px-4 py-3">
      <div className="flex items-center justify-between">
        <h3
          id="channel-details-bookmarks"
          className="text-sm font-medium text-gray-900"
        >
          Bookmarks
        </h3>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1 rounded px-2 py-1 min-h-11 md:min-h-0 text-sm text-parletto-plum hover:bg-gray-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add bookmark
          </button>
        )}
      </div>
      {bookmarks.length === 0 ? (
        <p className="mt-0.5 text-sm text-gray-400">
          No bookmarks yet. Add the channel's links, such as a doc or a
          dashboard.
        </p>
      ) : (
        <ul aria-label="Bookmarks" className="mt-1 -mx-2">
          {bookmarks.map((bookmark, index) => {
            const safe = isSafeBookmarkUrl(bookmark.url);
            const label = (
              <>
                {safe ? (
                  <Link2 className="w-4 h-4 shrink-0 text-gray-500" aria-hidden="true" />
                ) : (
                  <Bookmark className="w-4 h-4 shrink-0 text-gray-400" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="block truncate">{bookmark.title}</span>
                  <span className="block truncate text-xs text-gray-500">
                    {safe ? bookmarkHost(bookmark.url) : bookmark.url}
                  </span>
                </span>
              </>
            );
            return (
              <li
                key={bookmark.id}
                className="flex items-center gap-1 rounded hover:bg-gray-50"
              >
                {safe ? (
                  <a
                    href={bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-1 min-w-0 items-center gap-2 px-2 py-1.5 min-h-11 md:min-h-0 text-sm text-gray-700 hover:text-parletto-plum rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum"
                  >
                    {label}
                  </a>
                ) : (
                  // Never a link: see ChannelBookmarksBar
                  <span className="flex flex-1 min-w-0 items-center gap-2 px-2 py-1.5 text-sm text-gray-500">
                    {label}
                  </span>
                )}
                {onEdit && (
                  <>
                    {index > 0 && (
                      <button
                        type="button"
                        aria-label={`Move ${bookmark.title} up`}
                        title="Move up"
                        onClick={() => move(bookmark, index - 1)}
                        className={`${iconButtonClass} max-md:hidden`}
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                    )}
                    {index < bookmarks.length - 1 && (
                      <button
                        type="button"
                        aria-label={`Move ${bookmark.title} down`}
                        title="Move down"
                        onClick={() => move(bookmark, index + 1)}
                        className={`${iconButtonClass} max-md:hidden`}
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Edit ${bookmark.title}`}
                      title="Edit"
                      onClick={() => onEdit(bookmark)}
                      className={iconButtonClass}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${bookmark.title}`}
                      title="Remove"
                      onClick={() => remove(bookmark)}
                      className={`${iconButtonClass} hover:text-error hover:bg-error/10`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
