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

const DESCRIPTIONS: Record<ThemePreference, string> = {
  light: "Dark text on a light background.",
  dark: "Light text on a dark background.",
  system: "Follow your device's light or dark setting.",
};

// Light, Dark or Match system (PCORE-232). Saved as soon as it is picked;
// AuthContext applies it from the user, so there is no reload.
export const UserSettingsAppearancePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [saving, setSaving] = useState(false);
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

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Appearance"
          description="Choose how Parletto looks to you."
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
                  className="relative z-10 mt-1 h-4 w-4 accent-parletto-plum"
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
      </div>
    </div>
  );
};
