import { useQuery } from "@tanstack/react-query";
import { channelsService } from "../services/channels";
import { Channel } from "../../types";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  cacheSidebar,
  readCachedSidebar,
  type SidebarKind,
} from "../utils/organizationCache";

// The sidebar paints from last time's list while the live one loads, and
// that one is kept for next time (PCORE-650)
const useSidebarQuery = (
  kind: SidebarKind,
  load: () => Promise<{ channels: Channel[] }>
) => {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const userId = user?.id;

  return useQuery<Channel[]>({
    queryKey: [kind, organizationId],
    queryFn: async () => {
      const response = await load();
      if (userId !== undefined && organizationId !== undefined) {
        cacheSidebar(userId, organizationId, kind, response.channels);
      }
      return response.channels;
    },
    placeholderData: () =>
      userId !== undefined && organizationId !== undefined
        ? readCachedSidebar(userId, organizationId, kind)
        : undefined,
    enabled: !!organizationId, // Only fetch when we have an organization
  });
};

export const useChannels = () =>
  useSidebarQuery("channels", channelsService.list);

export const useDirectMessages = () =>
  useSidebarQuery("directMessages", channelsService.directMessages);
