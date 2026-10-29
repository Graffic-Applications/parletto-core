require "test_helper"

# PCORE-257: other people's emails go to organization owners only, as in
# Settings → Members. A member gets names from the New DM picker, the channel
# members list and DM channels, and no message author carries an email.
class MemberEmailPrivacyTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("email-privacy-owner@example.com", "Olive Owner")
    @organization = create_organization("Email Privacy Org")
    @member = create_user("email-privacy-member@example.com", "Mia Member")
    @colleague = create_user("email-privacy-colleague@example.com", "Carl Colleague")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @channel = create_channel("email-privacy-room")
    [ @user, @member, @colleague ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    [ @user, @colleague ].each do |author|
      MessageCreationService.create(params: { content: "<div>Hi from #{author.name}</div>" }, user: author,
        channel: @channel, organization: @organization)
    end
  end

  def other_emails(viewer)
    [ @user, @member, @colleague ].reject { |u| u == viewer }.map(&:email)
  end

  def assert_no_other_emails(viewer)
    other_emails(viewer).each { |email| assert_not_includes response.body, email }
  end

  def json_get(path)
    get path, as: :json
    assert_response :success
    response.parsed_body
  end

  def open_dm_with(*users)
    post "/api/v1/channels/create_dm", params: { member_ids: users.map(&:id) }, as: :json
    assert_response :success
    response.parsed_body["channel_id"]
  end

  test "a member's New DM picker lists names without emails" do
    log_in_as @member
    body = json_get("/api/v1/channels/dm_members")

    assert_equal [ "Carl Colleague", "Olive Owner" ], body.map { |m| m["name"] }
    body.each { |member| assert_not member.key?("email"), member.inspect }
    assert_no_other_emails(@member)
  end

  test "a member's message list has no author emails" do
    log_in_as @member
    body = json_get("/api/v1/channels/#{@channel.id}/messages")

    assert_equal [ "Carl Colleague", "Olive Owner" ], body["messages"].map { |m| m.dig("user", "name") }.sort
    body["messages"].each { |message| assert_not message["user"].key?("email"), message.inspect }
    assert_no_other_emails(@member)
  end

  test "a member's channel page, members list and DM have no other emails" do
    log_in_as @member
    json_get("/api/v1/channels/#{@channel.id}")
    assert_no_other_emails(@member)

    body = json_get("/api/v1/channels/#{@channel.id}/members")
    assert_equal [ "Carl Colleague", "Olive Owner" ], body.map { |m| m["name"] }
    assert_no_other_emails(@member)

    dm_id = open_dm_with(@colleague)
    body = json_get("/api/v1/channels/#{dm_id}")
    assert_equal [ "Carl Colleague" ], body.dig("channel", "members").map { |m| m["name"] }
    assert_no_other_emails(@member)
  end

  test "a member still gets their own email from users/current" do
    log_in_as @member
    body = json_get("/api/v1/users/current")

    assert_equal @member.email, body.dig("user", "email")
  end

  test "an owner gets emails in the New DM picker, channel members and DMs, as in Settings → Members" do
    log_in_as @user
    body = json_get("/api/v1/channels/dm_members")
    assert_equal [ @colleague.email, @member.email ], body.map { |m| m["email"] }

    body = json_get("/api/v1/channels/#{@channel.id}/members")
    assert_equal [ @colleague.email, @member.email ], body.map { |m| m["email"] }

    dm_id = open_dm_with(@member)
    body = json_get("/api/v1/channels/#{dm_id}")
    assert_equal [ @member.email ], body.dig("channel", "members").map { |m| m["email"] }
  end

  test "an owner's message list has no author emails either" do
    log_in_as @user
    body = json_get("/api/v1/channels/#{@channel.id}/messages")

    body["messages"].each { |message| assert_not message["user"].key?("email"), message.inspect }
  end
end
