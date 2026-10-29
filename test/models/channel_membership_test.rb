require "test_helper"

class ChannelMembershipTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("test1-channel-membership@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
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

  # Notification level (PCORE-228)
  test "notification level defaults to all and accepts only all, mentions or muted" do
    membership = ChannelMembership.new(user: @user, channel: @channel)
    assert_equal "all", membership.notification_level

    %w[all mentions muted].each do |level|
      membership.notification_level = level
      assert membership.valid?, "#{level} should be valid"
    end

    membership.notification_level = "loud"
    assert_not membership.valid?
    assert_includes membership.errors[:notification_level], "is not included in the list"
  end

  test "muted is the muted level, and only mentions is not muted" do
    membership = ChannelMembership.new(user: @user, channel: @channel)
    assert_not membership.muted

    membership.notification_level = "mentions"
    assert_not membership.muted?

    membership.muted = true
    assert_equal "muted", membership.notification_level
    assert membership.muted?

    membership.muted = false
    assert_equal "all", membership.notification_level
  end

  test "unmuted keeps all messages and only mentions, leaving muted out" do
    levels = %w[all mentions muted].map do |level|
      user = create_user("level-#{level}@example.com", "Level #{level}")
      ChannelMembership.create!(user: user, channel: @channel, notification_level: level).tap { |m| @created_objects << m }
    end

    assert_equal levels.first(2).map(&:id).sort, @channel.channel_memberships.unmuted.where(id: levels.map(&:id)).ids.sort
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

  test "mark_unread_from! moves the read point before the message and counts it and the later ones from others" do
    other = create_user("test2-channel-membership@example.com", "Test User Two")
    membership = ChannelMembership.create!(user: @user, channel: @channel)
    @created_objects << membership
    ChannelMembership.create!(user: other, channel: @channel)

    first = travel_to(3.minutes.ago) { Message.create!(user: other, channel: @channel, content: "<div>first</div>") }
    middle = travel_to(2.minutes.ago) { Message.create!(user: other, channel: @channel, content: "<div>middle</div>") }
    travel_to(1.minute.ago) do
      Message.create!(user: other, channel: @channel, content: "<div>reply</div>", thread_root: middle)
      Message.create!(user: @user, channel: @channel, content: "<div>mine</div>")
      Message.create!(user: other, channel: @channel, content: "<div>gone</div>", deleted_at: Time.current)
      Message.create!(user: other, channel: @channel, content: "<div>last</div>")
    end
    membership.reload.mark_as_read!

    membership.mark_unread_from!(middle)

    membership.reload
    # middle and last: not the reply, your own message or the deleted one
    assert_equal 2, membership.unread_count
    assert_operator membership.last_read_at, :<, middle.created_at.change(usec: 0)
    assert_operator membership.last_read_at, :>=, first.created_at.change(usec: 0)
  end

  test "mark_unread_from! counts your own message when it is the one marked" do
    membership = ChannelMembership.create!(user: @user, channel: @channel)
    @created_objects << membership
    mine = Message.create!(user: @user, channel: @channel, content: "<div>mine</div>")

    membership.mark_unread_from!(mine)

    assert_equal 1, membership.reload.unread_count
  end
end
