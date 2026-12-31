require "application_system_test_case"

# ArrowUp in the empty composer edits your most recent message,
# in the channel and in a thread.
class EditLastMessageTest < ApplicationSystemTestCase
  EDIT_EDITOR = "trix-editor[aria-label='Edit message']".freeze

  def setup
    @created_objects = []
    @user = create_user("edit-last-system@example.com", "Edit Last System")
    @other = create_user("edit-last-other@example.com", "Edit Last Other")
    @organization = create_organization("Edit Last Org")
    @channel = create_channel("edit-last-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    log_in_as(@user)
  end

  test "Up in the empty channel composer edits your last message" do
    # Someone else's message after yours is skipped
    Message.create!(user: @other, channel: @channel, content: "<div>Not mine</div>")
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }

    composer = find("trix-editor[aria-label^='Message']")
    composer.click
    composer.send_keys("First version", :enter)
    # The pending row shows the text before the POST returns, but Up only
    # edits a saved message, so wait for the row with an id
    assert_selector "#messages [data-message-id]", text: "First version"

    composer.send_keys(:up)

    edit_and_save("First version", " (fixed)")
    within("#messages") do
      assert_text "First version (fixed)"
      assert_text "(edited)"
    end
    assert_includes @channel.messages.where(user: @user).last.content.to_s, "First version (fixed)"
  end

  test "Up in the empty thread reply form edits your last reply" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Thread root</div>")
    Message.create!(user: @user, channel: @channel, thread_root: root, content: "<div>My reply</div>")

    visit organization_organization_channel_thread_path(@organization, @channel, root)
    assert_text "My reply"
    reply_form = find("trix-editor[aria-label='Reply in thread']")
    assert_selector "trix-editor[aria-label='Reply in thread']:focus"

    reply_form.send_keys(:up)

    edit_and_save("My reply", " (fixed)")
    assert_text "My reply (fixed)"
    assert_text "(edited)"
  end

  # The dialog waits for Trix to sync its hidden input before reading it
  test "Save right after typing keeps the last keystrokes" do
    mine = Message.create!(user: @user, channel: @channel, content: "<div>Draft</div>")
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    choose_message_action(find("#messages [data-message-id='#{mine.id}']"), "Edit message")
    within("[role='dialog']") { assert_selector EDIT_EDITOR, text: "Draft" }
    assert_caret_at_end
    within("[role='dialog']") do
      type_and_click_at_once(find(EDIT_EDITOR), " done", find_button("Save"))
    end

    assert_no_selector "[role='dialog']"
    within("#messages") { assert_text "Draft done" }
    assert_includes mine.reload.content.to_s, "Draft done"
  end

  private

  # The edit dialog opens with the message text and the caret after it, so
  # typing appends to the text
  def edit_and_save(original, appended)
    within("[role='dialog']") do
      assert_selector EDIT_EDITOR, text: original
    end
    assert_caret_at_end
    page.send_keys(appended)
    within("[role='dialog']") do
      assert_selector EDIT_EDITOR, text: "#{original}#{appended}"
      # Trix copies the text to the form's hidden input when it next renders,
      # a frame after the keystrokes
      assert_selector("input[name='message[content]']", visible: false) do |input|
        input.value.include?("#{original}#{appended}")
      end
      click_button "Save"
    end
    assert_no_selector "[role='dialog']"
  end

  # Focused, with a collapsed selection and no text after it
  def assert_caret_at_end
    page.document.synchronize do
      at_end = page.evaluate_script(<<~JS, EDIT_EDITOR)
        (function(selector) {
          const el = document.querySelector(selector);
          const selection = window.getSelection();
          if (!el || document.activeElement !== el) return false;
          if (!selection.isCollapsed || !el.contains(selection.anchorNode)) return false;
          const rest = document.createRange();
          rest.setStart(selection.anchorNode, selection.anchorOffset);
          rest.setEnd(el, el.childNodes.length);
          return el.textContent.trim() !== "" && rest.toString().trim() === "";
        })(arguments[0])
      JS
      raise Capybara::ExpectationNotMet, "the edit editor is not focused with the caret at the end" unless at_end
    end
  end
end
