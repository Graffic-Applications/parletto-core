import React, { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Organization } from "../../types";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import api from "../../lib/api";
import { getCSRFToken } from "../../lib/utils/csrf";
import { Button } from "../ui";

interface InvitedOrganization extends Organization {
  invitation_id?: number;
}

export const OnboardingOrganizationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshOrganizations } = useOrganization();
  const { user } = useAuth();
  const canCreateOrganization = user?.can_create_organization !== false;
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [invitedOrganizations, setInvitedOrganizations] = useState<
    InvitedOrganization[]
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch the user's organizations and pending invitations. This endpoint,
        // unlike /api/v1/organizations, includes each organization's member_count.
        const response = await api.get<{
          organizations?: Organization[];
          invited_organizations?: InvitedOrganization[];
        }>("/onboarding/organizations");
        const userOrganizations = response.organizations || [];
        const invited = response.invited_organizations || [];
        setOrganizations(userOrganizations);
        setInvitedOrganizations(invited);

        // If no organizations and no invitations, redirect to create
        if (userOrganizations.length === 0 && invited.length === 0) {
          navigate("/onboarding/organizations/create");
        }
      } catch (error) {
        console.error("Failed to fetch organizations:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [navigate]);

  const handleAcceptInvitation = async (organizationId: number) => {
    try {
      const formData = new FormData();
      const response = await fetch(
        `/onboarding/organizations/${organizationId}/accept_invitation`,
        {
          method: "POST",
          body: formData,
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "X-CSRF-Token": getCSRFToken(),
          },
          redirect: "manual",
        },
      );

      if (response.ok) {
        // Parse JSON response to get organization data
        const data = await response.json().catch(() => null);

        if (data?.success && data?.organization) {
          // Set sessionStorage with the new organization ID
          sessionStorage.setItem(
            "current_organization_id",
            String(data.organization.id),
          );

          // Refresh organizations list to include the new organization
          await refreshOrganizations();

          // Navigate to the redirect URL or default to root
          const redirectPath = data.redirect_url || "/";
          navigate(redirectPath);
        } else {
          // If no JSON data, refresh and navigate anyway
          await refreshOrganizations();
          navigate("/");
        }
      } else if (response.status === 302 || response.status === 303) {
        // Handle redirect response
        const location = response.headers.get("Location") || "";
        const locationPath = location.startsWith("http")
          ? new URL(location).pathname
          : location;

        // Refresh organizations before navigating
        await refreshOrganizations();
        navigate(locationPath || "/");
      }
    } catch (error) {
      console.error("Failed to accept invitation:", error);
    }
  };

  const handleGoToOrganization = () => {
    navigate("/");
  };

  if (loading) {
    return (
      <div className="h-screen flex-1 flex items-center justify-center p-8 bg-gray-50">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  return (
    <div className="h-screen flex-1 flex items-center justify-center p-8 bg-gray-50">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
          <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
            <img
              src="/logo.png"
              alt="Parletto"
              className="mx-auto mb-4 h-24 w-auto"
            />
            <h2 className="text-3xl font-semibold font-serif text-ink-black">
              Welcome to Parletto!
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Choose an organization to join
            </p>
          </div>
          <div className="p-6">
            <div className="space-y-6">
              {/* Organizations You're Invited To */}
              {invitedOrganizations.length > 0 && (
                <div>
                  <h2 className="text-lg font-medium text-gray-900 mb-4">
                    Organizations You're Invited To
                  </h2>
                  <div className="space-y-3">
                    {invitedOrganizations.map((organization) => (
                      <div
                        key={organization.id}
                        className="flex items-center justify-between p-3 bg-parletto-plum/10 border border-parletto-plum/20 rounded-lg"
                      >
                        <div>
                          <div className="font-medium text-gray-900">
                            {organization.name}
                          </div>
                          <div className="text-sm text-gray-500">
                            {organization.member_count || 0} member
                            {(organization.member_count || 0) !== 1 ? "s" : ""}
                          </div>
                        </div>
                        <Button
                          onClick={() =>
                            handleAcceptInvitation(organization.id)
                          }
                          size="sm"
                        >
                          Accept Invitation
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Organizations You're Already A Member Of */}
              {organizations.length > 0 && (
                <div>
                  <h2 className="text-lg font-medium text-gray-900 mb-4">
                    Your Organizations
                  </h2>
                  <div className="space-y-3">
                    {organizations.map((organization) => (
                      <div
                        key={organization.id}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-lg"
                      >
                        <div>
                          <div className="font-medium text-gray-900">
                            {organization.name}
                          </div>
                          <div className="text-sm text-gray-500">
                            {organization.member_count || 0} member
                            {(organization.member_count || 0) !== 1 ? "s" : ""}
                          </div>
                        </div>
                        <Button onClick={handleGoToOrganization} size="sm">
                          Go to Organization
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Create New Organization Option */}
              {canCreateOrganization && (
                <div className="pt-6">
                  <div className="text-center">
                    <p className="text-sm text-gray-600 mb-4">
                      Don't see your organization?
                    </p>
                    <Button asChild variant="outline">
                      <Link to="/onboarding/organizations/create">
                        Create New Organization
                      </Link>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
