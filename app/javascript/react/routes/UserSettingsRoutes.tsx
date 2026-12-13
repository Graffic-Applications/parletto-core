import { ProtectedRoute } from "../components/ProtectedRoute";
import { UserSettingsPage } from "../components/pages/UserSettingsPage";

export default [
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
