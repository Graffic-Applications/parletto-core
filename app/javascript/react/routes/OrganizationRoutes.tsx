import { ProtectedRoute } from "../components/ProtectedRoute";
import { OrganizationRouteGuard } from "../components/OrganizationRouteGuard";
import { Layout } from "../components/layout/Layout";
import { ChannelsIndexPage } from "../components/pages/ChannelsIndexPage";
import { ChannelShowPage } from "../components/pages/ChannelShowPage";
import { ChannelNewPage } from "../components/pages/ChannelNewPage";
import { NewDMPage } from "../components/pages/NewDMPage";
import { MentionsPage } from "../components/pages/MentionsPage";
import { SavedMessagesPage } from "../components/pages/SavedMessagesPage";
import { DraftsPage } from "../components/pages/DraftsPage";
import { UnreadsPage } from "../components/pages/UnreadsPage";
import { ThreadsPage } from "../components/pages/ThreadsPage";
import { PeoplePage } from "../components/pages/PeoplePage";
import { TwoFactorRequiredPage } from "../components/pages/TwoFactorRequiredPage";

export default [
  {
    // Only the setup, no sidebar: the organization's API is closed until
    // two-factor sign-in is on (PCORE-276)
    path: "/organizations/:organizationId/two-factor-required",
    element: (
      <ProtectedRoute>
        <TwoFactorRequiredPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ChannelsIndexPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    // The same dashboard, as a page phones can slide in from the sidebar (PCORE-180)
    path: "/organizations/:organizationId/home",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ChannelsIndexPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/channels/:id",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ChannelShowPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/channels/:id/threads/:rootId",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ChannelShowPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/channels/new",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ChannelNewPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/dms/new",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <NewDMPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/mentions",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <MentionsPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/saved",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <SavedMessagesPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/drafts",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <DraftsPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/unreads",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <UnreadsPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    path: "/organizations/:organizationId/threads",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ThreadsPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    // Everyone in the organization (PCORE-255)
    path: "/organizations/:organizationId/people",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <PeoplePage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
];
