require "test_helper"

class MentionTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-mention-test@example.com", "Test User One")
    @user2 = create_user("test2-mention-test@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    @message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << @message
  end

  # Validations
  test "should be valid with valid attributes" do
    mention = Mention.new(message: @message, user: @user2)
    assert mention.valid?
  end

  test "should require unique user per message" do
    mention = Mention.create!(message: @message, user: @user2)
    @created_objects << mention
    duplicate = Mention.new(message: @message, user: @user2)
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:message_id], "has already been taken"
  end

  test "should allow same user in different messages" do
    message2 = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Another message</div>"
    )
    @created_objects << message2
    mention = Mention.create!(message: @message, user: @user2)
    @created_objects << mention
    mention2 = Mention.new(message: message2, user: @user2)
    assert mention2.valid?
  end

  # Associations
  test "should belong to message" do
    assert_respond_to Mention.new, :message
  end

  test "should belong to user" do
    assert_respond_to Mention.new, :user
  end
end
