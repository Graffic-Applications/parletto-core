require "application_system_test_case"

# Emoji in the composer on a phone (PCORE-717): ":thu" lists 👍 and a tap
# puts it in; the organization's custom emoji are offered the same way; and
# the emoji button, in the "Aa" menu at phone width, opens the picker with
# the custom emoji in it.
class ComposerEmojiSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("composer-emoji@example.com", "Composer Emoji")
    @organization = create_organization("Composer Emoji Org")
    @channel = create_channel("emoji-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Emoji room opener</div>")
    shipit = CustomEmoji.create!(organization: @organization, name: "shipit", created_by: @user)
    shipit.store_image!(Rack::Test::UploadedFile.new(file_fixture("avatar.png"), "image/png"))
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "typing :thu at 390px and tapping 👍 sends it" do
    open_channel_on_phone

    editor.send_keys("Great work :thu")
    within("[role='listbox'][aria-label='Emoji suggestions']") do
      find("[role='option']", text: ":thumbsup:").click
    end
    assert_no_selector "[role='listbox'][aria-label='Emoji suggestions']"
    assert_equal "Great work 👍 \n", trix_text

    find("button[aria-label='Send message']").click
    within("#messages") { assert_selector "[data-message-id]", text: "Great work 👍" }
    assert_includes @channel.messages.order(:id).last.content.to_s, "Great work 👍"
  end

  test "a custom emoji is offered for :shipi and sent as its image" do
    open_channel_on_phone

    editor.send_keys(":shipi")
    within("[role='listbox'][aria-label='Emoji suggestions']") do
      option = find("[role='option']", text: ":shipit:")
      assert option.has_css?("img[src*='/icons/emoji-']")
    end
    # Enter picks; it doesn't send
    editor.send_keys(:enter)
    assert_equal ":shipit: \n", trix_text

    find("button[aria-label='Send message']").click
    within("#messages") { assert_selector "article img[data-custom-emoji='shipit']" }
  end

  test "the emoji button in the Aa menu opens the picker with the custom emoji" do
    open_channel_on_phone
    editor.send_keys("Ship it ")

    find("button[aria-label='Text formatting']").click
    within(".trix-format-menu") { find("button[aria-label='Emoji']").click }
    assert_no_selector ".trix-format-menu", visible: true

    picker = find("[role='dialog'][aria-label='Emoji']")
    rect = page.evaluate_script("arguments[0].getBoundingClientRect().toJSON()", picker)
    assert_operator rect["left"], :>=, 0, rect.inspect
    assert_operator rect["right"], :<=, 390, rect.inspect
    within(picker) do
      assert_text "Custom"
      find("button[data-unified='shipit']").click
    end
    assert_no_selector "[role='dialog'][aria-label='Emoji']"
    assert_equal "Ship it :shipit:\n", trix_text

    find("button[aria-label='Send message']").click
    within("#messages") { assert_selector "article img[data-custom-emoji='shipit']" }
  end

  # The edit dialog is modal: the picker opens inside it, so picking doesn't
  # count as a click outside, and Escape closes the picker, not the dialog
  test "the emoji button works in the edit dialog on desktop" do
    mine = Message.create!(user: @user, channel: @channel, content: "<div>Edited</div>")
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    choose_message_action(find("#messages [data-message-id='#{mine.id}']"), "Edit message")
    edit_editor = "trix-editor[aria-label='Edit message']"
    within("[role='dialog']") { assert_selector edit_editor, text: "Edited" }
    # The dialog puts the caret after the text once it has opened
    assert page.evaluate_async_script(<<~JS, edit_editor)
      const [selector, done] = arguments;
      const check = () => {
        const element = document.querySelector(selector);
        const atEnd = element && document.activeElement === element &&
          element.editor.getSelectedRange()[0] === element.editor.getDocument().toString().length - 1;
        atEnd ? done(true) : setTimeout(check, 50);
      };
      check();
    JS
    within("[role='dialog']") { find("button[aria-label='Emoji']").click }
    picker = find("[role='dialog'][aria-label='Emoji']")
    picker.find("input").send_keys(:escape)
    assert_no_selector "[role='dialog'][aria-label='Emoji']"
    # Back in the editor
    assert_selector "#{edit_editor}:focus"

    within("[role='dialog']") { find("button[aria-label='Emoji']").click }
    within("[role='dialog'][aria-label='Emoji']") { find("button[data-unified='shipit']").click }
    assert_no_selector "[role='dialog'][aria-label='Emoji']"
    within("[role='dialog']") do
      assert_selector edit_editor, text: "Edited:shipit:"
      click_button "Save"
    end
    assert_no_selector "[role='dialog']"
    assert_includes mine.reload.content.to_s, "Edited:shipit:"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Emoji room opener"
    assert_selector "form trix-toolbar button[aria-label='Text formatting']"
    assert_selector "main", style: { transform: "none" }
    editor.click
  end

  def editor
    find("trix-editor[input='message_content_#{@channel.id}']")
  end

  def trix_text
    page.evaluate_script("document.querySelector(\"trix-editor[input='message_content_#{@channel.id}']\").editor.getDocument().toString()")
  end
end
