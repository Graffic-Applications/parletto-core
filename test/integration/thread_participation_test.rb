require "test_helper"

class ThreadParticipationFlowTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-thread-participation@example.com", "Test User One")
    @user2 = create_user("test2-thread-participation@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership1 = ChannelMembership.create!(user: @user, channel: @channel, unread_count: 0)
    membership2 = ChannelMembership.create!(user: @user2, channel: @channel, unread_count: 0)
    @created_objects << membership1 << membership2
    org_membership = OrganizationMembership.create!(user: @user2, organization: @organization, role: "member")
    @created_objects << org_membership
    log_in_as @user
  end

  test "user creates thread and replies" do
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

    reply = Message.last
    @created_objects << reply if reply
    participation = ThreadParticipation.find_by(user: @user, root_message: root)
    @created_objects << participation if participation
    assert ThreadParticipation.exists?(user: @user, root_message: root)
  end

  test "user mentions another user in thread" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    post replies_api_v1_channel_message_path(@channel, root), params: {
      message: { content: "<div>Hello <span>@Test User Two</span></div>" },
      format: :json
    }

    reply = Message.last
    @created_objects << reply if reply
    mention = Mention.find_by(user: @user2)
    @created_objects << mention if mention
    participation = ThreadParticipation.find_by(user: @user2, root_message: root)
    @created_objects << participation if participation
    assert reply.mentions.exists?(user: @user2)
    assert ThreadParticipation.exists?(user: @user2, root_message: root)
  end

  test "user mutes and unmutes thread" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    participation = ThreadParticipation.create!(user: @user, root_message: root, muted: false)
    @created_objects << participation

    patch thread_mute_api_v1_channel_message_path(@channel, root), params: { format: :json }
    participation = ThreadParticipation.find(participation.id)

    assert participation.muted

    patch thread_mute_api_v1_channel_message_path(@channel, root), params: { format: :json }
    participation = ThreadParticipation.find(participation.id)

    assert_not participation.muted
  end

  test "user marks thread as read" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    participation = ThreadParticipation.create!(user: @user, root_message: root, unread_count: 5)
    @created_objects << participation

    post mark_read_api_v1_channel_message_path(@channel, root), params: { format: :json }

    participation.reload
    assert_equal 0, participation.unread_count
    assert_not_nil participation.last_read_at
  end

  # PCORE-377
  test "marking read a thread the user never wrote in leaves the channel's other unread messages" do
    root = MessageCreationService.create(params: { content: "<div>Root</div>" }, user: @user2, channel: @channel,
      organization: @organization)
    membership = @user.channel_memberships.find_by!(channel: @channel)
    membership.mark_as_read!
    MessageCreationService.create(params: { content: "<div>Unrelated</div>" }, user: @user2, channel: @channel,
      organization: @organization)
    2.times do |n|
      travel_to((n + 1).minutes.from_now) do
        assert ThreadReplyService.create(message: Message.new(content: "<div>Reply #{n}</div>"), user: @user2,
          channel: @channel, root_message: root, organization: @organization).success
      end
    end
    participation = ThreadParticipation.find_by!(user: @user, root_message: root)
    assert_equal 2, participation.unread_count
    assert_equal 1, membership.reload.unread_count

    post mark_read_api_v1_channel_message_path(@channel, root), params: { format: :json }

    assert_equal 0, participation.reload.unread_count
    assert_equal 1, membership.reload.unread_count
  end

  test "thread reply unmutes sender participation if previously muted" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    participation = ThreadParticipation.create!(user: @user, root_message: root, muted: true)
    @created_objects << participation

    post replies_api_v1_channel_message_path(@channel, root), params: {
      message: { content: "<div>Reply</div>" },
      format: :json
    }

    participation.reload
    assert_not participation.muted
    reply = Message.last
    @created_objects << reply if reply
  end

  test "thread reply creates participation for root author" do
    root = Message.create!(
      user: @user2,
      channel: @channel,
      content: "<div>Root by user2</div>"
    )
    @created_objects << root

    post replies_api_v1_channel_message_path(@channel, root), params: {
      message: { content: "<div>Reply</div>" },
      format: :json
    }

    participation = ThreadParticipation.find_by(user: @user2, root_message: root)
    @created_objects << participation if participation
    assert_not_nil participation
    assert_not participation.muted
    reply = Message.last
    @created_objects << reply if reply
  end

  test "user cannot create thread reply in channel without access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel
    root = Message.create!(
      user: @user,
      channel: other_channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    post replies_api_v1_channel_message_path(other_channel, root), params: {
      message: { content: "<div>Reply</div>" },
      format: :json
    }

    assert_response :not_found
  end

  test "thread reply with empty content fails validation" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    post replies_api_v1_channel_message_path(@channel, root), params: {
      message: { content: "" },
      format: :json
    }

    assert_response :unprocessable_entity
  end

  test "thread reply creates participation for sender" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    post replies_api_v1_channel_message_path(@channel, root), params: {
      message: { content: "<div>Reply</div>" },
      format: :json
    }

    participation = ThreadParticipation.find_by(user: @user, root_message: root)
    @created_objects << participation if participation
    assert_not_nil participation
    assert_not participation.muted
    reply = Message.last
    @created_objects << reply if reply
  end
end
