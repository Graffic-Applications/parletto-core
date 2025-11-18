require "application_system_test_case"

class MessagingTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-messaging@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: @channel, unread_count: 0)
    @created_objects << membership
    log_in_as(@user)
  end

  def teardown
    # Clean up in reverse order of dependencies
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

  test "user can send message" do
    visit channel_path(@channel)

    # Find the message form and submit
    # Note: This depends on the actual form structure in the view
    fill_in "message_content", with: "Hello, world!", visible: false
    # May need to use JavaScript to interact with Trix editor

    # For now, test via controller action
    assert_difference "Message.count", 1 do
      post channel_messages_path(@channel), params: { message: { content: "<div>Hello</div>" } }
    end
    message = Message.last
    @created_objects << message if message
  end

  test "user can view messages" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message

    visit channel_path(@channel)
    assert_text "Test message"
  end

  test "user can add reaction" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message

    visit channel_path(@channel)
    # Would need to find and click reaction button
    # For now, test via controller
    assert_difference "Reaction.count", 1 do
      post reactions_channel_message_path(@channel, message), params: { emoji: "👍", format: :json }
    end
    reaction = Reaction.last
    @created_objects << reaction if reaction
  end

  test "user can edit message" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message

    visit channel_path(@channel)
    # Would need to find edit button and form
    # For now, test via controller
    patch channel_message_path(@channel, message), params: {
      message: { content: "<div>Edited</div>" },
      format: :json
    }

    message.reload
    assert_includes message.content.to_s, "Edited"
  end

  test "user can reply in thread" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    visit channel_path(@channel)
    # Would need to find thread reply button
    # For now, test via controller
    assert_difference "Message.count", 1 do
      post replies_channel_message_path(@channel, root), params: {
        message: { content: "<div>Reply</div>" },
        format: :json
      }
    end
    reply = Message.last
    @created_objects << reply if reply
  end
end
