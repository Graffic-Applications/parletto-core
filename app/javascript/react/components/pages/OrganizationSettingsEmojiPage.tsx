import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CustomEmoji } from "../../types";
import { customEmojisService } from "../../lib/services/customEmojis";
import { customEmojisQueryKey } from "../../contexts/CustomEmojiContext";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { CUSTOM_EMOJI_CLASS } from "../../lib/utils/customEmoji";
import { PageHeader } from "../layout/PageHeader";
import { ConfirmDialog } from "../ui/ConfirmDialog";

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent";

const MAX_IMAGE_BYTES = 256 * 1024;
const IMAGE_TYPES = "image/png,image/gif,image/webp";

// A name from an image's file name: "Ship It!.png" -> "ship_it"
const nameFromFile = (filename: string) =>
  filename
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 50);

// Organization settings → Emoji (PCORE-239), for admins: add an emoji (a name
// and a small image) every member can use as :name:, or delete one
export const OrganizationSettingsEmojiPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [emojis, setEmojis] = useState<CustomEmoji[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CustomEmoji | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const fetchEmojis = async () => {
    const response = await customEmojisService.list();
    setEmojis(response.custom_emojis);
    // The messages and pickers of the organization pick up the change
    if (organizationId) {
      queryClient.invalidateQueries({
        queryKey: customEmojisQueryKey(organizationId),
      });
    }
  };

  useEffect(() => {
    const load = async () => {
      try {
        await fetchEmojis();
      } catch (error) {
        console.error("Failed to load custom emoji:", error);
        setLoadError("Failed to load custom emoji. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [organizationId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setImage(file);
    setFormError(
      file && file.size > MAX_IMAGE_BYTES
        ? "The image must be 256 KB or smaller"
        : null
    );
    if (file && !name) setName(nameFromFile(file.name));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!image) return;
    setSaving(true);
    setFormError(null);
    try {
      const response = await customEmojisService.create(name.trim(), image);
      toast.success(`Added :${response.custom_emoji.name}:`);
      setName("");
      setImage(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await fetchEmojis();
    } catch (err) {
      setFormError(extractErrorMessage(err, "Failed to add the emoji."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    try {
      await customEmojisService.destroy(deleting.id);
      toast.success(`Deleted :${deleting.name}:`);
      setDeleting(null);
      await fetchEmojis();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to delete the emoji."));
    } finally {
      setDeletePending(false);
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
          title="Custom emoji"
          description="Your organization's own emoji. Anyone in it can type :name: in a message or react with it."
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
            <h3 className="text-lg font-semibold text-gray-900">Add emoji</h3>
            <p className="text-sm text-gray-500 mt-1">
              A PNG, GIF or WebP of up to 256 KB. Square images look best.
            </p>
          </div>
          <form
            onSubmit={handleSubmit}
            className="px-6 py-4 space-y-4"
            aria-label="Add emoji"
          >
            {formError && (
              <div
                role="alert"
                className="bg-error/10 border border-error/40 text-error px-4 py-3 rounded text-sm"
              >
                {formError}
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="custom-emoji-image"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Image
                </label>
                <input
                  id="custom-emoji-image"
                  ref={fileInputRef}
                  type="file"
                  accept={IMAGE_TYPES}
                  onChange={handleFileChange}
                  className="block w-full text-sm text-gray-700"
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="custom-emoji-name"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Name
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-gray-500">:</span>
                  <input
                    id="custom-emoji-name"
                    value={name}
                    onChange={(e) => setName(e.target.value.toLowerCase())}
                    className={inputClass}
                    placeholder="shipit"
                    maxLength={50}
                    pattern="[a-z0-9_\-]+"
                    title="Lowercase letters, numbers, underscores and hyphens"
                    required
                  />
                  <span className="text-gray-500">:</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Lowercase letters, numbers, _ and -.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={
                  saving || !image || !name || image.size > MAX_IMAGE_BYTES
                }
                className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Adding..." : "Add emoji"}
              </button>
            </div>
          </form>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900">Emoji</h3>
          </div>
          {emojis.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              No custom emoji yet.
            </p>
          ) : (
            <ul
              className="divide-y divide-gray-200"
              aria-label="Custom emoji"
            >
              {emojis.map((emoji) => (
                <li
                  key={emoji.id}
                  className="px-6 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {emoji.url && (
                      <img
                        src={emoji.url}
                        alt=""
                        className={`${CUSTOM_EMOJI_CLASS} text-2xl`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-gray-900 truncate">
                        :{emoji.name}:
                      </div>
                      {emoji.created_by && (
                        <p className="text-xs text-gray-500 truncate">
                          Added by {emoji.created_by.name}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleting(emoji)}
                    aria-label={`Delete :${emoji.name}:`}
                    className="shrink-0 px-3 py-1 text-sm text-error border border-error/40 rounded-md hover:bg-error/10"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        variant="danger"
        title={deleting ? `Delete :${deleting.name}:?` : "Delete emoji?"}
        description="Messages and reactions that used it show its name as text instead."
        confirmText="Delete"
        onConfirm={handleDelete}
        isLoading={deletePending}
      />
    </div>
  );
};
