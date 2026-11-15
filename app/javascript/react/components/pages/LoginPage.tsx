import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";
import api from "../../lib/api";
import { CHANGE_SERVER_URL, inNativeShell } from "../../lib/utils/nativeShell";
import { FormField, Button, ErrorMessage } from "../ui";
import { AuthLayout, authLinkClassName } from "../layout/AuthLayout";

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { errors, setErrors, submitting, setSubmitting, handleError } =
    useFormErrors("Try another email address or password.");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("session[email]", email.trim());
      formData.append("session[password]", password);

      const { response, data, redirectUrl } = await api.postFormWithRedirect(
        "/login",
        formData,
        {
          headers: {
            Accept: "application/json",
          },
        },
      );

      if (response.status === 302 || response.status === 303) {
        const locationPath = redirectUrl || "";

        if (
          locationPath.includes("/login") ||
          locationPath.includes("new_session")
        ) {
          setErrors(["Try another email address or password."]);
        } else {
          await new Promise((resolve) => setTimeout(resolve, 0));
          await refreshUser();
          // Replaced, so back doesn't return to the sign-in form
          navigate(locationPath || "/", { replace: true });
        }
      } else if (
        response.ok &&
        (data as { two_factor_required?: boolean } | undefined)
          ?.two_factor_required
      ) {
        // Not signed in yet: the code step comes first
        navigate("/login/two-factor", { replace: true });
      } else if (response.ok) {
        const finalRedirectUrl = redirectUrl || "/";
        await new Promise((resolve) => setTimeout(resolve, 0));
        await refreshUser();
        navigate(finalRedirectUrl, { replace: true });
      } else {
        await handleError(response);
      }
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Failed to login. Please try again.";
      setErrors([errorMessage]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Login to Parletto"
      subtitle="Welcome back. Sign in to pick up where you left off."
      footer={
        <>
          Don't have an account?{" "}
          <Link to="/signup" className={authLinkClassName}>
            Sign up
          </Link>
          {inNativeShell() && (
            <div className="mt-2">
              Wrong server?{" "}
              <a href={CHANGE_SERVER_URL} className={authLinkClassName}>
                Change server
              </a>
            </div>
          )}
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <FormField
          label="Email"
          labelHtmlFor="email"
          type="email"
          id="email"
          name="session[email]"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="username"
          maxLength={72}
        />

        <div>
          <FormField
            label="Password"
            labelHtmlFor="password"
            type="password"
            id="password"
            name="session[password]"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
          <div className="mt-2 text-right text-sm">
            <Link to="/passwords/new" className={authLinkClassName}>
              Forgot password?
            </Link>
          </div>
        </div>

        <ErrorMessage errors={errors} variant="toast" />

        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? "Logging in..." : "Login"}
        </Button>
      </form>
    </AuthLayout>
  );
};
