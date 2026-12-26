import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  BellOff,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Settings,
  Smile,
  X,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { isStatusActive } from "../../contexts/PresenceContext";
import { useNotificationsPause } from "../../lib/hooks/useNotificationsPause";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import {
  NOTIFICATION_PAUSE_PRESETS,
  formatNotificationsPausedUntil,
} from "../../lib/utils/notificationPausePresets";
import { BACKDROP_CLICK_GUARD_MS } from "../messages/MessageBottomSheet";

const ANIMATION_MS = 300;

// Settings → About Me, scrolled to "Set a status"
export const STATUS_SETTINGS_PATH = "/user/settings/about#status";

interface YouSheetProps {
  open: boolean;
  onClose: () => void;
  /** Set yourself as away / active: the user's presence_visible. */
  manualAway?: { away: boolean; onToggle: () => void };
  manualAwayLabel: (away: boolean) => string;
}

const rowClassName =
  "w-full flex items-center gap-3 px-4 py-2 min-h-11 text-gray-700 hover:bg-gray-50 transition-colors";
const iconClassName =
  "w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500";

/**
 * Slack's You tab on a phone: the avatar in the top bar opens it, with
 * your status, Pause notifications, away and Preferences one tap away.
 */
export const YouSheet: React.FC<YouSheetProps> = ({
  open,
  onClose,
  manualAway,
  manualAwayLabel,
}) => {
  const { user } = useAuth();
  const { pausedUntil, pausedBySchedule, pause, resume, saving } =
    useNotificationsPause();
  const [visible, setVisible] = useState(open);
  const [isAnimating, setIsAnimating] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  // Open: show it and slide it in. Closed: slide it out, then unmount.
  useEffect(() => {
    if (open) {
      setVisible(true);
      setShowPresets(false);
      setDragY(0);
      openedAtRef.current = Date.now();
      const timer = setTimeout(() => setIsAnimating(true), 10);
      return () => clearTimeout(timer);
    }
    setIsAnimating(false);
    const timer = setTimeout(() => setVisible(false), ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [open]);

  useCloseOnBack(open, onClose);

  // Focus moves into it, and back to the avatar when it closes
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
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose]);

  if (!visible) return null;

  const shown = isAnimating && open;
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

  const status =
    user &&
    isStatusActive({
      emoji: user.status_emoji ?? null,
      text: user.status_text ?? null,
      expires_at: user.status_expires_at ?? null,
    })
      ? { emoji: user.status_emoji, text: user.status_text }
      : null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: shown ? 1 : 0 }}
        onClick={() => {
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
        data-you-sheet
        className={`fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[85vh] pb-safe flex flex-col outline-none ${
          dragging ? "" : "transition-transform duration-300 ease-out"
        }`}
        style={{
          transform: shown ? `translateY(${dragY}px)` : "translateY(100%)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="touch-none select-none"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex justify-center pt-3 pb-2">
            <div className="w-12 h-1 bg-gray-300 rounded-full" />
          </div>
          <div className="flex items-center gap-3 px-4 pb-3 border-b border-gray-200">
            <span className="w-10 h-10 rounded-full flex items-center justify-center text-off-white font-semibold bg-parletto-plum overflow-hidden shrink-0">
              {user?.photo_url ? (
                <img src={user.photo_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <span aria-hidden="true">
                  {user?.name?.charAt(0).toUpperCase() || "U"}
                </span>
              )}
            </span>
            <h3
              id={titleId}
              className="flex-1 min-w-0 text-lg font-semibold text-gray-900 truncate"
            >
              {user?.name || "You"}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 -mr-3 flex items-center justify-center text-gray-400 hover:text-gray-600"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 py-2">
          {/* Your status, edited in Settings → About Me */}
          <Link
            to={STATUS_SETTINGS_PATH}
            onClick={onClose}
            className={rowClassName}
            data-you-sheet-status
          >
            <span className={iconClassName}>
              {status?.emoji ? (
                <span className="text-xl" aria-hidden="true">
                  {status.emoji}
                </span>
              ) : (
                <Smile className="w-5 h-5" />
              )}
            </span>
            <span className="flex-1 min-w-0 text-left text-sm font-medium truncate">
              {status?.text || "Set a status"}
            </span>
            {status && <span className="text-sm text-parletto-plum">Edit</span>}
          </Link>

          {/* Pause notifications: the settings page's presets, or Resume */}
          {pausedUntil ? (
            <div className="flex items-center gap-3 px-4 py-2 min-h-11 text-gray-700">
              <span className={iconClassName}>
                <BellOff className="w-5 h-5" />
              </span>
              <span className="flex-1 text-left text-sm font-medium">
                {formatNotificationsPausedUntil(pausedUntil, {
                  bySchedule: pausedBySchedule,
                })}
              </span>
              {pausedBySchedule ? (
                <Link
                  to="/user/settings/notifications"
                  onClick={onClose}
                  className="min-h-11 px-3 flex items-center rounded-lg text-sm font-medium text-parletto-plum hover:bg-parletto-plum/10 transition-colors"
                >
                  Schedule
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    resume();
                    onClose();
                  }}
                  disabled={saving}
                  className="min-h-11 px-3 rounded-lg text-sm font-medium text-parletto-plum hover:bg-parletto-plum/10 transition-colors disabled:opacity-50"
                >
                  Resume
                </button>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowPresets((value) => !value)}
                aria-expanded={showPresets}
                className={rowClassName}
              >
                <span className={iconClassName}>
                  <BellOff className="w-5 h-5" />
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  Pause notifications
                </span>
                {showPresets ? (
                  <ChevronDown className="w-4 h-4 text-gray-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                )}
              </button>
              {showPresets && (
                <div className="pl-16 pr-4" data-pause-presets>
                  {NOTIFICATION_PAUSE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        pause(preset.until(new Date()));
                        onClose();
                      }}
                      disabled={!user || saving}
                      className="w-full text-left min-h-11 px-3 rounded-lg text-sm text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {manualAway && (
            <button
              type="button"
              onClick={() => {
                manualAway.onToggle();
                onClose();
              }}
              className={rowClassName}
            >
              <span className={iconClassName}>
                {manualAway.away ? (
                  <CircleDot className="w-5 h-5" />
                ) : (
                  <Circle className="w-5 h-5" />
                )}
              </span>
              <span className="flex-1 text-left text-sm font-medium">
                {manualAwayLabel(manualAway.away)}
              </span>
            </button>
          )}

          <div className="my-2 border-t border-gray-200" />

          <Link to="/user/settings" onClick={onClose} className={rowClassName}>
            <span className={iconClassName}>
              <Settings className="w-5 h-5" />
            </span>
            <span className="flex-1 text-left text-sm font-medium">
              Preferences
            </span>
          </Link>
        </div>
      </div>
    </>,
    document.body,
  );
};
