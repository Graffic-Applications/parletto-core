import React, { useState } from "react";
import { toast } from "sonner";
import { usersService } from "../../lib/services/users";

const inputClassName =
  "w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

// The "Change password" section of Settings → About Me. Saving signs the
// user out of their other sessions; this one stays signed in.
export const ChangePasswordForm: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setChanged(false);

    if (password !== passwordConfirmation) {
      setError("New password and confirmation don't match.");
      return;
    }

    setSubmitting(true);
    try {
      await usersService.changePassword({
        current_password: currentPassword,
        password,
        password_confirmation: passwordConfirmation,
      });
      setCurrentPassword("");
      setPassword("");
      setPasswordConfirmation("");
      setChanged(true);
      toast.success("Password changed");
    } catch (err: unknown) {
      const maybeErr = err as { data?: { errors?: unknown }; message?: string };
      const errors = maybeErr.data?.errors;
      setError(
        Array.isArray(errors)
          ? errors.join(", ")
          : maybeErr.message || "Failed to change password"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="change-password-heading"
      className="mt-10 pt-6 border-t border-gray-200"
    >
      <h2
        id="change-password-heading"
        className="text-lg font-semibold text-gray-900"
      >
        Change password
      </h2>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        Changing your password signs you out on your other devices and
        browsers.
      </p>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label
            htmlFor="current_password"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Current password
          </label>
          <input
            type="password"
            id="current_password"
            name="current_password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClassName}
          />
        </div>

        <div>
          <label
            htmlFor="new_password"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            New password
          </label>
          <input
            type="password"
            id="new_password"
            name="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClassName}
          />
          <p className="text-xs text-gray-500 mt-2">At least 8 characters.</p>
        </div>

        <div>
          <label
            htmlFor="new_password_confirmation"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Confirm new password
          </label>
          <input
            type="password"
            id="new_password_confirmation"
            name="password_confirmation"
            autoComplete="new-password"
            required
            minLength={8}
            value={passwordConfirmation}
            onChange={(e) => setPasswordConfirmation(e.target.value)}
            className={inputClassName}
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
        {changed && (
          <p role="status" className="text-sm text-gray-700">
            Your password was changed. You've been signed out on your other
            devices and browsers.
          </p>
        )}

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-6 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "Changing..." : "Change password"}
          </button>
        </div>
      </form>
    </section>
  );
};
