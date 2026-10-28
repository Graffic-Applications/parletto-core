require "test_helper"
require "minitest/mock"

# PCORE-225: "Mark unread" on a message moves the user's read point in that
# channel back to just before it, and sends the new counts to their tabs.
class Api::V1::MessageMarkUnreadApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("mark-unread-user@example.com", "Reader")
    @organization = create_organization("Mark Unread Org")
    @other = create_user("mark-unread-other@example.com", "Other")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @channel = create_channel("mark-unread")
    @membership = @channel.channel_memberships.find_or_create_by!(user: @user)
    @channel.channel_memberships.create!(user: @other)

    @messages = (1..4).map do |i|
      travel_to((5 - i).minutes.ago) { Message.create!(user: @other, channel: @channel, content: "<div>Message #{i}</div>") }
    end
    @membership.reload.mark_as_read!
  end

  def mark_unread(message)
    post "/api/v1/channels/#{@channel.id}/messages/#{message.id}/mark_unread", as: :json
  end

  test "marks the channel unread from a middle message and broadcasts the counts" do
    log_in_as(@user)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      mark_unread(@messages[1])
    end

    assert_response :success
    @membership.reload
    assert_equal 3, @membership.unread_count
    assert_operator @membership.last_read_at, :<, @messages[1].created_at.change(usec: 0)
    assert_operator @membership.last_read_at, :>=, @messages[0].created_at.change(usec: 0)
    assert_equal 3, response.parsed_body["unread_count"]
    assert_equal @membership.last_read_at.iso8601, response.parsed_body["last_read_at"]

    broadcast = broadcasts.sole
    assert_equal @user, broadcast[:user]
    assert_equal "unread_counts", broadcast[:payload][:type]
    assert_equal 3, broadcast[:payload][:counts][@channel.id]
    assert_equal @user.unread_counts_for_organizations, broadcast[:payload][:organization_counts]

    # The other member's read state is untouched
    others = @channel.channel_memberships.find_by(user: @other)
    assert_equal 0, others.unread_count
    assert_nil others.last_read_at
  end

  test "marking it read again clears the count" do
    log_in_as(@user)
    mark_unread(@messages[2])
    assert_equal 2, @membership.reload.unread_count

    @membership.reload.mark_as_read!
    assert_equal 0, @membership.reload.unread_count
  end

  test "a thread reply or a deleted message can't be marked unread" do
    log_in_as(@user)
    reply = Message.create!(user: @other, channel: @channel, content: "<div>reply</div>", thread_root: @messages[0])
    @messages[3].update_columns(deleted_at: Time.current)

    [ reply, @messages[3] ].each do |message|
      mark_unread(message)
      assert_response :not_found
    end
    assert_equal 0, @membership.reload.unread_count
  end

  test "a message from another channel is not found" do
    log_in_as(@user)
    elsewhere = create_channel("elsewhere")
    elsewhere.channel_memberships.find_or_create_by!(user: @user)
    message = Message.create!(user: @other, channel: elsewhere, content: "<div>elsewhere</div>")

    mark_unread(message)

    assert_response :not_found
    assert_equal 0, @membership.reload.unread_count
  end
end
