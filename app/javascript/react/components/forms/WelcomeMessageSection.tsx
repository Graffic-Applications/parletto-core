import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { welcomeMessageService } from "../../lib/services/welcomeMessage";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { useOrganization } from "../../contexts/OrganizationContext";
import { SimpleMarkdown } from "../ui/SimpleMarkdown";
import { Button } from "../ui";

// One string so it can be found in the built bundle
const WELCOME_HELP = "Shown once to people who join";

// The "Welcome message" section of Settings → Details (PCORE-259), for
// admins. People who join after it is saved see it once on the dashboard and
// can reopen it from the org menu. Leaving it blank turns it off.
export const WelcomeMessageSection: React.FC = () => {
  const { refreshOrganizations } = useOrganization();
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState("");
  const [maxLength, setMaxLength] = useState(2000);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await welcomeMessageService.show();
        setMessage(response.message ?? "");
        setSaved(response.message ?? "");
        setMaxLength(response.max_length);
      } catch (error) {
        console.error("Failed to load the welcome message:", error);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const response = await welcomeMessageService.update(message);
      setMessage(response.message ?? "");
      setSaved(response.message ?? "");
      toast.success(
        response.message ? "Welcome message saved" : "Welcome message turned off"
      );
      // The org menu offers it only when there is one
      refreshOrganizations();
    } catch (err) {
      toast.error(
        extractErrorMessage(err, "Failed to save the welcome message.")
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return null;
  }

  const tooLong = message.trim().length > maxLength;

  return (
    <section
      aria-labelledby="welcome-message-heading"
      className="mt-8 border border-gray-200 rounded-lg"
    >
      <form onSubmit={handleSubmit} className="max-w-2xl p-4">
        <h3
          id="welcome-message-heading"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          Welcome message
        </h3>
        <label
          htmlFor="welcome-message"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          Message
        </label>
        <p id="welcome-message-help" className="text-sm text-gray-600 mb-2">
          {WELCOME_HELP} on their dashboard. Supports **bold**, *italic*,
          `code`, - lists and [links](https://example.com). Leave it blank to
          turn it off.
        </p>
        <textarea
          id="welcome-message"
          aria-describedby="welcome-message-help welcome-message-count"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          className="w-full px-3 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
        />
        <p
          id="welcome-message-count"
          className={`text-xs mt-1 ${tooLong ? "text-error" : "text-gray-500"}`}
        >
          {message.trim().length} / {maxLength}
        </p>
        {message.trim() && (
          <div className="mt-3" data-welcome-message-preview>
            <p className="text-sm font-medium text-gray-700 mb-1">Preview</p>
            <div className="rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-4">
              <SimpleMarkdown
                text={message}
                className="text-sm text-gray-700 break-words"
              />
            </div>
          </div>
        )}
        <Button
          type="submit"
          className="mt-3"
          disabled={saving || tooLong || message.trim() === saved.trim()}
        >
          {saving ? "Saving..." : "Save welcome message"}
        </Button>
      </form>
    </section>
  );
};
