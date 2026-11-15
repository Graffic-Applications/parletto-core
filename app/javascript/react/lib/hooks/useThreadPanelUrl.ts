import { MutableRefObject, useEffect, useRef } from "react";
import { useParams } from "react-router-dom";

export interface UseThreadPanelUrlOptions {
  channelId: number;
  rootMessageId: number;
}

/**
 * Hook to manage URL updates when thread panel opens/closes. Returns
 * whether opening the panel pushed the thread's URL, so the channel's is
 * the history entry before it.
 */
export function useThreadPanelUrl({
  channelId,
  rootMessageId,
}: UseThreadPanelUrlOptions): MutableRefObject<boolean> {
  const pushedRef = useRef(false);
  const { organizationId: urlOrganizationId } = useParams<{
    organizationId?: string;
  }>();

  useEffect(() => {
    const desiredPath = urlOrganizationId
      ? `/organizations/${urlOrganizationId}/channels/${channelId}/threads/${rootMessageId}`
      : `/channels/${channelId}/threads/${rootMessageId}`;
    pushedRef.current = window.location.pathname !== desiredPath;
    if (pushedRef.current) {
      history.pushState({}, "", desiredPath);
    }

    return () => {
      // Reset URL when panel closes
      const channelPath = urlOrganizationId
        ? `/organizations/${urlOrganizationId}/channels/${channelId}`
        : `/channels/${channelId}`;
      if (window.location.pathname !== channelPath) {
        history.pushState({}, "", channelPath);
      }
    };
  }, [channelId, rootMessageId, urlOrganizationId]);

  return pushedRef;
}

