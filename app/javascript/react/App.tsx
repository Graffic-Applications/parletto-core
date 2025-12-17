import React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useParams,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "./contexts/AuthContext";
import { OrganizationProvider } from "./contexts/OrganizationContext";
import { ThreadPanelProvider } from "./contexts/ThreadPanelContext";
import { NotificationsProvider } from "./contexts/NotificationsContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { OrganizationOwnerRoute } from "./components/OrganizationOwnerRoute";
import { OrganizationRouteGuard } from "./components/OrganizationRouteGuard";
import { Layout } from "./components/layout/Layout";
import { OrganizationSettingsLayout } from "./components/layout/OrganizationSettingsLayout";
import { LoginPage } from "./components/pages/LoginPage";
import { SignUpPage } from "./components/pages/SignUpPage";
import { ForgotPasswordPage } from "./components/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/pages/ResetPasswordPage";
import { OnboardingOrganizationsPage } from "./components/pages/OnboardingOrganizationsPage";
import { OnboardingCreateOrganizationPage } from "./components/pages/OnboardingCreateOrganizationPage";
import { ChannelsIndexPage } from "./components/pages/ChannelsIndexPage";
import { ChannelShowPage } from "./components/pages/ChannelShowPage";
import { ChannelNewPage } from "./components/pages/ChannelNewPage";
import { NewDMPage } from "./components/pages/NewDMPage";
import { MentionsPage } from "./components/pages/MentionsPage";
import { UserSettingsPage } from "./components/pages/UserSettingsPage";
import { OrganizationSettingsDetailsPage } from "./components/pages/OrganizationSettingsDetailsPage";
import { OrganizationSettingsMembersPage } from "./components/pages/OrganizationSettingsMembersPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Redirect component for organization settings index
const OrganizationSettingsRedirect: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  return (
    <Navigate
      to={`/organizations/${organizationId}/settings/details`}
      replace
    />
  );
};

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <OrganizationProvider>
            <NotificationsProvider>
              <ThreadPanelProvider>
                <Toaster position="bottom-right" />
                <Routes>
                  {/* Public routes */}
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/users/new" element={<SignUpPage />} />
                  <Route
                    path="/passwords/new"
                    element={<ForgotPasswordPage />}
                  />
                  <Route
                    path="/passwords/:token/edit"
                    element={<ResetPasswordPage />}
                  />

                  {/* Protected routes - organization scoped */}
                  <Route
                    path="/organizations/:organizationId"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelsIndexPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/channels/:id"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelShowPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/channels/:id/threads/:rootId"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelShowPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/channels/new"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelNewPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/dms/new"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <NewDMPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/mentions"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <MentionsPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  {/* Legacy routes - OrganizationRouteGuard will handle redirects */}
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelsIndexPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/channels/:id"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelShowPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/channels/:id/threads/:rootId"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelShowPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/channels/new"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <ChannelNewPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/dms/new"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <NewDMPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/mentions"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <Layout>
                            <MentionsPage />
                          </Layout>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/user/settings"
                    element={
                      <ProtectedRoute>
                        <UserSettingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/user/settings/notifications"
                    element={
                      <ProtectedRoute>
                        <UserSettingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/onboarding/organizations"
                    element={
                      <ProtectedRoute>
                        <OnboardingOrganizationsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/onboarding/organizations/create"
                    element={
                      <ProtectedRoute>
                        <OnboardingCreateOrganizationPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/settings"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <OrganizationOwnerRoute>
                            <OrganizationSettingsRedirect />
                          </OrganizationOwnerRoute>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/settings/details"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <OrganizationOwnerRoute>
                            <OrganizationSettingsLayout>
                              <OrganizationSettingsDetailsPage />
                            </OrganizationSettingsLayout>
                          </OrganizationOwnerRoute>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/organizations/:organizationId/settings/members"
                    element={
                      <ProtectedRoute>
                        <OrganizationRouteGuard>
                          <OrganizationOwnerRoute>
                            <OrganizationSettingsLayout>
                              <OrganizationSettingsMembersPage />
                            </OrganizationSettingsLayout>
                          </OrganizationOwnerRoute>
                        </OrganizationRouteGuard>
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </ThreadPanelProvider>
            </NotificationsProvider>
          </OrganizationProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
