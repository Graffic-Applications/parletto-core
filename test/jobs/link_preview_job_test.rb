require "test_helper"

# LinkPreviewFetcher is stubbed, so no HTTP happens here.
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

  # Runs the job with the fetcher stubbed and returns [broadcasts, fetched URLs].
  def perform_job(message, result: PREVIEW)
    broadcasts = []
    fetched = []
    fetch = ->(url) { fetched << url; result }
    deliver = ->(users:, payload:) { broadcasts << [ users.to_a, payload ] }

    LinkPreviewFetcher.stub(:fetch, fetch) do
      NotificationBroadcaster.stub(:deliver_to_users, deliver) do
        LinkPreviewJob.perform_now(message)
      end
    end
    [ broadcasts, fetched ]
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
end
