require "test_helper"

# Every night DeleteExpiredMessagesJob soft-deletes the messages
# older than an organization's retention period, with their reactions, saved
# entries and files. Pinned messages stay, other organizations are untouched,
# and an organization without a retention period keeps everything.
class DeleteExpiredMessagesJobTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("retention-owner@example.com", "Retention Owner")
    @member = create_user("retention-member@example.com", "Retention Member")
    @organization = create_organization("Retention Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = Channel.create!(name: "retention", organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @other_organization = create_organization("Retention Other Org")
    @other_channel = Channel.create!(name: "retention-other", organization: @other_organization, created_by: @user)
  end

  def post_message(channel, text, at:, root: nil)
    Message.create!(user: @user, channel: channel, content: "<div>#{text}</div>", thread_root: root,
      created_at: at, updated_at: at)
  end

  test "deletes only unpinned messages older than the period, in this organization" do
    @organization.update!(message_retention_days: 30)
    old = post_message(@channel, "old", at: 31.days.ago)
    old_reply = post_message(@channel, "old reply", at: 31.days.ago, root: old)
    recent = post_message(@channel, "recent", at: 29.days.ago)
    pinned = post_message(@channel, "pinned", at: 100.days.ago)
    Pin.create!(message: pinned, channel: @channel, pinned_by: @member)
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    old_dm = post_message(dm, "old dm", at: 40.days.ago)
    elsewhere = post_message(@other_channel, "elsewhere", at: 400.days.ago)

    DeleteExpiredMessagesJob.perform_now

    assert old.reload.deleted?
    assert old_reply.reload.deleted?
    assert old_dm.reload.deleted?
    assert_not recent.reload.deleted?
    assert_not pinned.reload.deleted?
    assert pinned.pin.present?
    assert_not elsewhere.reload.deleted?
  end

  test "removes reactions and saved entries of the deleted messages, and keeps those of the rest" do
    @organization.update!(message_retention_days: 90)
    old = post_message(@channel, "old", at: 91.days.ago)
    recent = post_message(@channel, "recent", at: 1.day.ago)
    [ old, recent ].each do |message|
      message.reactions.create!(user: @member, emoji: "👍")
      message.saved_messages.create!(user: @member)
    end

    DeleteExpiredMessagesJob.perform_now

    assert_empty old.reactions.reload
    assert_empty old.saved_messages.reload
    assert_equal 1, recent.reactions.count
    assert_equal 1, recent.saved_messages.count
  end

  test "removes the link previews of the deleted messages, with their thumbnails" do
    @organization.update!(message_retention_days: 90)
    old = post_message(@channel, "old https://example.com/a", at: 91.days.ago)
    recent = post_message(@channel, "recent https://example.com/b", at: 1.day.ago)
    blobs = [ old, recent ].map do |message|
      preview = message.create_link_preview!(url: "https://example.com/", title: "Example", fetched_at: Time.current)
      preview.thumbnail.attach(io: StringIO.new(+"webp"), filename: "thumbnail.webp", content_type: "image/webp")
      preview.thumbnail.blob
    end

    perform_enqueued_jobs(only: ActiveStorage::PurgeJob) { DeleteExpiredMessagesJob.perform_now }

    assert_nil old.reload.link_preview
    assert_not ActiveStorage::Blob.exists?(blobs.first.id)
    assert recent.reload.link_preview.thumbnail.attached?
  end

  test "keeps everything in an organization without a retention period" do
    assert_nil @organization.message_retention_days
    ancient = post_message(@channel, "ancient", at: 10.years.ago)
    ancient.reactions.create!(user: @member, emoji: "👍")

    assert_no_enqueued_jobs do
      DeleteExpiredMessagesJob.perform_now
    end

    assert_not ancient.reload.deleted?
    assert_equal 1, ancient.reactions.count
  end

  test "is idempotent: a second run changes nothing" do
    @organization.update!(message_retention_days: 365)
    old = post_message(@channel, "old", at: 366.days.ago)

    DeleteExpiredMessagesJob.perform_now
    deleted_at = old.reload.deleted_at
    assert deleted_at

    travel 1.day do
      DeleteExpiredMessagesJob.perform_now
    end
    assert_equal deleted_at, old.reload.deleted_at
  end

  test "works through more messages than one batch" do
    @organization.update!(message_retention_days: 30)
    messages = 5.times.map { |i| post_message(@channel, "old #{i}", at: 31.days.ago) }

    DeleteExpiredMessagesJob.perform_now(batch_size: 2)

    assert messages.all? { |message| message.reload.deleted? }
  end

  test "takes the deleted messages off the unread badges that counted them, and sends unread_counts" do
    @organization.update!(message_retention_days: 30)
    membership = @channel.channel_memberships.find_by!(user: @member)
    membership.update!(last_read_at: 100.days.ago, unread_count: 0)
    root = post_message(@channel, "question", at: 40.days.ago)
    reply = ->(user, text, at) {
      travel_to(at) do
        ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: user,
          channel: @channel, root_message: root, organization: @organization).message
      end
    }
    reply.call(@member, "my answer", 38.days.ago)
    old_reply = reply.call(@user, "old answer <span>@Retention Member</span>", 35.days.ago)
    post_message(@channel, "old", at: 31.days.ago)
    recent = post_message(@channel, "recent", at: 1.day.ago)
    participation = ThreadParticipation.find_by!(user: @member, root_message: root)
    assert_equal [ 4, 1 ], [ membership.reload.unread_count, participation.unread_count ]

    DeleteExpiredMessagesJob.perform_now

    assert old_reply.reload.deleted?
    assert_equal [ 1, 0 ], [ membership.reload.unread_count, participation.reload.unread_count ]
    sent = broadcasts(NotificationsChannel.broadcasting_for(@member)).map { |data| JSON.parse(data) }
    assert_equal 1, sent.select { |data| data["type"] == "unread_counts" }.last.dig("counts", @channel.id.to_s)

    log_in_as @member
    get "/api/v1/unreads", as: :json
    group = response.parsed_body["groups"].find { |g| g["id"] == @channel.id }
    assert_equal [ recent.id ], group["messages"].map { |m| m["id"] }
  end

  test "purges the files of deleted messages, and only enqueues purges for messages with files" do
    @organization.update!(message_retention_days: 30)
    log_in_as @user
    post "/organizations/#{@organization.id}/files", params: { file: fixture_file_upload("avatar.png", "image/png") }
    assert_response :created
    upload = response.parsed_body
    blob = ActiveStorage::Blob.find(upload["blob_id"])
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: trix_html(upload) } }, as: :json
    assert_response :success
    with_file = @channel.messages.find(response.parsed_body.dig("message", "id"))
    with_file.update_columns(created_at: 31.days.ago)
    post_message(@channel, "text only", at: 31.days.ago)

    assert_enqueued_jobs 1, only: PurgeMessageAttachmentsJob do
      DeleteExpiredMessagesJob.perform_now
    end
    perform_enqueued_jobs only: PurgeMessageAttachmentsJob

    assert with_file.reload.deleted?
    assert_empty with_file.content.embeds
    assert_not ActiveStorage::Blob.exists?(blob.id)
  end

  private

  # What Trix puts in the composer's hidden input once the upload has finished
  def trix_html(upload)
    attachment = { sgid: upload["sgid"], contentType: upload["content_type"], filename: upload["filename"],
      filesize: upload["byte_size"], url: upload["url"], href: upload["url"] }
    %(<div>see this<figure data-trix-attachment="#{ERB::Util.html_escape(attachment.to_json)}" ) +
      %(data-trix-content-type="image/png" class="attachment attachment--preview"><img src="#{upload["url"]}"></figure></div>)
  end
end
