require "test_helper"

class CustomEmojiTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("emoji-model@example.com", "Emoji Owner")
    @organization = create_organization("Emoji Model Org")
  end

  def build(name)
    @organization.custom_emojis.build(name: name, created_by: @user)
  end

  test "a name is lowercase letters, digits, underscores and hyphens" do
    assert build("shipit").valid?
    assert build("party_parrot-2").valid?
    assert_not build("Shipit").valid?
    assert_not build("ship it").valid?
    assert_not build("ship<it>").valid?
    assert_not build("").valid?
    assert_not build("a" * 51).valid?
  end

  test "colons around the name are dropped" do
    emoji = build(" :shipit: ")
    assert emoji.valid?
    assert_equal "shipit", emoji.name
  end

  test "a name is unique in the organization, not across organizations" do
    build("shipit").save!
    assert_not build("shipit").valid?

    other = Organization.create!(name: "Other Emoji Org")
    @created_objects << other
    assert other.custom_emojis.build(name: "shipit", created_by: @user).valid?
  end

  test "name_in_reaction reads :name: and nothing else" do
    assert_equal "shipit", CustomEmoji.name_in_reaction(":shipit:")
    assert_nil CustomEmoji.name_in_reaction("👍")
    assert_nil CustomEmoji.name_in_reaction(":Ship It:")
    assert_nil CustomEmoji.name_in_reaction("shipit")
  end

  test "a reaction can be a custom emoji longer than ten characters" do
    channel = create_channel("emoji-reactions")
    message = Message.create!(user: @user, channel: channel, content: "<div>hi</div>")
    assert Reaction.new(message: message, user: @user, emoji: ":party_parrot_dance:").valid?
    assert_not Reaction.new(message: message, user: @user, emoji: "x" * 11).valid?
  end
end
