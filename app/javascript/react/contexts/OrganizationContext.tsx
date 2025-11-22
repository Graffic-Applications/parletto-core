import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { Organization } from "../types";
import { organizationsService } from "../lib/services/organizations";

interface OrganizationContextType {
  currentOrganization: Organization | null;
  organizations: Organization[];
  loading: boolean;
  setCurrentOrganization: (org: Organization | null) => void;
  switchOrganization: (orgId: number) => Promise<void>;
  refreshOrganizations: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(
  undefined
);

export const OrganizationProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [currentOrganization, setCurrentOrganization] =
    useState<Organization | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshOrganizations = async () => {
    try {
      const response = await organizationsService.list();
      setOrganizations(response.organizations);

      // Always sync current organization from session or use newest/first org
      if (response.organizations.length > 0) {
        // Try to get from session storage
        const sessionOrgId = sessionStorage.getItem("current_organization_id");
        let org = sessionOrgId
          ? response.organizations.find((o) => o.id === Number(sessionOrgId))
          : null;
        
        // If no sessionStorage org found, use the most recently created (newest)
        // This handles the case where backend set session but frontend doesn't know the ID
        if (!org) {
          org = response.organizations.sort((a, b) => 
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )[0];
        }
        
        if (org) {
          // Always update if we found an org (either from session or newest one)
          // This ensures we're in sync with the backend session
          setCurrentOrganization(org);
          sessionStorage.setItem("current_organization_id", String(org.id));
        } else if (currentOrganization) {
          // If session org not found but we have a current org, check if it still exists
          const currentOrgExists = response.organizations.find((o) => o.id === currentOrganization.id);
          if (!currentOrgExists) {
            // Current org no longer exists, use first available
            setCurrentOrganization(response.organizations[0]);
            sessionStorage.setItem("current_organization_id", String(response.organizations[0].id));
          }
        }
      } else {
        // No organizations available
        setCurrentOrganization(null);
        sessionStorage.removeItem("current_organization_id");
      }
    } catch (error) {
      console.error("Failed to fetch organizations:", error);
    } finally {
      setLoading(false);
    }
  };

  const switchOrganization = async (orgId: number) => {
    try {
      await organizationsService.switch(orgId);
      const org = organizations.find((o) => o.id === orgId);
      if (org) {
        setCurrentOrganization(org);
        sessionStorage.setItem("current_organization_id", String(orgId));
        // Reload page to get fresh data
        window.location.href = "/";
      }
    } catch (error) {
      console.error("Failed to switch organization:", error);
    }
  };

  useEffect(() => {
    refreshOrganizations();
  }, []);

  return (
    <OrganizationContext.Provider
      value={{
        currentOrganization,
        organizations,
        loading,
        setCurrentOrganization,
        switchOrganization,
        refreshOrganizations,
      }}
    >
      {children}
    </OrganizationContext.Provider>
  );
};

export const useOrganization = (): OrganizationContextType => {
  const context = useContext(OrganizationContext);
  if (context === undefined) {
    throw new Error(
      "useOrganization must be used within an OrganizationProvider"
    );
  }
  return context;
};
