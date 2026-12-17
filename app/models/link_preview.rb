# Compact preview (title, description, site) of the first link in a message.
# Filled in by LinkPreviewJob; see LinkPreviewFetcher for the fetching and
# LinkPreviewThumbnail for the thumbnail of its image, which is purged with it.
class LinkPreview < ApplicationRecord
  MAX_URL_LENGTH = 2048

  # A URL in plain text runs until whitespace or a character that can't appear
  # in one unescaped. Trailing punctuation is trimmed by first_url_in.
  URL_IN_TEXT = %r{https?://[^\s<>"'`]+}i
  TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+\z/

  belongs_to :message

  has_one_attached :thumbnail

  validates :url, presence: true, length: { maximum: MAX_URL_LENGTH }
  validates :fetched_at, presence: true

  # The first http(s) URL in a message's HTML: a link's href or a URL typed
  # as plain text, whichever comes first. Attachments are skipped.
  # Returns nil when there is none.
  def self.first_url_in(html)
    return nil if html.blank?

    fragment = Nokogiri::HTML::DocumentFragment.parse(html)
    fragment.css("action-text-attachment, figure").each(&:remove)

    first_url_in_node(fragment)
  end

  # The path of a message link ("Copy link"), with ?message=:id
  MESSAGE_LINK_PATH = %r{\A/organizations/\d+/channels/\d+(?:/threads/\d+)?/?\z}

  # Whether +url+ is a link to a Parletto message. Such a link becomes a
  # message unfurl, resolved for each viewer (MessageUnfurlsController), and
  # is never fetched, on any host: another server's would only be its
  # sign-in page.
  def self.message_link?(url)
    uri = URI.parse(url.to_s)
    return false unless uri.path.to_s.match?(MESSAGE_LINK_PATH)

    URI.decode_www_form(uri.query.to_s).any? { |key, value| key == "message" && value.match?(/\A\d+\z/) }
  rescue URI::InvalidURIError, ArgumentError
    false
  end

  def self.first_url_in_node(node)
    node.children.each do |child|
      url = if child.element? && child.name == "a" && http_url?(child["href"])
        child["href"].strip
      elsif child.text?
        child.text[URL_IN_TEXT]&.sub(TRAILING_PUNCTUATION, "")
      elsif child.element?
        first_url_in_node(child)
      end
      return url if url.present? && url.length <= MAX_URL_LENGTH
    end
    nil
  end
  private_class_method :first_url_in_node

  def self.http_url?(value)
    value.to_s.strip.match?(%r{\Ahttps?://}i)
  end
  private_class_method :http_url?

  def as_client_json
    {
      url: url,
      title: title,
      description: description,
      image_url: image_url,
      # Same-origin copy of the image; browsers never load image_url
      thumbnail_url: thumbnail.attached? ? PresignedUrlService.url_for_blob(thumbnail.blob) : nil,
      site_name: site_name
    }
  end
end
