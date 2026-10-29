# An organization's own emoji (PCORE-239), like :shipit:. Owners, shown as
# admins, add and delete them in Organization Settings; any member can type
# :name: in a message or react with it. The image is stored under
# organizations/:id/icons/, so it is served to members only, the way the
# organization icon is (UploadsController, the asset Worker).
#
# Messages keep :name: as text; the client swaps in the image when it shows
# them. A reaction stores ":name:" as its emoji. Deleting an emoji leaves
# both showing ":name:" as text.
class CustomEmoji < ApplicationRecord
  MAX_NAME_LENGTH = 50
  NAME_FORMAT = /\A[a-z0-9_-]+\z/
  # A reaction with a custom emoji, e.g. ":shipit:"
  REACTION_FORMAT = /\A:([a-z0-9_-]{1,#{MAX_NAME_LENGTH}}):\z/
  MAX_IMAGE_SIZE = 256.kilobytes
  IMAGE_CONTENT_TYPES = %w[image/png image/gif image/webp].freeze

  belongs_to :organization
  belongs_to :created_by, class_name: "User"

  has_one_attached :image

  validates :name, presence: true, length: { maximum: MAX_NAME_LENGTH },
    format: { with: NAME_FORMAT, message: "can only contain lowercase letters, numbers, underscores and hyphens" },
    uniqueness: { scope: :organization_id, message: "is already used by another emoji" }

  # ":shipit:" and "shipit" both name it
  before_validation { self.name = name.to_s.strip.delete_prefix(":").delete_suffix(":") }

  # The name in a reaction emoji like ":shipit:", or nil for a plain emoji
  def self.name_in_reaction(emoji)
    emoji.to_s[REACTION_FORMAT, 1]
  end

  # Whether +file+ is a PNG, GIF or WebP by its content, not only its declared type
  def self.allowed_image?(file)
    declared = file.content_type.to_s
    file.rewind if file.respond_to?(:rewind)
    detected = Marcel::MimeType.for(file)
    file.rewind if file.respond_to?(:rewind)
    IMAGE_CONTENT_TYPES.include?(declared) && IMAGE_CONTENT_TYPES.include?(detected)
  end

  # Uploads +file+ as the image, into the icons folder so it is served to
  # members only, like the organization icon. The emoji must be saved first.
  # Raises ActiveStorageUploadService::UploadError.
  def store_image!(file)
    ActiveStorageUploadService.new(
      record: self,
      attachment_name: :image,
      file: file,
      max_size: MAX_IMAGE_SIZE,
      allowed_content_types: IMAGE_CONTENT_TYPES,
      key_prefix: "organizations/#{organization_id}",
      key_folder: "icons",
      key_suffix: "emoji-#{SecureRandom.alphanumeric(28)}"
    ).upload
  end

  # The image's bytes, or nil when there is none or it is missing from storage
  def image_data
    return unless image.attached?

    blob = image.blob
    blob.service.download(PresignedUrlService.storage_key_for(blob))
  rescue ActiveStorage::FileNotFoundError
    nil
  end

  def image_url
    PresignedUrlService.generate_for_blob(blob: image.blob)&.dig(:url) if image.attached?
  end
end
