require "application_system_test_case"

# A message of only emoji, up to 23 of them, shows them large, as Slack's
# jumbomoji (PCORE-935). Any other text keeps them at the text size, and an
# edit that adds text shrinks them at once.
class JumbomojiTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("jumbomoji@example.com", "Jumbo Moji")
    @organization = create_organization("Jumbomoji Org")
    @channel = create_channel("jumbomoji-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Jumbomoji room opener</div>")
    log_in_as(@user)
  end

  test "emoji alone show large, emoji with a word stay small, and an edit shrinks them" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Jumbomoji room opener"

    send_message("🎉 nice")
    small = find("#messages article .prose", text: "🎉 nice")
    assert_not small[:class].include?("jumbomoji")
    assert_operator text_height(small), :<, 28

    send_message("🎉🎉")
    big = find("#messages article .prose.jumbomoji", text: "🎉🎉")
    assert_operator text_height(big), :>=, 28

    # Editing the emoji-only message into text shrinks it
    find("#{COMPOSER}:focus").send_keys(:up)
    editor = find("trix-editor[aria-label='Edit message']", text: "🎉🎉")
    editor.send_keys(:end, " so good")
    click_on "Save"
    assert_selector "#messages article .prose", text: "🎉🎉 so good"
    assert_no_selector "#messages article .prose.jumbomoji"
  end

  private

  # Sends text put in without key events: ChromeDriver can't type emoji
  # outside the Basic Multilingual Plane
  def send_message(text)
    composer = find("#{COMPOSER}:focus")
    execute_script("arguments[0].editor.insertString(arguments[1])", composer, text)
    composer.send_keys(:enter)
    assert_selector "#messages article .prose", text: text
    assert_selector "#{COMPOSER}:focus", text: ""
  end

  # The height of the rendered text, from a range over it
  def text_height(element)
    evaluate_script(<<~JS, element)
      (() => {
        const range = document.createRange();
        range.selectNodeContents(arguments[0]);
        return Math.max(...Array.from(range.getClientRects(), (r) => r.height));
      })()
    JS
  end
end
