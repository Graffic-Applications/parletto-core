# Application-wide constants
module ApplicationConstants
  # Pagination
  MESSAGE_PAGE_SIZE = 20
  MESSAGE_PAGE_SIZE_WITH_EXTRA = 21 # For pagination detection (fetch one extra)
  MAX_MESSAGE_PAGE_SIZE = 100 # Most a ?limit= on channel messages can ask for
  MESSAGES_AROUND_HALF_PAGE = 10 # Messages each side of a linked message

  # File attachments (messages, replies, edits, bot files). The client's
  # MAX_ATTACHMENT_SIZE_MB (lib/utils/attachmentLimits.ts) must match.
  # Avatars and org logos have their own 5 MB limit.
  MAX_FILE_SIZE_MB = 50
  MAX_FILE_SIZE = MAX_FILE_SIZE_MB.megabytes

  # Message content
  MAX_MESSAGE_LENGTH = 4000 # People, bots and incoming webhooks alike
  THREAD_REPLIES_LIMIT = 50
end
