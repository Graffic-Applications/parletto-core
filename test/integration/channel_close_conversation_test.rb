require "test_helper"

# "Close conversation" on a DM (PCORE-827): POST /api/v1/channels/:id/close
# takes it off the current user's sidebar (GET direct_messages) until a
# message arrives in it or they open it again (POST visit). They stay in
# it, with its history and unread count. Channels have Leave instead.
class ChannelCloseConversationTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("close-dm-me@example.com", "Close Me")
    @other = create_user("close-dm-other@example.com", "Close Other")
    @third = create_user("close-dm-third@example.com", "Close Third")
    @organization = create_organization("Close Dm Org")
    [ @other, @third ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @dm = create_dm(@user, @other)
    log_in_as @user
  end

  def create_dm(*users)
    dm = Channel.create!(organization: @organization, created_by: users.first, kind: :dm, name: "close-dm-#{users.map(&:id).join('-')}")
    @created_objects << dm
    users.each { |user| ChannelMembership.create!(user: user, channel: dm) }
    dm
  end

  def close(channel)
    post "/api/v1/channels/#{channel.id}/close", as: :json
  end

  def listed_dm_ids
    get "/api/v1/channels/direct_messages", as: :json
    assert_response :success
    response.parsed_body["channels"].map { |c| c["id"] }
  end

  def membership(user, channel = @dm)
    user.channel_memberships.find_by(channel: channel)
  end

  def conversation_closed_events(user)
    broadcasts(NotificationsChannel.broadcasting_for(user)).map { |data| JSON.parse(data) }
      .select { |data| data["type"] == "conversation_closed" }
  end

  test "closing a DM takes it off the user's sidebar only, keeping membership and unread" do
    Message.create!(channel: @dm, user: @other, content: "Hello there")
    assert_equal 1, membership(@user).unread_count
    assert_includes listed_dm_ids, @dm.id

    close(@dm)

    assert_response :success
    assert_equal({ "success" => true, "closed" => true }, response.parsed_body)
    assert_not_includes listed_dm_ids, @dm.id
    assert_not_nil membership(@user).closed_at
    assert_equal 1, membership(@user).unread_count
    assert_nil membership(@other).closed_at
    # Still a member: it opens, with its history
    get "/api/v1/channels/#{@dm.id}/messages", as: :json
    assert_response :success
    assert_equal 1, response.parsed_body["messages"].size
    # The user's other tabs drop it
    assert_equal [ { "type" => "conversation_closed", "channel_id" => @dm.id, "organization_id" => @organization.id, "closed" => true } ],
      conversation_closed_events(@user)

    # The other person still lists it
    log_in_as @other
    assert_includes listed_dm_ids, @dm.id
  end

  test "a starred or filed DM is closed too, and keeps its place for when it comes back" do
    membership(@user).update!(starred_at: Time.current)

    close(@dm)

    assert_not_includes listed_dm_ids, @dm.id
    Message.create!(channel: @dm, user: @other, content: "Back")
    assert_includes listed_dm_ids, @dm.id
    assert_not_nil membership(@user).starred_at
  end

  test "a new message in it reopens it, for everyone who closed it, and tells their tabs" do
    close(@dm)
    other_membership = membership(@other)
    other_membership.update!(closed_at: Time.current)

    Message.create!(channel: @dm, user: @other, content: "Are you there?")

    assert_nil membership(@user).closed_at
    # The author's own message reopens it for them too
    assert_nil other_membership.reload.closed_at
    assert_includes listed_dm_ids, @dm.id
    assert_equal [ true, false ], conversation_closed_events(@user).map { |event| event["closed"] }
  end

  test "a thread reply in it reopens it" do
    root = Message.create!(channel: @dm, user: @user, content: "Root")
    close(@dm)

    log_in_as @other
    post "/api/v1/channels/#{@dm.id}/messages/#{root.id}/replies", params: { message: { content: "A reply" } }, as: :json
    assert_response :success

    assert_nil membership(@user).closed_at
  end

  test "a system line doesn't reopen it" do
    close(@dm)

    Message.create!(channel: @dm, user: @other, content: "Bo joined", kind: "system_join")

    assert_not_nil membership(@user).closed_at
  end

  test "a message from someone the user blocked doesn't reopen it" do
    close(@dm)
    UserBlock.create!(blocker: @user, blocked: @other)

    Message.create!(channel: @dm, user: @other, content: "Hello?")

    assert_not_nil membership(@user).closed_at
  end

  test "opening it again reopens it" do
    close(@dm)

    post "/api/v1/channels/#{@dm.id}/visit", as: :json

    assert_response :no_content
    assert_nil membership(@user).closed_at
    assert_includes listed_dm_ids, @dm.id
    assert_equal [ true, false ], conversation_closed_events(@user).map { |event| event["closed"] }

    # Opening an open DM tells nobody anything
    post "/api/v1/channels/#{@dm.id}/visit", as: :json
    assert_equal 2, conversation_closed_events(@user).size
  end

  test "a group DM and the self-DM can be closed" do
    group = create_dm(@user, @other, @third)
    self_dm = create_dm(@user)
    self_dm.update_column(:self_dm_user_id, @user.id)

    close(group)
    assert_response :success
    close(self_dm)
    assert_response :success

    listed = listed_dm_ids
    assert_not_includes listed, group.id
    assert_not_includes listed, self_dm.id
    assert_nil membership(@other, group).closed_at
  end

  test "closing a closed DM keeps the first close" do
    close(@dm)
    closed_at = membership(@user).closed_at

    travel 1.minute do
      close(@dm)
    end

    assert_response :success
    assert_equal closed_at, membership(@user).closed_at
    assert_equal 1, conversation_closed_events(@user).size
  end

  test "closing a channel is a 422; a DM the user isn't in is a 404" do
    channel = create_channel("close-dm-room")
    ChannelMembership.create!(user: @user, channel: channel)

    close(channel)

    assert_response :unprocessable_entity
    assert_nil membership(@user, channel).closed_at

    others = create_dm(@other, @third)
    close(others)

    assert_response :not_found
    assert_nil membership(@other, others).closed_at
  end

  test "closing a recent DM doesn't bring up an older one in its place" do
    older = (1..5).map do |i|
      dm = create_dm(@user, create_user("close-dm-older-#{i}@example.com", "Older #{i}").tap { |u|
        OrganizationMembership.create!(user: u, organization: @organization, role: "member")
      })
      dm.update_column(:last_message_at, i.hours.ago)
      dm
    end
    @dm.update_column(:last_message_at, Time.current)
    assert_equal [ @dm.id, *older.first(4).map(&:id) ], listed_dm_ids

    close(@dm)

    assert_equal older.first(4).map(&:id), listed_dm_ids
  end
end
