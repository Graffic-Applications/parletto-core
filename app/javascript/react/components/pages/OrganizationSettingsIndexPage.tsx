import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { LogOut } from "lucide-react";
import { organizationsService } from "../../lib/services/organizations";
import { useOrganization } from "../../contexts/OrganizationContext";
import { pickDefaultOrganization } from "../../lib/utils/defaultOrganization";
import { loadPage } from "../../lib/utils/fullPageLoad";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { PageHeader } from "../layout/PageHeader";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

// Every member's own settings for an organization: leaving it (PCORE-169)
export default function OrganizationSettingsIndexPage() {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const orgId = organizationId
    ? parseInt(organizationId, 10)
    : currentOrganization?.id;
  const organizationName = currentOrganization?.name ?? "this organization";

  const handleLeave = async () => {
    if (!orgId) return;

    setIsLeaving(true);
    try {
      const { message } = await organizationsService.leave(orgId);
      toast.success(message);

      // Open another organization the user belongs to, or onboarding when
      // there is none. A full page load drops everything loaded for the
      // organization they left.
      const response = await organizationsService.list();
      const nextOrg = pickDefaultOrganization(
        response.organizations,
        response.current_organization_id
      );
      if (nextOrg) {
        await organizationsService.switch(nextOrg.id);
        loadPage(`/organizations/${nextOrg.id}`);
      } else {
        loadPage("/onboarding/organizations");
      }
    } catch (error) {
      toast.error(
        extractErrorMessage(error, "Failed to leave the organization.")
      );
      setIsLeaving(false);
      setIsLeaveDialogOpen(false);
    }
  };

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Membership"
          description="Your membership of this organization."
          onBack={() => {
            navigate(orgId ? `/organizations/${orgId}/settings` : "/");
          }}
          backAriaLabel="Back to organization settings"
        />

        <div className="border-error/30 border-solid border rounded-lg bg-error/10">
          <div className="max-w-2xl p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              Leave organization
            </h3>
            <p className="text-sm text-gray-600 mb-4">
              You will lose access to {organizationName}, its channels and your
              direct messages in it. To come back you need a new invitation.
            </p>
            <Button
              onClick={() => setIsLeaveDialogOpen(true)}
              variant="danger"
              size="sm"
            >
              Leave organization
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={isLeaveDialogOpen}
        onClose={() => setIsLeaveDialogOpen(false)}
        icon={<LogOut className="w-5 h-5" />}
        variant="danger"
        title={`Leave ${organizationName}?`}
        description="You will lose access to its channels and your direct messages in it. To come back you need a new invitation."
        confirmText="Leave organization"
        onConfirm={handleLeave}
        isLoading={isLeaving}
      />
    </div>
  );
}
