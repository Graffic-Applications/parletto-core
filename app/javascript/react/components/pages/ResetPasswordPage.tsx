import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FormField, Button, ErrorMessage } from "../ui";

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
          "X-CSRF-Token":
            document
              .querySelector('meta[name="csrf-token"]')
              ?.getAttribute("content") || "",
          Accept: "application/json",
        },
      });

      if (response.ok) {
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
    <div className="flex-1 flex items-center justify-center p-8 bg-gray-50">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-sm overflow-hidden border border-gray-200">
          <div className="bg-white text-gray-900 p-6 text-center border-b border-gray-200">
            <h2 className="text-xl font-semibold">Update your password</h2>
          </div>
          <div className="p-6">
            <ErrorMessage errors={error || []} variant="toast" />

            <form onSubmit={handleSubmit} className="space-y-4">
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

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Saving..." : "Save"}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
