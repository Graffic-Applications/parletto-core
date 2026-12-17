require "test_helper"

# LinkPreviewFetcher is stubbed and the image is fetched through a
# SafeHttpFetcher with fake DNS and connections, so no HTTP happens here.
class LinkPreviewJobTest < ActiveSupport::TestCase
  include ActiveJob::TestHelper

  PREVIEW = {
    url: "https://example.com/post",
    title: "A post",
    description: "About things",
    image_url: "https://example.com/cover.png",
    site_name: "Example"
  }.freeze

  def setup
    @created_objects = []
    @user = create_user("link-preview-owner@example.com", "Owner")
    @organization = create_organization("Link Preview Org")
    @other = create_user("link-preview-other@example.com", "Other")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("Links")
    ChannelMembership.create!(channel: @channel, user: @user)
  end

  def create_message(content, channel: @channel)
    Message.create!(user: @user, channel: channel, content: content)
  end

  # Stands in for Net::HTTP in SafeHttpFetcher: serves one canned response.
  class FakeImageConnection
    Response = Struct.new(:code, :headers, :body) do
      def [](name) = headers[name.downcase]
      def read_body = yield(body)
    end

    def initialize(response) = @response = response
    def start = yield(self)
    def request(_request) = yield(@response)
  end

  # Runs the job with the fetcher stubbed and returns [broadcasts, fetched URLs].
  # The page image is served as +image+ ([body, content type]) from +image_ip+;
  # without one, it is a 404.
  def perform_job(message, result: PREVIEW, image: nil, image_ip: "93.184.216.34")
    broadcasts = []
    fetched = []
    @image_requests = []
    fetch = ->(url) { fetched << url; result }
    deliver = ->(users:, payload:) { broadcasts << [ users.to_a, payload ] }
    http = LinkPreviewThumbnail.fetcher(
      resolver: ->(_host) { [ image_ip ] },
      connection_factory: lambda { |uri, _ip|
        @image_requests << uri.to_s
        body, content_type = image
        response = FakeImageConnection::Response.new(image ? "200" : "404", { "content-type" => content_type.to_s }, body.to_s)
        FakeImageConnection.new(response)
      }
    )
    attach = LinkPreviewThumbnail.method(:attach)

    LinkPreviewFetcher.stub(:fetch, fetch) do
      LinkPreviewThumbnail.stub(:attach, ->(preview) { attach.call(preview, http: http) }) do
        NotificationBroadcaster.stub(:deliver_to_users, deliver) do
          LinkPreviewJob.perform_now(message)
        end
      end
    end
    [ broadcasts, fetched ]
  end

  def png(width, height)
    require "vips"
    Vips::Image.black(width, height).new_from_image([ 200, 30, 90 ]).cast(:uchar).pngsave_buffer
  end

  test "stores a preview for the first link and broadcasts it" do
    message = create_message(%(<div>Read https://example.com/post and https://example.com/other</div>))

    broadcasts, fetched = perform_job(message)

    assert_equal [ "https://example.com/post" ], fetched
    preview = message.reload.link_preview
    assert_equal "A post", preview.title
    assert_equal "Example", preview.site_name
    assert_not_nil preview.fetched_at

    users, payload = broadcasts.sole
    assert_equal "link_preview", payload[:type]
    assert_equal message.id, payload[:message_id]
    assert_equal @channel.id, payload[:channel_id]
    assert_equal preview.as_client_json, payload[:link_preview]
    assert_includes users, @other, "public channels go to the whole organization"
  end

  test "does nothing when the page has no preview" do
    message = create_message(%(<div>https://example.com/empty</div>))

    broadcasts, _fetched = perform_job(message, result: nil)

    assert_nil message.reload.link_preview
    assert_empty broadcasts
  end

  test "does not fetch again when an edit keeps the same link" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)

    message.update!(content: %(<div>Edited, still https://example.com/post</div>))
    broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_empty broadcasts
  end

  test "replaces the preview when an edit changes the link" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)

    message.update!(content: %(<div>https://example.com/new</div>))
    _broadcasts, fetched = perform_job(message, result: PREVIEW.merge(url: "https://example.com/new", title: "New"))

    assert_equal [ "https://example.com/new" ], fetched
    assert_equal "New", message.reload.link_preview.title
    assert_equal 1, LinkPreview.where(message: message).count
  end

  test "removes the preview when an edit removes the link" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)

    message.update!(content: %(<div>No more links</div>))
    broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_nil message.reload.link_preview
    assert_nil broadcasts.sole.last[:link_preview]
  end

  test "never fetches a message link, and an edit to one drops the old preview" do
    link = "https://app.example.com/organizations/#{@organization.id}/channels/#{@channel.id}?message=1"
    assert_no_enqueued_jobs(only: LinkPreviewJob) { LinkPreviewJob.enqueue_for(create_message(%(<div>#{link}</div>))) }

    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)
    message.update!(content: %(<div>#{link}</div>))
    broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_nil message.reload.link_preview
    payload = broadcasts.sole.last
    assert_nil payload[:link_preview]
    assert_equal link, payload[:message_unfurl_url]
  end

  test "only broadcasts a private channel's preview to its members" do
    private_channel = Channel.create!(name: "Secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(channel: private_channel, user: @user)
    message = create_message(%(<div>https://example.com/post</div>), channel: private_channel)

    broadcasts, _fetched = perform_job(message)

    users, _payload = broadcasts.sole
    assert_equal [ @user ], users
    assert_not_includes users, @other, "an org member outside the private channel gets no link_preview"
  end

  test "only broadcasts a DM's preview to its participants" do
    outsider = create_user("link-preview-outsider@example.com", "Outsider")
    OrganizationMembership.create!(user: outsider, organization: @organization, role: "member")
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
    @created_objects << dm
    ChannelMembership.create!(channel: dm, user: @user)
    ChannelMembership.create!(channel: dm, user: @other)
    message = create_message(%(<div>https://example.com/post</div>), channel: dm)

    broadcasts, _fetched = perform_job(message)

    users, payload = broadcasts.sole
    assert_equal "link_preview", payload[:type]
    assert_equal [ @user, @other ].map(&:id).sort, users.map(&:id).sort
    assert_not_includes users, outsider, "an org member outside the DM gets no link_preview"
  end

  test "re-hosts the page image as a small same-origin thumbnail" do
    message = create_message(%(<div>https://example.com/post</div>))

    broadcasts, _fetched = perform_job(message, image: [ png(400, 200), "image/png" ])

    assert_equal [ "https://example.com/cover.png" ], @image_requests
    thumbnail = message.reload.link_preview.thumbnail
    assert thumbnail.attached?
    assert_equal "image/webp", thumbnail.blob.content_type
    assert_match %r{\Aorganizations/#{@organization.id}/icons/link-preview-}, thumbnail.blob.key,
      "stored with the organization's icons, so it is served to members only"
    image = Vips::Image.new_from_buffer(thumbnail.blob.download, "")
    assert_equal [ 128, 64 ], [ image.width, image.height ]

    json = broadcasts.sole.last[:link_preview]
    assert_equal PresignedUrlService.url_for_blob(thumbnail.blob), json[:thumbnail_url]
    assert_match %r{\A/uploads/organizations/}, json[:thumbnail_url]
  end

  test "keeps the preview without a thumbnail when the image is refused" do
    oversize = "\x89PNG\r\n\x1a\n".b + ("\0" * (LinkPreviewThumbnail::MAX_BYTES + 1))
    svg = %(<svg xmlns="http://www.w3.org/2000/svg"/>)
    {
      "an oversize image" => { image: [ oversize, "image/png" ] },
      "an SVG" => { image: [ svg, "image/svg+xml" ] },
      "HTML" => { image: [ "<html></html>", "text/html" ] },
      "an SVG sent as a PNG" => { image: [ svg, "image/png" ] },
      "a private address" => { image: [ png(10, 10), "image/png" ], image_ip: "10.0.0.5" },
      "a cloud metadata address" => { image: [ png(10, 10), "image/png" ], image_ip: "169.254.169.254" },
      "an image too large to decode" => { image: [ png(6000, 5000), "image/png" ] }
    }.each do |label, options|
      message = create_message(%(<div>https://example.com/post</div>))

      broadcasts, _fetched = perform_job(message, **options)

      preview = message.reload.link_preview
      assert_equal "A post", preview.title, label
      assert_not preview.thumbnail.attached?, label
      assert_nil broadcasts.sole.last[:link_preview][:thumbnail_url], label
    end
    assert_not ActiveStorage::Blob.where("key LIKE ?", "%link-preview-%").exists?
  end

  test "does not fetch an image when the page has none" do
    message = create_message(%(<div>https://example.com/post</div>))

    perform_job(message, result: PREVIEW.merge(image_url: nil))

    assert_empty @image_requests
    assert_not message.reload.link_preview.thumbnail.attached?
  end

  test "purges the thumbnail with the preview" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message, image: [ png(50, 50), "image/png" ])
    blob = message.reload.link_preview.thumbnail.blob

    message.update!(content: %(<div>No more links</div>))
    perform_enqueued_jobs(only: ActiveStorage::PurgeJob) { perform_job(message) }

    assert_nil message.reload.link_preview
    assert_not ActiveStorage::Blob.exists?(blob.id)
  end

  test "drops the old thumbnail when an edit changes the link" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message, image: [ png(50, 50), "image/png" ])
    old_blob = message.reload.link_preview.thumbnail.blob

    message.update!(content: %(<div>https://example.com/new</div>))
    perform_enqueued_jobs(only: ActiveStorage::PurgeJob) do
      perform_job(message, result: PREVIEW.merge(url: "https://example.com/new", image_url: nil))
    end

    assert_not message.reload.link_preview.thumbnail.attached?
    assert_not ActiveStorage::Blob.exists?(old_blob.id)
  end

  test "deleting the message removes its preview and thumbnail" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message, image: [ png(50, 50), "image/png" ])
    blob = message.reload.link_preview.thumbnail.blob

    perform_enqueued_jobs(only: ActiveStorage::PurgeJob) do
      MessageDeletionService.delete(message: message, user: @user, organization: @organization)
    end

    assert_nil message.reload.link_preview
    assert_not ActiveStorage::Blob.exists?(blob.id)
  end

  test "creating a message with a link enqueues the job" do
    assert_enqueued_with(job: LinkPreviewJob) do
      MessageCreationService.create(
        params: { content: %(<div>https://example.com/post</div>) },
        user: @user, channel: @channel, organization: @organization
      )
    end
  end

  test "creating a message without a link enqueues nothing" do
    assert_no_enqueued_jobs(only: LinkPreviewJob) do
      MessageCreationService.create(
        params: { content: %(<div>Just words</div>) },
        user: @user, channel: @channel, organization: @organization
      )
    end
  end

  test "a thread reply with a link enqueues the job" do
    root = create_message(%(<div>Root</div>))

    assert_enqueued_with(job: LinkPreviewJob) do
      ThreadReplyService.create(
        message: Message.new(content: %(<div>https://example.com/post</div>)),
        user: @user, channel: @channel, root_message: root, organization: @organization
      )
    end
  end

  test "the message JSON includes the preview" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)

    json = MessagePresenter.present(message.reload, organization: @organization)

    assert_equal "A post", json[:link_preview][:title]
  end

  test "the message JSON hides the preview while the organization has previews off" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)
    @organization.update!(link_previews_enabled: false)

    json = MessagePresenter.present(message.reload, organization: @organization)

    assert_nil json[:link_preview]
    assert message.link_preview, "hidden, not deleted"
  end

  test "fetches nothing while the organization has previews off" do
    @organization.update!(link_previews_enabled: false)
    message = create_message(%(<div>https://example.com/post</div>))

    broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_empty broadcasts
    assert_nil message.reload.link_preview
  end

  test "creating a message with a link enqueues nothing while the organization has previews off" do
    @organization.update!(link_previews_enabled: false)

    assert_no_enqueued_jobs(only: LinkPreviewJob) do
      MessageCreationService.create(
        params: { content: %(<div>https://example.com/post</div>) },
        user: @user, channel: @channel, organization: @organization
      )
    end
  end

  test "with previews off, an edit that changes the link drops the old preview without fetching" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)
    @organization.update!(link_previews_enabled: false)

    message.update!(content: %(<div>https://example.com/new</div>))
    _broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_nil message.reload.link_preview
  end

  test "removing the preview drops it and its thumbnail and broadcasts the card's removal" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message, image: [ png(300, 200), "image/png" ])
    blob = message.reload.link_preview.thumbnail.blob

    broadcasts = []
    NotificationBroadcaster.stub(:deliver_to_users, ->(users:, payload:) { broadcasts << [ users.to_a, payload ] }) do
      perform_enqueued_jobs(only: ActiveStorage::PurgeJob) { assert message.remove_link_preview! }
    end

    message.reload
    assert_nil message.link_preview
    assert_equal "https://example.com/post", message.link_preview_removed_url
    assert_not message.edited?, "not an edit"
    assert_not ActiveStorage::Blob.exists?(blob.id)
    payload = broadcasts.sole.last
    assert_equal "link_preview", payload[:type]
    assert_equal message.id, payload[:message_id]
    assert_nil payload[:link_preview]
    assert_not message.remove_link_preview!, "nothing left to remove"
  end

  test "an edit that keeps a removed link does not unfurl it again" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)
    NotificationBroadcaster.stub(:deliver_to_users, ->(**) { }) { message.remove_link_preview! }

    message.update!(content: %(<div>Edited, still https://example.com/post</div>))
    broadcasts, fetched = perform_job(message)

    assert_empty fetched
    assert_empty broadcasts
    assert_nil message.reload.link_preview
  end

  test "an edit to another link after a removal gets its preview" do
    message = create_message(%(<div>https://example.com/post</div>))
    perform_job(message)
    NotificationBroadcaster.stub(:deliver_to_users, ->(**) { }) { message.remove_link_preview! }

    message.update!(content: %(<div>https://example.com/new</div>))
    _broadcasts, fetched = perform_job(message, result: PREVIEW.merge(url: "https://example.com/new", title: "New"))

    assert_equal [ "https://example.com/new" ], fetched
    assert_equal "New", message.reload.link_preview.title
  end

  test "a removal while the page is being fetched wins" do
    message = create_message(%(<div>https://example.com/post</div>))
    fetch = lambda do |_url|
      message.update_columns(link_preview_removed_url: "https://example.com/post")
      PREVIEW
    end

    LinkPreviewFetcher.stub(:fetch, fetch) do
      NotificationBroadcaster.stub(:deliver_to_users, ->(**) { flunk "nothing to broadcast" }) do
        LinkPreviewJob.perform_now(Message.find(message.id))
      end
    end

    assert_nil message.reload.link_preview
  end
end
