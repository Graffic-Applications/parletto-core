import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../contexts/OrganizationContext";
import { organizationsService } from "../services/organizations";

export const useOrganizationRole = () => {
  const { currentOrganization } = useOrganization();

  return useQuery({
    queryKey: ["organizationRole", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization) {
        return null;
      }
      const response = await organizationsService.show(currentOrganization.id);
      return response.organization.user_role;
    },
    enabled: !!currentOrganization,
  });
};

