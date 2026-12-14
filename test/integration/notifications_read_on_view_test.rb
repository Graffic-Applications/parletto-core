require "test_helper"

# PCORE-617: viewing what a notification is about, by any route, closes it.
# Reading a thread (POST .../messages/:id/mark_read, which the thread panel
# sends however the thread was opened) or a whole organization ("Mark all
# read") sends "notifications_read" to every tab and device of the reader,
# scoped to that thread or organization and bounded by the newest message
# then, so notificationDismissal.ts closes those notifications and leaves
# the rest. Reading a channel sends it over the cable
# (NotificationsChannelTest).
class NotificationsReadOnViewTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("read-on-view-owner@example.com", "Rhea Reader")
    @organization = create_organization("Read On View Org")
    @author = create_user("read-on-view-author@example.com", "Abe Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("read-on-view-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }
    log_in_as @user
  end

  def post_in(text, root: nil)
    message = Message.new(content: "<div>#{text}</div>")
    if root
      result = ThreadReplyService.create(message: message, user: @author, channel: @channel,
        root_message: root, organization: @organization)
      assert result.success, result.errors.inspect
      message
    else
      MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: @author, channel: @channel,
        organization: @organization).tap { |created| assert created.persisted? }
    end
  end

  def reads_sent(&block)
    capture_broadcasts(NotificationsChannel.broadcasting_for(@user), &block)
      .select { |payload| payload["type"] == "notifications_read" }
  end

  test "reading a thread closes that thread's notifications, up to its newest reply" do
    root = post_in("Who has the deploy?")
    reply = post_in("@Rhea Reader can you take it?", root: root)
    other_root = post_in("Lunch?")
    post_in("Tacos", root: other_root)

    reads = reads_sent { post mark_read_api_v1_channel_message_path(@channel, root), as: :json }

    assert_response :success
    assert_equal [ { "type" => "notifications_read", "organization_id" => @organization.id, "channel_id" => @channel.id,
                     "root_message_id" => root.id, "up_to_message_id" => Message.maximum(:id) } ], reads
    assert_operator reads.first["up_to_message_id"], :>=, reply.id
    # The other thread is still unread, and its notifications aren't in scope
    assert_operator ThreadParticipation.find_by!(user: @user, root_message: other_root).unread_count, :>, 0
  end

  test "opening a thread from one of its replies reads the whole thread" do
    root = post_in("Release notes")
    reply = post_in("Draft is up", root: root)

    reads = reads_sent { post mark_read_api_v1_channel_message_path(@channel, reply), as: :json }

    assert_equal root.id, reads.sole["root_message_id"]
  end

  test "Mark all read closes the organization's notifications" do
    post_in("Standup in 5")

    reads = reads_sent { post mark_all_read_api_v1_organization_path(@organization), as: :json }

    assert_response :no_content
    assert_equal [ { "type" => "notifications_read", "organization_id" => @organization.id,
                     "up_to_message_id" => Message.maximum(:id) } ], reads
  end

  test "marking a message unread closes nothing" do
    message = post_in("Read me later")

    reads = reads_sent { post mark_unread_api_v1_channel_message_path(@channel, message), as: :json }

    assert_response :success
    assert_empty reads
  end

  test "another user's read doesn't reach this user" do
    root = post_in("Mine to read")
    log_in_as @author

    reads = reads_sent { post mark_read_api_v1_channel_message_path(@channel, root), as: :json }

    assert_empty reads
  end
end
