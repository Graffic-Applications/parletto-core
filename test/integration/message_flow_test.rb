require "test_helper"

class MessageFlowTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-message-flow@example.com", "Test User One")
    @user2 = create_user("test2-message-flow@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership1 = ChannelMembership.create!(user: @user, channel: @channel, unread_count: 0)
    membership2 = ChannelMembership.create!(user: @user2, channel: @channel, unread_count: 0)
    @created_objects << membership1 << membership2
    org_membership = OrganizationMembership.create!(user: @user2, organization: @organization, role: "member")
    @created_objects << org_membership
    log_in_as @user
  end

  test "user creates message and it appears in channel" do
    get channel_path(@channel)
    assert_response :success

    assert_difference "Message.count", 1 do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello world</div>" },
        format: :json
      }
    end

    assert_response :success
    message = Message.where(user: @user, channel: @channel).order(created_at: :desc).first
    @created_objects << message if message
    assert message
    assert_includes message.content.to_s, "Hello world"
  end

  test "user adds reaction to message" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message

    assert_difference "Reaction.count", 1 do
      post reactions_api_v1_channel_message_path(@channel, message), params: {
        emoji: "👍",
        format: :json
      }
    end

    assert_response :success
    reaction = Reaction.find_by(message: message, user: @user, emoji: "👍")
    @created_objects << reaction if reaction
    assert reaction
  end

  test "user edits message" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message

    patch api_v1_channel_message_path(@channel, message), params: {
      message: { content: "<div>Edited</div>" },
      format: :json
    }

    assert_response :success
    message.reload
    assert_includes message.content.to_s, "Edited"
    assert_not_nil message.edited_at
  end

  test "user creates thread reply" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    assert_difference "Message.count", 1 do
      post replies_api_v1_channel_message_path(@channel, root), params: {
        message: { content: "<div>Reply</div>" },
        format: :json
      }
    end

    assert_response :success
    reply = Message.last
    @created_objects << reply
    assert_equal root, reply.thread_root
  end

  test "user mentions another user in message" do
    assert_difference "Mention.count", 1 do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Test User Two</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
    assert message.mentions.exists?(user: @user2)
  end

  test "user cannot edit another user's message" do
    message = Message.create!(
      user: @user2,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message

    patch api_v1_channel_message_path(@channel, message), params: {
      message: { content: "<div>Edited</div>" },
      format: :json
    }

    assert_response :forbidden
    message.reload
    assert_includes message.content.to_s, "Original"
  end

  test "message edit creates edit history" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original message</div>"
    )
    @created_objects << message

    assert_difference "MessageEdit.count", 1 do
      patch api_v1_channel_message_path(@channel, message), params: {
        message: { content: "<div>Edited message</div>" },
        format: :json
      }
    end

    assert_response :success
    edit = MessageEdit.last
    @created_objects << edit if edit
    assert_equal message, edit.message
    assert_includes edit.content.to_s, "Original message"
  end

  test "message edit does not create history if content unchanged" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original message</div>"
    )
    @created_objects << message

    assert_no_difference "MessageEdit.count" do
      patch api_v1_channel_message_path(@channel, message), params: {
        message: { content: "<div>Original message</div>" },
        format: :json
      }
    end

    assert_response :success
  end

  test "message edit re-parses mentions" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message

    assert_difference "Mention.count", 1 do
      patch api_v1_channel_message_path(@channel, message), params: {
        message: { content: "<div>Edited with <span>@Test User Two</span></div>" },
        format: :json
      }
    end

    assert_response :success
    message.reload
    assert message.mentions.exists?(user: @user2)
    mention = Mention.find_by(user: @user2, message: message)
    @created_objects << mention if mention
  end

  test "user cannot create message in channel without access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel

    post api_v1_channel_messages_path(other_channel), params: {
      message: { content: "<div>Test message</div>" },
      format: :json
    }

    assert_response :not_found
  end

  test "message creation with empty content fails validation" do
    post api_v1_channel_messages_path(@channel), params: {
      message: { content: "" },
      format: :json
    }

    assert_response :unprocessable_entity
  end

  # A pending Trix upload serializes as a figure with no sgid/url (GH #12).
  PENDING_UPLOAD_HTML = %(<div>Look</div><figure data-trix-attachment='{"contentType":"image/png","filename":"cat.png","filesize":1234}' data-trix-content-type="image/png"></figure>).freeze

  test "message creation rejects an attachment that has not finished uploading" do
    assert_no_difference "Message.count" do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: PENDING_UPLOAD_HTML },
        format: :json
      }
    end

    assert_response :unprocessable_entity
    assert_match(/hasn't finished uploading/, response.parsed_body["errors"].join)
  end

  test "thread reply rejects an attachment that has not finished uploading" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root message</div>")
    @created_objects << root

    assert_no_difference "Message.count" do
      post replies_api_v1_channel_message_path(@channel, root), params: {
        message: { content: PENDING_UPLOAD_HTML },
        format: :json
      }
    end

    assert_response :unprocessable_entity
    assert_match(/hasn't finished uploading/, response.parsed_body["errors"].join)
  end

  test "message creation auto-creates thread participation" do
    assert_difference "ThreadParticipation.count", 1 do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Test message</div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
    participation = ThreadParticipation.find_by(user: @user, root_message: message)
    @created_objects << participation if participation
    assert_not_nil participation
    assert_not participation.muted
  end

  test "mention auto-adds user to channel" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: other_channel) do |m|
      m.unread_count = 0
    end
    @created_objects << membership

    assert_difference "other_channel.channel_memberships.count", 1 do
      post api_v1_channel_messages_path(other_channel), params: {
        message: { content: "<div>Hello <span>@Test User Two</span></div>" },
        format: :json
      }
    end

    assert other_channel.channel_memberships.exists?(user: @user2)
    membership2 = other_channel.channel_memberships.find_by(user: @user2)
    @created_objects << membership2 if membership2
    message = Message.last
    @created_objects << message if message
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
  end

  test "mention does not duplicate channel membership" do
    assert_no_difference "@channel.channel_memberships.count" do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Test User Two</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
  end

  test "mention auto-creates thread participation for mentioned user" do
    post api_v1_channel_messages_path(@channel), params: {
      message: { content: "<div>Hello <span>@Test User Two</span></div>" },
      format: :json
    }

    message = Message.last
    @created_objects << message if message
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
    participation = ThreadParticipation.find_by(user: @user2, root_message: message)
    @created_objects << participation if participation
    assert_not_nil participation
    assert_not participation.muted
  end

  test "multiple mentions in message" do
    user3 = create_user("test3-message-flow@example.com", "Test User Three")
    org_membership = OrganizationMembership.create!(user: user3, organization: @organization, role: "member")
    @created_objects << org_membership

    assert_difference "Mention.count", 2 do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Test User Two</span> and <span>@Test User Three</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
    assert message.mentions.exists?(user: @user2)
    assert message.mentions.exists?(user: user3)
    mentions = Mention.where(message: message)
    @created_objects.concat(mentions.to_a)
  end

  test "self-mention is skipped" do
    assert_no_difference "Mention.count" do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Test User One</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
  end

  test "mention only resolves users within organization" do
    org2 = create_organization("Other Organization")
    user3 = create_user("other-message-flow@example.com", "Other Org User")
    org_membership = OrganizationMembership.create!(user: user3, organization: org2, role: "member")
    @created_objects << org_membership

    assert_no_difference "Mention.count" do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Other Org User</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
  end

  test "mention normalizes username by removing @ prefix" do
    assert_difference "Mention.count", 1 do
      post api_v1_channel_messages_path(@channel), params: {
        message: { content: "<div>Hello <span>@Test User Two</span></div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
    assert message.mentions.exists?(user: @user2)
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
  end
end
