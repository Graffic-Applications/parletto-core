import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { JoinLink, JoinLinkExpiry } from "../../types";
import { joinLinksService } from "../../lib/services/joinLinks";
import { formatFullDate } from "../../lib/utils/dateFormatting";
import { copyToClipboard } from "../../lib/utils/clipboard";
import { policyDenial } from "../../lib/utils/policyDenial";
import { PolicyNotice } from "../ui/PolicyNotice";

const EXPIRY_OPTIONS: { value: JoinLinkExpiry; label: string }[] = [
  { value: "1_day", label: "1 day" },
  { value: "7_days", label: "7 days" },
  { value: "30_days", label: "30 days" },
  { value: "never", label: "Never" },
];

const STATUS_LABELS: Record<JoinLink["status"], string> = {
  active: "Active",
  expired: "Expired",
  used_up: "Used up",
  revoked: "Revoked",
};

const errorMessage = (err: unknown, fallback: string) => {
  const maybeErr = err as { errors?: unknown; message?: string };
  if (Array.isArray(maybeErr.errors)) return (maybeErr.errors as string[]).join(", ");
  if (maybeErr.errors) return String(maybeErr.errors);
  return maybeErr.message || fallback;
};

/**
 * Owners: shareable invite links anyone can use to join the organization.
 * The server keeps only a digest of each link's token, so the
 * link can be copied right after it is created and not later; the list
 * shows each link's uses and expiry and revokes it.
 */
export const InviteLinksSection: React.FC = () => {
  const [links, setLinks] = useState<JoinLink[]>([]);
  const [expiresIn, setExpiresIn] = useState<JoinLinkExpiry>("7_days");
  const [maxUses, setMaxUses] = useState("");
  const [creating, setCreating] = useState(false);
  // The link just created, the only time its URL is known
  const [newLink, setNewLink] = useState<JoinLink | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  // A host membership policy's reason for refusing a new link, until dismissed
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);

  const fetchLinks = async () => {
    try {
      const response = await joinLinksService.list();
      setLinks(response.join_links);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to load invite links."));
    }
  };

  useEffect(() => {
    fetchLinks();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCopyFailed(false);
    setPolicyNotice(null);
    try {
      const response = await joinLinksService.create({
        expires_in: expiresIn,
        max_uses: maxUses.trim() === "" ? null : parseInt(maxUses, 10),
      });
      setNewLink(response.join_link);
      setMaxUses("");
      await fetchLinks();
    } catch (err) {
      const reason = policyDenial(err);
      if (reason) {
        setPolicyNotice(reason);
      } else {
        toast.error(errorMessage(err, "Failed to create invite link."));
      }
    } finally {
      setCreating(false);
    }
  };

  // Where the browser won't copy at all, the link stays in the page to
  // copy by hand.
  const handleCopy = async (url: string) => {
    try {
      await copyToClipboard(url);
      toast.success("Invite link copied");
    } catch {
      setCopyFailed(true);
    }
  };

  const handleRevoke = async (link: JoinLink) => {
    try {
      await joinLinksService.revoke(link.id);
      if (newLink?.id === link.id) setNewLink(null);
      toast.info("Invite link revoked");
      await fetchLinks();
    } catch (err) {
      toast.error(errorMessage(err, "Failed to revoke invite link."));
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
      <div className="px-6 py-4 border-b border-gray-200">
        <h3 className="text-lg font-semibold text-gray-900">Invite links</h3>
        <p className="text-sm text-gray-500 mt-1">
          Anyone with an invite link can join your organization as a member.
        </p>
      </div>

      <div className="p-6">
        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-4 sm:flex-row sm:items-end"
        >
          <div>
            <label
              htmlFor="invite-link-expiry"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Expires after
            </label>
            <select
              id="invite-link-expiry"
              value={expiresIn}
              onChange={(e) => setExpiresIn(e.target.value as JoinLinkExpiry)}
              className="h-10 w-full sm:w-auto pl-3 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
            >
              {EXPIRY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="invite-link-max-uses"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Max uses (optional)
            </label>
            <input
              type="number"
              id="invite-link-max-uses"
              min={1}
              max={10000}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder="No limit"
              className="h-10 w-full sm:w-36 px-3 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="h-10 min-h-11 md:min-h-0 w-full sm:w-auto bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium px-6 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creating ? "Creating..." : "Create invite link"}
          </button>
        </form>

        {policyNotice && (
          <PolicyNotice
            reason={policyNotice}
            onDismiss={() => setPolicyNotice(null)}
            className="mt-4"
          />
        )}

        {newLink?.url && (
          <div
            role="status"
            className="mt-4 bg-green-50 border border-green-200 text-green-900 px-4 py-3 rounded text-sm"
          >
            <p className="font-medium">
              Copy this link now. For security it is shown only once.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                readOnly
                value={newLink.url}
                aria-label="New invite link"
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 px-3 py-1.5 border border-green-300 rounded-md bg-white font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => handleCopy(newLink.url!)}
                className="shrink-0 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-xs font-medium py-1.5 px-4 rounded-md transition-colors"
              >
                Copy invite link
              </button>
              <button
                type="button"
                onClick={() => setNewLink(null)}
                className="shrink-0 text-xs font-medium text-green-800 hover:text-green-950"
              >
                Done
              </button>
            </div>
            {copyFailed && (
              <p className="mt-2">
                Copying is not available here. Select the link and copy it by
                hand.
              </p>
            )}
          </div>
        )}
      </div>

      {links.length > 0 && (
        <div className="divide-y divide-gray-200 border-t border-gray-200">
          {links.map((link) => (
            <div
              key={link.id}
              data-testid="invite-link-row"
              className="px-6 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900">
                  {link.max_uses === null
                    ? `${link.uses_count} ${link.uses_count === 1 ? "use" : "uses"}`
                    : `${link.uses_count} of ${link.max_uses} uses`}
                </p>
                <p className="text-sm text-gray-500">
                  Created by {link.created_by_name} on{" "}
                  {formatFullDate(link.created_at)}
                </p>
                <p className="text-xs text-gray-400">
                  {link.expires_at
                    ? `${link.status === "expired" ? "Expired" : "Expires"} ${formatFullDate(link.expires_at)}`
                    : "Never expires"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span
                  className={`px-3 py-1 text-xs font-medium rounded-full ${
                    link.status === "active"
                      ? "bg-green-100 text-green-800"
                      : "bg-gray-100 text-gray-700"
                  }`}
                >
                  {STATUS_LABELS[link.status]}
                </span>
                <button
                  type="button"
                  onClick={() => handleRevoke(link)}
                  aria-label={`Revoke invite link created ${formatFullDate(link.created_at)}`}
                  className="bg-gray-200 hover:bg-gray-300 text-gray-700 text-xs font-medium py-1.5 px-4 rounded-md transition-colors"
                >
                  Revoke
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
