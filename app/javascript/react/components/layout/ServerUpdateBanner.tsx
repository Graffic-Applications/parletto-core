import React, { useState } from "react";
import { ArrowUpCircle, X } from "lucide-react";
import { UpdateAvailable } from "../../types";

// The release whose notice was closed; a later release shows it again
export const DISMISSED_RELEASE_KEY = "parletto:dismissed-release";

const readDismissed = (): string | null => {
  try {
    return window.localStorage.getItem(DISMISSED_RELEASE_KEY);
  } catch {
    return null;
  }
};

/**
 * "Parletto X is available" at the top of organization settings, for server
 * admins of a self-hosted server running an older release (PCORE-715). The
 * server sends update_available only to them, from its own daily check, so
 * this never asks GitHub. Links to the upgrade guide and the release notes.
 * Not PCORE-714's "Parletto was updated" toast: that one is for a newer
 * build already deployed, this one for a release not yet installed.
 */
export const ServerUpdateBanner: React.FC<{ update?: UpdateAvailable | null }> = ({ update }) => {
  const [dismissed, setDismissed] = useState(readDismissed);

  if (!update || dismissed === update.version) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_RELEASE_KEY, update.version);
    } catch {
      // Private mode: closed until the page reloads
    }
    setDismissed(update.version);
  };

  return (
    <div
      role="status"
      className="flex items-start gap-3 border-b border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
    >
      <ArrowUpCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="flex-1">
        Parletto {update.version} is available. This server runs an older release.{" "}
        <a href={update.upgrade_url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
          How to upgrade
        </a>
        {" · "}
        <a href={update.release_url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
          Release notes
        </a>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss update notice"
        className="rounded p-0.5 hover:bg-blue-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};
