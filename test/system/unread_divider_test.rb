require "application_system_test_case"

# Opening a channel with unread messages shows a "New messages"
# separator before the first one and opens there; once read, it is gone.
class UnreadDividerSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("unread-divider-reader@example.com", "Unread Reader")
    @organization = create_organization("Unread Divider Org")
    @channel = create_channel("unread-divider-room")
    @poster = create_user("unread-divider-poster@example.com", "Unread Poster")
    OrganizationMembership.create!(user: @poster, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: @poster, channel: @channel)

    # Tall read history, so that the list can scroll and opening at the
    # bottom would put the separator out of view
    15.times do |i|
      Message.create!(user: @poster, channel: @channel, created_at: 2.hours.ago + i.seconds,
                      content: "<div>Read line #{i}<br>more<br>text<br>here</div>")
    end
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @membership.update!(last_read_at: 1.hour.ago)
    @first_unread = Message.create!(user: @poster, channel: @channel, created_at: 10.minutes.ago,
                                    content: "First unread line")
    # Taller than the list together, so the separator can be scrolled to the
    # top; each is short enough not to fold under "Show more" (PCORE-915)
    4.times do |i|
      Message.create!(user: @poster, channel: @channel, created_at: (5 - i).minutes.ago,
                      content: "<div>Second unread line#{'<br>and more' * 14}</div>")
    end
    log_in_as(@user)
  end

  test "the separator marks the first unread message until the channel has been read" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    within("#messages") do
      assert_selector "[role='separator'][aria-label='New messages'] + [data-message-id='#{@first_unread.id}']"
      assert_selector "[role='separator']", count: 1
    end
    # Opened on the separator, just below the top, instead of at the bottom
    offset = page.evaluate_script(<<~JS)
      document.querySelector("[role='separator']").getBoundingClientRect().top -
        document.getElementById("messages").getBoundingClientRect().top
    JS
    assert_operator offset, :>=, 0
    assert_operator offset, :<, 50

    # Opening the channel marks it read over the cable
    assert_until { @membership.reload.last_read_at > @first_unread.created_at }

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") do
      assert_text "Second unread line"
      assert_no_selector "[role='separator']"
    end
  end

  private

  def assert_until(timeout: 5)
    deadline = Time.current + timeout
    until yield
      flunk "condition never became true" if Time.current > deadline
      sleep 0.1
    end
  end
end
