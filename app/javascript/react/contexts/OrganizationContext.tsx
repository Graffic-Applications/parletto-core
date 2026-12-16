import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { Organization } from "../types";
import { organizationsService } from "../lib/services/organizations";
import { useAuth } from "./AuthContext";
import {
  cacheOrganizations,
  readCachedOrganizations,
} from "../lib/utils/organizationCache";

interface OrganizationContextType {
  currentOrganization: Organization | null;
  organizations: Organization[];
  loading: boolean;
  setCurrentOrganization: (org: Organization | null) => void;
  /** Resolves to the channel or DM last opened there, if it can still be opened */
  switchOrganization: (orgId: number) => Promise<number | null>;
  refreshOrganizations: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(
  undefined
);

export const OrganizationProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const location = useLocation();
  const { user } = useAuth();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);

  // Extract organizationId from URL path
  const organizationIdMatch = location.pathname.match(/\/organizations\/(\d+)/);
  const organizationId = organizationIdMatch ? organizationIdMatch[1] : null;

  // Derive currentOrganization from URL param and organizations list
  // Only set it if organizations are loaded (not loading) and we have a matching org
  const currentOrganization =
    !loading && organizationId
      ? organizations.find((o) => o.id === Number(organizationId)) || null
      : null;

  const refreshOrganizations = async () => {
    try {
      const response = await organizationsService.list();
      setOrganizations(response.organizations);
      if (user) {
        cacheOrganizations(
          user.id,
          response.organizations,
          response.current_organization_id
        );
      }
    } catch (error) {
      console.error("Failed to fetch organizations:", error);
    } finally {
      setLoading(false);
    }
  };

  const switchOrganization = async (orgId: number) => {
    try {
      const response = await organizationsService.switch(orgId);
      // Navigation will be handled by the component calling this (e.g., OrganizationsSidebar)
      // which will update the URL, causing the context to update automatically
      return response.last_channel_id ?? null;
    } catch (error) {
      console.error("Failed to switch organization:", error);
      throw error;
    }
  };

  const setCurrentOrganization = (_org: Organization | null) => {
    // This is kept for backward compatibility but doesn't do anything
    // since currentOrganization is now derived from URL params
    console.warn(
      "setCurrentOrganization is deprecated. Use URL-based routing instead."
    );
  };

  // Load organizations when user is available
  useEffect(() => {
    if (user) {
      // What this device knew last time, until the server answers
      const cached = readCachedOrganizations(user.id);
      if (cached && cached.organizations.length > 0) {
        setOrganizations(cached.organizations);
        setLoading(false);
      }
      refreshOrganizations();
    } else {
      // Clear organizations when user logs out
      setOrganizations([]);
      setLoading(false);
    }
  }, [user]);

  // When organizationId in URL changes but organization isn't found, refresh once
  // This handles the case where user navigates to a new organization URL
  useEffect(() => {
    if (organizationId && !loading && organizations.length > 0 && user) {
      // Check if the organization exists in our list
      const orgExists = organizations.some(
        (o) => o.id === Number(organizationId)
      );
      // If it doesn't exist, refresh the list once (might be a new organization or stale cache)
      if (!orgExists) {
        refreshOrganizations();
      }
    }
  }, [organizationId, user]);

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
