import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Organization } from "../../types";
import { organizationsService } from "../../lib/services/organizations";
import { useOrganization } from "../../contexts/OrganizationContext";
import { MessageRetentionSection } from "../forms/MessageRetentionSection";
import { WelcomeMessageSection } from "../forms/WelcomeMessageSection";
import { TwoFactorRequirementSection } from "../forms/TwoFactorRequirementSection";
import { LinkPreviewsSection } from "../forms/LinkPreviewsSection";
import { JoinMessagesSection } from "../forms/JoinMessagesSection";
import { DeleteOrganizationConfirmDialog } from "../dialogs/DeleteOrganizationConfirmDialog";
import { ApiError } from "../../lib/api";
import { FormField, Button, ErrorMessage } from "../ui";
import { Download, Upload } from "lucide-react";
import { PageHeader } from "../layout/PageHeader";
import { handleApiError } from "../../lib/utils/errorHandling";
import { getCSRFToken } from "../../lib/utils/csrf";
import { revealFocusedField } from "../../lib/utils/revealFocusedField";

export const OrganizationSettingsDetailsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { currentOrganization, switchOrganization } = useOrganization();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconUrl, setIconUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    const fetchOrganization = async () => {
      try {
        const orgId = organizationId
          ? parseInt(organizationId)
          : currentOrganization?.id;
        if (!orgId) {
          navigate("/");
          return;
        }

        const response = await organizationsService.show(orgId);
        setOrganization(response.organization);
        setName(response.organization.name);
        setDescription(response.organization.description || "");
        setIconUrl(response.organization.icon_url || null);
        setIsOwner(response.organization.user_role === "owner");
      } catch (error) {
        console.error("Failed to fetch organization:", error);
        navigate("/");
      } finally {
        setLoading(false);
      }
    };

    fetchOrganization();
  }, [organizationId, currentOrganization, navigate]);

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !organization) return;

    try {
      const response = await organizationsService.uploadIcon(
        organization.id,
        file
      );
      setIconUrl(response.icon_url);
    } catch (error) {
      console.error("Failed to upload icon:", error);
      handleApiError(error, "Failed to upload icon. Please try again.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("organization[name]", name.trim());
      if (description) {
        formData.append("organization[description]", description.trim());
      }

      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await fetch(`/organizations/${orgId}/settings/details`, {
        method: "PATCH",
        body: formData,
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
        redirect: "manual",
      });

      if (response.ok) {
        const data = await response.json().catch(() => null);
        if (data?.success) {
          // Refresh organization data
          const orgResponse = await organizationsService.show(orgId);
          setOrganization(orgResponse.organization);
          setName(orgResponse.organization.name);
          setDescription(orgResponse.organization.description || "");
          toast.success("Organization settings updated successfully!");
        } else {
          const errorMessage = Array.isArray(data?.errors)
            ? data.errors.join(", ")
            : data?.errors ||
              "Failed to update organization settings. Please try again.";
          setErrors(Array.isArray(data?.errors) ? data.errors : [errorMessage]);
          toast.error(errorMessage);
        }
      } else {
        const data = await response.json().catch(() => null);
        const errorMessage = data?.errors
          ? Array.isArray(data.errors)
            ? data.errors.join(", ")
            : data.errors
          : "Failed to update organization settings. Please try again.";
        setErrors(Array.isArray(data?.errors) ? data.errors : [errorMessage]);
        toast.error(errorMessage);
      }
    } catch (err: unknown) {
      const maybeErr = err as { message?: string };
      setErrors([
        maybeErr.message ||
          "Failed to update organization settings. Please try again.",
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!organization) return;

    setIsDeleting(true);
    try {
      await organizationsService.delete(organization.id);

      // Get updated organizations list to find another org to switch to
      const response = await organizationsService.list();

      if (response.organizations.length > 0) {
        // Switch to the first available organization
        // This will update the backend session and reload the page
        // The sidebar will automatically highlight the new org after reload
        const nextOrg = response.organizations[0];
        await switchOrganization(nextOrg.id);
        // switchOrganization will reload the page to "/", which will show the new org's workspace
      } else {
        // No organizations left, redirect to onboarding
        toast.success("Organization deleted successfully");
        window.location.href = "/onboarding/organizations";
      }
    } catch (error) {
      console.error("Failed to delete organization:", error);
      let errorMessage = "Failed to delete organization. Please try again.";
      if (error instanceof ApiError) {
        if (Array.isArray(error.errors)) {
          errorMessage = error.errors[0] || errorMessage;
        } else if (typeof error.errors === "string") {
          errorMessage = error.errors;
        } else if (error.message) {
          errorMessage = error.message;
        }
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      toast.error(errorMessage);
      setIsDeleting(false);
    }
  };

  // Save stays disabled until the name or description differs from what's saved
  const changed =
    !!organization &&
    (name.trim() !== organization.name ||
      description.trim() !== (organization.description || ""));

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!organization) {
    return null;
  }

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Organization Details"
          description="Manage your organization's basic information and settings."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        <div className="mb-8">
          <div className="flex md:flex-row flex-col gap-4 items-start space-x-8 mb-8">
            <div className="shrink-0 flex flex-row md:flex-col gap-4 w-full md:w-auto">
              <div className="w-24 h-24 rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center border-2 border-gray-200 shrink-0">
                {iconUrl ? (
                  <img
                    src={iconUrl}
                    alt="Organization icon"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-3xl font-semibold text-gray-400">
                    {organization.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2 w-fit">
                <label htmlFor="icon-upload" className="block">
                  <input
                    type="file"
                    id="icon-upload"
                    accept="image/*"
                    onChange={handleIconUpload}
                    className="hidden"
                  />
                  <span className="inline-flex items-center px-4 py-2  border border-parletto-plum hover:bg-parletto-plum/90 text-parletto-plum font-medium rounded-md transition-colors cursor-pointer text-sm">
                    <Upload className="w-4 h-4 mr-2" />
                    Upload Icon
                  </span>
                </label>
                <p className="text-xs text-gray-500 mt-2">
                  Recommended size: 512x512 pixels.
                  <br />
                  Maximum file size: 5MB.
                </p>
              </div>
            </div>

            <div className="flex-1 w-full md:w-auto">
              <form onSubmit={handleSubmit} onFocus={revealFocusedField} className="space-y-6">
                <ErrorMessage errors={errors} />

                <FormField
                  label="Organization Name"
                  labelHtmlFor="name"
                  type="text"
                  id="name"
                  name="organization[name]"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Enter organization name"
                  description="This will be displayed throughout the application."
                />

                <div>
                  <label
                    htmlFor="description"
                    className="block text-sm font-medium text-gray-700 mb-2"
                  >
                    Description
                  </label>
                  <textarea
                    id="description"
                    name="organization[description]"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder="Describe your organization..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Optional description for your organization.
                  </p>
                </div>

                {/* On a phone Save sticks to the bottom while the form is
                    on screen, so it's reachable without scrolling past it */}
                <div
                  data-testid="settings-save-bar"
                  className="sticky bottom-0 z-10 py-3 bg-white flex justify-end border-t border-gray-200 md:static md:pb-0 md:pt-4"
                >
                  <Button type="submit" disabled={submitting || !changed}>
                    {submitting ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>

        {isOwner && (
          <section
            aria-labelledby="export-data-heading"
            className="mt-8 border border-gray-200 rounded-lg"
          >
            <div className="max-w-2xl p-4">
              <h3
                id="export-data-heading"
                className="text-lg font-semibold text-gray-900 mb-2"
              >
                Export data
              </h3>
              <a
                href={`/organizations/${organization.id}/settings/export`}
                download
                className="inline-flex items-center px-4 py-2 border border-parletto-plum text-parletto-plum font-medium rounded-md transition-colors text-sm hover:bg-parletto-plum/10"
              >
                <Download className="w-4 h-4 mr-2" />
                Download export (JSON)
              </a>
              <p className="text-xs text-gray-500 mt-2">
                Includes channels, members and messages you can read as an
                owner. Uploaded files are linked, not included.
              </p>
            </div>
          </section>
        )}

        {isOwner && <WelcomeMessageSection />}
        {isOwner && <MessageRetentionSection />}
        {isOwner && (
          <JoinMessagesSection
            organizationId={organization.id}
            initialEnabled={organization.join_messages_enabled !== false}
          />
        )}
        {isOwner && (
          <LinkPreviewsSection
            organizationId={organization.id}
            initialEnabled={organization.link_previews_enabled !== false}
          />
        )}
        {isOwner && (
          <TwoFactorRequirementSection
            organizationId={organization.id}
            initialRequired={!!organization.require_two_factor}
          />
        )}

        {isOwner && (
          <div className="mt-8 border-error/30 border-solid border rounded-lg bg-error/10">
            <div className="max-w-2xl p-4">
              <h3 className="text-lg font-semibold text-gray-900 mb-2">
                Danger Zone
              </h3>
              <p className="text-sm text-gray-600 mb-4">
                Once you delete an organization, there is no going back. Please
                be certain.
              </p>
              <Button
                onClick={() => setIsDeleteDialogOpen(true)}
                variant="danger"
                size="sm"
              >
                Delete Organization
              </Button>
            </div>
          </div>
        )}
      </div>

      <DeleteOrganizationConfirmDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={handleDelete}
        organizationName={organization.name}
        isDeleting={isDeleting}
      />
    </div>
  );
};
