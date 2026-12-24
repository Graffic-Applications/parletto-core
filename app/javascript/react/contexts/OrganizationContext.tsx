import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { Organization } from "../types";
import { organizationsService } from "../lib/services/organizations";
import { useAuth } from "./AuthContext";
import { useNotificationSubscription } from "./NotificationsContext";
import { useRefreshOnForeground } from "../lib/hooks/useRefreshOnForeground";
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
  /** When the server last answered the list; null while only the cache has */
  fetchedAt: number | null;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(
  undefined
);

export const OrganizationProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const location = useLocation();
  const { user } = useAuth();
  // What this device knew last time draws the very first render. Read only
  // in the effect below, the first commit showed Layout's "Loading..." until
  // the effect ran (PCORE-713).
  const [launchOrganizations] = useState(() => {
    const cached = user ? readCachedOrganizations(user.id) : null;
    return cached && cached.organizations.length > 0
      ? cached.organizations
      : null;
  });
  const [organizations, setOrganizations] = useState<Organization[]>(
    launchOrganizations ?? []
  );
  const [loading, setLoading] = useState(launchOrganizations === null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  // Only the latest request's answer is kept: a push and a return to the
  // foreground can overlap, and an older answer may arrive last
  const requestRef = useRef(0);

  // Extract organizationId from URL path
  const organizationIdMatch = location.pathname.match(/\/organizations\/(\d+)/);
  const organizationId = organizationIdMatch ? organizationIdMatch[1] : null;

  // Derive currentOrganization from URL param and organizations list
  // Only set it if organizations are loaded (not loading) and we have a matching org
  const currentOrganization =
    !loading && organizationId
      ? organizations.find((o) => o.id === Number(organizationId)) || null
      : null;

  // The one way the list is fetched, so the cache always gets the answer
  const refreshOrganizations = async () => {
    const request = ++requestRef.current;
    try {
      const response = await organizationsService.list();
      if (request !== requestRef.current) return;
      setOrganizations(response.organizations);
      setFetchedAt(Date.now());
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
      if (request === requestRef.current) setLoading(false);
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
      requestRef.current++;
      setOrganizations([]);
      setFetchedAt(null);
      setLoading(false);
    }
  }, [user]);

  // Created, joined, left, renamed or deleted on another device or in
  // another tab (MembershipBroadcast): the switcher shows it at once
  // (PCORE-651). If the open organization is gone, OrganizationRouteGuard
  // sees it in the new list and leaves it.
  useNotificationSubscription((data) => {
    if (data.type === "organizations_changed" && user) {
      void refreshOrganizations();
    }
  });

  // And what a phone that was asleep, or a tab left in the background,
  // missed of those
  useRefreshOnForeground(() => void refreshOrganizations(), {
    enabled: !!user,
  });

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
        fetchedAt,
      }}
    >
      {children}
    </OrganizationContext.Provider>
  );
};

// For components also rendered outside the provider: undefined there
export const useOptionalOrganization = (): OrganizationContextType | undefined =>
  useContext(OrganizationContext);

export const useOrganization = (): OrganizationContextType => {
  const context = useContext(OrganizationContext);
  if (context === undefined) {
    throw new Error(
      "useOrganization must be used within an OrganizationProvider"
    );
  }
  return context;
};
