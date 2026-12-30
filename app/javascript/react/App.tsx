import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { AuthProvider } from "./contexts/AuthContext";
import { OrganizationProvider } from "./contexts/OrganizationContext";
import { ThreadPanelProvider } from "./contexts/ThreadPanelContext";
import { NotificationsProvider } from "./contexts/NotificationsContext";
import { KeyboardShortcutsProvider } from "./contexts/KeyboardShortcutsContext";
import { FlashToasts } from "./components/layout/FlashToasts";
import { NativePush } from "./lib/hooks/useNativePush";
import { BrowserNotificationsListener } from "./lib/hooks/useBrowserNotifications";
import { InboxNotifier } from "./components/layout/InboxNotifier";
import { PendingMessagesBridge } from "./components/layout/PendingMessagesBridge";
import { ForegroundRefresher } from "./components/layout/ForegroundRefresher";
import { AppToaster } from "./components/layout/AppToaster";
import { ReducedMotion } from "./components/layout/ReducedMotion";
import { TextSize } from "./components/layout/TextSize";
import { UpdateNotifier } from "./components/layout/UpdateNotifier";
import PublicRoutes from "./routes/PublicRoutes";
import OrganizationRoutes from "./routes/OrganizationRoutes";
import LegacyRoutes from "./routes/LegacyRoutes";
import UserSettingsRoutes from "./routes/UserSettingsRoutes";
import OnboardingRoutes from "./routes/OnboardingRoutes";
import OrganizationSettingsRoutes from "./routes/OrganizationSettingsRoutes";

// React Query takes the device as online until an offline event; opened
// offline, its queries wait for the network instead of failing, and the
// app draws from this device's cache meanwhile (PCORE-879)
if (typeof navigator !== "undefined" && navigator.onLine === false) {
  onlineManager.setOnline(false);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <TextSize />
      <ReducedMotion>
        <BrowserRouter>
          <AuthProvider>
            {/* Outside the organizations: OrganizationProvider listens on
                the notifications stream for organizations_changed */}
            <NotificationsProvider>
              <OrganizationProvider>
                <ThreadPanelProvider>
                  <KeyboardShortcutsProvider>
                    <AppToaster />
                    <FlashToasts />
                    <NativePush />
                    <BrowserNotificationsListener />
                    <InboxNotifier />
                    <ForegroundRefresher />
                    <PendingMessagesBridge />
                    <UpdateNotifier />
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
              </OrganizationProvider>
            </NotificationsProvider>
          </AuthProvider>
        </BrowserRouter>
      </ReducedMotion>
    </QueryClientProvider>
  );
};

export default App;
