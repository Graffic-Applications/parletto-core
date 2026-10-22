require "test_helper"

class MentionsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("mentions-api-user@example.com", "Mention Target")
    @other = create_user("mentions-api-other@example.com", "Mention Author")
    @organization = create_organization("Mentions Org A")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("mentions-a")
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as @user

    @org_b = Organization.create!(name: "Mentions Org B")
    OrganizationMembership.create!(user: @user, organization: @org_b, role: "member")
    @channel_b = Channel.create!(name: "mentions-b", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_b)
  end

  def mention_in(channel, text)
    message = Message.create!(user: @other, channel: channel, content: "<div>#{text}</div>")
    Mention.create!(message: message, user: @user)
    message
  end

  def mentioned_message_ids
    get "/api/v1/mentions", as: :json
    assert_response :success
    response.parsed_body["mentions"].map { |m| m["message_id"] }
  end

  test "requires login" do
    delete session_path
    get "/api/v1/mentions", as: :json
    assert_not_equal 200, response.status
  end

  test "lists only mentions from the current organization" do
    in_a = mention_in(@channel, "Hey Mention Target, from A")
    in_b = mention_in(@channel_b, "Hey Mention Target, from B")

    assert_equal [ in_a.id ], mentioned_message_ids

    get organization_organization_root_path(@org_b)
    assert_equal [ in_b.id ], mentioned_message_ids
  end

  test "hides mentions from deleted messages and from channels left, archived or deleted" do
    visible = mention_in(@channel, "Still here")
    mention_in(@channel, "Gone").update_columns(deleted_at: Time.current)
    mention_in(create_channel("mentions-left"), "Not a member")

    archived = create_channel("mentions-archived")
    ChannelMembership.create!(user: @user, channel: archived)
    mention_in(archived, "Archived")
    archived.update_columns(archived_at: Time.current)

    removed = create_channel("mentions-removed")
    ChannelMembership.create!(user: @user, channel: removed)
    mention_in(removed, "Deleted channel")
    removed.update_columns(deleted_at: Time.current)

    assert_equal [ visible.id ], mentioned_message_ids
  end
end
