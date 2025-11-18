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

  def teardown
    # Clean up in reverse order of dependencies
    # This ensures children are destroyed before parents
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "user creates thread and replies" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    assert_difference "Message.count", 1 do
      post replies_channel_message_path(@channel, root), params: {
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

    post replies_channel_message_path(@channel, root), params: {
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
    Rails.logger.info "Participation: #{participation.inspect}"

    patch toggle_thread_mute_channel_message_path(@channel, root), params: { format: :json }
    participation = ThreadParticipation.find(participation.id)
    Rails.logger.info "Participation after mute: #{participation.inspect}"

    assert participation.muted

    patch toggle_thread_mute_channel_message_path(@channel, root), params: { format: :json }
    participation = ThreadParticipation.find(participation.id)
    Rails.logger.info "Participation after unmute: #{participation.inspect}"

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

    post mark_read_channel_message_path(@channel, root), params: { format: :json }

    participation.reload
    assert_equal 0, participation.unread_count
    assert_not_nil participation.last_read_at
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

    post replies_channel_message_path(@channel, root), params: {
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

    post replies_channel_message_path(@channel, root), params: {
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

    post replies_channel_message_path(other_channel, root), params: {
      message: { content: "<div>Reply</div>" },
      format: :json
    }

    assert_response :forbidden
  end

  test "thread reply with empty content fails validation" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    post replies_channel_message_path(@channel, root), params: {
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

    post replies_channel_message_path(@channel, root), params: {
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
