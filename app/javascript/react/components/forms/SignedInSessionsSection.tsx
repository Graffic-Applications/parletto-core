import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Monitor } from "lucide-react";
import {
  sessionsService,
  SignedInSession,
} from "../../lib/services/sessions";
import { deviceLabel } from "../../lib/utils/deviceLabel";
import {
  formatFullDateTime,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";

const secondaryButtonClassName =
  "border border-gray-300 text-gray-700 hover:bg-gray-50 font-medium py-2 px-4 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

const HOUR = 60 * 60 * 1000;

// last_seen_at is only written once an hour (Session#touch_last_seen!)
const lastSeen = (session: SignedInSession) =>
  Date.now() - new Date(session.last_seen_at).getTime() < HOUR
    ? "within the last hour"
    : formatRelativeTime(session.last_seen_at);

const errorMessage = (err: unknown, fallback: string) => {
  const maybeErr = err as { data?: { errors?: unknown }; message?: string };
  const errors = maybeErr.data?.errors;
  return Array.isArray(errors)
    ? errors.join(", ")
    : maybeErr.message || fallback;
};

// "Where you're signed in" in Settings → About Me: the member's
// active sessions, with "Sign out" on the others and "Sign out all other
// sessions". This device is signed out with Logout.
export const SignedInSessionsSection: React.FC = () => {
  const [sessions, setSessions] = useState<SignedInSession[] | null>(null);
  const [busy, setBusy] = useState<number | "others" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await sessionsService.list();
      setSessions(response.sessions);
      setError(null);
    } catch (err: unknown) {
      setError(errorMessage(err, "Couldn't load your sessions"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const signOut = async (session: SignedInSession) => {
    setBusy(session.id);
    try {
      await sessionsService.destroy(session.id);
      setSessions((current) =>
        current ? current.filter((s) => s.id !== session.id) : current,
      );
      toast.success(`Signed out ${deviceLabel(session.user_agent)}`);
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Couldn't sign out that session"));
      await load();
    } finally {
      setBusy(null);
    }
  };

  const signOutOthers = async () => {
    setBusy("others");
    try {
      await sessionsService.destroyOthers();
      setSessions((current) =>
        current ? current.filter((s) => s.current) : current,
      );
      toast.success("Signed out all other sessions");
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Couldn't sign out the other sessions"));
      await load();
    } finally {
      setBusy(null);
    }
  };

  const hasOthers = !!sessions?.some((s) => !s.current);

  return (
    <section
      aria-labelledby="signed-in-sessions-heading"
      className="mt-10 pt-6 border-t border-gray-200"
    >
      <h2
        id="signed-in-sessions-heading"
        className="text-lg font-semibold text-gray-900"
      >
        Where you're signed in
      </h2>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        The browsers and devices signed in to your account. Sign out any you
        don't recognize. Last seen is updated about once an hour, so recent
        activity shows as "within the last hour".
      </p>

      {error && (
        <p role="alert" className="text-sm text-error mb-4">
          {error}
        </p>
      )}

      {sessions === null && !error && (
        <p className="text-sm text-gray-500">Loading...</p>
      )}

      {sessions && (
        <ul
          aria-label="Signed-in sessions"
          className="divide-y divide-gray-200 border border-gray-200 rounded-md"
        >
          {sessions.map((session) => {
            const label = deviceLabel(session.user_agent);
            return (
              <li
                key={session.id}
                data-testid="signed-in-session"
                className="flex items-center gap-4 p-4"
              >
                <Monitor
                  className="w-5 h-5 shrink-0 text-gray-400"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">
                    {label}
                    {session.current && (
                      <span className="ml-2 inline-block rounded-full bg-parletto-plum/10 px-2 py-0.5 text-xs font-medium text-parletto-plum">
                        This device
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500 mt-1 break-words">
                    {session.ip_address || "Unknown IP address"} · Signed in{" "}
                    {formatFullDateTime(session.created_at)} · Last seen{" "}
                    {lastSeen(session)}
                  </p>
                </div>
                {!session.current && (
                  <button
                    type="button"
                    onClick={() => signOut(session)}
                    disabled={busy !== null}
                    aria-label={`Sign out ${label}`}
                    className={secondaryButtonClassName}
                  >
                    {busy === session.id ? "Signing out..." : "Sign out"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasOthers && (
        <div className="flex items-center justify-end mt-4">
          <button
            type="button"
            onClick={signOutOthers}
            disabled={busy !== null}
            className={secondaryButtonClassName}
          >
            {busy === "others"
              ? "Signing out..."
              : "Sign out all other sessions"}
          </button>
        </div>
      )}
    </section>
  );
};
