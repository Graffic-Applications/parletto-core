import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Channel, OutgoingWebhook } from "../../types";
import { outgoingWebhooksService } from "../../lib/services/outgoingWebhooks";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { formatLocaleString } from "../../lib/utils/dateFormatting";
import { copyToClipboard } from "../../lib/utils/clipboard";

const errorText = (err: unknown, fallback: string) => {
  const maybeErr = err as { errors?: unknown; message?: string };
  if (Array.isArray(maybeErr.errors)) return maybeErr.errors.join(", ");
  if (maybeErr.errors) return String(maybeErr.errors);
  return maybeErr.message || fallback;
};

// Comments on the channels' documents, chosen as trigger words named after
// the event (OutgoingWebhook#sends_document_comment?)
const DOCUMENT_COMMENT_EVENTS = [
  { event: "document.comment.created", label: "New comments" },
  { event: "document.comment.replied", label: "Replies to comments" },
];

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

interface OutgoingWebhookFormDialogProps {
  open: boolean;
  // Public channels the owner is in
  channels: Channel[];
  onClose: () => void;
  onCreated: () => void;
}

// Name, URL, channels, trigger words and document comment events. On success the dialog switches to
// the token, which is shown this once.
const OutgoingWebhookFormDialog: React.FC<OutgoingWebhookFormDialogProps> = ({
  open,
  channels,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [channelIds, setChannelIds] = useState<number[]>([]);
  const [triggerWords, setTriggerWords] = useState("");
  const [commentEvents, setCommentEvents] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setUrl("");
    setChannelIds([]);
    setTriggerWords("");
    setCommentEvents([]);
    setError(null);
    setToken(null);
  }, [open]);

  const toggleChannel = (id: number) =>
    setChannelIds((current) =>
      current.includes(id)
        ? current.filter((channelId) => channelId !== id)
        : [...current, id]
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await outgoingWebhooksService.create({
        name: name.trim(),
        url: url.trim(),
        channel_ids: channelIds,
        trigger_words: [
          ...triggerWords
            .split(",")
            .map((word) => word.trim())
            .filter(Boolean),
          ...commentEvents,
        ],
      });
      setToken(response.outgoing_webhook.token ?? null);
      onCreated();
    } catch (err) {
      setError(
        errorText(err, "Failed to create the outgoing webhook. Please try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  const copyToken = async () => {
    if (!token) return;
    try {
      await copyToClipboard(token);
      toast.success("Webhook token copied");
    } catch {
      toast.error("Couldn't copy. Select the token and copy it instead.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {token ? "Outgoing webhook created" : "New outgoing webhook"}
          </DialogTitle>
        </DialogHeader>
        {token ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              Every request carries this token in its <code>token</code> field,
              so your server can tell it comes from Parletto. Copy it now: it
              won't be shown again.
            </p>
            <input
              readOnly
              aria-label="Outgoing webhook token"
              value={token}
              onFocus={(e) => e.target.select()}
              className={`${inputClass} font-mono text-xs`}
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={copyToken}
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
                htmlFor="outgoing-webhook-name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Display name
              </label>
              <input
                id="outgoing-webhook-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                placeholder="Echo bot"
                maxLength={80}
                required
              />
              <p className="text-xs text-gray-500 mt-1">
                Its replies show this name with an APP badge.
              </p>
            </div>
            <div>
              <label
                htmlFor="outgoing-webhook-url"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                URL
              </label>
              <input
                id="outgoing-webhook-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className={inputClass}
                placeholder="https://bot.example.com/parletto"
                required
              />
              <p className="text-xs text-gray-500 mt-1">
                An https address on the public internet.
              </p>
            </div>
            <fieldset>
              <legend className="block text-sm font-medium text-gray-700 mb-2">
                Channels
              </legend>
              {channels.length === 0 ? (
                <p className="text-sm text-gray-500">
                  Join a public channel first.
                </p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-1 border border-gray-200 rounded-md p-2">
                  {channels.map((channel) => (
                    <label
                      key={channel.id}
                      className="flex items-center gap-2 text-sm text-gray-700"
                    >
                      <input
                        type="checkbox"
                        checked={channelIds.includes(channel.id)}
                        onChange={() => toggleChannel(channel.id)}
                      />
                      #{channel.name}
                    </label>
                  ))}
                </div>
              )}
              <p className="text-xs text-gray-500 mt-1">
                Public channels you are in.
              </p>
            </fieldset>
            <div>
              <label
                htmlFor="outgoing-webhook-trigger-words"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Trigger words (optional)
              </label>
              <input
                id="outgoing-webhook-trigger-words"
                value={triggerWords}
                onChange={(e) => setTriggerWords(e.target.value)}
                className={inputClass}
                placeholder="!deploy, status"
              />
              <p className="text-xs text-gray-500 mt-1">
                Comma-separated. Only messages that start with one are sent;
                leave empty to send every message.
              </p>
            </div>
            <fieldset>
              <legend className="block text-sm font-medium text-gray-700 mb-2">
                Comments on documents (optional)
              </legend>
              <div className="space-y-1">
                {DOCUMENT_COMMENT_EVENTS.map(({ event, label }) => (
                  <label
                    key={event}
                    className="flex items-center gap-2 text-sm text-gray-700"
                  >
                    <input
                      type="checkbox"
                      checked={commentEvents.includes(event)}
                      onChange={() =>
                        setCommentEvents((current) =>
                          current.includes(event)
                            ? current.filter((name) => name !== event)
                            : [...current, event]
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Sends people&apos;s comments on these channels&apos; documents.
                They count as trigger words: without other words, only the
                comments are sent.
              </p>
            </fieldset>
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
                disabled={saving || channelIds.length === 0}
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Creating..." : "Create outgoing webhook"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

// "Delivered", "Failing: HTTP 500 (…)" or "Disabled after repeated failures"
const deliveryStatus = (webhook: OutgoingWebhook) => {
  if (webhook.disabled_at) return "Disabled after repeated failures";
  const failedLast =
    webhook.last_error_at &&
    (!webhook.last_delivered_at ||
      webhook.last_error_at > webhook.last_delivered_at);
  if (failedLast && webhook.last_error_at) {
    return `Last error ${formatLocaleString(webhook.last_error_at)}: ${webhook.last_error}`;
  }
  if (webhook.last_delivered_at) {
    return `Last delivered ${formatLocaleString(webhook.last_delivered_at)} (HTTP ${webhook.last_status})`;
  }
  return "Nothing sent yet";
};

interface OutgoingWebhooksSectionProps {
  // Channels the owner is in; the public ones can be picked
  channels: Channel[];
}

// Organization settings → Integrations → Outgoing webhooks, for
// admins
export const OrganizationSettingsOutgoingWebhooksSection: React.FC<
  OutgoingWebhooksSectionProps
> = ({ channels }) => {
  const [webhooks, setWebhooks] = useState<OutgoingWebhook[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<OutgoingWebhook | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const publicChannels = channels.filter(
    (channel) => channel.kind === "public_channel" && !channel.archived
  );

  const fetchWebhooks = async () => {
    const response = await outgoingWebhooksService.list();
    setWebhooks(response.outgoing_webhooks);
  };

  useEffect(() => {
    fetchWebhooks().catch((error) => {
      console.error("Failed to load outgoing webhooks:", error);
      setLoadError("Failed to load outgoing webhooks. Please try again.");
    });
  }, []);

  const handleDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    try {
      await outgoingWebhooksService.destroy(deleting.id);
      toast.success(`Deleted ${deleting.name}`);
      setDeleting(null);
      await fetchWebhooks();
    } catch (err) {
      toast.error(errorText(err, "Failed to delete the outgoing webhook."));
    } finally {
      setDeletePending(false);
    }
  };

  const handleEnable = async (webhook: OutgoingWebhook) => {
    try {
      const response = await outgoingWebhooksService.enable(webhook.id);
      setWebhooks((current) =>
        current.map((item) =>
          item.id === webhook.id ? response.outgoing_webhook : item
        )
      );
      toast.success(`Enabled ${webhook.name}`);
    } catch (err) {
      toast.error(errorText(err, "Failed to enable the outgoing webhook."));
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
      <div className="px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-gray-900">
            Outgoing webhooks
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            Outgoing webhooks send new messages from public channels to your
            server, Slack-style. A {'{"text": "..."}'} answer is posted back as a
            reply.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="shrink-0 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
        >
          New outgoing webhook
        </button>
      </div>

      {loadError && <p className="px-6 py-4 text-sm text-error">{loadError}</p>}

      {webhooks.length === 0 ? (
        <p className="px-6 py-4 text-sm text-gray-500">
          No outgoing webhooks yet.
        </p>
      ) : (
        <ul className="divide-y divide-gray-200" aria-label="Outgoing webhooks">
          {webhooks.map((webhook) => (
            <li
              key={webhook.id}
              aria-label={webhook.name}
              className="px-6 py-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-medium text-gray-900 truncate">
                    {webhook.name}
                  </span>
                  <span className="text-sm text-gray-500 truncate">
                    {webhook.channels.map((channel) => `#${channel.name}`).join(", ")}
                  </span>
                </div>
                <p className="text-xs text-gray-500 truncate font-mono">
                  {webhook.url}
                </p>
                <p className="text-xs text-gray-500 truncate">
                  Added by {webhook.created_by.name}
                  {webhook.trigger_words.length > 0
                    ? ` · triggers: ${webhook.trigger_words.join(", ")}`
                    : " · every message"}
                </p>
                <p
                  className={`text-xs truncate ${
                    webhook.disabled_at || webhook.consecutive_failures > 0
                      ? "text-error"
                      : "text-gray-500"
                  }`}
                >
                  {deliveryStatus(webhook)}
                </p>
              </div>
              <div className="shrink-0 flex items-center gap-2">
                {webhook.disabled_at && (
                  <button
                    type="button"
                    onClick={() => handleEnable(webhook)}
                    aria-label={`Enable ${webhook.name}`}
                    className="px-3 py-1 text-sm text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50"
                  >
                    Enable
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeleting(webhook)}
                  aria-label={`Delete ${webhook.name}`}
                  className="px-3 py-1 text-sm text-error border border-error/40 rounded-md hover:bg-error/10"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <OutgoingWebhookFormDialog
        open={formOpen}
        channels={publicChannels}
        onClose={() => setFormOpen(false)}
        onCreated={() => fetchWebhooks()}
      />

      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        variant="danger"
        title={deleting ? `Delete ${deleting.name}?` : "Delete outgoing webhook?"}
        description="Messages stop being sent to its URL at once. Replies it posted stay."
        confirmText="Delete"
        onConfirm={handleDelete}
        isLoading={deletePending}
      />
    </div>
  );
};
