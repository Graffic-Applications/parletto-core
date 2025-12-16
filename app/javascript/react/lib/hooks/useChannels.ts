import { useQuery } from "@tanstack/react-query";
import { channelsService } from "../services/channels";
import { Channel } from "../../types";
import { useOrganization } from "../../contexts/OrganizationContext";

export const useChannels = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;

  return useQuery<Channel[]>({
    queryKey: ["channels", organizationId],
    queryFn: async () => {
      const response = await channelsService.list();
      return response.channels;
    },
    enabled: !!organizationId, // Only fetch when we have an organization
  });
};

export const useDirectMessages = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;

  return useQuery<Channel[]>({
    queryKey: ["directMessages", organizationId],
    queryFn: async () => {
      const response = await channelsService.directMessages();
      return response.channels;
    },
    enabled: !!organizationId, // Only fetch when we have an organization
  });
};
