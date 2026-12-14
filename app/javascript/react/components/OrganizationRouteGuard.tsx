import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { toast } from "sonner";
import {
  lastSwitchedOrganizationId,
  organizationsService,
} from "../lib/services/organizations";
import { pickDefaultOrganization } from "../lib/utils/defaultOrganization";
import { LoadingSpinner } from "./ui";

interface OrganizationRouteGuardProps {
  children: React.ReactNode;
}

export const OrganizationRouteGuard: React.FC<OrganizationRouteGuardProps> = ({
  children,
}) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  // The organization that was checked and switched to. A page of another
  // one (a tapped notification navigates straight there) waits for the
  // check, so it is never drawn from the old organization's sidebar or
  // ends on "Channel not found" (PCORE-603), and one the user has left
  // says so. Its requests then send the URL's organization
  // (tabOrganization.ts). The switcher switches before navigating, so its
  // pages show at once.
  const [validOrganizationId, setValidOrganizationId] = useState<number | null>(
    null
  );
  const urlOrganizationId = organizationId ? parseInt(organizationId, 10) : null;
  const isValid =
    urlOrganizationId !== null &&
    (validOrganizationId === urlOrganizationId ||
      (validOrganizationId !== null &&
        lastSwitchedOrganizationId() === urlOrganizationId));

  useEffect(() => {
    const validateOrganization = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        // Fetch user's organizations
        const response = await organizationsService.list();
        const organizations = response.organizations;
        const currentOrganizationId = response.current_organization_id;

        // If no organizations exist, redirect to onboarding
        if (organizations.length === 0) {
          navigate("/onboarding/organizations", { replace: true });
          return;
        }

        // If organizationId is provided in URL
        if (organizationId) {
          const orgId = parseInt(organizationId, 10);
          const org = organizations.find((o) => o.id === orgId);

          // If organization exists and user has access, allow access
          if (org) {
            // Switch backend session to this organization
            await organizationsService.switch(orgId);
            setValidOrganizationId(orgId);
            setLoading(false);
            return;
          } else {
            // Not one of theirs (any more): its channels and messages
            // mean nothing in another organization, so open the current
            // (or first) one's home and say why
            const defaultOrg = pickDefaultOrganization(
              organizations,
              currentOrganizationId
            )!;
            toast.error("You're no longer a member of that organization.", {
              id: "organization-not-a-member",
            });
            if (defaultOrg.id !== currentOrganizationId) {
              await organizationsService.switch(defaultOrg.id);
            }
            navigate(`/organizations/${defaultOrg.id}`, { replace: true });
            return;
          }
        } else {
          // No organizationId in URL - backward compatibility
          // Use the session's current organization, or the first one
          const defaultOrg = pickDefaultOrganization(
            organizations,
            currentOrganizationId
          )!;

          // Get current path and add organization ID
          const currentPath = location.pathname;
          // Map legacy paths to organization-scoped paths
          let newPath: string;

          if (currentPath === "/") {
            newPath = `/organizations/${defaultOrg.id}`;
          } else if (currentPath.startsWith("/channels/")) {
            // /channels/:id -> /organizations/:orgId/channels/:id
            newPath = `/organizations/${defaultOrg.id}${currentPath}`;
          } else if (currentPath.startsWith("/dms/")) {
            // /dms/new -> /organizations/:orgId/dms/new
            newPath = `/organizations/${defaultOrg.id}${currentPath}`;
          } else if (currentPath === "/mentions") {
            newPath = `/organizations/${defaultOrg.id}/mentions`;
          } else if (currentPath.startsWith("/organizations/")) {
            // Already has /organizations/ but no valid ID, replace with default org
            newPath = currentPath.replace(
              /^\/organizations\/\d+/,
              `/organizations/${defaultOrg.id}`
            );
          } else {
            // Unknown path, redirect to org root
            newPath = `/organizations/${defaultOrg.id}`;
          }

          // Switch backend session (unless already there) and navigate
          if (defaultOrg.id !== currentOrganizationId) {
            await organizationsService.switch(defaultOrg.id);
          }
          navigate(newPath, { replace: true });
          // Don't set isValid here since we're redirecting
          return;
        }
      } catch (error) {
        console.error("Failed to validate organization:", error);
        // On error, try to redirect to first organization or onboarding
        try {
          const response = await organizationsService.list();
          if (response.organizations.length > 0) {
            const defaultOrg = pickDefaultOrganization(
              response.organizations,
              response.current_organization_id
            )!;
            const currentPath = location.pathname;
            const newPath = currentPath.replace(
              /\/organizations\/\d+/,
              `/organizations/${defaultOrg.id}`
            );
            navigate(newPath || `/organizations/${defaultOrg.id}`, {
              replace: true,
            });
          } else {
            navigate("/onboarding/organizations", { replace: true });
          }
        } catch {
          navigate("/onboarding/organizations", { replace: true });
        }
      }
    };

    validateOrganization();
  }, [organizationId, user, navigate, location.pathname]);

  // Show loading while validating
  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <LoadingSpinner text="Loading organization..." />
      </div>
    );
  }

  // If we have an organizationId in URL but validation hasn't completed yet, keep loading
  // This handles the redirect case where we're navigating to a new URL
  if (organizationId && !isValid) {
    return (
      <div className="h-full flex items-center justify-center">
        <LoadingSpinner text="Loading organization..." />
      </div>
    );
  }

  // If no organizationId in URL, we're either redirecting (handled above) or on a public route
  // Allow children to render - they'll handle their own validation if needed
  return <>{children}</>;
};
