import React, { useState } from "react";
import { toast } from "sonner";
import { organizationsService } from "../../lib/services/organizations";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

// One string so it can be found in the built bundle
export const JOIN_MESSAGES_LABEL =
  "Post a message when someone joins a channel";

interface JoinMessagesSectionProps {
  organizationId: number;
  initialEnabled: boolean;
}

// The "Join messages" section of Settings → Details, for admins. On, as
// in Slack, joining a channel posts "Bo joined #General" in it, which
// counts as no unread and sends no notification.
export const JoinMessagesSection: React.FC<JoinMessagesSectionProps> = ({
  organizationId,
  initialEnabled,
}) => {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);

  const handleChange = async (next: boolean) => {
    setSaving(true);
    try {
      const response = await organizationsService.updateJoinMessagesEnabled(
        organizationId,
        next,
      );
      setEnabled(response.organization.join_messages_enabled !== false);
      toast.success(
        next ? "Join messages are on" : "Join messages are off",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update join messages."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="join-messages-heading"
      className="mt-8 border border-gray-200 rounded-lg"
    >
      <div className="max-w-2xl p-4">
        <h3
          id="join-messages-heading"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          Join messages
        </h3>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={enabled}
            disabled={saving}
            onChange={(e) => handleChange(e.target.checked)}
            className="mt-1 h-4 w-4 accent-parletto-plum"
          />
          <span className="text-sm font-medium text-gray-700">
            {JOIN_MESSAGES_LABEL}
          </span>
        </label>
        <p className="text-sm text-gray-500 mt-2">
          A line such as “Bo joined #General” appears in the channel. It
          doesn&apos;t count as unread or send notifications.
        </p>
      </div>
    </section>
  );
};
