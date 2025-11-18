require "test_helper"

class ReactionTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-reaction@example.com", "Test User One")
    @user2 = create_user("test2-reaction@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    @message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << @message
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

  # Validations
  test "should be valid with valid attributes" do
    reaction = Reaction.new(message: @message, user: @user2, emoji: "👍")
    assert reaction.valid?
  end

  test "should require message" do
    reaction = Reaction.new(user: @user2, emoji: "👍")
    assert_not reaction.valid?
    assert_includes reaction.errors[:message], "can't be blank"
  end

  test "should require user" do
    reaction = Reaction.new(message: @message, emoji: "👍")
    assert_not reaction.valid?
    assert_includes reaction.errors[:user], "can't be blank"
  end

  test "should require emoji" do
    reaction = Reaction.new(message: @message, user: @user2)
    assert_not reaction.valid?
    assert_includes reaction.errors[:emoji], "can't be blank"
  end

  test "should require emoji to be at least 1 character" do
    reaction = Reaction.new(message: @message, user: @user2, emoji: "")
    assert_not reaction.valid?
    assert_includes reaction.errors[:emoji], "is too short (minimum is 1 character)"
  end

  test "should require emoji to be at most 10 characters" do
    reaction = Reaction.new(message: @message, user: @user2, emoji: "a" * 11)
    assert_not reaction.valid?
    assert_includes reaction.errors[:emoji], "is too long (maximum is 10 characters)"
  end

  test "should require unique emoji per user per message" do
    reaction = Reaction.create!(message: @message, user: @user2, emoji: "👍")
    @created_objects << reaction
    duplicate = Reaction.new(message: @message, user: @user2, emoji: "👍")
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:emoji], "You've already reacted with this emoji"
  end

  test "should allow same emoji from different users" do
    reaction = Reaction.create!(message: @message, user: @user2, emoji: "👍")
    @created_objects << reaction
    reaction2 = Reaction.new(message: @message, user: @user, emoji: "👍")
    assert reaction2.valid?
  end

  test "should allow different emojis from same user" do
    reaction = Reaction.create!(message: @message, user: @user2, emoji: "👍")
    @created_objects << reaction
    reaction2 = Reaction.new(message: @message, user: @user2, emoji: "❤️")
    assert reaction2.valid?
  end

  # Associations
  test "should belong to message" do
    assert_respond_to Reaction.new, :message
  end

  test "should belong to user" do
    assert_respond_to Reaction.new, :user
  end

  # Scopes
  test "for_message scope should return reactions for specific message" do
    message2 = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Another message</div>"
    )
    @created_objects << message2
    reaction1 = Reaction.create!(message: @message, user: @user2, emoji: "👍")
    reaction2 = Reaction.create!(message: message2, user: @user2, emoji: "❤️")
    @created_objects << reaction1 << reaction2

    message_reactions = Reaction.for_message(@message)
    assert_includes message_reactions, reaction1
    assert_not_includes message_reactions, reaction2
  end
end
