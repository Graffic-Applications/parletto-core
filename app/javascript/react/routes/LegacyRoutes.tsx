import { ProtectedRoute } from "../components/ProtectedRoute";
import { OrganizationRouteGuard } from "../components/OrganizationRouteGuard";
import { Layout } from "../components/layout/Layout";
import { ChannelsIndexPage } from "../components/pages/ChannelsIndexPage";
import { ChannelShowPage } from "../components/pages/ChannelShowPage";
import { ChannelNewPage } from "../components/pages/ChannelNewPage";
import { NewDMPage } from "../components/pages/NewDMPage";
import { MentionsPage } from "../components/pages/MentionsPage";

export default [
  {
    path: "/",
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
    path: "/channels/:id",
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
    path: "/channels/:id/threads/:rootId",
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
    path: "/channels/new",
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
    path: "/dms/new",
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
    path: "/mentions",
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
];
