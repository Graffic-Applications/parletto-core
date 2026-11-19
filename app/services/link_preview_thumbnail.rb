# Re-hosts a link preview's image (LinkPreview#image_url) as a small
# thumbnail, so browsers show it from this app and never ask the third-party
# host for it.
#
# The image is fetched through SafeHttpFetcher, with the same guards as the
# page itself, but only PNG, JPEG, GIF or WebP up to MAX_BYTES (never SVG). Its
# content must match the declared type. It is scaled down to SIZE px on its
# longest side as WebP and stored with the organization's icons, so it is
# served to members only (UploadsController, the asset Worker).
# Any failure leaves the preview without a thumbnail.
class LinkPreviewThumbnail
  SIZE = 128
  MAX_BYTES = 2.megabytes
  # Refused before decoding, so a small file can't expand into a huge bitmap
  MAX_PIXELS = 25_000_000
  CONTENT_TYPES = %w[image/png image/jpeg image/gif image/webp].freeze
  USER_AGENT = "ParlettoBot/1.0 (link preview image)".freeze

  class Error < StandardError; end

  # Attaches the thumbnail of +preview+'s image_url, replacing any earlier
  # one. Returns true when it did, false otherwise.
  def self.attach(preview, http: nil)
    new(preview, http: http).attach
  end

  # SafeHttpFetcher limited to raster images up to MAX_BYTES. Tests pass a
  # resolver and connection_factory.
  def self.fetcher(**options)
    SafeHttpFetcher.new(max_bytes: MAX_BYTES, content_types: CONTENT_TYPES, user_agent: USER_AGENT, **options)
  end

  def initialize(preview, http: nil)
    @preview = preview
    @http = http || self.class.fetcher
  end

  def attach
    preview.thumbnail.purge_later if preview.thumbnail.attached?
    return false if preview.image_url.blank?

    load_vips
    store(thumbnail(download))
    true
  rescue Error, SafeHttpFetcher::Error, ActiveStorageUploadService::UploadError => e
    Rails.logger.info("[LinkPreviewThumbnail] No thumbnail for #{preview.image_url}: #{e.message}")
    false
  end

  private

  attr_reader :preview, :http

  def download
    response = http.get(preview.image_url)
    detected = Marcel::MimeType.for(StringIO.new(response.body))
    raise Error, "Content is #{detected}, not #{response.content_type}" unless detected == response.content_type

    response.body
  end

  # WebP bytes of the image scaled down to fit SIZE x SIZE. The first frame
  # of an animation.
  def thumbnail(data)
    image = Vips::Image.new_from_buffer(data, "")
    raise Error, "Image is #{image.width}x#{image.height}" if image.width * image.height > MAX_PIXELS

    Vips::Image.thumbnail_buffer(data, SIZE, height: SIZE, size: :down).webpsave_buffer(Q: 80, strip: true)
  rescue Vips::Error => e
    raise Error, "Could not make a thumbnail: #{e.message.lines.first&.strip}"
  end

  # ruby-vips is not required at boot (Gemfile), and an install without
  # libvips still shows previews, only without thumbnails.
  def load_vips
    require "vips"
  rescue LoadError => e
    raise Error, "libvips is not available: #{e.message}"
  end

  def store(data)
    tempfile = Tempfile.new("link-preview", binmode: true)
    tempfile.write(data)
    tempfile.rewind
    file = ActionDispatch::Http::UploadedFile.new(tempfile: tempfile, type: "image/webp", filename: "thumbnail.webp")

    ActiveStorageUploadService.new(
      record: preview,
      attachment_name: :thumbnail,
      file: file,
      max_size: MAX_BYTES,
      allowed_content_types: [ "image/webp" ],
      purge_existing: false,
      key_prefix: "organizations/#{preview.message.channel.organization_id}",
      key_folder: "icons",
      key_suffix: "link-preview-#{SecureRandom.alphanumeric(28)}"
    ).upload
  ensure
    tempfile&.close(true)
  end
end
