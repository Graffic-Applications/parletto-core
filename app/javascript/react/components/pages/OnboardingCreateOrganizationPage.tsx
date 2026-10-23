import React, { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Organization } from "../../types";
import { organizationsService } from "../../lib/services/organizations";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import api from "../../lib/api";
import { useFormErrors } from "../../lib/hooks";
import { FormField, Button, ErrorMessage } from "../ui";

export const OnboardingCreateOrganizationPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshOrganizations } = useOrganization();
  const { user } = useAuth();
  // With PARLETTO_SIGNUP=invite_only the server refuses new organizations from members
  const canCreateOrganization = user?.can_create_organization !== false;
  const [name, setName] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);

  const {
    errors: createErrors,
    setErrors: setCreateErrors,
    submitting: submittingCreate,
    setSubmitting: setSubmittingCreate,
    handleError: handleCreateError,
  } = useFormErrors("Failed to create organization. Please try again.");

  useEffect(() => {
    const fetchData = async () => {
      try {
        const orgsResponse = await organizationsService.list();
        setOrganizations(orgsResponse.organizations);
      } catch (error) {
        console.error("Failed to fetch organizations:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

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
        },
      );

      if (
        response.ok ||
        response.status === 302 ||
        response.status === 303
      ) {
        const newOrganizationId = (
          data as { organization?: { id?: number } } | undefined
        )?.organization?.id;
        await refreshOrganizations();
        // Open the organization that was just created. The server has already
        // made it the current one; never fall back to the first organization in
        // the (name-ordered) list, or the route guard switches back to it.
        navigate(
          newOrganizationId
            ? `/organizations/${newOrganizationId}`
            : redirectUrl || "/",
        );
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
              Create Organization
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              {canCreateOrganization
                ? "Set up your team's workspace"
                : "Not available on this server"}
            </p>
          </div>
          <div className="p-6">
            {canCreateOrganization ? (
              <form onSubmit={handleSubmit} className="space-y-4 mb-4">
                <FormField
                  label="Organization Name"
                  labelHtmlFor="name"
                  type="text"
                  id="name"
                  name="organization[name]"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Enter your organization name"
                />
                <p className="text-xs text-gray-500 mt-1">
                  This will be your team's workspace name
                </p>

                <ErrorMessage errors={createErrors} variant="toast" />

                <div className="flex gap-3">
                  {organizations.length > 0 ? (
                    <>
                      <Button
                        type="button"
                        onClick={() => navigate(-1)}
                        variant="outline"
                        className="flex-1"
                      >
                        Back
                      </Button>
                      <Button
                        type="submit"
                        disabled={submittingCreate}
                        className="flex-1"
                      >
                        {submittingCreate
                          ? "Creating..."
                          : "Create Organization"}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="submit"
                      disabled={submittingCreate}
                      className="w-full"
                    >
                      {submittingCreate ? "Creating..." : "Create Organization"}
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <div
                className="space-y-4 mb-4"
                data-testid="organization-creation-closed"
              >
                <p className="text-sm text-gray-700">
                  Only organization owners can create organizations on this
                  server.
                </p>
                <p className="text-sm text-gray-600">
                  To join an organization, ask one of its owners to invite your
                  email address.
                </p>
                {organizations.length > 0 && (
                  <Button
                    type="button"
                    onClick={() => navigate(-1)}
                    variant="outline"
                    className="w-full"
                  >
                    Back
                  </Button>
                )}
              </div>
            )}

            <div className="pt-6">
              <div className="text-center">
                <p className="text-sm text-gray-600 mb-4">
                  Need to accept an invitation?
                </p>
                <Button asChild variant="outline">
                  <Link to="/onboarding/organizations">View Invitations</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
