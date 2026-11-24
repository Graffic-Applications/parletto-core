require "application_system_test_case"

# Slash commands in the composer. "/" opens a list of commands,
# /shrug sends the text with the shrug and /topic changes the header topic
# without sending a message.
class SlashCommandsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("slash-olive@example.com", "Olive Owner")
    @organization = create_organization("Slash Org")
    @channel = create_channel("release-planning")
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop channel pane slides in on load; click once it is at rest
    assert_selector "main", style: { transform: "none" }
  end

  test "/shrug sends the text followed by the shrug" do
    editor = find("trix-editor")
    editor.click
    editor.send_keys("/shrug fine by me", :enter)

    within("#messages") { assert_text 'fine by me ¯\_(ツ)_/¯' }
    assert_includes @channel.messages.last.content.to_s, 'fine by me ¯\_(ツ)_/¯'
    assert_not_includes @channel.messages.last.content.to_s, "/shrug"
  end

  test "/topic picked from the list sets the header topic and sends nothing" do
    editor = find("trix-editor")
    editor.click
    editor.send_keys("/to")
    within("[role=listbox][aria-label='Command suggestions']") do
      assert_selector "[role=option][aria-selected=true]", text: "/topic [text]Set the channel topic"
    end

    editor.send_keys(:enter)
    assert_no_selector "[role=listbox][aria-label='Command suggestions']"
    editor.send_keys("Shipping on Friday", :enter)

    assert_selector "[data-testid=channel-topic]", text: "Shipping on Friday"
    assert_equal "Shipping on Friday", @channel.reload.description
    # Only the "set the channel description" line (PCORE-531)
    assert_equal 0, @channel.messages.written.count
    assert_equal [ Message::SYSTEM_DESCRIPTION_KIND ], @channel.messages.pluck(:kind)
    assert_equal "", editor.text
  end
end
