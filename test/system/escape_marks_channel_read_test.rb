require "application_system_test_case"

# Esc marks the open channel read, as in Slack (PCORE-922). An open
# channel is only unread after "Mark unread" on a message; Esc while the
# composer's emoji list is open only closes the list, and Esc again reads
# the channel, with the caret still in the composer.
class EscapeMarksChannelReadSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("esc-read-reader@example.com", "Esc Reader")
    @organization = create_organization("Esc Read Org")
    @channel = create_channel("esc-read-room")
    @poster = create_user("esc-read-poster@example.com", "Esc Poster")
    OrganizationMembership.create!(user: @poster, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: @poster, channel: @channel)
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    # Each mentions the user, so the row's number counts them (PCORE-479)
    @messages = (1..3).map do |i|
      Message.create!(user: @poster, channel: @channel, created_at: (10 - i).minutes.ago,
                      content: "<div>Line #{i}</div>").tap { |message| Mention.create!(message: message, user: @user) }
    end
    @membership.reload.mark_as_read!
    log_in_as(@user)
  end

  test "Esc clears the open channel's unread, after closing the emoji list" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") { assert_text "Line 3" }

    choose_message_action(find("#messages [data-message-id='#{@messages[1].id}']"), "Mark unread")
    assert_badge 2
    assert_until { @membership.reload.unread_count == 2 }
    marked_unread_at = @membership.last_read_at

    editor.click
    editor.send_keys("Nice :thu")
    assert_selector "[role='listbox'][aria-label='Emoji suggestions']"

    # The first Esc is the list's
    editor.send_keys(:escape)
    assert_no_selector "[role='listbox'][aria-label='Emoji suggestions']"
    sleep 0.5
    assert_badge 2
    assert_equal 2, @membership.reload.unread_count

    # The second marks the channel read; the draft and caret stay
    editor.send_keys(:escape)
    within(channel_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    assert_until { @membership.reload.unread_count.zero? }
    assert_operator @membership.last_read_at, :>, marked_unread_at
    assert_equal "Nice :thu", page.evaluate_script(
      "document.querySelector(\"trix-editor[input='message_content_#{@channel.id}']\").editor.getDocument().toString().trim()"
    )
    assert page.evaluate_script("document.activeElement.matches(\"trix-editor[input='message_content_#{@channel.id}']\")")
  end

  private

  def editor
    find("trix-editor[input='message_content_#{@channel.id}']")
  end

  def channel_link
    find(channel_link_selector)
  end

  def channel_link_selector
    "nav a[href='#{organization_organization_channel_path(@organization, @channel)}']"
  end

  # Waits for the sidebar badge, which comes over the cable
  def assert_badge(count)
    assert_selector channel_link_selector, text: /esc-read-room\s*#{count}/
  end

  def assert_until(timeout: 5)
    deadline = Time.current + timeout
    until yield
      flunk "condition never became true" if Time.current > deadline
      sleep 0.1
    end
  end
end
