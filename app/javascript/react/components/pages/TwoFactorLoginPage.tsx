import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";
import api from "../../lib/api";
import { FormField, Button, ErrorMessage } from "../ui";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";

// The second step of signing in with two-factor sign-in on. The
// password was right; the session starts once the code is.
export const TwoFactorLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [code, setCode] = useState("");
  const { errors, setErrors, submitting, setSubmitting, handleError } =
    useFormErrors("That code didn't work. Try again.");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("otp_code", code.trim());

      const { response, redirectUrl } = await api.postFormWithRedirect(
        "/login/two-factor",
        formData,
        { headers: { Accept: "application/json" } },
      );

      if (response.ok) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        await refreshUser();
        // Replaced, like the sign-in form, so back doesn't return to it
        navigate(redirectUrl || "/", { replace: true });
      } else {
        const messages = await handleError(response);
        // The password step timed out: start over
        if (response.status === 401 && messages.includes("Sign in again.")) {
          navigate("/login");
        }
      }
    } catch (err: unknown) {
      setErrors([
        err instanceof Error ? err.message : "Failed to sign in. Please try again.",
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Enter your code"
      subtitle="Open your authenticator app and enter the 6-digit code for Parletto."
      footer={
        <Link to="/login" className={authLinkClassName}>
          Back to login
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <FormField
            label="Code"
            labelHtmlFor="otp_code"
            type="text"
            id="otp_code"
            name="otp_code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoFocus
            autoComplete="one-time-code"
            maxLength={32}
          />
          <p className="mt-2 text-sm text-gray-500">
            Lost your phone? Enter one of your recovery codes instead.
          </p>
        </div>

        <ErrorMessage errors={errors} variant="toast" />

        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? "Checking..." : "Verify"}
        </Button>
      </form>
    </AuthLayout>
  );
};
