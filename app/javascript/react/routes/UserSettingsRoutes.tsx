import { ProtectedRoute } from "../components/ProtectedRoute";
import { UserSettingsPage } from "../components/pages/UserSettingsPage";
import { NotificationsPage } from "../components/pages/NotificationsPage";

export default [
  // The notification inbox, in no organization: invitations to join one
  {
    path: "/notifications",
    element: (
      <ProtectedRoute>
        <NotificationsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/user/settings",
    element: (
      <ProtectedRoute>
        <UserSettingsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/user/settings/about",
    element: (
      <ProtectedRoute>
        <UserSettingsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/user/settings/notifications",
    element: (
      <ProtectedRoute>
        <UserSettingsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/user/settings/appearance",
    element: (
      <ProtectedRoute>
        <UserSettingsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/user/settings/blocked",
    element: (
      <ProtectedRoute>
        <UserSettingsPage />
      </ProtectedRoute>
    ),
  },
];
