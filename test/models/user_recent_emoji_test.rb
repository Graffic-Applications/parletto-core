require "test_helper"

# The emoji someone reacted with or picked last, newest first: the quick
# reactions, the same on the phone and the desktop (PCORE-719)
class UserRecentEmojiTest < ActiveSupport::TestCase
  def setup
    @created_objects = []
    @user = create_user("recent-emoji@example.com", "Recent Emoji")
  end

  test "a new account has none" do
    assert_equal [], @user.reload.recent_emoji
  end

  test "the newest goes first and a repeat moves up instead of doubling" do
    @user.record_recent_emoji!("👍")
    @user.record_recent_emoji!("🎉")
    @user.record_recent_emoji!(":shipit:")
    @user.record_recent_emoji!("👍")

    assert_equal [ "👍", ":shipit:", "🎉" ], @user.reload.recent_emoji
  end

  test "the list keeps the last twenty" do
    emoji = %w[😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛]
    emoji.each { |e| @user.record_recent_emoji!(e) }

    recent = @user.reload.recent_emoji
    assert_equal User::RECENT_EMOJI_MAX, recent.size
    assert_equal emoji.last(20).reverse, recent
  end

  test "only an emoji is kept, never text" do
    assert_not @user.record_recent_emoji!("")
    assert_not @user.record_recent_emoji!("   ")
    assert_not @user.record_recent_emoji!(nil)
    assert_not @user.record_recent_emoji!([ "👍" ])
    assert_not @user.record_recent_emoji!("x" * (User::RECENT_EMOJI_LENGTH_MAX + 1))

    assert_equal [], @user.reload.recent_emoji
  end

  test "a deleted account forgets them" do
    @user.record_recent_emoji!("👍")
    @user.anonymize!

    assert_equal [], @user.reload.recent_emoji
  end
end
