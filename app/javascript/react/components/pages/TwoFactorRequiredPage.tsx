import React from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { getCSRFToken } from "../../lib/utils/csrf";
import { clearUserDrafts } from "../../lib/utils/drafts";
import { clearUserPendingMessages } from "../../lib/pendingMessages";
import { clearUserRecentSearches } from "../../lib/utils/recentSearches";
import { clearOrganizationCache } from "../../lib/utils/organizationCache";
import { setSigningOut } from "../../lib/utils/signedOut";
import { safeReturnTo } from "../../lib/utils/twoFactorRequired";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";
import { TwoFactorSection } from "../forms/TwoFactorSection";

// Where members of an organization that requires two-factor sign-in land
// until theirs is on: the setup from Settings → About Me and
// nothing else, then back to the page they opened. Their other
// organizations and logging out stay reachable.
export const TwoFactorRequiredPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { organizations } = useOrganization();

  const organization = organizations.find(
    (o) => o.id === Number(organizationId),
  );
  const otherOrganizations = organizations.filter(
    (o) => o.id !== Number(organizationId),
  );

  // A full load, so every query starts over now that the API answers
  const continueToOrganization = () => {
    window.location.assign(
      safeReturnTo(searchParams.get("return_to")) ??
        `/organizations/${organizationId}`,
    );
  };

  const logOut = async () => {
    setSigningOut(true);
    if (user) clearUserDrafts(user.id);
    if (user) clearUserPendingMessages(user.id);
    if (user) clearUserRecentSearches(user.id);
    if (user) clearOrganizationCache(user.id);
    const formData = new FormData();
    formData.append("_method", "delete");
    formData.append("authenticity_token", getCSRFToken());
    await fetch("/logout", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    });
    window.location.href = "/login";
  };

  return (
    <AuthLayout
      title="Set up two-factor sign-in to continue"
      subtitle={`${organization?.name ?? "This organization"} requires two-factor sign-in for all members.`}
      footer={
        <div className="space-y-2">
          {otherOrganizations.map((o) => (
            <div key={o.id}>
              <a href={`/organizations/${o.id}`} className={authLinkClassName}>
                Go to {o.name}
              </a>
            </div>
          ))}
          <button
            type="button"
            onClick={logOut}
            className={`${authLinkClassName} bg-transparent border-0 p-0 cursor-pointer`}
          >
            Log out
          </button>
        </div>
      }
    >
      <TwoFactorSection onFinished={continueToOrganization} className="" />
    </AuthLayout>
  );
};
