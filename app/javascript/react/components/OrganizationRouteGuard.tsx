import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { organizationsService } from "../lib/services/organizations";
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
  const [isValid, setIsValid] = useState(false);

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
            setIsValid(true);
            setLoading(false);
            return;
          } else {
            // Invalid organization ID, redirect to first available organization
            const firstOrg = organizations[0];
            const currentPath = location.pathname;
            // Replace organizationId in path with valid one
            const newPath = currentPath.replace(
              `/organizations/${organizationId}`,
              `/organizations/${firstOrg.id}`
            );
            navigate(newPath, { replace: true });
            return;
          }
        } else {
          // No organizationId in URL - backward compatibility
          // Try to get from session (via API) or use first organization
          const firstOrg = organizations[0];

          // Get current path and add organization ID
          const currentPath = location.pathname;
          // Map legacy paths to organization-scoped paths
          let newPath: string;

          if (currentPath === "/") {
            newPath = `/organizations/${firstOrg.id}`;
          } else if (currentPath.startsWith("/channels/")) {
            // /channels/:id -> /organizations/:orgId/channels/:id
            newPath = `/organizations/${firstOrg.id}${currentPath}`;
          } else if (currentPath.startsWith("/dms/")) {
            // /dms/new -> /organizations/:orgId/dms/new
            newPath = `/organizations/${firstOrg.id}${currentPath}`;
          } else if (currentPath === "/mentions") {
            newPath = `/organizations/${firstOrg.id}/mentions`;
          } else if (currentPath.startsWith("/organizations/")) {
            // Already has /organizations/ but no valid ID, replace with first org
            newPath = currentPath.replace(
              /^\/organizations\/\d+/,
              `/organizations/${firstOrg.id}`
            );
          } else {
            // Unknown path, redirect to org root
            newPath = `/organizations/${firstOrg.id}`;
          }

          // Switch backend session and navigate
          await organizationsService.switch(firstOrg.id);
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
            const firstOrg = response.organizations[0];
            const currentPath = location.pathname;
            const newPath = currentPath.replace(
              /\/organizations\/\d+/,
              `/organizations/${firstOrg.id}`
            );
            navigate(newPath || `/organizations/${firstOrg.id}`, {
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
      <div className="h-screen flex items-center justify-center">
        <LoadingSpinner text="Loading organization..." />
      </div>
    );
  }

  // If we have an organizationId in URL but validation hasn't completed yet, keep loading
  // This handles the redirect case where we're navigating to a new URL
  if (organizationId && !isValid) {
    return (
      <div className="h-screen flex items-center justify-center">
        <LoadingSpinner text="Loading organization..." />
      </div>
    );
  }

  // If no organizationId in URL, we're either redirecting (handled above) or on a public route
  // Allow children to render - they'll handle their own validation if needed
  return <>{children}</>;
};
