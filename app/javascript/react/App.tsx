import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "./contexts/AuthContext";
import { OrganizationProvider } from "./contexts/OrganizationContext";
import { ThreadPanelProvider } from "./contexts/ThreadPanelContext";
import { NotificationsProvider } from "./contexts/NotificationsContext";
import { KeyboardShortcutsProvider } from "./contexts/KeyboardShortcutsContext";
import { FlashToasts } from "./components/layout/FlashToasts";
import { NativePush } from "./lib/hooks/useNativePush";
import { BrowserNotificationsListener } from "./lib/hooks/useBrowserNotifications";
import { InboxNotifier } from "./components/layout/InboxNotifier";
import { useResolvedTheme } from "./lib/hooks/useResolvedTheme";
import PublicRoutes from "./routes/PublicRoutes";
import OrganizationRoutes from "./routes/OrganizationRoutes";
import LegacyRoutes from "./routes/LegacyRoutes";
import UserSettingsRoutes from "./routes/UserSettingsRoutes";
import OnboardingRoutes from "./routes/OnboardingRoutes";
import OrganizationSettingsRoutes from "./routes/OrganizationSettingsRoutes";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const App = () => {
  const theme = useResolvedTheme();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <OrganizationProvider>
            <NotificationsProvider>
              <ThreadPanelProvider>
                <KeyboardShortcutsProvider>
                  <Toaster position="bottom-right" theme={theme} />
                  <FlashToasts />
                  <NativePush />
                  <BrowserNotificationsListener />
                  <InboxNotifier />
                  <Routes>
                    {PublicRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    {OrganizationRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    {LegacyRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    {UserSettingsRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    {OnboardingRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    {OrganizationSettingsRoutes.map((props) => (
                      <Route key={props.path} {...props} />
                    ))}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </KeyboardShortcutsProvider>
              </ThreadPanelProvider>
            </NotificationsProvider>
          </OrganizationProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
