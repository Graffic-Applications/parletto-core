# Application-wide constants
module ApplicationConstants
  # Pagination
  MESSAGE_PAGE_SIZE = 20
  MESSAGE_PAGE_SIZE_WITH_EXTRA = 21 # For pagination detection (fetch one extra)
  MAX_MESSAGE_PAGE_SIZE = 100 # Most a ?limit= on channel messages can ask for (PCORE-327)
  MESSAGES_AROUND_HALF_PAGE = 10 # Messages each side of a linked message

  # File uploads
  MAX_FILE_SIZE_MB = 5
  MAX_FILE_SIZE = 5.megabytes

  # Message content
  MAX_MESSAGE_LENGTH = 4000 # People, bots and incoming webhooks alike (PCORE-295)
  THREAD_REPLIES_LIMIT = 50
end
