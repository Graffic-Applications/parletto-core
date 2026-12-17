import React, { useState } from "react";
import { toast } from "sonner";
import { organizationsService } from "../../lib/services/organizations";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";

// One string so it can be found in the built bundle
export const LINK_PREVIEWS_LABEL = "Show link previews";

interface LinkPreviewsSectionProps {
  organizationId: number;
  initialEnabled: boolean;
}

// The "Link previews" section of Settings → Details, for owners (PCORE-647).
// Off, no link in the organization's messages is unfurled and existing
// previews are hidden, not deleted, whatever each member's own setting.
export const LinkPreviewsSection: React.FC<LinkPreviewsSectionProps> = ({
  organizationId,
  initialEnabled,
}) => {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);
  // So open messages show or hide their cards without a reload
  const refreshOrganizations =
    useOptionalOrganization()?.refreshOrganizations;

  const handleChange = async (next: boolean) => {
    setSaving(true);
    try {
      const response = await organizationsService.updateLinkPreviewsEnabled(
        organizationId,
        next,
      );
      setEnabled(response.organization.link_previews_enabled !== false);
      toast.success(next ? "Link previews are on" : "Link previews are off");
      void refreshOrganizations?.();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update link previews."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="link-previews-heading"
      className="mt-8 border border-gray-200 rounded-lg"
    >
      <div className="max-w-2xl p-4">
        <h3
          id="link-previews-heading"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          Link previews
        </h3>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={enabled}
            disabled={saving}
            onChange={(e) => handleChange(e.target.checked)}
            className="mt-1 h-4 w-4 accent-parletto-plum"
          />
          <span className="text-sm font-medium text-gray-700">
            {LINK_PREVIEWS_LABEL}
          </span>
        </label>
        <p className="text-sm text-gray-500 mt-2">
          The first link in a message shows a card with the page&apos;s title,
          description and image. Off, no pages are fetched and existing
          previews are hidden for everyone, whatever their own setting.
        </p>
      </div>
    </section>
  );
};
