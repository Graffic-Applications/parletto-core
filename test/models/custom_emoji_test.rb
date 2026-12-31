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

  def alias_of(name, target)
    emoji = build(name)
    emoji.alias_for = target
    emoji
  end

  test "an alias names a standard emoji" do
    lgtm = alias_of("lgtm", "👍")
    lgtm.save!
    assert lgtm.alias?
    assert_equal "👍", lgtm.alias_for
    assert_equal "👍", lgtm.reaction_emoji
    assert_equal "👍", CustomEmoji.reaction_emoji(@organization, ":lgtm:")
    assert_not alias_of("x1", "lgtm").valid?
    assert_not alias_of("x2", "").valid?
    assert_not alias_of("x3", "👍 nice").valid?
    assert alias_of("x4", "👍🏽").valid?
    assert alias_of("x5", "🇫🇷").valid?
  end

  test "standard_emoji? takes emoji, keycaps and flags, and long input at once" do
    %w[👍 👍🏽 🇫🇷 1️⃣ #️⃣ 👨‍👩‍👧 ❤️ ©️].each { |emoji| assert CustomEmoji.standard_emoji?(emoji), emoji }
    [ "", "a", "1", "#", "lgtm", ":)", ":+1:", "👍 x", "👍a", "👍<>", "👍&", "#{'👍' * 17}" ].each do |text|
      assert_not CustomEmoji.standard_emoji?(text), text
    end

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    assert_not CustomEmoji.standard_emoji?("#" * 10_000)
    assert_not alias_of("hashes", "#" * 10_000).valid?
    assert_operator Process.clock_gettime(Process::CLOCK_MONOTONIC) - started, :<, 0.5
  end

  test "an alias names a custom emoji, and goes when the emoji is deleted" do
    shipit = build("shipit")
    shipit.save!
    ship = alias_of("ship", ":shipit:")
    ship.save!
    assert_equal shipit, ship.alias_target
    assert_equal ":shipit:", ship.alias_for
    assert_equal ":shipit:", CustomEmoji.reaction_emoji(@organization, ":ship:")
    assert_equal ":shipit:", CustomEmoji.reaction_emoji(@organization, ":shipit:")
    assert_equal "👍", CustomEmoji.reaction_emoji(@organization, "👍")

    # An alias of the alias names the emoji itself
    assert_equal shipit, alias_of("sh", ":ship:").tap(&:save!).alias_target

    shipit.destroy!
    assert_not CustomEmoji.exists?(ship.id)
    assert_equal [], @organization.custom_emojis.reload.to_a
  end

  test "the database deletes the aliases of a deleted emoji too" do
    shipit = build("shipit").tap(&:save!)
    ship = alias_of("ship", ":shipit:").tap(&:save!)
    CustomEmoji.where(id: shipit.id).delete_all
    assert_not CustomEmoji.exists?(ship.id)
  end

  test "an alias of an unknown or another organization's emoji is refused" do
    other = Organization.create!(name: "Other Alias Org")
    @created_objects << other
    other.custom_emojis.create!(name: "theirs", created_by: @user)

    emoji = alias_of("mine", ":theirs:")
    assert_not emoji.valid?
    assert_includes emoji.errors[:alias_for], "has no custom emoji named :theirs:"
  end

  test "an alias shares the names of custom emoji" do
    build("shipit").save!
    assert_not alias_of("shipit", "👍").valid?
    alias_of("lgtm", "👍").save!
    assert_not build("lgtm").valid?
  end
end
