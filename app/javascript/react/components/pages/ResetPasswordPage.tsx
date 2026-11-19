import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { FormField, Button, ErrorMessage } from "../ui";
import { AuthLayout } from "../layout/AuthLayout";
import { getCSRFToken } from "../../lib/utils/csrf";

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const { token } = useParams<{ token: string }>();
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("password", password);
      formData.append("password_confirmation", passwordConfirmation);

      const response = await fetch(`/passwords/${token}`, {
        method: "PUT",
        body: formData,
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
      });

      if (response.ok) {
        // Every session was signed out, so the login form is next
        toast.success("Password changed. Log in with your new password.");
        try {
          const data = (await response.json()) as {
            redirect_url?: string;
            redirectUrl?: string;
          };
          const redirectUrl =
            data?.redirect_url || data?.redirectUrl || "/login";
          navigate(redirectUrl);
        } catch {
          navigate("/login");
        }
      } else {
        try {
          const data = (await response.json()) as {
            errors?: string[];
            message?: string;
          };

          if (Array.isArray(data?.errors) && data.errors.length > 0) {
            setError(data.errors.join(", "));
          } else if (data?.message) {
            setError(data.message);
          } else {
            setError("Failed to reset password. Please try again.");
          }
        } catch {
          setError("Failed to reset password. Please try again.");
        }
      }
    } catch (err: unknown) {
      const maybeErr = err as { message?: string };
      setError(
        maybeErr.message || "Failed to reset password. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Update your password"
      subtitle="Choose a new password for your account."
      footer={
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 font-medium text-gray-600 hover:text-parletto-plum"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Login
        </Link>
      }
    >
      <ErrorMessage errors={error || []} variant="toast" className="mb-5" />

      <form onSubmit={handleSubmit} className="space-y-5">
        <FormField
          label="New Password"
          labelHtmlFor="password"
          type="password"
          id="password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="new-password"
          placeholder="Enter new password"
          maxLength={72}
        />

        <FormField
          label="Confirm New Password"
          labelHtmlFor="password_confirmation"
          type="password"
          id="password_confirmation"
          name="password_confirmation"
          value={passwordConfirmation}
          onChange={(e) => setPasswordConfirmation(e.target.value)}
          required
          autoComplete="new-password"
          placeholder="Repeat new password"
          maxLength={72}
        />

        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? "Saving..." : "Save"}
        </Button>
      </form>
    </AuthLayout>
  );
};
