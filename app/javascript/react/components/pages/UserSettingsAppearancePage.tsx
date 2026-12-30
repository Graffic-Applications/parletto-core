import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { PageHeader } from "../layout/PageHeader";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import {
  THEME_OPTIONS,
  isThemePreference,
  type ThemePreference,
} from "../../lib/utils/theme";
import {
  TIME_FORMAT_OPTIONS,
  isTimeFormatPreference,
  localeUses24Hour,
  type TimeFormatPreference,
} from "../../lib/utils/timeFormat";
import {
  REDUCED_MOTION_OPTIONS,
  type ReducedMotionPreference,
} from "../../lib/utils/reducedMotion";
import { useReducedMotion } from "../../lib/hooks/useReducedMotion";
import { useTextSize } from "../../lib/hooks/useTextSize";
import { TEXT_SIZE_OPTIONS } from "../../lib/utils/textSize";
import {
  readHapticsEnabled,
  writeHapticsEnabled,
} from "../../lib/utils/haptics";
import { useSkinTone } from "../../lib/hooks/useSkinTone";
import { SKIN_TONE_OPTIONS, withSkinTone } from "../../lib/utils/skinTone";
import {
  MESSAGE_DISPLAY_OPTIONS,
  isMessageDisplay,
  type MessageDisplay,
} from "../../lib/utils/messageDisplay";
import { QuickReactionsSection } from "../forms/QuickReactionsSection";

const DESCRIPTIONS: Record<ThemePreference, string> = {
  light: "Dark text on a light background.",
  dark: "Light text on a dark background.",
  system: "Follow your device's light or dark setting.",
};

// "15:45" in 24-hour, "3:45 PM" in 12-hour
const timeFormatDescription = (value: TimeFormatPreference | null) => {
  if (value === "24h") return "15:45";
  if (value === "12h") return "3:45 PM";
  return `Follow your device's language and region (now ${
    localeUses24Hour() ? "15:45" : "3:45 PM"
  }).`;
};

const reducedMotionDescription = (
  value: ReducedMotionPreference,
  systemReduces: boolean
) =>
  value === "on"
    ? "Panels, sheets and notices appear in place, without sliding or zooming."
    : `Animate, unless your device is set to reduce motion (now ${
        systemReduces ? "reduced" : "animated"
      }).`;

// Light, Dark or Match system, the message display, the text size, the skin
// tone, emoticons, the quick reactions, the time format, Reduce motion and
// Haptic feedback. Saved as soon as picked; the user in AuthContext drives
// the account ones, so there is no reload. Text size, Reduce motion and
// Haptic feedback are kept on this device, like device settings.
export const UserSettingsAppearancePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [saving, setSaving] = useState(false);
  const reducedMotion = useReducedMotion();
  const textSize = useTextSize();
  const [haptics, setHaptics] = useState(readHapticsEnabled);
  // The same tone as the emoji pickers' selector
  const { skinTone, setSkinTone } = useSkinTone();
  const theme: ThemePreference = isThemePreference(user?.theme)
    ? user.theme
    : "system";

  const updateTheme = async (next: ThemePreference) => {
    if (!user || next === theme) return;
    const previousTheme = user.theme;
    // Apply at once; put it back if the save fails. The response is not
    // applied, so a slow one can't undo a quicker second pick.
    setUser({ ...user, theme: next });
    setSaving(true);
    try {
      await usersService.update({ theme: next });
    } catch (error) {
      console.error("Error updating theme:", error);
      setUser((current) =>
        current?.theme === next ? { ...current, theme: previousTheme } : current
      );
      toast.error("Failed to update the theme. Please try again.");
    } finally {
      setSaving(false);
    }
  };

// Clean (avatars) or Compact (no avatars, the name inline)
const messageDisplay: MessageDisplay = isMessageDisplay(user?.message_display)
  ? user.message_display
  : "clean";

