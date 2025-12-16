import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { FormField, Button, ErrorMessage } from "../ui";

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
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
          "X-CSRF-Token":
            document
              .querySelector('meta[name="csrf-token"]')
              ?.getAttribute("content") || "",
        },
        redirect: "manual",
      });

      if (response.status === 302 || response.status === 303) {
        setSuccess(true);
        setTimeout(() => {
          navigate("/login");
        }, 2000);
      } else if (response.ok) {
        setSuccess(true);
        setTimeout(() => {
          navigate("/login");
        }, 2000);
      } else {
        setError("Failed to send reset instructions. Please try again.");
      }
    } catch (err: any) {
      setError(
        err.message || "Failed to send reset instructions. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-gray-50">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
            <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
              <h2 className="text-xl font-semibold">Password Reset Sent</h2>
            </div>
            <div className="p-6">
              <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded mb-4">
                <p className="text-sm">
                  Password reset instructions sent (if user with that email
                  address exists).
                </p>
              </div>
              <Button asChild className="w-full">
                <Link to="/login">Back to Login</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex items-center justify-center p-8 bg-gray-50">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
          <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
            <h2 className="text-xl font-semibold">Forgot your password?</h2>
          </div>
          <div className="p-6">
            <ErrorMessage errors={error || []} variant="toast" />

            <form onSubmit={handleSubmit} className="space-y-4">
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

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Sending..." : "Email reset instructions"}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
