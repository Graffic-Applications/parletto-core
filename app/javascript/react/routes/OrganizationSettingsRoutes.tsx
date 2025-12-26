import React from "react";
import { Navigate, useParams } from "react-router-dom";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { OrganizationRouteGuard } from "../components/OrganizationRouteGuard";
import { OrganizationOwnerRoute } from "../components/OrganizationOwnerRoute";
import { OrganizationSettingsLayout } from "../components/layout/OrganizationSettingsLayout";
import { OrganizationSettingsDetailsPage } from "../components/pages/OrganizationSettingsDetailsPage";
import { OrganizationSettingsMembersPage } from "../components/pages/OrganizationSettingsMembersPage";
import OrganizationSettingsIndexPage from "../components/pages/OrganizationSettingsIndexPage";

// Redirect component for organization settings index
const OrganizationSettingsRedirect: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const isMobile = window.innerWidth < 768;
  if (isMobile) {
    return (
      <OrganizationSettingsLayout>
        <OrganizationSettingsIndexPage />
      </OrganizationSettingsLayout>
    );
  }
  return (
    <Navigate
      to={`/organizations/${organizationId}/settings/details`}
      replace
    />
  );
};

export default [
  {
    path: "/organizations/:organizationId/settings",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <OrganizationOwnerRoute>
            <OrganizationSettingsRedirect />
          </OrganizationOwnerRoute>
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
];
