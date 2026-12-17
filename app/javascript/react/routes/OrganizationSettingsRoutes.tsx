import React from "react";
import { Navigate, useParams } from "react-router-dom";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { OrganizationRouteGuard } from "../components/OrganizationRouteGuard";
import { OrganizationOwnerRoute } from "../components/OrganizationOwnerRoute";
import { useOrganization } from "../contexts/OrganizationContext";
import { OrganizationSettingsLayout } from "../components/layout/OrganizationSettingsLayout";
import { OrganizationSettingsDetailsPage } from "../components/pages/OrganizationSettingsDetailsPage";
import { OrganizationSettingsMembersPage } from "../components/pages/OrganizationSettingsMembersPage";
import { OrganizationSettingsGroupsPage } from "../components/pages/OrganizationSettingsGroupsPage";
import { OrganizationSettingsIntegrationsPage } from "../components/pages/OrganizationSettingsIntegrationsPage";
import { OrganizationSettingsEmojiPage } from "../components/pages/OrganizationSettingsEmojiPage";
import { OrganizationSettingsDefaultChannelsPage } from "../components/pages/OrganizationSettingsDefaultChannelsPage";
import { OrganizationSettingsAuditLogPage } from "../components/pages/OrganizationSettingsAuditLogPage";
import { OrganizationSettingsReportsPage } from "../components/pages/OrganizationSettingsReportsPage";
import { OrganizationSettingsAnalyticsPage } from "../components/pages/OrganizationSettingsAnalyticsPage";
import { OrganizationSettingsServerHealthPage } from "../components/pages/OrganizationSettingsServerHealthPage";
import OrganizationSettingsIndexPage from "../components/pages/OrganizationSettingsIndexPage";

// Organization settings index. Every member gets here: on mobile it is the
// list of settings pages; on desktop it opens the first one they can use.
const OrganizationSettingsRedirect: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const { currentOrganization } = useOrganization();
  const isMobile = window.innerWidth < 768;
  if (isMobile) {
    return <OrganizationSettingsLayout>{null}</OrganizationSettingsLayout>;
  }
  if (!currentOrganization) {
    return null;
  }
  const page =
    currentOrganization.user_role === "owner" ? "details" : "membership";
  return (
    <Navigate
      to={`/organizations/${organizationId}/settings/${page}`}
      replace
    />
  );
};

// Server health is for server admins (ServerAdmin on the server): anyone
// else goes back to the organization, as the API behind it is a 404 for them
const ServerAdminRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const { currentOrganization } = useOrganization();
  if (!currentOrganization) {
    return null;
  }
  if (!currentOrganization.server_admin) {
    return <Navigate to={`/organizations/${organizationId}`} replace />;
  }
  return <>{children}</>;
};

export default [
  {
    path: "/organizations/:organizationId/settings",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationSettingsRedirect />
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/membership",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationSettingsLayout>
            <OrganizationSettingsIndexPage />
          </OrganizationSettingsLayout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/details",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsDetailsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/members",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsMembersPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/groups",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsGroupsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/integrations",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsIntegrationsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/emoji",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsEmojiPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/channels",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsDefaultChannelsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/reports",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsReportsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/audit-log",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsAuditLogPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/analytics",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsAnalyticsPage />
            </OrganizationSettingsLayout>
          </OrganizationOwnerRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/settings/health",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <ServerAdminRoute>
            <OrganizationSettingsLayout>
              <OrganizationSettingsServerHealthPage />
            </OrganizationSettingsLayout>
          </ServerAdminRoute>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
];
