import { ProtectedRoute } from "../components/ProtectedRoute";
import { OrganizationRouteGuard } from "../components/OrganizationRouteGuard";
import { Layout } from "../components/layout/Layout";
import { ChannelsIndexPage } from "../components/pages/ChannelsIndexPage";
import { ChannelShowPage } from "../components/pages/ChannelShowPage";
import { ChannelNewPage } from "../components/pages/ChannelNewPage";
import { NewDMPage } from "../components/pages/NewDMPage";
import { DirectMessagesPage } from "../components/pages/DirectMessagesPage";
import { MentionsPage } from "../components/pages/MentionsPage";
import { ActivityPage } from "../components/pages/ActivityPage";
import { SavedMessagesPage } from "../components/pages/SavedMessagesPage";
import { DraftsPage } from "../components/pages/DraftsPage";
import { UnreadsPage } from "../components/pages/UnreadsPage";
import { CatchUpPage } from "../components/pages/CatchUpPage";
import { ThreadsPage } from "../components/pages/ThreadsPage";
import { PeoplePage } from "../components/pages/PeoplePage";
import { FilesPage } from "../components/pages/FilesPage";
import { ShareRedirect, ShareToPage } from "../components/pages/ShareToPage";
import { TwoFactorRequiredPage } from "../components/pages/TwoFactorRequiredPage";

export default [
  {
    // Only the setup, no sidebar: the organization's API is closed until
    // two-factor sign-in is on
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
    // The same dashboard, as a page phones can slide in from the sidebar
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
    // The phone's DMs tab: every direct message, newest first
    path: "/organizations/:organizationId/dms",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <DirectMessagesPage />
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
    // The phone bell's page: mentions, thread replies, reactions, invitations
    path: "/organizations/:organizationId/activity",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ActivityPage />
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
    path: "/organizations/:organizationId/catch-up",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <CatchUpPage />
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
    // Everyone in the organization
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
  {
    // Files shared in the user's channels and DMs
    path: "/organizations/:organizationId/files",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <FilesPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
  {
    // Sign-in returns here after a share (SharesController#show)
    path: "/share",
    element: <ShareRedirect />,
  },
  {
    // "Share to…": pick the conversation for what another app shared
    path: "/organizations/:organizationId/share",
    element: (
      <ProtectedRoute>
        <OrganizationRouteGuard>
          <Layout>
            <ShareToPage />
          </Layout>
        </OrganizationRouteGuard>
      </ProtectedRoute>
    ),
  },
];
