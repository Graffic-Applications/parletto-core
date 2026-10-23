# Fetches a page through SafeHttpFetcher and reads its OpenGraph tags (with
# Twitter card and plain HTML fallbacks) into LinkPreview attributes.
class LinkPreviewFetcher
  MAX_TITLE_LENGTH = 200
  MAX_DESCRIPTION_LENGTH = 300
  MAX_SITE_NAME_LENGTH = 100

  # Returns a hash of LinkPreview attributes, or nil when the page can't be
  # fetched or has nothing worth showing.
  def self.fetch(url, http: SafeHttpFetcher.new)
    new(url, http: http).fetch
  end

  def initialize(url, http:)
    @url = url
    @http = http
  end

  def fetch
    response = http.get(url)
    doc = Nokogiri::HTML(response.body)
    final_uri = URI.parse(response.url)

    title = clean(meta(doc, "og:title") || meta(doc, "twitter:title") || doc.at_css("title")&.text, MAX_TITLE_LENGTH)
    description = clean(
      meta(doc, "og:description") || meta(doc, "twitter:description") || meta(doc, "description"),
      MAX_DESCRIPTION_LENGTH
    )
    return nil if title.blank? && description.blank?

    {
      url: url,
      title: title,
      description: description,
      image_url: image_url(doc, final_uri),
      site_name: clean(meta(doc, "og:site_name"), MAX_SITE_NAME_LENGTH) || final_uri.hostname.delete_prefix("www.")
    }
  rescue SafeHttpFetcher::Error, URI::Error => e
    Rails.logger.info("[LinkPreviewFetcher] No preview for #{url}: #{e.message}")
    nil
  end

  private

  attr_reader :url, :http

  # <meta property="og:title" content="..."> or <meta name="description" content="...">
  def meta(doc, key)
    node = doc.css("meta[property], meta[name]").find do |tag|
      (tag["property"] || tag["name"]).to_s.strip.casecmp?(key)
    end
    node&.[]("content").presence
  end

  # Absolute http(s) URL of the page's preview image, or nil. Only stored:
  # the server never fetches it.
  def image_url(doc, base_uri)
    raw = meta(doc, "og:image:secure_url") || meta(doc, "og:image") || meta(doc, "twitter:image")
    return nil if raw.blank?

    image = URI.join(base_uri.to_s, raw.strip)
    return nil unless %w[http https].include?(image.scheme) && image.hostname.present?

    image.to_s.length <= LinkPreview::MAX_URL_LENGTH ? image.to_s : nil
  rescue URI::Error, ArgumentError
    nil
  end

  def clean(text, max_length)
    text = text.to_s.encode("UTF-8", invalid: :replace, undef: :replace).squish
    text.presence&.truncate(max_length)
  end
end
