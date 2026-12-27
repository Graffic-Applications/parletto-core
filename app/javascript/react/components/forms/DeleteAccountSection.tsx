import React, { useState } from "react";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { usersService } from "../../lib/services/users";
import { setSigningOut } from "../../lib/utils/signedOut";

const inputClassName =
  "w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

// Leaves the browser for the login page, which shows the flash.
const goTo = (url: string) => {
  window.location.assign(url);
};

// The "Delete account" section at the bottom of Settings → About Me. The
// account is anonymized: messages stay, attributed to "Deleted user".
export const DeleteAccountSection: React.FC<{ navigate?: (url: string) => void }> = ({
  navigate = goTo,
}) => {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setCurrentPassword("");
    setError(null);
  };

  const handleConfirm = async () => {
    setError(null);
    setSubmitting(true);
    setSigningOut(true);
    try {
      const response = await usersService.deleteAccount({
        current_password: currentPassword,
      });
      navigate(response.redirect_url || "/login");
    } catch (err: unknown) {
      setSigningOut(false);
      const maybeErr = err as { data?: { errors?: unknown }; message?: string };
      const errors = maybeErr.data?.errors;
      setError(
        Array.isArray(errors)
          ? errors.join(", ")
          : maybeErr.message || "Failed to delete your account"
      );
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="delete-account-heading"
      className="mt-10 pt-6 border-t border-gray-200"
    >
      <h2
        id="delete-account-heading"
        className="text-lg font-semibold text-gray-900"
      >
        Delete account
      </h2>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        Your name, email, photo and description are removed and you're signed
        out everywhere. Messages you posted stay in their conversations,
        shown as "Deleted user". This can't be undone.
      </p>

      <div className="flex items-center justify-end">
        <Button
          type="button"
          variant="danger"
          className="min-h-11 md:min-h-0"
          onClick={() => setOpen(true)}
        >
          Delete account
        </Button>
      </div>

      <ConfirmDialog
        isOpen={open}
        onClose={close}
        variant="danger"
        title="Delete your account?"
        description={
          <>
            You'll be removed from every organization and signed out. If
            you're the only member of an organization, it's deleted too. Your
            messages stay, shown as "Deleted user". This can't be undone.
          </>
        }
        confirmText="Delete my account"
        onConfirm={handleConfirm}
        isLoading={submitting}
        disabled={currentPassword.length === 0}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (currentPassword.length > 0 && !submitting) handleConfirm();
          }}
        >
          <label
            htmlFor="delete_account_current_password"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Current password
          </label>
          <input
            type="password"
            id="delete_account_current_password"
            name="current_password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClassName}
          />
          {error && (
            <p role="alert" className="text-sm text-error mt-2">
              {error}
            </p>
          )}
        </form>
      </ConfirmDialog>
    </section>
  );
};
