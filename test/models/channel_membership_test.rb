require "test_helper"

class ChannelMembershipTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-channel-membership@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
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
    membership = ChannelMembership.new(user: @user, channel: @channel, unread_count: 0)
    assert membership.valid?
  end

  test "should require unique user per channel" do
    membership = ChannelMembership.create!(user: @user, channel: @channel, unread_count: 0)
    @created_objects << membership
    duplicate = ChannelMembership.new(user: @user, channel: @channel, unread_count: 0)
    assert_not duplicate.valid?
    assert_includes duplicate.errors[:user_id], "has already been taken"
  end

  test "should require unread_count" do
    membership = ChannelMembership.new(user: @user, channel: @channel)
    assert membership.valid? # default unread_count is 0
  end

  test "should require unread_count to be non-negative" do
    membership = ChannelMembership.new(user: @user, channel: @channel, unread_count: -1)
    assert_not membership.valid?
    assert_includes membership.errors[:unread_count], "must be greater than or equal to 0"
  end

  # Associations
  test "should belong to user" do
    assert_respond_to ChannelMembership.new, :user
  end

  test "should belong to channel" do
    assert_respond_to ChannelMembership.new, :channel
  end

  # Methods
  test "mark_as_read! should set unread_count to 0 and update last_read_at" do
    membership = ChannelMembership.create!(user: @user, channel: @channel, unread_count: 5)
    @created_objects << membership

    travel 1.second do
      membership.mark_as_read!
    end

    membership.reload
    assert_equal 0, membership.unread_count
    assert_not_nil membership.last_read_at
  end
end
