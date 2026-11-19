import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MailCheck } from "lucide-react";
import { FormField, Button, ErrorMessage } from "../ui";
import { AuthLayout } from "../layout/AuthLayout";
import { getCSRFToken } from "../../lib/utils/csrf";

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("email_address", email.trim());

      const response = await fetch("/passwords", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
      });

      if (response.ok) {
        setSuccess(true);
      } else {
        // The server explains failures it knows about, such as email not
        // being configured.
        let errors: string[] | undefined;
        try {
          errors = ((await response.json()) as { errors?: string[] }).errors;
        } catch {
          // No JSON body; fall back to the generic message.
        }
        setError(
          errors?.join(" ") ||
            "Failed to send reset instructions. Please try again."
        );
      }
    } catch (err: unknown) {
      const maybeErr = err as { message?: string };
      setError(
        maybeErr.message ||
          "Failed to send reset instructions. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const backToLogin = (
    <Link
      to="/login"
      className="inline-flex items-center gap-1.5 font-medium text-gray-600 hover:text-parletto-plum"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to Login
    </Link>
  );

  // Without email the form could only fail, so say so before anyone types
  if (document.body.dataset.mailNotConfigured === "true") {
    return (
      <AuthLayout title="Forgot your password?" footer={backToLogin}>
        <p className="text-sm text-gray-700" role="status">
          This server can&apos;t send email, so it can&apos;t send you a reset
          link. Ask the person who runs this server to reset your password.
        </p>
      </AuthLayout>
    );
  }

  if (success) {
    return (
      <AuthLayout
        title="Check your inbox"
        subtitle="If an account uses that email address, we've sent it a link to choose a new password."
      >
        <div className="flex flex-col items-center text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success/15 text-success">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mb-6 text-sm text-gray-700" role="status">
            No email after a few minutes? Check your spam folder, or try again.
          </p>
          <Button asChild size="lg" className="w-full">
            <Link to="/login">Back to Login</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      subtitle="Enter your email and we'll send you a link to reset it."
      footer={backToLogin}
    >
      <ErrorMessage errors={error || []} variant="toast" className="mb-5" />

      <form onSubmit={handleSubmit} className="space-y-5">
        <FormField
          label="Email Address"
          labelHtmlFor="email_address"
          type="email"
          id="email_address"
          name="email_address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
          autoComplete="username"
          placeholder="Enter your email address"
          maxLength={72}
        />

        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? "Sending..." : "Email reset instructions"}
        </Button>
      </form>
    </AuthLayout>
  );
};
