import { useEffect } from "react";
import { toast } from "sonner";
import { useUpdateAvailable } from "../../lib/hooks/useUpdateAvailable";
import { reloadPage } from "../../lib/utils/fullPageLoad";

export const UPDATE_TOAST_ID = "parletto-update";

/**
 * "Parletto was updated" with a Reload button, once the server runs a newer
 * build than this page (PCORE-714). It stays until reloaded or closed; closed,
 * it comes back only for a later build. Nothing reloads by itself, so a
 * message being typed is never lost, and a reload keeps it anyway: the
 * composer saves its draft on pagehide (useDraft). The reload stays on the
 * same URL, and the service worker caches no pages, so it gets the new
 * build's page and assets. Renders nothing itself.
 */
export const UpdateNotifier: React.FC = () => {
  const { build, dismiss } = useUpdateAvailable();

  useEffect(() => {
    if (!build) return;
    toast("Parletto was updated", {
      id: UPDATE_TOAST_ID,
      description: "Reload to get the new version.",
      duration: Infinity,
      closeButton: true,
      action: { label: "Reload", onClick: reloadPage },
      onDismiss: dismiss,
    });
  }, [build, dismiss]);

  return null;
};
