require "test_helper"

# The channel lists say when each channel's last message was posted, for the
# sidebar's "By recent activity" order (PCORE-872)
class ChannelLastMessageAtApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("last-message-me@example.com", "Last Me")
    @other = create_user("last-message-other@example.com", "Last Other")
    @organization = create_organization("Last Message Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @quiet = create_channel("last-message-quiet")
    @busy = create_channel("last-message-busy")
    [ @quiet, @busy ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }
    log_in_as @user
  end

  def listed(path)
    get path, as: :json
    assert_response :success
    response.parsed_body["channels"].to_h { |c| [ c["id"], c["last_message_at"] ] }
  end

  test "channels and DMs carry their last message time, null before the first" do
    posted_at = Time.zone.parse("2026-12-29 10:15:00")
    travel_to(posted_at) { Message.create!(user: @user, channel: @busy, content: "<div>Hi</div>") }
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    travel_to(posted_at + 1.minute) { Message.create!(user: @other, channel: dm, content: "<div>Hey</div>") }

    channels = listed("/api/v1/channels")
    assert_equal posted_at.iso8601, channels[@busy.id]
    assert channels.key?(@quiet.id)
    assert_nil channels[@quiet.id]

    assert_equal (posted_at + 1.minute).iso8601, listed("/api/v1/channels/direct_messages")[dm.id]
  end
end
