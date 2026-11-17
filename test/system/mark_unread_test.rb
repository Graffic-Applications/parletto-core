require "application_system_test_case"

# "Mark unread" on a middle message moves the read point back to
# just before it. The sidebar counts it and the later ones, the "New
# messages" separator moves above it, and it stays unread while the user is
# on the channel. Opening the channel again marks it read as usual.
class MarkUnreadSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("mark-unread-reader@example.com", "Unread Reader")
    @organization = create_organization("Mark Unread Org")
    @channel = create_channel("mark-unread-room")
    @poster = create_user("mark-unread-poster@example.com", "Unread Poster")
    OrganizationMembership.create!(user: @poster, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: @poster, channel: @channel)
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    # Each mentions the user, so the row's number counts them (PCORE-479)
    @messages = (1..5).map do |i|
      Message.create!(user: @poster, channel: @channel, created_at: (10 - i).minutes.ago,
                      content: "<div>Line #{i}</div>").tap { |message| Mention.create!(message: message, user: @user) }
    end
    @membership.reload.mark_as_read!
    log_in_as(@user)
  end

  def channel_link
    find(channel_link_selector)
  end

  def channel_link_selector
    "nav a[href='#{organization_organization_channel_path(@organization, @channel)}']"
  end

  # Waits for the sidebar badge, which comes over the cable
  def assert_badge(count)
    assert_selector channel_link_selector, text: /mark-unread-room\s*#{count}/
  end

  test "marks a middle message unread, and the channel stays unread until it is opened again" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") do
      assert_text "Line 5"
      assert_no_selector "[role='separator']"
    end
    within(channel_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }

    middle = find("#messages [data-message-id='#{@messages[2].id}']")
    choose_message_action(middle, "Mark unread")

    # Lines 3, 4 and 5 are unread again
    assert_badge 3
    within("#messages") do
      assert_selector "[role='separator'][aria-label='New messages'] + [data-message-id='#{@messages[2].id}']"
      assert_selector "[role='separator']", count: 1
    end
    assert_equal 3, @membership.reload.unread_count

    # Still on the channel, a live message would mark it read; it is added
    # to the count instead
    MessageCreationService.create(params: { content: "<div>Line 6 <span>@Unread Reader</span></div>" }, user: @poster,
                                  channel: @channel, organization: @organization)
    within("#messages") { assert_text "Line 6" }
    assert_badge 4
    sleep 1
    assert_equal 4, @membership.reload.unread_count
    assert_badge 4

    # Opened again, the separator is above that message and the channel is read
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") do
      assert_selector "[role='separator'][aria-label='New messages'] + [data-message-id='#{@messages[2].id}']"
    end
    assert_until { @membership.reload.unread_count.zero? }
    within(channel_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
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
