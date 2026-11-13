import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { channelsService } from "../services/channels";

/**
 * Opens the current user's DM with someone, creating it the first time; if
 * that fails, the New DM form with them picked. Shared by the People page
 * (PCORE-255) and the top search box (PCORE-419). `openingDmWith` is the id
 * of the person whose DM is on its way, so a second click waits.
 */
export function useOpenDirectMessage(organizationId: number | string | undefined) {
  const { user: currentUser } = useAuth();
  const navigate = useNavigate();
  const [openingDmWith, setOpeningDmWith] = useState<number | null>(null);
  const base = `/organizations/${organizationId}`;

  const openDm = async (personId: number) => {
    if (!currentUser || openingDmWith) return;
    setOpeningDmWith(personId);
    try {
      const memberIds = [currentUser.id, personId];
      const existing = await channelsService.checkExistingDM(memberIds);
      const channelId =
        existing.exists && existing.channel_id
          ? existing.channel_id
          : (await channelsService.createDM({ member_ids: memberIds }))
              .channel_id;
      navigate(`${base}/channels/${channelId}`);
    } catch (error) {
      console.error("Failed to open DM:", error);
      navigate(`${base}/dms/new`, { state: { selectedUserId: personId } });
    } finally {
      setOpeningDmWith(null);
    }
  };

  return { openDm, openingDmWith };
}
