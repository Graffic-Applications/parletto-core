import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { PageHeader } from "../layout/PageHeader";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { CustomStatusSection } from "./CustomStatusSection";
import { DeleteAccountSection } from "./DeleteAccountSection";
import { TwoFactorSection } from "./TwoFactorSection";
import { SignedInSessionsSection } from "./SignedInSessionsSection";
import { DownloadMyDataSection } from "./DownloadMyDataSection";
import { PhotoCropDialog } from "./PhotoCropDialog";
import { browserTimeZone, timeZoneOptions } from "../../lib/utils/localTime";
import { revealFocusedField } from "../../lib/utils/revealFocusedField";

export const UserSettingsForm: React.FC = () => {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [description, setDescription] = useState(user?.description || "");
  // Shown in the user popover and the members list
  const [title, setTitle] = useState(user?.title || "");
  const [pronouns, setPronouns] = useState(user?.pronouns || "");
  // Slack's display name: shown next to messages in place of the full name,
  // which the popover and search keep. Empty shows the full name.
  const [displayName, setDisplayName] = useState(user?.display_name || "");
  // Only asked for (and sent) when the email is being changed.
  const [currentPassword, setCurrentPassword] = useState("");
  const [showLinkPreviews, setShowLinkPreviews] = useState(
    user?.show_link_previews !== false
  );
  // Local time; the browser's zone until one is saved
  const [timeZone, setTimeZone] = useState(
    user?.time_zone || browserTimeZone() || ""
  );
  const [photoUrl, setPhotoUrl] = useState<string | null>(
    user?.photo_url || null
  );
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  // Picked and checked, waiting in the crop dialog
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Seed the editable fields only once per user. refreshUser() (e.g. after a
  // photo upload) hands us a new user object, and re-seeding then would wipe
  // unsaved edits. The photo is saved on upload, so it always follows the server.
  const seededUserId = useRef<number | null>(null);
  useEffect(() => {
    if (!user) return;
    setPhotoUrl(user.photo_url || null);
    if (seededUserId.current === user.id) return;
    seededUserId.current = user.id;
    setName(user.name || "");
    setEmail(user.email || "");
    setDescription(user.description || "");
    setTitle(user.title || "");
    setPronouns(user.pronouns || "");
    setDisplayName(user.display_name || "");
    setShowLinkPreviews(user.show_link_previews !== false);
    setTimeZone(user.time_zone || browserTimeZone() || "");
  }, [user]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file
    if (!file.type.startsWith("image/")) {
      setErrors({ photo: "Please select an image file." });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrors({ photo: "File size must be less than 5MB." });
      return;
    }

    // Picking the same file again must open the dialog again
    e.target.value = "";
    setPendingPhoto(file);
  };

  // Called with the square from the crop dialog
  const uploadCroppedPhoto = async (file: File) => {
    setPendingPhoto(null);

    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => {
      setPhotoUrl(e.target?.result as string);
    };
    reader.readAsDataURL(file);

    // Hide error
    setErrors((prev) => {
      const next = { ...prev };
      delete next.photo;
      return next;
    });

    // Show progress
    setUploading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append("photo", file);

      // Simulate progress
      setUploadProgress(50);

      const response = await usersService.uploadPhoto(file);

      setUploadProgress(100);
      setPhotoUrl(response.photo_url);

      // Refresh user to get updated photo - this will automatically update all React components
      await refreshUser();

      // Hide progress after a delay
      setTimeout(() => {
        setUploading(false);
        setUploadProgress(0);
      }, 1000);
    } catch (error: unknown) {
      const maybeError = error as { message?: string };
      console.error("Upload error:", error);
      setErrors({
        photo:
          maybeError.message || "Failed to upload photo. Please try again.",
      });
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const emailChanged =
    !!user && email.trim().toLowerCase() !== (user.email || "").toLowerCase();

  // Save stays disabled until a field differs from what's saved. A zone that
  // was never saved (the browser's) counts as a change.
  const changed =
    !!user &&
    (emailChanged ||
      name.trim() !== (user.name || "") ||
      displayName.trim() !== (user.display_name || "") ||
      description.trim() !== (user.description || "") ||
      title.trim() !== (user.title || "") ||
      pronouns.trim() !== (user.pronouns || "") ||
      showLinkPreviews !== (user.show_link_previews !== false) ||
      timeZone !== (user.time_zone || ""));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setSubmitting(true);

    try {
      await usersService.update({
        name: name.trim(),
        // Empty clears it
        display_name: displayName.trim(),
        email: email.trim(),
        // Always send the description, even when empty, so clearing it saves.
        description: description.trim(),
        // Empty clears them
        title: title.trim(),
        pronouns: pronouns.trim(),
        show_link_previews: showLinkPreviews,
        time_zone: timeZone || null,
        ...(emailChanged ? { current_password: currentPassword } : {}),
      });
      setCurrentPassword("");
      toast.success("Profile updated successfully");
      await refreshUser();
    } catch (err: unknown) {
      const maybeErr = err as { data?: { errors?: unknown }; message?: string };
      if (maybeErr.data?.errors) {
        const errorObj: Record<string, string> = {};
        let generalError: string | null = null;
        if (Array.isArray(maybeErr.data.errors)) {
          (maybeErr.data.errors as string[]).forEach((error: string) => {
            // Try to extract field name from error message
            if (error.startsWith("Current password"))
              errorObj.current_password = error;
            else if (error.startsWith("Title")) errorObj.title = error;
            else if (error.startsWith("Pronouns")) errorObj.pronouns = error;
            else if (error.startsWith("Display name"))
              errorObj.display_name = error;
            else if (error.includes("name")) errorObj.name = error;
            else if (error.includes("email")) errorObj.email = error;
            else if (error.startsWith("Time zone"))
              errorObj.time_zone = error;
            else if (error.includes("description"))
              errorObj.description = error;
            else {
              generalError = error;
              errorObj.general = error;
            }
          });
        }
        setErrors(errorObj);
        if (generalError) {
          toast.error(generalError);
        }
      } else {
        const errorMessage = maybeErr.message || "Failed to update settings";
        setErrors({ general: errorMessage });
        toast.error(errorMessage);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="About Me"
          description="Manage your profile information and account settings."
          onBack={() => navigate("/user/settings")}
          backAriaLabel="Back to settings"
        />

        <form onSubmit={handleSubmit} onFocus={revealFocusedField} className="space-y-6">
          <div className="space-y-6">
            {/* Profile Photo */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Profile Photo
              </label>
              <div className="flex items-center space-x-6">
                <div className="shrink-0">
                  <div className="w-24 h-24 rounded-full overflow-hidden bg-gray-100 flex items-center justify-center border-2 border-gray-200">
                    {photoUrl ? (
                      <img
                        src={photoUrl}
                        alt="Profile photo"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-3xl font-semibold text-gray-400">
                        {user?.name?.charAt(0).toUpperCase() || "U"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex-1">
                  <label htmlFor="photo-upload" className="block">
                    <input
                      type="file"
                      id="photo-upload"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <span className="inline-flex items-center px-4 py-2 bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium rounded-md transition-colors cursor-pointer">
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                        ></path>
                      </svg>
                      Upload Photo
                    </span>
                  </label>
                  <p className="text-xs text-gray-500 mt-2">
                    Recommended size: 512x512 pixels. Maximum file size: 5MB.
                  </p>
                  {uploading && (
                    <div className="mt-3">
                      <div className="w-full bg-gray-200 rounded-full h-2">
                        <div
                          className="bg-parletto-plum h-2 rounded-full transition-all duration-300"
                          style={{ width: `${uploadProgress}%` }}
                        ></div>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">Uploading...</p>
                    </div>
                  )}
                  {errors.photo && (
                    <div className="mt-2 text-sm text-error">
                      {errors.photo}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Full name */}
            <div>
              <label
                htmlFor="user_name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Full name
              </label>
              <input
                type="text"
                id="user_name"
                name="user[name]"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                placeholder="Enter your name"
              />
              {errors.name && (
                <p className="mt-2 text-sm text-error">{errors.name}</p>
              )}
            </div>

            {/* Display name, optional (Slack's) */}
            <div>
              <label
                htmlFor="user_display_name"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Display name
              </label>
              <input
                type="text"
                id="user_display_name"
                name="user[display_name]"
                value={displayName}
                maxLength={50}
                onChange={(e) => setDisplayName(e.target.value)}
                aria-describedby="user_display_name_hint"
                className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                placeholder={name.trim() || "Optional"}
              />
              {errors.display_name && (
                <p className="mt-2 text-sm text-error">
                  {errors.display_name}
                </p>
              )}
              <p
                id="user_display_name_hint"
                className="mt-2 text-xs text-gray-500"
              >
                Shown next to your messages and in direct messages instead of
                your full name. Your profile and search show both. Leave it
                empty to use your full name.
              </p>
            </div>

            {/* Title and pronouns */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="user_title"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Title
                </label>
                <input
                  type="text"
                  id="user_title"
                  name="user[title]"
                  value={title}
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                  placeholder="Backend engineer"
                />
                {errors.title && (
                  <p className="mt-2 text-sm text-error">{errors.title}</p>
                )}
              </div>
              <div>
                <label
                  htmlFor="user_pronouns"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Pronouns
                </label>
                <input
                  type="text"
                  id="user_pronouns"
                  name="user[pronouns]"
                  value={pronouns}
                  maxLength={30}
                  onChange={(e) => setPronouns(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                  placeholder="they/them"
                />
                {errors.pronouns && (
                  <p className="mt-2 text-sm text-error">{errors.pronouns}</p>
                )}
              </div>
              <p className="sm:col-span-3 -mt-2 text-xs text-gray-500">
                Teammates see your title and pronouns next to your name. Leave
                them empty to show nothing.
              </p>
            </div>

            {/* Email */}
            <div>
              <label
                htmlFor="user_email"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Email
              </label>
              <input
                type="email"
                id="user_email"
                name="user[email]"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                placeholder="Enter your email"
              />
              {errors.email && (
                <p className="mt-2 text-sm text-error">{errors.email}</p>
              )}
            </div>

            {/* Current password, to confirm an email change */}
            {emailChanged && (
              <div>
                <label
                  htmlFor="user_current_password"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Current password
                </label>
                <input
                  type="password"
                  id="user_current_password"
                  name="current_password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                />
                <p className="text-xs text-gray-500 mt-2">
                  Enter your current password to change your email.
                </p>
                {errors.current_password && (
                  <p className="mt-2 text-sm text-error">
                    {errors.current_password}
                  </p>
                )}
              </div>
            )}

            {/* Description */}
            <div>
              <label
                htmlFor="user_description"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Description
              </label>
              <textarea
                id="user_description"
                name="user[description]"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                placeholder="Tell others about yourself (optional)"
              />
              {errors.description && (
                <p className="mt-2 text-sm text-error">
                  {errors.description}
                </p>
              )}
            </div>

            {/* Time zone */}
            <div>
              <label
                htmlFor="user_time_zone"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Time zone
              </label>
              <select
                id="user_time_zone"
                name="user[time_zone]"
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="w-full pl-4 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
              >
                {timeZoneOptions(timeZone).map((zone) => (
                  <option key={zone} value={zone}>
                    {zone.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-2">
                Teammates see your local time when they hover over your name.
              </p>
              {errors.time_zone && (
                <p className="mt-2 text-sm text-error">{errors.time_zone}</p>
              )}
            </div>

            {/* Link previews */}
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id="user_show_link_previews"
                name="user[show_link_previews]"
                checked={showLinkPreviews}
                onChange={(e) => setShowLinkPreviews(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
              />
              <label htmlFor="user_show_link_previews" className="text-sm">
                <span className="block font-medium text-gray-700">
                  Show link previews
                </span>
                <span className="block text-gray-500">
                  Show a short preview (title and description) under messages
                  that contain a link.
                </span>
              </label>
            </div>
          </div>

          {/* Actions: on a phone they stick to the bottom while the form is
              on screen, so Save is reachable without scrolling past it */}
          <div
            data-testid="settings-save-bar"
            className="sticky bottom-0 z-10 -mx-6 px-6 py-3 bg-white flex items-center justify-end border-t border-gray-200 md:static md:mx-0 md:px-0 md:pb-0 md:pt-6"
          >
            <button
              type="submit"
              disabled={submitting || !changed}
              className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-6 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>

        <PhotoCropDialog
          file={pendingPhoto}
          onSave={uploadCroppedPhoto}
          onCancel={() => setPendingPhoto(null)}
        />

        <CustomStatusSection />

        <ChangePasswordForm />

        <TwoFactorSection />

        <SignedInSessionsSection />

        <DownloadMyDataSection />

        <DeleteAccountSection />
      </div>
    </div>
  );
};
