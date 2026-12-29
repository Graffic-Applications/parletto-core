import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { SkinTones } from "emoji-picker-react";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../services/users";
import { skinToneOf, type SkinTone } from "../utils/skinTone";

// The current user and setUser; nothing outside an AuthProvider
const useOptionalAuth = () => {
  try {
    return useAuth();
  } catch {
    return undefined;
  }
};

// The user's skin tone and a setter that saves it: applied at once, put
// back if the save fails. Neutral and a no-op outside an AuthProvider (a
// component test).
export const useSkinTone = (): {
  skinTone: SkinTone;
  setSkinTone: (next: SkinTone) => Promise<void>;
} => {
  const auth = useOptionalAuth();
  const skinTone = skinToneOf(auth?.user?.skin_tone);
  const setUser = auth?.setUser;

  const setSkinTone = useCallback(
    async (next: SkinTone) => {
      if (!setUser || next === skinTone) return;
      const previous = skinTone;
      // The response is not applied, so a slow one can't undo a quicker
      // second pick
      setUser((current) => (current ? { ...current, skin_tone: next } : current));
      try {
        await usersService.update({ skin_tone: next });
      } catch (error) {
        console.error("Error updating skin tone:", error);
        setUser((current) =>
          current?.skin_tone === next
            ? { ...current, skin_tone: previous }
            : current
        );
        toast.error("Failed to save the skin tone. Please try again.");
      }
    },
    [setUser, skinTone]
  );

  return { skinTone, setSkinTone };
};

// Props for an EmojiPicker: its tone selector starts on the user's tone,
// and a change there is the user's new tone everywhere
export const useSkinTonePicker = () => {
  const { skinTone, setSkinTone } = useSkinTone();
  return useMemo(
    () => ({
      defaultSkinTone: skinTone as SkinTones,
      onSkinToneChange: (next: SkinTones) => void setSkinTone(skinToneOf(next)),
    }),
    [skinTone, setSkinTone]
  );
};
