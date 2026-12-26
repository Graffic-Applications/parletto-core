import React, { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { copyToClipboard } from "../../lib/utils/clipboard";

const inputClassName =
  "w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";
const primaryButtonClassName =
  "bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-6 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const secondaryButtonClassName =
  "border border-gray-300 text-gray-700 hover:bg-gray-50 font-medium py-2 px-4 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

interface Setup {
  secret: string;
  qr_svg: string;
}

const errorMessage = (err: unknown, fallback: string) => {
  const maybeErr = err as { data?: { errors?: unknown }; message?: string };
  const errors = maybeErr.data?.errors;
  return Array.isArray(errors)
    ? errors.join(", ")
    : maybeErr.message || fallback;
};

const copyText = async (text: string, what: string) => {
  try {
    await copyToClipboard(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error(`Couldn't copy. Select the ${what.toLowerCase()} and copy it instead.`);
  }
};

interface TwoFactorSectionProps {
  // After the recovery codes are saved; the setup page of an organization
  // that requires two-factor sign-in goes back to it
  onFinished?: () => void;
  // Spacing above the section; the setup page has none
  className?: string;
}

// The "Two-factor sign-in" section of Settings → About Me: set up
// an authenticator app, see the recovery codes once, or turn it off.
export const TwoFactorSection: React.FC<TwoFactorSectionProps> = ({
  onFinished,
  className = "mt-10 pt-6 border-t border-gray-200",
}) => {
  const { user, refreshUser } = useAuth();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enabled = !!user?.two_factor_enabled;

  const startSetup = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const response = await usersService.startTwoFactorSetup();
      setSetup({ secret: response.secret, qr_svg: response.qr_svg });
      setCode("");
      setCurrentPassword("");
    } catch (err: unknown) {
      setError(errorMessage(err, "Couldn't start setup"));
    } finally {
      setSubmitting(false);
    }
  };

  const cancelSetup = () => {
    setSetup(null);
    setCode("");
    setCurrentPassword("");
    setError(null);
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await usersService.enableTwoFactor({
        otp_code: code.trim(),
        current_password: currentPassword,
      });
      setSetup(null);
      setCode("");
      setCurrentPassword("");
      setRecoveryCodes(response.recovery_codes);
      await refreshUser();
      toast.success("Two-factor sign-in is on");
    } catch (err: unknown) {
      setError(errorMessage(err, "Couldn't turn on two-factor sign-in"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await usersService.disableTwoFactor({ otp_code: code.trim() });
      setCode("");
      await refreshUser();
      toast.success("Two-factor sign-in is off");
    } catch (err: unknown) {
      setError(errorMessage(err, "Couldn't turn off two-factor sign-in"));
    } finally {
      setSubmitting(false);
    }
  };

  const errorText = error && (
    <p role="alert" className="text-sm text-error">
      {error}
    </p>
  );

  let body: React.ReactNode;
  if (recoveryCodes) {
    body = (
      <div className="space-y-4">
        <p className="text-sm text-gray-700">
          Save these recovery codes somewhere safe. Each one signs you in once
          if you lose your phone. They won't be shown again.
        </p>
        <ul
          aria-label="Recovery codes"
          className="grid grid-cols-2 gap-2 font-mono text-sm bg-gray-50 border border-gray-200 rounded-md p-4"
        >
          {recoveryCodes.map((recoveryCode) => (
            <li key={recoveryCode}>{recoveryCode}</li>
          ))}
        </ul>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => copyText(recoveryCodes.join("\n"), "Recovery codes")}
            className={secondaryButtonClassName}
          >
            Copy codes
          </button>
          <button
            type="button"
            onClick={() => {
              setRecoveryCodes(null);
              onFinished?.();
            }}
            className={primaryButtonClassName}
          >
            I've saved my codes
          </button>
        </div>
      </div>
    );
  } else if (enabled) {
    body = (
      <form onSubmit={handleDisable} className="space-y-4">
        <p className="text-sm text-gray-700">
          Two-factor sign-in is on. You have{" "}
          {user?.recovery_codes_remaining ?? 0} unused recovery codes.
        </p>
        <div>
          <label
            htmlFor="two_factor_disable_code"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Code from your app or a recovery code
          </label>
          <input
            type="text"
            id="two_factor_disable_code"
            name="otp_code"
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={inputClassName}
          />
        </div>
        {errorText}
        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={submitting}
            className={secondaryButtonClassName}
          >
            {submitting ? "Turning off..." : "Turn off two-factor sign-in"}
          </button>
        </div>
      </form>
    );
  } else if (setup) {
    body = (
      <form onSubmit={handleEnable} className="space-y-6">
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          {/* Server-generated SVG (rqrcode); white so it scans in dark mode */}
          <div
            aria-label="QR code for your authenticator app"
            role="img"
            className="w-44 h-44 shrink-0 bg-white p-2 rounded-md border border-gray-200 [&>svg]:w-full [&>svg]:h-full"
            dangerouslySetInnerHTML={{ __html: setup.qr_svg }}
          />
          <div className="space-y-3 min-w-0">
            <p className="text-sm text-gray-700">
              Scan the QR code with your authenticator app, or enter this
              setup key by hand:
            </p>
            <div className="flex items-center gap-2">
              <code
                data-testid="two-factor-secret"
                className="font-mono text-sm break-all bg-gray-50 border border-gray-200 rounded px-2 py-1"
              >
                {setup.secret}
              </code>
              <button
                type="button"
                onClick={() => copyText(setup.secret, "Setup key")}
                className={secondaryButtonClassName}
              >
                Copy
              </button>
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="two_factor_code"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            6-digit code from your app
          </label>
          <input
            type="text"
            id="two_factor_code"
            name="otp_code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={inputClassName}
          />
        </div>

        <div>
          <label
            htmlFor="two_factor_current_password"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Current password
          </label>
          <input
            type="password"
            id="two_factor_current_password"
            name="current_password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClassName}
          />
        </div>

        {errorText}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={cancelSetup}
            className={secondaryButtonClassName}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={primaryButtonClassName}
          >
            {submitting ? "Turning on..." : "Turn on"}
          </button>
        </div>
      </form>
    );
  } else {
    body = (
      <div className="space-y-4">
        {errorText}
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={startSetup}
            disabled={submitting}
            className={primaryButtonClassName}
          >
            Set up two-factor sign-in
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="two-factor-heading"
      className={className}
    >
      <h2
        id="two-factor-heading"
        className="text-lg font-semibold text-gray-900"
      >
        Two-factor sign-in
      </h2>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        After your password, signing in asks for a code from an authenticator
        app on your phone.
      </p>
      {body}
    </section>
  );
};
