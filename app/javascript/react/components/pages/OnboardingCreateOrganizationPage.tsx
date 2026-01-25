import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Organization } from "../../types";
import { organizationsService } from "../../lib/services/organizations";
import { useOrganization } from "../../contexts/OrganizationContext";
import api from "../../lib/api";
import { useFormErrors } from "../../lib/hooks";
import { ErrorMessage } from "../ui";

interface InvitedOrganization extends Organization {
  invitation_id?: number;
  is_member?: boolean;
}

export const OnboardingCreateOrganizationPage: React.FC = () => {
  const navigate = useNavigate();
  const { switchOrganization, refreshOrganizations, setCurrentOrganization } =
    useOrganization();
  const [name, setName] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [invitedOrganizations, setInvitedOrganizations] = useState<
    InvitedOrganization[]
  >([]);
  const [loading, setLoading] = useState(true);

  const {
    errors: createErrors,
    setErrors: setCreateErrors,
    submitting: submittingCreate,
    setSubmitting: setSubmittingCreate,
    handleError: handleCreateError,
  } = useFormErrors("Failed to create organization. Please try again.");

  const {
    submitting: acceptingInvitation,
    setSubmitting: setAcceptingInvitation,
    setErrors: setAcceptErrors,
    handleError: handleAcceptError,
  } = useFormErrors("Failed to accept invitation. Please try again.");

  useEffect(() => {
    const fetchData = async () => {
      try {
        const orgsResponse = await organizationsService.list();
        setOrganizations(orgsResponse.organizations);

        const invitationsResponse = await api.get<{
          organizations: InvitedOrganization[];
          invited_organizations: InvitedOrganization[];
        }>("/onboarding/organizations");
        setInvitedOrganizations(
          invitationsResponse.invited_organizations || []
        );
      } catch (error) {
        console.error("Failed to fetch organizations:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleAcceptInvitation = async (organizationId: number) => {
    setAcceptErrors([]);
    setAcceptingInvitation(true);

    try {
      const formData = new FormData();
      const { response, data, redirectUrl } = await api.postFormWithRedirect(
        `/onboarding/organizations/${organizationId}/accept_invitation`,
        formData,
        {
          headers: {
            Accept: "application/json",
          },
        }
      );

      if (response.ok) {
        if (
          data &&
          typeof data === "object" &&
          "success" in data &&
          "organization" in data
        ) {
          const dataObj = data as { success?: boolean; organization?: unknown };
          if (dataObj.success && dataObj.organization) {
            setCurrentOrganization(dataObj.organization as Organization);
          }
        }
        await refreshOrganizations();
        // After accepting invitation, navigate to the organization
        const orgResponse = await organizationsService.list();
        if (orgResponse.organizations.length > 0) {
          const orgId = orgResponse.organizations[0].id;
          navigate(`/organizations/${orgId}`);
        } else {
          navigate("/");
        }
      } else if (response.status === 302 || response.status === 303) {
        const locationPath = redirectUrl || "";
        await refreshOrganizations();
        // Try to get organization ID and navigate to organization-scoped URL
        const orgResponse = await organizationsService.list();
        if (orgResponse.organizations.length > 0) {
          const orgId = orgResponse.organizations[0].id;
          navigate(`/organizations/${orgId}`);
        } else {
          navigate(locationPath || "/");
        }
      } else {
        await handleAcceptError(response);
      }
    } catch (error) {
      console.error("Failed to accept invitation:", error);
      setAcceptErrors(["Failed to accept invitation. Please try again."]);
    } finally {
      setAcceptingInvitation(false);
    }
  };

  const handleSwitchToOrganization = async (organizationId: number) => {
    try {
      await switchOrganization(organizationId);
      // Navigate to organization-scoped URL
      navigate(`/organizations/${organizationId}`);
    } catch (error) {
      console.error("Failed to switch organization:", error);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateErrors([]);
    setSubmittingCreate(true);

    try {
      const formData = new FormData();
      formData.append("organization[name]", name.trim());

      const { response, data, redirectUrl } = await api.postFormWithRedirect(
        "/onboarding/organizations/create",
        formData,
        {
          headers: {
            Accept: "application/json",
          },
        }
      );

      if (response.status === 302 || response.status === 303) {
        const locationPath = redirectUrl || "";
        await refreshOrganizations();
        // After creating organization, navigate to organization-scoped URL
        const orgResponse = await organizationsService.list();
        if (orgResponse.organizations.length > 0) {
          const orgId = orgResponse.organizations[0].id;
          navigate(`/organizations/${orgId}`);
        } else {
          navigate(locationPath || "/");
        }
      } else if (response.ok) {
        if (
          data &&
          typeof data === "object" &&
          "success" in data &&
          "organization" in data
        ) {
          const dataObj = data as {
            success?: boolean;
            organization?: { id?: number };
          };
          if (dataObj.success && dataObj.organization?.id) {
            // Navigate to the newly created organization
            navigate(`/organizations/${dataObj.organization.id}`);
          }
        }
        await refreshOrganizations();
        // Navigate to the newly created organization
        const orgResponse = await organizationsService.list();
        if (orgResponse.organizations.length > 0) {
          const orgId = orgResponse.organizations[0].id;
          navigate(`/organizations/${orgId}`);
        } else {
          navigate("/");
        }
      } else {
        await handleCreateError(response);
      }
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Failed to create organization. Please try again.";
      setCreateErrors([errorMessage]);
    } finally {
      setSubmittingCreate(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-gray-900">
            Create Organization
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Set up your team's workspace
          </p>
        </div>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          {/* Show invited organizations if any */}
          {invitedOrganizations.length > 0 && (
            <div className="mb-6">
              <h2 className="text-lg font-medium text-gray-900 mb-4">
                Organizations You're Invited To
              </h2>
              <div className="space-y-3">
                {invitedOrganizations.map((organization) => {
                  const isAlreadyMember =
                    organization.is_member ||
                    organizations.some((org) => org.id === organization.id);

                  if (isAlreadyMember) {
                    return (
                      <div
                        key={organization.id}
                        onClick={() =>
                          handleSwitchToOrganization(organization.id)
                        }
                        className="group flex items-center justify-between p-3 border border-gray-300 rounded-lg cursor-pointer hover:bg-gray-100 transition-colors"
                      >
                        <div className="flex-1">
                          <div className="font-medium text-gray-900">
                            {organization.name}
                          </div>
                          <div className="text-sm text-gray-500">
                            {organization.member_count || 0} member
                            {(organization.member_count || 0) !== 1 ? "s" : ""}
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSwitchToOrganization(organization.id);
                          }}
                          className="text-gray-600 hover:text-gray-900 font-medium py-1 px-3 rounded-md transition-colors text-sm bg-transparent"
                        >
                          <svg
                            className="w-4 h-4 inline-block ml-1 transition-transform group-hover:scale-110"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M13 7l5 5m0 0l-5 5m5-5H6"
                            />
                          </svg>
                        </button>
                      </div>
                    );
                  }

                  return (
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
                      <button
                        onClick={() => handleAcceptInvitation(organization.id)}
                        disabled={acceptingInvitation}
                        className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-1 px-3 rounded-md transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {acceptingInvitation
                          ? "Accepting..."
                          : "Accept Invitation"}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-gray-200 pt-4 mt-4">
                <p className="text-sm text-gray-600 text-center">
                  Or create a new organization below
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <ErrorMessage errors={createErrors} showCount />

            <div>
              <label
                htmlFor="name"
                className="hidden text-sm font-medium text-gray-700 mb-2"
              >
                Organization Name
              </label>
              <input
                type="text"
                id="name"
                name="organization[name]"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Enter your organization name"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
              />
              <p className="text-xs text-gray-500 mt-1">
                This will be your team's workspace name
              </p>
            </div>

            <div className="flex gap-3">
              {organizations.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-2 px-4 rounded-md transition-colors text-center"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submittingCreate}
                    className="flex-1 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submittingCreate ? "Creating..." : "Create Organization"}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={submittingCreate}
                  className="w-full bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submittingCreate ? "Creating..." : "Create Organization"}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
