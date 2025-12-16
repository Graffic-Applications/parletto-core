import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { errors, setErrors, submitting, setSubmitting, handleError } =
    useFormErrors("Try another email address or password.");

  const getCSRFToken = (): string => {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token?.getAttribute("content") || "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("session[email]", email.trim());
      formData.append("session[password]", password);

      const response = await fetch("/login", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
        redirect: "manual",
      });

      const contentType = response.headers.get("content-type");
      const isJson = contentType?.includes("application/json");

      if (response.status === 302 || response.status === 303) {
        const location = response.headers.get("Location") || "";
        const locationPath = location.startsWith("http")
          ? new URL(location).pathname
          : location;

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
        let redirectUrl = "/";
        if (isJson) {
          const data = await response.json();
          if (data.redirect_url) {
            redirectUrl = data.redirect_url.startsWith("http")
              ? new URL(data.redirect_url).pathname
              : data.redirect_url;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        await refreshUser();
        navigate(redirectUrl);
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
            <h2 className="text-xl font-semibold">Login to Parletto</h2>
          </div>
          <div className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Email
                </label>
                <input
                  type="email"
                  id="email"
                  name="session[email]"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                  maxLength={72}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Password
                </label>
                <input
                  type="password"
                  id="password"
                  name="session[password]"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                />
              </div>

              <div className="mt-4 text-sm text-gray-500 sm:mt-0">
                <Link
                  to="/passwords/new"
                  className="text-gray-700 underline hover:no-underline"
                >
                  Forgot password?
                </Link>
              </div>

              {errors.length > 0 && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
                  {errors[0]}
                </div>
              )}

              <div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-teal-600 hover:bg-teal-700 text-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? "Logging in..." : "Login"}
                </button>
              </div>
            </form>

            <div className="text-center mt-4">
              <p className="text-gray-600">
                Don't have an account?{" "}
                <Link
                  to="/users/new"
                  className="text-teal-600 hover:text-teal-700 font-medium"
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
