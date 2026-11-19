require "application_system_test_case"

# A link preview shows its page's image as the thumbnail the server re-hosted
# (LinkPreviewThumbnail), loaded from this app: the browser never asks the
# page's host for it, and nothing trips the CSP. Hidden with the card when
# "Show link previews" is off.
class LinkPreviewThumbnailSystemTest < ApplicationSystemTestCase
  # Stands in for Net::HTTP in SafeHttpFetcher: serves one PNG.
  class FakeImageConnection
    Response = Struct.new(:code, :headers, :body) do
      def [](name) = headers[name.downcase]
      def read_body = yield(body)
    end

    def initialize(body) = @response = Response.new("200", { "content-type" => "image/png" }, body)
    def start = yield(self)
    def request(_request) = yield(@response)
  end

  def setup
    @created_objects = []
    @user = create_user("preview-thumb-owner@example.com", "Preview Owner")
    @organization = create_organization("Preview Thumb Org")
    @channel = create_channel("links")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    message = Message.create!(user: @user, channel: @channel, content: "<div>See https://example.com/post</div>")
    preview = message.create_link_preview!(url: "https://example.com/post", title: "A post", description: "About things",
      image_url: "https://third-party.example/cover.png", site_name: "Example", fetched_at: Time.current)
    require "vips"
    png = Vips::Image.black(300, 200).new_from_image([ 200, 30, 90 ]).cast(:uchar).pngsave_buffer
    http = LinkPreviewThumbnail.fetcher(resolver: ->(_host) { [ "93.184.216.34" ] },
      connection_factory: ->(_uri, _ip) { FakeImageConnection.new(png) })
    assert LinkPreviewThumbnail.attach(preview, http: http)
  end

  test "shows the re-hosted thumbnail from this app only, and hides it with previews off" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    card = find("[data-testid='link-preview']")
    img = card.find("img[data-testid='link-preview-thumbnail']")
    assert img[:src].start_with?("#{page.server_url}/uploads/organizations/#{@organization.id}/icons/link-preview-"), img[:src]
    # Members may fetch it. Wait for the load: it is lazy and redirected.
    loaded_width = evaluate_async_script(<<~JS, img)
      const [img, done] = arguments;
      if (img.complete) done(img.naturalWidth);
      else img.addEventListener("load", () => done(img.naturalWidth)), img.addEventListener("error", () => done(0));
    JS
    assert_predicate loaded_width, :positive?

    origin = page.evaluate_script("location.origin")
    requested = page.evaluate_script("performance.getEntriesByType('resource').map(e => e.name)")
    assert_empty requested.reject { |url| url.start_with?(origin) }, "no request leaves this app"
    assert_not page.has_css?("img[src*='third-party.example']")
    assert_empty browser_console_errors, "no CSP violation or failed request"

    @user.update!(show_link_previews: false)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_text "See https://example.com/post"
    assert_no_selector "[data-testid='link-preview']"
    assert_no_selector "img[data-testid='link-preview-thumbnail']"
  end
end