const updateMessageDisplay = async (next: MessageDisplay) => {
  if (!user || next === messageDisplay) return;
  const previous = user.message_display;
  // As with the theme: apply at once, put back on failure
  setUser({ ...user, message_display: next });
  setSaving(true);
  try {
    await usersService.update({ message_display: next });
  } catch (error) {
    console.error("Error updating message display:", error);
    setUser((current) =>
      current?.message_display === next
        ? { ...current, message_display: previous }
        : current
    );
    toast.error("Failed to update the message display. Please try again.");
  } finally {
    setSaving(false);
  }
};

  // ":)" becomes 🙂 in the composer; on unless turned off
  const convertEmoticons = user?.convert_emoticons !== false;

  const updateConvertEmoticons = async (next: boolean) => {
    if (!user || next === convertEmoticons) return;
    const previous = user.convert_emoticons;
    // As with the theme: apply at once, put back on failure
    setUser({ ...user, convert_emoticons: next });
    setSaving(true);
    try {
      await usersService.update({ convert_emoticons: next });
    } catch (error) {
      console.error("Error updating emoticons:", error);
      setUser((current) =>
        current?.convert_emoticons === next
          ? { ...current, convert_emoticons: previous }
          : current
      );
      toast.error("Failed to update the emoticon setting. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // 12-hour, 24-hour or Auto (null)
  const timeFormat = isTimeFormatPreference(user?.time_format)
    ? user.time_format
    : null;

  const updateTimeFormat = async (next: TimeFormatPreference | null) => {
    if (!user || next === timeFormat) return;
    const previous = user.time_format ?? null;
    // As with the theme: apply at once, put back on failure
    setUser({ ...user, time_format: next });
    setSaving(true);
    try {
      await usersService.update({ time_format: next });
    } catch (error) {
      console.error("Error updating time format:", error);
      setUser((current) =>
        (current?.time_format ?? null) === next
          ? { ...current!, time_format: previous }
          : current
      );
      toast.error("Failed to update the time format. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Appearance"
          description="Choose how Parletto looks to you, how messages are laid out, the text size, your emoji skin tone, emoticons and quick reactions, how it shows times, and how much it moves and buzzes."
          onBack={() => navigate("/user/settings")}
          backAriaLabel="Back to settings"
        />

        <fieldset
          className="bg-white border border-gray-200 rounded-lg p-6"
          aria-busy={saving}
        >
          <legend className="sr-only">Theme</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-4">Theme</h3>
          <div className="space-y-3">
            {THEME_OPTIONS.map((option) => (
              // The label is stretched over the card, so all of it picks
              <div
                key={option.value}
                className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
              >
                <input
                  type="radio"
                  id={`theme_${option.value}`}
                  name="theme"
                  value={option.value}
                  checked={theme === option.value}
                  onChange={() => void updateTheme(option.value)}
                  aria-describedby={`theme_${option.value}_description`}
                  className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
                />
                <div className="text-sm">
                  <label
                    htmlFor={`theme_${option.value}`}
                    className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                  >
                    {option.label}
                  </label>
                  <p
                    id={`theme_${option.value}_description`}
                    className="text-gray-600"
                  >
                    {DESCRIPTIONS[option.value]}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset
          className="mt-6 bg-white border border-gray-200 rounded-lg p-6"
          aria-busy={saving}
        >
          <legend className="sr-only">Message display</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-4">
            Message display
          </h3>
          <div className="space-y-3">
            {MESSAGE_DISPLAY_OPTIONS.map((option) => {
              const id = `message_display_${option.value}`;
              return (
                <div
                  key={id}
                  className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
                >
                  <input
                    type="radio"
                    id={id}
                    name="message_display"
                    value={option.value}
                    checked={messageDisplay === option.value}
                    onChange={() => void updateMessageDisplay(option.value)}
                    aria-describedby={`${id}_description`}
                    className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
                  />
                  <div className="text-sm">
                    <label
                      htmlFor={id}
                      className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                    >
                      {option.label}
                    </label>
                    <p id={`${id}_description`} className="text-gray-600">
                      {option.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-6 bg-white border border-gray-200 rounded-lg p-6">
          <legend className="sr-only">Text size</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-1">
            Text size
          </h3>
          <p className="text-sm text-gray-600 mb-4">
            Makes all of Parletto smaller or bigger. Saved on this device only.
          </p>
          <div className="space-y-3">
            {TEXT_SIZE_OPTIONS.map((option) => {
              const id = `text_size_${option.value}`;
              return (
                <div
                  key={id}
                  className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
                >
                  <input
                    type="radio"
                    id={id}
                    name="text_size"
                    value={option.value}
                    checked={textSize.preference === option.value}
                    onChange={() => textSize.setPreference(option.value)}
                    aria-describedby={`${id}_description`}
                    className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
                  />
                  <div className="text-sm">
                    <label
                      htmlFor={id}
                      className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                    >
                      {option.label}
                    </label>
                    <p id={`${id}_description`} className="text-gray-600">
                      {option.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-6 bg-white border border-gray-200 rounded-lg p-6">
          <legend className="sr-only">Skin tone</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-1">
            Skin tone
          </h3>
          <p className="text-sm text-gray-600 mb-4">
            Used for emoji in every picker, your quick reactions and
            :shortcodes:. You can also change it with the hand in any emoji
            picker.
          </p>
          <div className="flex flex-wrap gap-2">
            {SKIN_TONE_OPTIONS.map((option) => {
              const id = `skin_tone_${option.value}`;
              return (
                <div
                  key={id}
                  className="relative flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
                >
                  <input
                    type="radio"
                    id={id}
                    name="skin_tone"
                    value={option.value}
                    checked={skinTone === option.value}
                    onChange={() => void setSkinTone(option.value)}
                    className="relative z-10 h-4 w-4 accent-parletto-plum"
                  />
                  <label
                    htmlFor={id}
                    className="flex items-center gap-1.5 text-sm font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                  >
                    <span aria-hidden="true" className="text-xl leading-none">
                      {withSkinTone("✋", option.value)}
                    </span>
                    {option.label}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>

        <QuickReactionsSection />

        <fieldset
          className="mt-6 bg-white border border-gray-200 rounded-lg p-6"
          aria-busy={saving}
        >
          <legend className="sr-only">Emoticons</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-4">
            Emoticons
          </h3>
          <div className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum">
            <input
              type="checkbox"
              id="convert_emoticons"
              name="convert_emoticons"
              checked={convertEmoticons}
              onChange={(event) =>
                void updateConvertEmoticons(event.target.checked)
              }
              aria-describedby="convert_emoticons_description"
              className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
            />
            <div className="text-sm">
              <label
                htmlFor="convert_emoticons"
                className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
              >
                Convert typed emoticons to emoji
              </label>
              <p id="convert_emoticons_description" className="text-gray-600">
                In messages, :D and a space becomes 😃, and &lt;3 becomes ❤️.
              </p>
            </div>
          </div>
        </fieldset>

        <fieldset
          className="mt-6 bg-white border border-gray-200 rounded-lg p-6"
          aria-busy={saving}
        >
          <legend className="sr-only">Time format</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-4">
            Time format
          </h3>
          <div className="space-y-3">
            {TIME_FORMAT_OPTIONS.map((option) => {
              const id = `time_format_${option.value ?? "auto"}`;
              return (
                <div
                  key={id}
                  className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
                >
                  <input
                    type="radio"
                    id={id}
                    name="time_format"
                    value={option.value ?? "auto"}
                    checked={timeFormat === option.value}
                    onChange={() => void updateTimeFormat(option.value)}
                    aria-describedby={`${id}_description`}
                    className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
                  />
                  <div className="text-sm">
                    <label
                      htmlFor={id}
                      className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                    >
                      {option.label}
                    </label>
                    <p id={`${id}_description`} className="text-gray-600">
                      {timeFormatDescription(option.value)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="mt-6 bg-white border border-gray-200 rounded-lg p-6">
          <legend className="sr-only">Motion</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-1">Motion</h3>
          <p className="text-sm text-gray-600 mb-4">
            Saved on this device only.
          </p>
          <div className="space-y-3">
            {REDUCED_MOTION_OPTIONS.map((option) => {
              const id = `reduce_motion_${option.value}`;
              return (
                <div
                  key={id}
                  className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum"
                >
                  <input
                    type="radio"
                    id={id}
                    name="reduce_motion"
                    value={option.value}
                    checked={reducedMotion.preference === option.value}
                    onChange={() => reducedMotion.setPreference(option.value)}
                    aria-describedby={`${id}_description`}
                    className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
                  />
                  <div className="text-sm">
                    <label
                      htmlFor={id}
                      className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
                    >
                      {option.label}
                    </label>
                    <p id={`${id}_description`} className="text-gray-600">
                      {reducedMotionDescription(
                        option.value,
                        reducedMotion.systemReduces
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-6 bg-white border border-gray-200 rounded-lg p-6">
          <legend className="sr-only">Haptic feedback</legend>
          <h3 className="text-lg font-semibold text-gray-900 mb-1">
            Haptic feedback
          </h3>
          <p className="text-sm text-gray-600 mb-4">
            Saved on this device only.
          </p>
          <div className="relative flex items-start gap-3 p-3 border border-gray-200 rounded-md hover:bg-gray-50 has-[:checked]:border-parletto-plum">
            <input
              type="checkbox"
              id="haptic_feedback"
              name="haptic_feedback"
              checked={haptics}
              onChange={(event) => {
                writeHapticsEnabled(event.target.checked);
                setHaptics(event.target.checked);
              }}
              aria-describedby="haptic_feedback_description"
              className="relative z-10 mt-1 h-4 w-4 shrink-0 accent-parletto-plum"
            />
            <div className="text-sm">
              <label
                htmlFor="haptic_feedback"
                className="block font-medium text-gray-900 cursor-pointer after:absolute after:inset-0"
              >
                Haptic feedback
              </label>
              <p id="haptic_feedback_description" className="text-gray-600">
                A short tick when a long press opens a message's actions, a
                swipe will reply and a pull will refresh. Not while motion is
                reduced, and not in Safari on iPhone.
              </p>
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  );
};
