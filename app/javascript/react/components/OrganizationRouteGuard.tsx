import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { toast } from "sonner";
import {
  lastSwitchedOrganizationId,
  organizationThisPageChose,
  organizationsService,
} from "../lib/services/organizations";
import { pickDefaultOrganization } from "../lib/utils/defaultOrganization";
import {
  cacheOrganizations,
  readCachedOrganizations,
} from "../lib/utils/organizationCache";
import { LoadingSpinner } from "./ui";

interface OrganizationRouteGuardProps {
  children: React.ReactNode;
}

// The organization-scoped path for a URL without an organization id
const organizationPath = (currentPath: string, organizationId: number) => {
  if (currentPath === "/") return `/organizations/${organizationId}`;
  // /channels/:id, /dms/new -> /organizations/:orgId/...
  if (currentPath.startsWith("/channels/") || currentPath.startsWith("/dms/")) {
    return `/organizations/${organizationId}${currentPath}`;
  }
  if (currentPath === "/mentions") {
    return `/organizations/${organizationId}/mentions`;
  }
  if (currentPath.startsWith("/organizations/")) {
    // Already has /organizations/ but no valid ID, replace with default org
    return currentPath.replace(
      /^\/organizations\/\d+/,
      `/organizations/${organizationId}`
    );
  }
  // Unknown path, redirect to org root
  return `/organizations/${organizationId}`;
};

export const OrganizationRouteGuard: React.FC<OrganizationRouteGuardProps> = ({
  children,
}) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const urlOrganizationId = organizationId ? parseInt(organizationId, 10) : null;
  // Read once, so even the first frame is the page and not the spinner
  const [cachedAtMount] = useState(() =>
    user ? readCachedOrganizations(user.id) : null
  );
  const knownAtMount =
    urlOrganizationId !== null &&
    !!cachedAtMount?.organizations.some((o) => o.id === urlOrganizationId);
  const [loading, setLoading] = useState(!knownAtMount);
  // The organization that was checked. A page of another one (a tapped
  // notification navigates straight there) waits for the check, so it is
  // never drawn from the old organization's sidebar or ends on "Channel not
  // found" (PCORE-603), and one the user has left says so. One this device
  // already knows the user is in (organizationCache.ts) shows at once while
  // the check runs, and is left if the check says so (PCORE-650). Its
  // requests send the URL's organization (tabOrganization.ts), so they
  // never need the session's switch() to have landed. The switcher
  // switches before navigating, so its pages show at once.
  const [validOrganizationId, setValidOrganizationId] = useState<number | null>(
    knownAtMount ? urlOrganizationId : null
  );
  const isValid =
    urlOrganizationId !== null &&
    (validOrganizationId === urlOrganizationId ||
      (validOrganizationId !== null &&
        lastSwitchedOrganizationId() === urlOrganizationId));
  // Bumped to check again without a change of URL
  const [recheck, setRecheck] = useState(0);
  const { organizations, fetchedAt } = useOrganization();

  // The organizations list came back from the server without this one: the
  // user left or was removed on another device, or it was deleted, and an
  // organizations_changed push or a return to the foreground refetched it
  // (PCORE-651). Check again, which leaves it and says why.
  useEffect(() => {
    if (fetchedAt === null || !isValid || urlOrganizationId === null) return;
    if (!organizations.some((o) => o.id === urlOrganizationId)) {
      setRecheck((n) => n + 1);
    }
    // Only a new answer from the server, not a change of URL, which the
    // check below handles itself
  }, [fetchedAt]);

  useEffect(() => {
    let cancelled = false;

    if (!user) {
      setLoading(false);
      return;
    }

    // Open from what this device knew last time
    const cached = readCachedOrganizations(user.id);
    let shownFromCache = false;
    if (cached && cached.organizations.length > 0) {
      if (urlOrganizationId === null) {
        const defaultOrg = pickDefaultOrganization(
          cached.organizations,
          cached.currentOrganizationId
        )!;
        // That page's guard checks it
        navigate(organizationPath(location.pathname, defaultOrg.id), {
          replace: true,
        });
        return;
      }
      if (cached.organizations.some((o) => o.id === urlOrganizationId)) {
        setValidOrganizationId(urlOrganizationId);
        setLoading(false);
        shownFromCache = true;
      }
    }

    const validateOrganization = async () => {
      try {
        // Fetch user's organizations
        const response = await organizationsService.list();
        const organizations = response.organizations;
        const currentOrganizationId = response.current_organization_id;
        cacheOrganizations(user.id, organizations, currentOrganizationId);
        if (cancelled) return;

        // If no organizations exist, redirect to onboarding
        if (organizations.length === 0) {
          navigate("/onboarding/organizations", { replace: true });
          return;
        }

        // If organizationId is provided in URL
        if (urlOrganizationId !== null) {
          const orgId = urlOrganizationId;
          const org = organizations.find((o) => o.id === orgId);

          // If organization exists and user has access, allow access
          if (org) {
            // Move the session there too, for new tabs and the next
            // launch, unless it already is. Nothing here waits for it.
            // Not if this page already did: another tab opened since
            // moved it, and a late check here (this one runs again when
            // /users/current answers) must not take it back (PCORE-820).
            if (
              currentOrganizationId !== orgId &&
              organizationThisPageChose() !== orgId
            ) {
              organizationsService
                .switch(orgId)
                .then(() => cacheOrganizations(user.id, organizations, orgId))
                .catch((error) =>
                  console.error("Failed to switch organization:", error)
                );
            }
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

          // Switch backend session (unless already there) and navigate
          if (defaultOrg.id !== currentOrganizationId) {
            await organizationsService.switch(defaultOrg.id);
          }
          navigate(organizationPath(location.pathname, defaultOrg.id), {
            replace: true,
          });
          // Don't set isValid here since we're redirecting
          return;
        }
      } catch (error) {
        console.error("Failed to validate organization:", error);
        // Offline, say: stay on the page the cache opened
        if (shownFromCache || cancelled) return;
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
    return () => {
      cancelled = true;
    };
  }, [urlOrganizationId, user, navigate, location.pathname, recheck]);

  // On its way to the cached default organization
  if (loading && urlOrganizationId === null && cachedAtMount?.organizations.length) {
    return null;
  }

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
