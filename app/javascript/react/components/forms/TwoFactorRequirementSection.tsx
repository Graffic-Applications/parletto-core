import React, { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { organizationsService } from "../../lib/services/organizations";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { membersWithoutTwoFactorPath } from "../ui/TwoFactorBadge";

// One string so it can be found in the built bundle
const REQUIRE_LABEL = "Require two-factor sign-in for all members";

interface TwoFactorRequirementSectionProps {
  organizationId: number;
  initialRequired: boolean;
}

// The "Two-factor sign-in" section of Settings → Details (PCORE-276), for
// admins. With it on, members without two-factor sign-in, guests included,
// must set it up before they can use the organization. Turning it on needs
// the admin's own two-factor sign-in, so nobody locks the organization
// without a key.
export const TwoFactorRequirementSection: React.FC<
  TwoFactorRequirementSectionProps
> = ({ organizationId, initialRequired }) => {
  const { user } = useAuth();
  const [required, setRequired] = useState(initialRequired);
  const [saving, setSaving] = useState(false);

  const ownTwoFactor = !!user?.two_factor_enabled;

  const handleChange = async (next: boolean) => {
    setSaving(true);
    try {
      const response = await organizationsService.updateRequireTwoFactor(
        organizationId,
        next,
      );
      setRequired(!!response.organization.require_two_factor);
      toast.success(
        next
          ? "Two-factor sign-in is now required"
          : "Two-factor sign-in is no longer required",
      );
    } catch (err) {
      toast.error(
        extractErrorMessage(err, "Failed to update two-factor sign-in."),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="two-factor-requirement-heading"
      className="mt-8 border border-gray-200 rounded-lg"
    >
      <div className="max-w-2xl p-4">
        <h3
          id="two-factor-requirement-heading"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          Two-factor sign-in
        </h3>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={required}
            disabled={saving || (!required && !ownTwoFactor)}
            onChange={(e) => handleChange(e.target.checked)}
            className="mt-1 h-4 w-4 accent-parletto-plum"
          />
          <span className="text-sm font-medium text-gray-700">
            {REQUIRE_LABEL}
          </span>
        </label>
        <p className="text-sm text-gray-500 mt-2">
          Members without it, guests included, are asked to set it up before
          they can use the organization. Bots are not affected.{" "}
          <Link
            to={membersWithoutTwoFactorPath(organizationId)}
            className="text-parletto-plum underline"
          >
            See who has not set it up yet
          </Link>
          .
        </p>
        {!required && !ownTwoFactor && (
          <p className="text-sm text-gray-700 mt-2">
            Turn on two-factor sign-in for your own account first, in{" "}
            <Link
              to="/user/settings/about"
              className="text-parletto-plum underline"
            >
              Settings → About Me
            </Link>
            .
          </p>
        )}
      </div>
    </section>
  );
};
