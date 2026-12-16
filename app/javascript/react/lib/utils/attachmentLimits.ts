// Largest file a message, reply, edit or new DM can attach. Matches
// ApplicationConstants::MAX_FILE_SIZE_MB on the server. Avatars and org
// logos have their own 5 MB limit.
export const MAX_ATTACHMENT_SIZE_MB = 50;
export const MAX_ATTACHMENT_SIZE = MAX_ATTACHMENT_SIZE_MB * 1024 * 1024;

/** The server's error for a file over the limit (OrganizationFileUpload). */
export const ATTACHMENT_TOO_LARGE_ERROR = `File size must be less than ${MAX_ATTACHMENT_SIZE_MB}MB`;
