import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { MailX, UserX, Users } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { invitationsService, InvitationInfo } from "../../lib/services/invitations";
import { getCSRFToken } from "../../lib/utils/csrf";
import { clearUserDrafts } from "../../lib/utils/drafts";
import { clearUserPendingMessages } from "../../lib/pendingMessages";
import { clearOrganizationCache } from "../../lib/utils/organizationCache";
import { loadPage } from "../../lib/utils/fullPageLoad";
import { setSigningOut } from "../../lib/utils/signedOut";
import { Button, ErrorMessage, PolicyNotice } from "../ui";
import { policyDenial } from "../../lib/utils/policyDenial";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";

export const INVALID_INVITATION_MESSAGE = "This invitation is no longer valid";

const primaryLinkClassName =
  "inline-flex h-10 w-full items-center justify-center rounded-md bg-parletto-plum px-4 text-sm font-medium text-off-white hover:bg-parletto-plum/90";

/**
 * The invitation email's link, /invitations/:token. Signed in with the
 * invited email, one click joins the organization; signed in as someone else,
 * the page says so and offers to log out; signed out, the visitor logs in
 * (and comes back here) or signs up with the invitation. Accepted, expired
 * and unknown invitations all say the invitation is no longer valid.
 */
export const InvitationPage: React.FC = () => {
  const { token = "" } = useParams<{ token: string }>();
  const { user } = useAuth();
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // A host membership policy's reason for refusing to add this person
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    invitationsService
      .show(token)
      .then((response) => {
        if (cancelled) return;
        // A member opening the link just lands in the organization
        if (response.already_member && response.redirect_url) {
          loadPage(response.redirect_url);
          return;
        }
        setInfo(response);
      })
      .catch((err: { status?: number; errors?: string | string[] }) => {
        if (cancelled) return;
        if (err.status === 404) {
          setInvalid(true);
        } else {
          setErrors(
            Array.isArray(err.errors)
              ? err.errors
              : [String(err.errors || "Failed to open the invitation.")]
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleAccept = async () => {
    setErrors([]);
    setPolicyNotice(null);
    setAccepting(true);
    try {
      const response = await invitationsService.accept(token);
      // A full load, so the sidebar and organization list include the new one
      loadPage(response.redirect_url);
    } catch (err: unknown) {
      const maybeErr = err as { status?: number; errors?: string | string[] };
      const reason = policyDenial(err);
      if (maybeErr.status === 404) {
        setInvalid(true);
      } else if (reason) {
        setPolicyNotice(reason);
      } else {
        setErrors(
          Array.isArray(maybeErr.errors)
            ? maybeErr.errors
            : [String(maybeErr.errors || "Failed to join. Please try again.")]
        );
      }
      setAccepting(false);
    }
  };

  // Log out and come back here signed out, to log in with the invited email
  const handleLogOut = async () => {
    setLoggingOut(true);
    setSigningOut(true);
    if (user) clearUserDrafts(user.id);
    if (user) clearUserPendingMessages(user.id);
    if (user) clearOrganizationCache(user.id);
    const formData = new FormData();
    formData.append("_method", "delete");
    formData.append("authenticity_token", getCSRFToken());
    await fetch("/logout", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    });
    loadPage(`/invitations/${encodeURIComponent(token)}`);
  };

  if (invalid) {
    return (
      <AuthLayout
        title={INVALID_INVITATION_MESSAGE}
        subtitle="It may have expired or already been accepted."
        footer={
          <a href="/" className={authLinkClassName}>
            Go to Parletto
          </a>
        }
      >
        <div className="flex gap-3 text-ink-black">
          <MailX className="mt-0.5 h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />
          <p className="text-sm">
            Ask someone in the organization to send you a new invitation.
          </p>
        </div>
      </AuthLayout>
    );
  }

  if (!info) {
    return (
      <AuthLayout title="Accept an invitation">
        {errors.length > 0 ? (
          <ErrorMessage errors={errors} />
        ) : (
          <p className="text-sm text-gray-600">Loading...</p>
        )}
      </AuthLayout>
    );
  }

  const organizationName = info.organization.name;

  if (info.logged_in && !info.email_matches) {
    return (
      <AuthLayout
        title={`Join ${organizationName}`}
        subtitle="You've been invited to join this organization on Parletto."
      >
        <div className="mb-5 flex gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-ink-black">
          <UserX className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <p className="text-sm">
            This invitation is for <strong>{info.invited_email}</strong>, but
            you're logged in as <strong>{info.current_email}</strong>. Log out
            and log in (or sign up) with {info.invited_email} to join{" "}
            {organizationName}.
          </p>
        </div>

        <Button type="button" className="w-full" onClick={handleLogOut} disabled={loggingOut}>
          {loggingOut ? "Logging out..." : "Log out"}
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={`Join ${organizationName}`}
      subtitle="You've been invited to join this organization on Parletto."
    >
      <div className="mb-5 flex gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-ink-black">
        <Users className="mt-0.5 h-5 w-5 shrink-0 text-info" aria-hidden="true" />
        <p className="text-sm">
          {info.logged_in
            ? `Join ${organizationName} to see its channels and talk with its members.`
            : `Log in or sign up as ${info.invited_email} to join ${organizationName}.`}
        </p>
      </div>

      {errors.length > 0 && <ErrorMessage errors={errors} />}

      {policyNotice && (
        <PolicyNotice
          reason={policyNotice}
          onDismiss={() => setPolicyNotice(null)}
          className="mb-4"
        />
      )}

      {info.logged_in ? (
        <Button type="button" className="w-full" onClick={handleAccept} disabled={accepting}>
          {accepting ? "Joining..." : `Join ${organizationName}`}
        </Button>
      ) : info.has_account ? (
        <div className="space-y-3">
          {/* Logging in comes back to this page */}
          <a href="/login" className={primaryLinkClassName}>
            Log in to accept
          </a>
          <p className="text-center text-sm text-gray-600">
            New to Parletto?{" "}
            <a href={info.signup_url} className={authLinkClassName}>
              Sign up
            </a>
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Full page loads: the sign-up page reads the invitation from the server */}
          <a href={info.signup_url} className={primaryLinkClassName}>
            Sign up to accept
          </a>
          <p className="text-center text-sm text-gray-600">
            Already have an account?{" "}
            <a href="/login" className={authLinkClassName}>
              Log in
            </a>
          </p>
        </div>
      )}
    </AuthLayout>
  );
};
