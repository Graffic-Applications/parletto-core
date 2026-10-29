import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Bot, Channel } from "../../types";
import { botsService } from "../../lib/services/bots";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";

const errorText = (err: unknown, fallback: string) => {
  const maybeErr = err as { errors?: unknown; message?: string };
  if (Array.isArray(maybeErr.errors)) return maybeErr.errors.join(", ");
  if (maybeErr.errors) return String(maybeErr.errors);
  return maybeErr.message || fallback;
};

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

const BotBadge: React.FC = () => (
  <span className="px-1 py-px rounded bg-gray-200 text-gray-600 text-[10px] font-semibold tracking-wide">
    BOT
  </span>
);

interface BotFormDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

// Name a bot and, optionally, give it an avatar. On success the dialog
// switches to the token, which is shown this once.
const BotFormDialog: React.FC<BotFormDialogProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setAvatar(null);
    setError(null);
    setToken(null);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await botsService.create({ name: name.trim(), avatar });
      setToken(response.bot.token ?? null);
      onCreated();
    } catch (err) {
      setError(errorText(err, "Failed to create the bot. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const copyToken = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      toast.success("Bot token copied");
    } catch {
      toast.error("Couldn't copy. Select the token and copy it instead.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{token ? "Bot created" : "New bot"}</DialogTitle>
        </DialogHeader>
        {token ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              Copy this token now. It won't be shown again; if you lose it,
              revoke the bot and create a new one. Anyone with the token can
              read and post in the bot's channels.
            </p>
            <input
              readOnly
              aria-label="Bot token"
              value={token}
              onFocus={(e) => e.target.select()}
              className={`${inputClass} font-mono text-xs`}
            />
            <p className="text-xs text-gray-500">
              Send it as{" "}
              <code className="font-mono">
                Authorization: Bearer &lt;token&gt;
              </code>{" "}
              with <code className="font-mono">Accept: application/json</code>.
              Add the bot to channels in the list below.
            </p>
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
                htmlFor="bot-name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Bot name
              </label>
              <input
                id="bot-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                placeholder="Deploy bot"
                maxLength={50}
                required
              />
              <p className="text-xs text-gray-500 mt-1">
                Its messages show this name with a BOT badge.
              </p>
            </div>
            <div>
              <label
                htmlFor="bot-avatar"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Avatar (optional)
              </label>
              <input
                id="bot-avatar"
                type="file"
                accept="image/*"
                onChange={(e) => setAvatar(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-gray-700"
              />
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
                disabled={saving}
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Creating..." : "Create bot"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

interface BotRowProps {
  bot: Bot;
  channels: Channel[];
  onChanged: (bot: Bot) => void;
  onRevoke: (bot: Bot) => void;
}

const BotRow: React.FC<BotRowProps> = ({
  bot,
  channels,
  onChanged,
  onRevoke,
}) => {
  const botChannelIds = new Set(bot.channels.map((channel) => channel.id));
  const addable = channels.filter((channel) => !botChannelIds.has(channel.id));
  const [channelId, setChannelId] = useState("");
  const [pending, setPending] = useState(false);

  const addChannel = async () => {
    if (!channelId) return;
    setPending(true);
    try {
      const response = await botsService.addChannel(
        bot.id,
        parseInt(channelId),
      );
      setChannelId("");
      onChanged(response.bot);
    } catch (err) {
      toast.error(errorText(err, "Failed to add the bot to the channel."));
    } finally {
      setPending(false);
    }
  };

  const removeChannel = async (id: number) => {
    setPending(true);
    try {
      const response = await botsService.removeChannel(bot.id, id);
      onChanged(response.bot);
    } catch (err) {
      toast.error(errorText(err, "Failed to remove the bot from the channel."));
    } finally {
      setPending(false);
    }
  };

  return (
    <li className="px-6 py-4 space-y-3" aria-label={bot.name}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 shrink-0 rounded-md bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden">
            {bot.photo_url ? (
              <img
                src={bot.photo_url}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              <span aria-hidden="true">{bot.name.charAt(0).toUpperCase()}</span>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-medium text-gray-900 truncate">
                {bot.name}
              </span>
              <BotBadge />
              <code className="text-xs text-gray-500 font-mono truncate">
                {bot.token_prefix}…
              </code>
            </div>
            <p className="text-xs text-gray-500 truncate">
              Added by {bot.created_by.name}
              {bot.last_used_at
                ? ` · last used ${new Date(bot.last_used_at).toLocaleString()}`
                : " · never used"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onRevoke(bot)}
          aria-label={`Revoke ${bot.name}`}
          className="shrink-0 px-3 py-1 text-sm text-error border border-error/40 rounded-md hover:bg-error/10"
        >
          Revoke
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-12">
        {bot.channels.length === 0 && (
          <span className="text-xs text-gray-500">In no channels yet.</span>
        )}
        {bot.channels.map((channel) => (
          <span
            key={channel.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-xs text-gray-700"
          >
            #{channel.name}
            <button
              type="button"
              onClick={() => removeChannel(channel.id)}
              disabled={pending}
              aria-label={`Remove ${bot.name} from #${channel.name}`}
              className="text-gray-500 hover:text-gray-900 disabled:opacity-50"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        {addable.length > 0 && (
          <span className="inline-flex items-center gap-2">
            <select
              aria-label={`Add ${bot.name} to a channel`}
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="px-2 py-1 border border-gray-300 rounded-md text-xs"
            >
              <option value="">Add to channel…</option>
              {addable.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  #{channel.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addChannel}
              disabled={pending || !channelId}
              className="px-2 py-1 text-xs font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
            >
              Add
            </button>
          </span>
        )}
      </div>
    </li>
  );
};

interface BotsSectionProps {
  // Channels the owner is in, which they can add a bot to
  channels: Channel[];
}

// Organization settings → Integrations → Bots (PCORE-254), for admins
export const OrganizationSettingsBotsSection: React.FC<BotsSectionProps> = ({
  channels,
}) => {
  const [bots, setBots] = useState<Bot[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [revoking, setRevoking] = useState<Bot | null>(null);
  const [revokePending, setRevokePending] = useState(false);

  const fetchBots = async () => {
    const response = await botsService.list();
    setBots(response.bots);
  };

  useEffect(() => {
    fetchBots().catch((error) => {
      console.error("Failed to load bots:", error);
      setLoadError("Failed to load bots. Please try again.");
    });
  }, []);

  const handleRevoke = async () => {
    if (!revoking) return;
    setRevokePending(true);
    try {
      await botsService.revoke(revoking.id);
      toast.success(`Revoked ${revoking.name}`);
      setRevoking(null);
      await fetchBots();
    } catch (err) {
      toast.error(errorText(err, "Failed to revoke the bot."));
    } finally {
      setRevokePending(false);
    }
  };

  const replaceBot = (updated: Bot) =>
    setBots((current) =>
      current.map((bot) => (bot.id === updated.id ? updated : bot)),
    );

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
      <div className="px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-gray-900">Bots</h3>
          <p className="text-sm text-gray-500 mt-1">
            A bot uses the API with its token, in the channels you add it to: it
            lists them, reads their messages, posts, replies in threads and
            reacts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="shrink-0 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
        >
          New bot
        </button>
      </div>

      {loadError && <p className="px-6 py-4 text-sm text-error">{loadError}</p>}

      {bots.length === 0 ? (
        <p className="px-6 py-4 text-sm text-gray-500">No bots yet.</p>
      ) : (
        <ul className="divide-y divide-gray-200" aria-label="Bots">
          {bots.map((bot) => (
            <BotRow
              key={bot.id}
              bot={bot}
              channels={channels}
              onChanged={replaceBot}
              onRevoke={setRevoking}
            />
          ))}
        </ul>
      )}

      <BotFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onCreated={() => fetchBots()}
      />

      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={() => setRevoking(null)}
        variant="danger"
        title={revoking ? `Revoke ${revoking.name}?` : "Revoke bot?"}
        description="Its token stops working at once and it leaves its channels. Messages it posted stay."
        confirmText="Revoke"
        onConfirm={handleRevoke}
        isLoading={revokePending}
      />
    </div>
  );
};
