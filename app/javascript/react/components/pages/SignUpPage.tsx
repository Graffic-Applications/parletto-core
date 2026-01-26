import React, { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useFormErrors } from "../../lib/hooks";
import api from "../../lib/api";
import { FormField, Button, ErrorMessage } from "../ui";

export const SignUpPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshUser } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const { errors, setErrors, submitting, setSubmitting, handleError } =
    useFormErrors("Failed to create account. Please try again.");
  const invitationToken = searchParams.get("invitation_token");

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
      if (invitationToken) {
        formData.append("invitation_token", invitationToken);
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
        navigate("/");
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
    <div className="h-screen flex-1 flex items-center justify-center p-8 bg-gray-50">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
          <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
            <img
              src="/logo.png"
              alt="Parletto"
              className="mx-auto mb-4 h-24 w-auto"
            />
            <h2 className="text-3xl font-semibold font-serif text-ink-black">
              Sign up for Parletto
            </h2>
          </div>
          <div className="p-6">
            {invitationToken && (
              <div className="bg-blue-100 border border-blue-400 text-blue-700 px-4 py-3 rounded mb-4">
                <p className="text-sm">
                  You're signing up to join an organization. After creating your
                  account, you'll automatically be added to the organization.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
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
              />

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

              <ErrorMessage errors={errors} variant="toast" />

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Creating account..." : "Sign up"}
              </Button>
            </form>

            <div className="text-center mt-4">
              <p className="text-gray-600">
                Already have an account?{" "}
                <Link
                  to="/login"
                  className="text-parletto-plum hover:text-parletto-plum/90 font-medium"
                >
                  Login
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
