require "test_helper"

class ThreadParticipationTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-thread-participation@example.com", "Test User One")
    @user2 = create_user("test2-thread-participation@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    @root_message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << @root_message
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
    participation = ThreadParticipation.new(user: @user2, root_message: @root_message, muted: false, unread_count: 0)
    assert participation.valid?
  end

  test "should require user_id" do
    participation = ThreadParticipation.new(root_message: @root_message)
    assert_not participation.valid?
    assert_includes participation.errors[:user_id], "can't be blank"
  end

  test "should require root_message_id" do
    participation = ThreadParticipation.new(user: @user2)
    assert_not participation.valid?
    assert_includes participation.errors[:root_message_id], "can't be blank"
  end

  # Associations
  test "should belong to user" do
    assert_respond_to ThreadParticipation.new, :user
  end

  test "should belong to root_message" do
    assert_respond_to ThreadParticipation.new, :root_message
  end

  # Attributes
  test "should track muted status" do
    participation = ThreadParticipation.create!(user: @user2, root_message: @root_message, muted: true)
    @created_objects << participation
    assert participation.muted
  end

  test "should track unread_count" do
    participation = ThreadParticipation.create!(user: @user2, root_message: @root_message, unread_count: 5)
    @created_objects << participation
    assert_equal 5, participation.unread_count
  end

  test "should track last_read_at" do
    participation = ThreadParticipation.create!(user: @user2, root_message: @root_message)
    @created_objects << participation
    participation.update!(last_read_at: Time.current)
    assert_not_nil participation.last_read_at
  end
end
