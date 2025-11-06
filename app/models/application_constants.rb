# Application-wide constants
module ApplicationConstants
  # Pagination
  MESSAGE_PAGE_SIZE = 20
  MESSAGE_PAGE_SIZE_WITH_EXTRA = 21 # For pagination detection (fetch one extra)

  # File uploads
  MAX_FILE_SIZE_MB = 50
  MAX_FILE_SIZE = 50.megabytes

  # Message content
  MAX_MESSAGE_LENGTH = 1000
  THREAD_REPLIES_LIMIT = 50
end
