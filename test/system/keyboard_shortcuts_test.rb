require "application_system_test_case"

# "?" outside a text field opens the "Keyboard shortcuts" dialog,
# Escape closes it, and typing "?" in the composer just types it.
class KeyboardShortcutsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("keyboard-shortcuts@example.com", "Kim Keys")
    @organization = create_organization("Shortcuts Org")
    @channel = create_channel("shortcut-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test '"?" opens the dialog, Escape closes it, and the composer types "?"' do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }
    # The composer takes the focus a frame after Trix initializes, which can
    # be after the slide. Keys to <body> move the focus there first, but a
    # late focus could land between "Shift" and "?" and type the "?" instead
    assert_selector "trix-editor[aria-label^='Message']:focus"

    find("body").send_keys("?")
    within("[role=dialog]", text: "Keyboard shortcuts") do
      assert_selector "h2", text: "Keyboard shortcuts"
      assert_text "Jump to a channel or direct message"
      # Formatting keys, as in Slack (PCORE-927); ⌘ on a Mac host, else Ctrl
      assert_selector "section[aria-label='Composer'] dt", text: "Strikethrough"
      keys = evaluate_script(<<~JS).to_h
        [...document.querySelectorAll("section[aria-label='Composer'] dl > div")]
          .map((row) => [row.querySelector("dt").textContent, row.querySelector("dd").textContent])
      JS
      mod = keys["Bold"].start_with?("⌘") ? "⌘" : "Ctrl"
      assert_equal "#{mod}+B", keys["Bold"]
      assert_equal "#{mod}+I", keys["Italic"]
      { "Strikethrough" => "X", "Code" => "C", "Add a link" => "U",
        "Bulleted list" => "8", "Numbered list" => "7", "Quote" => "9" }.each do |label, key|
        assert_equal "#{mod}+Shift+#{key}", keys[label], label
      end
      # Paste and match style (PCORE-952)
      assert_equal "#{mod}+Shift+V", keys["Paste as plain text, without the formatting"]
      within("section[aria-label='Slash commands']") { assert_text "/shrug [text]" }
    end

    find("[role=dialog]").send_keys(:escape)
    assert_no_selector "[role=dialog]"

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("Why?")
    assert_equal "Why?", composer.text
    assert_no_selector "[role=dialog]"
  end

  test "the Keyboard shortcuts button in user settings opens the same dialog" do
    visit "/user/settings/about"

    click_button "Keyboard shortcuts"

    assert_selector "[role=dialog] h2", text: "Keyboard shortcuts"
  end
end
