import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";
import api from "../../lib/api";
import { FormField, Button, ErrorMessage } from "../ui";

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

      const { response, redirectUrl } = await api.postFormWithRedirect(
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
          navigate(locationPath || "/");
        }
      } else if (response.ok) {
        const finalRedirectUrl = redirectUrl || "/";
        await new Promise((resolve) => setTimeout(resolve, 0));
        await refreshUser();
        navigate(finalRedirectUrl);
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
    <div className="h-screen flex-1 flex items-center justify-center p-8 bg-gray-50">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
          <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
            <img
              src="/logo.png"
              alt="Parletto Logo"
              className="mx-auto mb-4 h-24 w-auto"
            />
            <h2 className="text-3xl font-semibold font-serif text-ink-black">
              Login to Parletto
            </h2>
          </div>
          <div className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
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

              <div className="mt-4 text-sm text-gray-500 sm:mt-0">
                <Link
                  to="/passwords/new"
                  className="text-gray-700 underline hover:no-underline"
                >
                  Forgot password?
                </Link>
              </div>

              <ErrorMessage errors={errors} variant="toast" />

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Logging in..." : "Login"}
              </Button>
            </form>

            <div className="text-center mt-4">
              <p className="text-gray-600">
                Don't have an account?{" "}
                <Link
                  to="/signup"
                  className="text-parletto-plum hover:text-parletto-plum/90 font-medium"
                >
                  Sign up
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
