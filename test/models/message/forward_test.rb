require "test_helper"

# PCORE-222: a forward is a message with a forwarded_message. Its comment is
# optional, and its card shows only to viewers who can read the original.
class Message::ForwardTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("forward-model-me@example.com", "Forward Me")
    @reader = create_user("forward-model-reader@example.com", "Forward Reader")
    @outsider = create_user("forward-model-outsider@example.com", "Forward Outsider")
    @organization = create_organization("Forward Model Org")
    [ @reader, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @private_channel = Channel.create!(name: "forward-model-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @reader, channel: @private_channel)
    @original = Message.create!(user: @reader, channel: @private_channel, content: "<div>Private plans</div>")
    @dm = Channel.find_or_create_dm([ @user.id, @reader.id, @outsider.id ], @organization)
  end

  def forward(content: "")
    Message.create!(user: @user, channel: @dm, content: content, forwarded_message: @original)
  end

  def card_for(message, viewer)
    MessagePresenter.present(message.reload, organization: @organization, viewer: viewer)[:forwarded]
  end

  test "a forward needs no comment, but a plain message still needs text" do
    message = forward
    assert message.forward?
    assert_equal "", message.plain_text

    assert_not Message.new(user: @user, channel: @dm, content: "").valid?
  end

  test "a forward's comment is limited like any message" do
    message = Message.new(user: @user, channel: @dm, forwarded_message: @original,
      content: "<div>#{"a" * (ApplicationConstants::MAX_MESSAGE_LENGTH + 1)}</div>")
    assert_not message.valid?
  end

  test "readable_by? needs channel membership and nothing deleted" do
    assert @original.readable_by?(@reader)
    assert_not @original.readable_by?(@outsider)
    assert_not @original.readable_by?(nil)

    @private_channel.update!(deleted_at: Time.current)
    assert_not @original.reload.readable_by?(@reader)
    @private_channel.update!(deleted_at: nil)

    @original.update!(deleted_at: Time.current)
    assert_not @original.reload.readable_by?(@reader)
  end

  test "a member of the original's channel sees the card" do
    card = card_for(forward(content: "<div>Look</div>"), @reader)

    assert_equal true, card[:available]
    assert_equal @original.id, card[:id]
    assert_equal @private_channel.id, card[:channel_id]
    assert_equal "forward-model-private", card.dig(:channel, :name)
    assert_equal "Forward Reader", card.dig(:user, :name)
    assert_equal "Private plans", card[:excerpt]
  end

  test "a viewer who can't read the original's channel sees only that it is unavailable" do
    message = forward(content: "<div>Look</div>")

    assert_equal({ available: false }, card_for(message, @outsider))
    assert_equal({ available: false }, card_for(message, nil))
  end

  test "leaving the channel or deleting the original makes the card unavailable" do
    message = forward
    ChannelMembership.find_by!(user: @reader, channel: @private_channel).destroy!
    assert_equal({ available: false }, card_for(message, @reader))

    @original.update!(deleted_at: Time.current)
    assert_equal({ available: false }, card_for(message, @user))
  end

  test "destroying the original keeps the forward" do
    message = forward(content: "<div>Look</div>")
    @original.destroy!

    assert_nil message.reload.forwarded_message_id
    assert_nil card_for(message, @user)
  end

  test "a message that isn't a forward has no card" do
    assert_nil card_for(@original, @reader)
  end
end
