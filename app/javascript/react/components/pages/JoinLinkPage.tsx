import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Link2Off, Users } from "lucide-react";
import { joinLinksService, JoinLinkInfo } from "../../lib/services/joinLinks";
import { loadPage } from "../../lib/utils/fullPageLoad";
import { Button, ErrorMessage, PolicyNotice } from "../ui";
import { policyDenial } from "../../lib/utils/policyDenial";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";

export const INVALID_INVITE_LINK_MESSAGE = "This invite link is no longer valid";

/**
 * A shareable invite link, /join/:token. Signed in, one click
 * joins the organization; signed out, the visitor signs up through the link
 * or logs in and comes back here. Revoked, expired, used-up and unknown links
 * all say the link is no longer valid.
 */
export const JoinLinkPage: React.FC = () => {
  const { token = "" } = useParams<{ token: string }>();
  const [info, setInfo] = useState<JoinLinkInfo | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [joining, setJoining] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // A host membership policy's reason for refusing to add this person
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    joinLinksService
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
              : [String(err.errors || "Failed to open the invite link.")]
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleJoin = async () => {
    setErrors([]);
    setPolicyNotice(null);
    setJoining(true);
    try {
      const response = await joinLinksService.join(token);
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
      setJoining(false);
    }
  };

  if (invalid) {
    return (
      <AuthLayout
        title={INVALID_INVITE_LINK_MESSAGE}
        subtitle="It may have expired, reached its limit of uses, or been revoked."
        footer={
          <a href="/" className={authLinkClassName}>
            Go to Parletto
          </a>
        }
      >
        <div className="flex gap-3 text-ink-black">
          <Link2Off className="mt-0.5 h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />
          <p className="text-sm">
            Ask someone in the organization for a new invite link.
          </p>
        </div>
      </AuthLayout>
    );
  }

  if (!info) {
    return (
      <AuthLayout title="Join an organization">
        {errors.length > 0 ? (
          <ErrorMessage errors={errors} />
        ) : (
          <p className="text-sm text-gray-600">Loading...</p>
        )}
      </AuthLayout>
    );
  }

  const organizationName = info.organization.name;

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
            : `Sign up or log in to join ${organizationName}.`}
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
        <Button type="button" className="w-full" onClick={handleJoin} disabled={joining}>
          {joining ? "Joining..." : `Join ${organizationName}`}
        </Button>
      ) : (
        <div className="space-y-3">
          {/* Full page loads: the sign-up page reads the link from the server */}
          <a
            href={info.signup_url}
            className="inline-flex h-10 w-full items-center justify-center rounded-md bg-parletto-plum px-4 text-sm font-medium text-off-white hover:bg-parletto-plum/90"
          >
            Sign up to join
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
