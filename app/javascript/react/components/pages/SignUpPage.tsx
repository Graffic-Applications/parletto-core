import React, { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";
import api from "../../lib/api";
import { MailCheck, Lock, Link2Off } from "lucide-react";
import { FormField, Button, ErrorMessage } from "../ui";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";

export const SignUpPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshUser } = useAuth();
  const invitationToken = searchParams.get("invitation_token");
  // Set by the server when invitation_token is for a pending invitation
  const invitedEmail = invitationToken
    ? document.body.dataset.signupInvitationEmail
    : undefined;
  const invitedOrganization = invitedEmail
    ? document.body.dataset.signupInvitationOrganization
    : undefined;
  // A shareable invite link: the server names its organization
  // when the link can still be used
  const joinToken = invitationToken ? null : searchParams.get("join_token");
  const joinOrganization = joinToken
    ? document.body.dataset.signupJoinOrganization
    : undefined;
  const joinLinkInvalid = !!joinToken && !joinOrganization;
  // A fresh install: this account becomes the admin and names the workspace
  const firstRun = document.body.dataset.firstRun === "true";
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [email, setEmail] = useState(invitedEmail ?? "");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const { errors, setErrors, submitting, setSubmitting, handleError } =
    useFormErrors("Failed to create account. Please try again.");
  // PARLETTO_SIGNUP=invite_only: the server only accepts invited sign-ups
  const inviteOnly = document.body.dataset.signupInviteOnly === "true";
  const closed = !firstRun && inviteOnly && !invitationToken && !joinOrganization;
  const emailMismatch =
    !!invitedEmail &&
    email.trim() !== "" &&
    email.trim().toLowerCase() !== invitedEmail.trim().toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("user[name]", name.trim());
      formData.append("user[email]", email.trim());
      formData.append("user[password]", password);
      formData.append("user[password_confirmation]", passwordConfirmation);
      if (firstRun) {
        formData.append("organization[name]", workspaceName.trim());
      }
      if (invitationToken) {
        formData.append("invitation_token", invitationToken);
      }
      if (joinToken && joinOrganization) {
        formData.append("join_token", joinToken);
      }

      const { response, redirectUrl } = await api.postFormWithRedirect(
        "/users",
        formData,
      );

      if (response.status === 302 || response.status === 303) {
        const locationPath = redirectUrl || "";
        await refreshUser();
        navigate(locationPath || "/");
      } else if (response.ok) {
        await refreshUser();
        // Setup names the new workspace's dashboard, which on a phone isn't
        // where "/" leads (that is the channel list)
        navigate((firstRun && redirectUrl) || "/");
      } else {
        await handleError(response);
      }
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Failed to create account. Please try again.";
      setErrors([errorMessage]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={firstRun ? "Set up Parletto" : "Sign up for Parletto"}
      subtitle={
        firstRun
          ? "Create the admin account and your team's workspace."
          : "Create your account and start talking with your team."
      }
      footer={
        firstRun ? undefined : (
          <>
            Already have an account?{" "}
            <Link to="/login" className={authLinkClassName}>
              Login
            </Link>
          </>
        )
      }
    >
      {invitationToken && (
        <div className="mb-5 flex gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-ink-black">
          <MailCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-info"
            aria-hidden="true"
          />
          {invitedOrganization ? (
            <p className="text-sm">
              You're signing up to join <strong>{invitedOrganization}</strong>.
              After creating your account with {invitedEmail}, you'll
              automatically be added to {invitedOrganization}.
            </p>
          ) : (
            <p className="text-sm">
              You're signing up to join an organization. After creating your
              account, you'll automatically be added to the organization.
            </p>
          )}
        </div>
      )}

      {joinOrganization && (
        <div className="mb-5 flex gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-ink-black">
          <MailCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-info"
            aria-hidden="true"
          />
          <p className="text-sm">
            You're signing up to join <strong>{joinOrganization}</strong>. After
            creating your account, you'll automatically be added to{" "}
            {joinOrganization}.
          </p>
        </div>
      )}

      {joinLinkInvalid && (
        <div
          role="status"
          className="mb-5 flex gap-3 rounded-lg border border-error/30 bg-error/10 px-4 py-3 text-ink-black"
        >
          <Link2Off
            className="mt-0.5 h-5 w-5 shrink-0 text-error"
            aria-hidden="true"
          />
          <p className="text-sm">
            This invite link is no longer valid. Ask someone in the
            organization for a new one.
          </p>
        </div>
      )}

      {closed && !joinLinkInvalid && (
        <div
          role="status"
          className="flex gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-ink-black"
        >
          <Lock
            className="mt-0.5 h-5 w-5 shrink-0 text-info"
            aria-hidden="true"
          />
          <p className="text-sm">
            Sign-up on this server is by invitation only. Ask an organization
            owner to invite your email address, then open the link in your
            invitation to create your account.
          </p>
        </div>
      )}

      {!closed && (
        <form onSubmit={handleSubmit} className="space-y-5">
          {firstRun && (
            <FormField
              label="Workspace name"
              labelHtmlFor="organization_name"
              type="text"
              id="organization_name"
              name="organization[name]"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              required
              minLength={2}
              maxLength={100}
              placeholder="Your team or company"
            />
          )}

          <FormField
            label="Full Name"
            labelHtmlFor="name"
            type="text"
            id="name"
            name="user[name]"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Enter your name"
          />

          <FormField
            label="Email"
            labelHtmlFor="email"
            type="email"
            id="email"
            name="user[email]"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
            maxLength={72}
            error={
              emailMismatch
                ? `This invitation is for ${invitedEmail} and only works with that address. Sign up with it to join ${invitedOrganization}.`
                : undefined
            }
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label="Password"
              labelHtmlFor="password"
              type="password"
              id="password"
              name="user[password]"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="new-password"
            />

            <FormField
              label="Confirm Password"
              labelHtmlFor="password_confirmation"
              type="password"
              id="password_confirmation"
              name="user[password_confirmation]"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              required
              autoComplete="new-password"
            />
          </div>

          <ErrorMessage errors={errors} variant="toast" />

          <Button type="submit" size="lg" disabled={submitting} className="w-full">
            {submitting
              ? "Creating account..."
              : firstRun
                ? "Create admin and workspace"
                : "Sign up"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
};
