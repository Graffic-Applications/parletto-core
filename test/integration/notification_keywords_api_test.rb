require "test_helper"

# PCORE-253: /api/v1/notification_keywords lists, adds and removes the current
# user's keywords, and a message with one of them reaches the user like an
# @mention: in Your Mentions and as a "mention" notification.
class NotificationKeywordsApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("nk-api-me@example.com", "Keyword Me")
    @other = create_user("nk-api-other@example.com", "Keyword Other")
    @organization = create_organization("Notification Keywords Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("nk-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
  end

  def add_keyword(keyword)
    post "/api/v1/notification_keywords", params: { notification_keyword: { keyword: keyword } }, as: :json
  end

  def mentioned_message_ids
    get "/api/v1/mentions", as: :json
    response.parsed_body["mentions"].map { |m| m["message_id"] }
  end

  test "requires login" do
    get "/api/v1/notification_keywords", as: :json
    assert_response :unauthorized
  end

  test "add, list and remove keywords; the current user lists them too" do
    log_in_as @user
    add_keyword("  Deploy ")
    assert_response :created
    deploy = response.parsed_body["notification_keyword"]
    assert_equal "deploy", deploy["keyword"]
    add_keyword("Kim")

    get "/api/v1/notification_keywords", as: :json
    assert_equal %w[deploy kim], response.parsed_body["notification_keywords"].map { |k| k["keyword"] }
    get "/api/v1/users/current", as: :json
    assert_equal %w[deploy kim], response.parsed_body["user"]["notification_keywords"]

    delete "/api/v1/notification_keywords/#{deploy['id']}", as: :json
    assert_response :success
    assert_equal [ "kim" ], @user.notification_keywords.pluck(:keyword)
  end

  test "a duplicate or a 21st keyword is refused with the reason" do
    log_in_as @user
    add_keyword("deploy")
    add_keyword("DEPLOY")
    assert_response :unprocessable_entity
    assert_equal [ "Keyword has already been taken" ], response.parsed_body["errors"]

    19.times { |i| @user.notification_keywords.create!(keyword: "word#{i}") }
    add_keyword("extra")
    assert_response :unprocessable_entity
    assert_equal [ "You can have up to 20 keywords" ], response.parsed_body["errors"]
  end

  test "another user's keyword is a 404" do
    theirs = @other.notification_keywords.create!(keyword: "theirs")
    log_in_as @user

    delete "/api/v1/notification_keywords/#{theirs.id}", as: :json
    assert_response :not_found
    assert NotificationKeyword.exists?(theirs.id)
  end

  test "a message with the keyword raises the user's mentions and notifies them as a mention" do
    @user.notification_keywords.create!(keyword: "deploy")
    log_in_as @other

    assert_broadcasts(NotificationsChannel.broadcasting_for(@user), 2) do
      post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>Deploy is done</div>" } }, as: :json
    end
    assert_response :success
    message_id = response.parsed_body.dig("message", "id") || Message.last.id
    notification = broadcasts(NotificationsChannel.broadcasting_for(@user)).map { |b| JSON.parse(b) }.find { |b| b["type"] == "mention" }
    assert notification, "a mention notification"
    assert_equal @channel.id, notification["channel_id"]

    delete session_path
    log_in_as @user
    assert_equal [ message_id ], mentioned_message_ids
    assert_equal 1, @channel.channel_memberships.find_by(user: @user).unread_count
  end
end
