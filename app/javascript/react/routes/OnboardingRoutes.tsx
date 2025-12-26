import { ProtectedRoute } from "../components/ProtectedRoute";
import { OnboardingOrganizationsPage } from "../components/pages/OnboardingOrganizationsPage";
import { OnboardingCreateOrganizationPage } from "../components/pages/OnboardingCreateOrganizationPage";

export default [
  {
    path: "/onboarding/organizations",
    element: (
      <ProtectedRoute>
        <OnboardingOrganizationsPage />
      </ProtectedRoute>
    ),
  },
  {
    path: "/onboarding/organizations/create",
    element: (
      <ProtectedRoute>
        <OnboardingCreateOrganizationPage />
      </ProtectedRoute>
    ),
  },
];
