require "test_helper"

# PCORE-719: a long press on a reaction lists who reacted, with photos, and
# the quick reactions are the emoji the person reacted with or picked last,
# kept on the account so every device shows the same ones
class ReactionUsersAndRecentEmojiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("reaction-users-owner@example.com", "Ada Owner")
    @member = create_user("reaction-users-member@example.com", "Bo Member")
    @visitor = create_user("reaction-users-visitor@example.com", "Cy Visitor")
    @organization = create_organization("Reaction Users Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @visitor, organization: @organization, role: "member")
    @channel = create_channel("reaction-users-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Hello</div>")
  end

  def react(emoji, **extra)
    post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", params: { emoji: emoji, **extra }, as: :json
  end

  test "reacting puts the emoji first in the person's recent emoji, removing it doesn't" do
    log_in_as @member
    react("👍")
    react("🎉")
    assert_response :success
    assert_equal [ "🎉", "👍" ], @member.reload.recent_emoji

    react("👍")
    assert_equal "removed", response.parsed_body["action"]
    assert_equal [ "🎉", "👍" ], @member.reload.recent_emoji

    get "/api/v1/users/current", as: :json
    assert_equal [ "🎉", "👍" ], response.parsed_body.dig("user", "recent_emoji")
  end

  test "an emoji picked in the composer goes first too" do
    log_in_as @member
    react("👍")

    post "/api/v1/users/current/recent_emoji", params: { emoji: "🙌" }, as: :json

    assert_response :success
    assert_equal [ "🙌", "👍" ], response.parsed_body["recent_emoji"]
    assert_equal [ "🙌", "👍" ], @member.reload.recent_emoji
  end

  test "the recent list is capped at twenty and refuses text" do
    log_in_as @member
    25.times { |i| post "/api/v1/users/current/recent_emoji", params: { emoji: ":e#{i}:" }, as: :json }
    assert_equal 20, @member.reload.recent_emoji.size
    assert_equal ":e24:", @member.recent_emoji.first

    post "/api/v1/users/current/recent_emoji", params: { emoji: "a long message, not an emoji " * 5 }, as: :json
    assert_response :unprocessable_entity
    post "/api/v1/users/current/recent_emoji", params: { emoji: "" }, as: :json
    assert_response :unprocessable_entity
    assert_equal ":e24:", @member.reload.recent_emoji.first
  end

  test "recording needs a login" do
    post "/api/v1/users/current/recent_emoji", params: { emoji: "👍" }, as: :json
    assert_response :unauthorized
  end

  test "who reacted lists everyone by emoji, in the order they reacted, with photos" do
    @member.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png", key: "users/#{@member.id}/photos/avatar.png")
    Reaction.create!(message: @message, user: @member, emoji: "👍")
    Reaction.create!(message: @message, user: @user, emoji: "👍")
    Reaction.create!(message: @message, user: @user, emoji: "🎉")

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", as: :json

    assert_response :success
    reactions = response.parsed_body["reactions"]
    assert_equal [ "👍", "🎉" ], reactions.map { |r| r["emoji"] }
    thumbs = reactions.first["users"]
    assert_equal [ "Bo Member", "Ada Owner" ], thumbs.map { |u| u["name"] }
    assert thumbs.first["photo_url"].present?
    assert_nil thumbs.second["photo_url"]
  end

  test "who reacted is readable wherever the channel is, members only otherwise" do
    Reaction.create!(message: @message, user: @member, emoji: "👍")

    # A public channel previewed before joining
    log_in_as @visitor
    get "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", as: :json
    assert_response :success
    assert_equal [ "Bo Member" ], response.parsed_body["reactions"].first["users"].map { |u| u["name"] }

    # A private one stays members only
    @channel.private_channel!
    log_in_as @visitor
    get "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", as: :json
    assert_response :not_found
  end

  test "who reacted 404s for a deleted message" do
    Reaction.create!(message: @message, user: @member, emoji: "👍")
    @message.update!(deleted_at: Time.current)

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", as: :json
    assert_response :not_found
  end
end
