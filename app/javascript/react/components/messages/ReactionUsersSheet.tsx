import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { messagesService } from "../../lib/services/messages";
import { ReactionEmoji } from "../ui/ReactionEmoji";
import { BACKDROP_CLICK_GUARD_MS } from "./MessageBottomSheet";

// Below Tailwind's sm, as in Message.tsx: a bottom sheet there, a card above
const PHONE_LAYOUT_QUERY = "(max-width: 639.98px)";

const ANIMATION_MS = 300;

interface ReactionUsersSheetProps {
  channelId: number;
  messageId: number;
  // The pill's emoji and everyone on it: the message carries every name
  emoji: string | null;
  users: Array<{ id: number; name: string }>;
  currentUserId?: number;
  onClose: () => void;
}

const onPhone = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia(PHONE_LAYOUT_QUERY).matches;

const Avatar: React.FC<{ name: string; photoUrl?: string | null }> = ({
  name,
  photoUrl,
}) => {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className="w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden shrink-0"
      aria-hidden="true"
    >
      {photoUrl && !failed ? (
        <img
          src={photoUrl}
          alt=""
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{name.charAt(0).toUpperCase() || "U"}</span>
      )}
    </div>
  );
};

/**
 * Who reacted with one emoji: a long press on a reaction pill (a
 * right-click on a computer). The names are the message's own, so they
 * show at once and stay live; the photos are fetched when it opens.
 */
export const ReactionUsersSheet: React.FC<ReactionUsersSheetProps> = ({
  channelId,
  messageId,
  emoji,
  users,
  currentUserId,
  onClose,
}) => {
  const isOpen = emoji !== null;
  // The emoji shown, kept while the sheet slides away
  const [shownEmoji, setShownEmoji] = useState<string | null>(emoji);
  const [shownUsers, setShownUsers] = useState(users);
  const [isAnimating, setIsAnimating] = useState(false);
  const [phone, setPhone] = useState(onPhone);
  const [photos, setPhotos] = useState<Map<number, string | null>>(new Map());
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  // Open: show it and slide it in. Closed: slide it out, then unmount.
  useEffect(() => {
    if (isOpen) {
      setShownEmoji(emoji);
      setPhone(onPhone());
      setDragY(0);
      openedAtRef.current = Date.now();
      const timer = setTimeout(() => setIsAnimating(true), 10);
      return () => clearTimeout(timer);
    }
    setIsAnimating(false);
    const timer = setTimeout(() => setShownEmoji(null), ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isOpen, emoji]);

  // Live while open: someone reacting meanwhile shows up
  useEffect(() => {
    if (isOpen) setShownUsers(users);
  }, [isOpen, users]);

  // The photos, once per opening
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    messagesService
      .reactionUsers(channelId, messageId)
      .then(({ reactions }) => {
        if (cancelled) return;
        const next = new Map<number, string | null>();
        reactions.forEach((reaction) =>
          reaction.users.forEach((user) => next.set(user.id, user.photo_url))
        );
        setPhotos(next);
      })
      .catch(() => {
        // The initials stand in
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, channelId, messageId]);

  const visible = shownEmoji !== null;

  // Focus moves into it, and back to the pill when it closes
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

  // Escape closes it, and only it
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

  if (!visible) return null;

  const shown = isAnimating && isOpen;
  const dragging = dragStartY.current !== null;

  // Dragged down by its handle a third of its height, it closes
  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    dragStartY.current = e.touches[0].clientY;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    e.stopPropagation();
    setDragY(Math.max(0, e.touches[0].clientY - dragStartY.current));
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    dragStartY.current = null;
    const height = sheetRef.current?.offsetHeight ?? 0;
    if (dragY > height * 0.3) onClose();
    else setDragY(0);
  };

  const sheetStyle: React.CSSProperties = phone
    ? {
        transform: shown ? `translateY(${dragY}px)` : "translateY(100%)",
      }
    : { opacity: shown ? 1 : 0 };

  const count = shownUsers.length;

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: shown ? 1 : 0 }}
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
        data-reaction-users
        className={
          phone
            ? `fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[70vh] pb-safe flex flex-col outline-none ${
                dragging ? "" : "transition-transform duration-300 ease-out"
              }`
            : "fixed inset-0 m-auto w-80 h-fit max-h-[70vh] bg-white rounded-2xl shadow-2xl z-60 flex flex-col outline-none transition-opacity duration-150"
        }
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={phone ? "touch-none select-none" : undefined}
          onTouchStart={phone ? handleTouchStart : undefined}
          onTouchMove={phone ? handleTouchMove : undefined}
          onTouchEnd={phone ? handleTouchEnd : undefined}
        >
          {phone && (
            <div className="flex justify-center pt-3 pb-2">
              <div className="w-12 h-1 bg-gray-300 rounded-full" />
            </div>
          )}
          <div
            className={`flex items-center justify-between px-4 pb-2 border-b border-gray-200 ${
              phone ? "" : "pt-3"
            }`}
          >
            <h3
              id={titleId}
              className="flex items-center gap-2 text-lg font-semibold text-gray-900"
            >
              <span className="text-2xl" aria-hidden="true">
                <ReactionEmoji emoji={shownEmoji} />
              </span>
              <span className="sr-only">Reacted with {shownEmoji}:</span>
              <span>
                {count} {count === 1 ? "person" : "people"}
              </span>
            </h3>
            <button
              onClick={onClose}
              className="p-2 -mr-2 text-gray-400 hover:text-gray-600"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <ul className="overflow-y-auto flex-1 py-2" aria-labelledby={titleId}>
          {shownUsers.map((user) => (
            <li
              key={user.id}
              className="flex items-center gap-3 px-4 py-2 text-base text-gray-900"
            >
              <Avatar name={user.name} photoUrl={photos.get(user.id)} />
              <span className="truncate">
                {user.name}
                {user.id === currentUserId && (
                  <span className="text-gray-500"> (you)</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>,
    document.body
  );
};
