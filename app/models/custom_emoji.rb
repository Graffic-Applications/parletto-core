# An organization's own emoji, like :shipit:. Owners, shown as
# admins, add and delete them in Organization Settings; any member can type
# :name: in a message or react with it. The image is stored under
# organizations/:id/icons/, so it is served to members only, the way the
# organization icon is (UploadsController, the asset Worker).
#
# Messages keep :name: as text; the client swaps in the image when it shows
# them. A reaction stores ":name:" as its emoji. Deleting an emoji leaves
# both showing ":name:" as text.
#
# An alias (PCORE-979, Slack's "Add Alias") is another name for an emoji:
# :lgtm: for 👍 (alias_emoji) or for :shipit: (alias_target). It has no
# image and shares the names of the organization's custom emoji. Messages
# show :lgtm: as its target, and a reaction with it is stored as the target
# (see #reaction_emoji). Deleting the custom emoji deletes its aliases.
class CustomEmoji < ApplicationRecord
  MAX_NAME_LENGTH = 50
  NAME_FORMAT = /\A[a-z0-9_-]+\z/
  # A reaction with a custom emoji, e.g. ":shipit:"
  REACTION_FORMAT = /\A:([a-z0-9_-]{1,#{MAX_NAME_LENGTH}}):\z/
  MAX_IMAGE_SIZE = 256.kilobytes
  IMAGE_CONTENT_TYPES = %w[image/png image/gif image/webp].freeze
  # A standard emoji an alias can name: one character and its modifiers,
  # like 👍, 👍🏽, 🇫🇷, 1️⃣ or 👨‍👩‍👧
  MAX_ALIAS_EMOJI_LENGTH = 16
  # Checked a character at a time, not with one regex, so long input can't
  # make it backtrack
  KEYCAP_BASE = /\A[0-9#*]\z/
  EMOJI_PART = /\A[^\s\p{L}\p{ASCII}]\z/
  EMOJI_BASE = /\A[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]\z/

  belongs_to :organization
  belongs_to :created_by, class_name: "User"

  # An alias's custom emoji
  belongs_to :alias_target, class_name: "CustomEmoji", optional: true
  has_many :aliases, class_name: "CustomEmoji", foreign_key: :alias_target_id, inverse_of: :alias_target,
    dependent: :destroy

  has_one_attached :image

  scope :images, -> { where(alias_target_id: nil, alias_emoji: nil) }

  validates :name, presence: true, length: { maximum: MAX_NAME_LENGTH },
    format: { with: NAME_FORMAT, message: "can only contain lowercase letters, numbers, underscores and hyphens" },
    uniqueness: { scope: :organization_id, message: "is already used by another emoji" }

  validates :alias_emoji, length: { maximum: MAX_ALIAS_EMOJI_LENGTH }, allow_nil: true
  validate { errors.add(:alias_emoji, "isn't an emoji") unless alias_emoji.nil? || self.class.standard_emoji?(alias_emoji) }
  validate :alias_has_one_target

  # ":shipit:" and "shipit" both name it
  before_validation { self.name = name.to_s.strip.delete_prefix(":").delete_suffix(":") }

  # An alias of an alias names the emoji itself, as in Slack
  before_validation do
    if alias_target&.alias?
      target = alias_target
      self.alias_target = target.alias_target
      self.alias_emoji = target.alias_emoji
    end
  end

  # The name in a reaction emoji like ":shipit:", or nil for a plain emoji
  def self.name_in_reaction(emoji)
    emoji.to_s[REACTION_FORMAT, 1]
  end

  # The organization's emoji a reaction stores for +emoji+: the target of an
  # alias (":lgtm:" → "👍" or ":shipit:"), else +emoji+ as given
  def self.reaction_emoji(organization, emoji)
    name = name_in_reaction(emoji)
    found = name && organization.custom_emojis.includes(:alias_target).find_by(name: name)
    found ? found.reaction_emoji : emoji
  end

  # Whether +text+ is a standard emoji an alias can name: at most
  # MAX_ALIAS_EMOJI_LENGTH characters, each a keycap base (0-9, # or *) or a
  # non-ASCII character that isn't a letter or space, one of them an emoji
  def self.standard_emoji?(text)
    return false if text.empty? || text.length > MAX_ALIAS_EMOJI_LENGTH

    chars = text.each_char
    chars.all? { |char| KEYCAP_BASE.match?(char) || EMOJI_PART.match?(char) } &&
      chars.any? { |char| EMOJI_BASE.match?(char) }
  end

  # Sets the alias's target from "👍" or ":shipit:" (a custom emoji of the
  # organization); anything else is left for the validation to refuse
  def alias_for=(value)
    value = value.to_s.strip
    if (target_name = self.class.name_in_reaction(value))
      self.alias_emoji = nil
      self.alias_target = organization&.custom_emojis&.find_by(name: target_name)
      @unknown_alias_target = target_name unless alias_target
    else
      self.alias_target = nil
      self.alias_emoji = value
    end
  end

  # What it is an alias of: "👍" or ":shipit:", or nil for an emoji with an image
  def alias_for
    alias_emoji || (alias_target && ":#{alias_target.name}:")
  end

  def alias?
    alias_emoji.present? || alias_target_id.present? || alias_target.present?
  end

  # What a reaction with :name: stores
  def reaction_emoji
    alias_for || ":#{name}:"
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

  private

  def alias_has_one_target
    if @unknown_alias_target
      errors.add(:alias_for, "has no custom emoji named :#{@unknown_alias_target}:")
    elsif alias_emoji.present? && alias_target
      errors.add(:alias_for, "can be one emoji only")
    elsif alias_target && alias_target.organization_id != organization_id
      errors.add(:alias_for, "has to be an emoji of this organization")
    elsif alias_target && alias_target == self
      errors.add(:alias_for, "can't be the alias itself")
    end
  end
end
