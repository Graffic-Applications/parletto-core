import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { messageRetentionService } from "../../lib/services/messageRetention";
import { extractErrorMessage } from "../../lib/utils/errorHandling";

const FOREVER = "forever";
// One string so it can be found in the built bundle
const RETENTION_WARNING = "Messages older than this are deleted every night.";

// The "Message retention" section of Settings → Details (PCORE-249), for
// admins. Picking a period saves it; a nightly job then deletes older
// messages and their files. Pinned messages are kept. Keep forever is the
// default.
export const MessageRetentionSection: React.FC = () => {
  const [days, setDays] = useState<number | null>(null);
  const [options, setOptions] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await messageRetentionService.show();
        setDays(response.days);
        setOptions(response.options);
      } catch (error) {
        console.error("Failed to load message retention:", error);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleChange = async (value: string) => {
    const next = value === FOREVER ? null : parseInt(value, 10);
    setSaving(true);
    try {
      const response = await messageRetentionService.update(next);
      setDays(response.days);
      toast.success(
        response.days
          ? `Messages older than ${response.days} days will be deleted`
          : "Messages will be kept forever"
      );
    } catch (err) {
      toast.error(
        extractErrorMessage(err, "Failed to update message retention.")
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return null;
  }

  return (
    <section
      aria-labelledby="message-retention-heading"
      className="mt-8 border border-gray-200 rounded-lg"
    >
      <div className="max-w-2xl p-4">
        <h3
          id="message-retention-heading"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          Message retention
        </h3>
        <label
          htmlFor="message-retention"
          className="block text-sm font-medium text-gray-700 mb-2"
        >
          Keep messages
        </label>
        <select
          id="message-retention"
          value={days === null ? FOREVER : String(days)}
          disabled={saving}
          onChange={(e) => handleChange(e.target.value)}
          className="h-10 w-full sm:w-auto px-3 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
        >
          <option value={FOREVER}>Keep forever</option>
          {options.map((option) => (
            <option key={option} value={String(option)}>
              {option} days
            </option>
          ))}
        </select>
        <p className="text-sm text-error mt-2">
          {RETENTION_WARNING} Their files and reactions go with them; pinned
          messages are kept.
        </p>
      </div>
    </section>
  );
};
