import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { DefaultChannel } from "../../types";
import { defaultChannelsService } from "../../lib/services/defaultChannels";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { PageHeader } from "../layout/PageHeader";

// Organization settings → Default channels, for admins: tick the
// public channels everyone who joins the organization is added to. General
// is always joined. Private channels, DMs and archived channels aren't listed.
export const OrganizationSettingsDefaultChannelsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [channels, setChannels] = useState<DefaultChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<number | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await defaultChannelsService.list();
        setChannels(response.channels);
      } catch (error) {
        console.error("Failed to load default channels:", error);
        setLoadError("Failed to load channels. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const handleToggle = async (channel: DefaultChannel) => {
    setSavingId(channel.id);
    try {
      const response = await defaultChannelsService.update(
        channel.id,
        !channel.default
      );
      setChannels((current) =>
        current.map((c) => (c.id === channel.id ? response.channel : c))
      );
      toast.success(
        response.channel.default
          ? `New members will join #${channel.name}`
          : `New members won't join #${channel.name}`
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update the channel."));
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Default channels"
          description="Everyone who joins the organization is added to these channels. People already here are not added."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        {loadError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            {loadError}
          </div>
        )}

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900">
              Public channels
            </h3>
            <p className="text-sm text-gray-500 mt-1">
              Private channels and archived channels can't be default.
            </p>
          </div>
          {channels.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              No public channels yet.
            </p>
          ) : (
            <ul
              className="divide-y divide-gray-200"
              aria-label="Default channels"
            >
              {channels.map((channel) => {
                const inputId = `default-channel-${channel.id}`;
                return (
                  <li key={channel.id}>
                    {/* The whole row, box included, is the tap target */}
                    <label
                      htmlFor={inputId}
                      className="px-6 py-3 flex items-center gap-3 min-h-11"
                    >
                      <input
                        id={inputId}
                        type="checkbox"
                        checked={channel.default}
                        disabled={channel.general || savingId === channel.id}
                        onChange={() => handleToggle(channel)}
                        className="h-4 w-4 rounded border-gray-300 text-parletto-plum focus:ring-parletto-plum disabled:opacity-50"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-gray-900 truncate">
                          #{channel.name}
                        </span>
                        {(channel.general || channel.description) && (
                          <span className="block text-xs text-gray-500 truncate">
                            {channel.general
                              ? "Everyone joins General"
                              : channel.description}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
