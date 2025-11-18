require "test_helper"

class MessageEditTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-message-edit@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    @message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original message</div>"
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
    edit = MessageEdit.new(message: @message, content: "<div>Edited message</div>", edited_at: Time.current)
    assert edit.valid?
  end

  test "should require edited_at" do
    edit = MessageEdit.new(message: @message, content: "<div>Edited message</div>")
    assert_not edit.valid?
    assert_includes edit.errors[:edited_at], "can't be blank"
  end

  # Associations
  test "should belong to message" do
    assert_respond_to MessageEdit.new, :message
  end

  # Scopes
  test "ordered scope should order by edited_at desc" do
    edit1 = MessageEdit.create!(message: @message, content: "<div>First edit</div>", edited_at: 2.days.ago)
    edit2 = MessageEdit.create!(message: @message, content: "<div>Second edit</div>", edited_at: 1.day.ago)
    edit3 = MessageEdit.create!(message: @message, content: "<div>Third edit</div>", edited_at: Time.current)
    @created_objects << edit1 << edit2 << edit3

    ordered = MessageEdit.ordered
    assert_equal edit3.id, ordered.first.id
    assert_equal edit2.id, ordered.second.id
    assert_equal edit1.id, ordered.third.id
  end
end
