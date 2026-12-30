# A link pinned to the bar under a channel's header: a doc, a
# dashboard, a repo. Any member of the channel can add, edit or remove one.
# Only http and https URLs are stored, so the bar never links to javascript:
# or data:.
class ChannelBookmark < ApplicationRecord
  MAX_PER_CHANNEL = 50
  TITLE_MAX_LENGTH = 80
  URL_MAX_LENGTH = 2048
  ALLOWED_SCHEMES = %w[http https].freeze

  belongs_to :channel
  belongs_to :created_by, class_name: "User"

  normalizes :title, with: ->(title) { title.squish }
  normalizes :url, with: ->(url) { url.strip }

  validates :title, presence: true, length: { maximum: TITLE_MAX_LENGTH }
  validates :url, presence: true, length: { maximum: URL_MAX_LENGTH }
  validate :url_is_http
  validate :within_limit, on: :create

  scope :ordered, -> { order(:position, :id) }

  # New bookmarks go last
  before_create { self.position = (channel.channel_bookmarks.maximum(:position) || -1) + 1 }

  # True for an absolute http or https URL with a host
  def self.http_url?(url)
    uri = URI.parse(url.to_s)
    ALLOWED_SCHEMES.include?(uri.scheme&.downcase) && uri.host.present?
  rescue URI::InvalidURIError
    false
  end

  # Moves this bookmark to index in bar order (0 is first; past the end is
  # last) and numbers the channel's bookmarks 0, 1, 2… again
  def move_to(index)
    channel.with_lock do
      others = channel.channel_bookmarks.ordered.where.not(id: id).to_a
      others.insert(index.clamp(0, others.size), self)
      others.each_with_index do |bookmark, position|
        bookmark.update_column(:position, position) unless bookmark.position == position
        bookmark.position = position
      end
    end
  end

  def as_client_json
    {
      id: id,
      channel_id: channel_id,
      title: title,
      url: url,
      position: position,
      created_at: created_at.iso8601,
      created_by: { id: created_by.id, name: created_by.name }
    }
  end

  # Tells the channel's members that its bookmarks changed, so their bar
  # refreshes
  def self.broadcast_change(channel:)
    channel.broadcast_to_recipients({ type: "bookmark_update", channel_id: channel.id })
  end

  private

  def url_is_http
    return if url.blank? || self.class.http_url?(url)

    errors.add(:url, "must start with http:// or https://")
  end

  def within_limit
    return unless channel && channel.channel_bookmarks.count >= MAX_PER_CHANNEL

    errors.add(:base, "A channel can have at most #{MAX_PER_CHANNEL} bookmarks")
  end
end
