import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Channel, IncomingWebhook } from "../../types";
import { channelsService } from "../../lib/services/channels";
import { incomingWebhooksService } from "../../lib/services/incomingWebhooks";
import { PageHeader } from "../layout/PageHeader";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { OrganizationSettingsBotsSection } from "./OrganizationSettingsBotsSection";
import { OrganizationSettingsOutgoingWebhooksSection } from "./OrganizationSettingsOutgoingWebhooksSection";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { copyToClipboard } from "../../lib/utils/clipboard";

const errorText = (err: unknown, fallback: string) => {
  const maybeErr = err as { errors?: unknown; message?: string };
  if (Array.isArray(maybeErr.errors)) return maybeErr.errors.join(", ");
  if (maybeErr.errors) return String(maybeErr.errors);
  return maybeErr.message || fallback;
};

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

// Selects keep the right padding for their chevron (application.css)
const selectClass =
  "w-full pl-3 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

interface WebhookFormDialogProps {
  open: boolean;
  channels: Channel[];
  onClose: () => void;
  onCreated: (webhook: IncomingWebhook) => void;
}

// Name a webhook and pick its channel. On success the dialog switches to the
// secret URL, which is shown this once.
const WebhookFormDialog: React.FC<WebhookFormDialogProps> = ({
  open,
  channels,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("");
  const [channelId, setChannelId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setChannelId(channels[0] ? String(channels[0].id) : "");
    setError(null);
    setUrl(null);
  }, [open, channels]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await incomingWebhooksService.create({
        name: name.trim(),
        channel_id: parseInt(channelId),
      });
      setUrl(response.incoming_webhook.url ?? null);
      onCreated(response.incoming_webhook);
    } catch (err) {
      setError(errorText(err, "Failed to create the webhook. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const copyUrl = async () => {
    if (!url) return;
    try {
      await copyToClipboard(url);
      toast.success("Webhook URL copied");
    } catch {
      toast.error("Couldn't copy. Select the URL and copy it instead.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{url ? "Webhook created" : "New incoming webhook"}</DialogTitle>
        </DialogHeader>
        {url ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              Copy this URL now. It won't be shown again; if you lose it,
              revoke the webhook and create a new one. Anyone with the URL can
              post to the channel.
            </p>
            <input
              readOnly
              aria-label="Webhook URL"
              value={url}
              onFocus={(e) => e.target.select()}
              className={`${inputClass} font-mono text-xs`}
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={copyUrl}
                className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={onClose}
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="bg-error/10 border border-error/40 text-error px-4 py-3 rounded text-sm"
              >
                {error}
              </div>
            )}
            <div>
              <label
                htmlFor="incoming-webhook-name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Display name
              </label>
              <input
                id="incoming-webhook-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                placeholder="Deploy bot"
                maxLength={80}
                required
              />
              <p className="text-xs text-gray-500 mt-1">
                Its messages show this name with an APP badge.
              </p>
            </div>
            <div>
              <label
                htmlFor="incoming-webhook-channel"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Channel
              </label>
              <select
                id="incoming-webhook-channel"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className={selectClass}
                required
              >
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">
                One of the channels you are in.
              </p>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !channelId}
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Creating..." : "Create webhook"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

// Organization settings → Integrations, for admins: incoming
// webhooks, outgoing webhooks and bots
export const OrganizationSettingsIntegrationsPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [webhooks, setWebhooks] = useState<IncomingWebhook[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [revoking, setRevoking] = useState<IncomingWebhook | null>(null);
  const [revokePending, setRevokePending] = useState(false);

  const fetchWebhooks = async () => {
    const response = await incomingWebhooksService.list();
    setWebhooks(response.incoming_webhooks);
  };

  useEffect(() => {
    const load = async () => {
      try {
        const [, channelsResponse] = await Promise.all([
          fetchWebhooks(),
          channelsService.list(),
        ]);
        setChannels(channelsResponse.channels);
      } catch (error) {
        console.error("Failed to load incoming webhooks:", error);
        setLoadError("Failed to load incoming webhooks. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const handleRevoke = async () => {
    if (!revoking) return;
    setRevokePending(true);
    try {
      await incomingWebhooksService.destroy(revoking.id);
      toast.success(`Revoked ${revoking.name}`);
      setRevoking(null);
      await fetchWebhooks();
    } catch (err) {
      toast.error(errorText(err, "Failed to revoke the webhook."));
    } finally {
      setRevokePending(false);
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
          title="Webhooks and bots"
          description="Post into a channel from scripts, CI or monitoring with one HTTP request, send new messages to your server, or let a bot read and post through the API."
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
          <div className="px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900">Webhooks</h3>
              <p className="text-sm text-gray-500 mt-1">
                POST JSON like {'{"text": "Deployed v1.2"}'} to a webhook's URL.
                Text is plain and mentions don't notify anyone.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="shrink-0 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
            >
              New webhook
            </button>
          </div>

          {webhooks.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">No webhooks yet.</p>
          ) : (
            <ul className="divide-y divide-gray-200" aria-label="Incoming webhooks">
              {webhooks.map((webhook) => (
                <li
                  key={webhook.id}
                  className="px-6 py-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-medium text-gray-900 truncate">
                        {webhook.name}
                      </span>
                      <span className="text-sm text-gray-500 truncate">
                        #{webhook.channel.name}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 truncate">
                      Added by {webhook.created_by.name}
                      {webhook.last_used_at
                        ? ` · last used ${formatLocaleString(webhook.last_used_at)}`
                        : " · never used"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRevoking(webhook)}
                    aria-label={`Revoke ${webhook.name}`}
                    className="shrink-0 px-3 py-1 text-sm text-error border border-error/40 rounded-md hover:bg-error/10"
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <OrganizationSettingsOutgoingWebhooksSection channels={channels} />

        <OrganizationSettingsBotsSection channels={channels} />
      </div>

      <WebhookFormDialog
        open={formOpen}
        channels={channels}
        onClose={() => setFormOpen(false)}
        onCreated={() => fetchWebhooks()}
      />

      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={() => setRevoking(null)}
        variant="danger"
        title={revoking ? `Revoke ${revoking.name}?` : "Revoke webhook?"}
        description="Its URL stops working at once. Messages it posted stay."
        confirmText="Revoke"
        onConfirm={handleRevoke}
        isLoading={revokePending}
      />
    </div>
  );
};
