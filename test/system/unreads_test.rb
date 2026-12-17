require "application_system_test_case"

# Another user posts in two channels; the sidebar's Unreads entry
# carries the total, the Unreads page shows both channels with their
# messages, and Mark as read on one clears it there and its sidebar badge.
class UnreadsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("unreads-system@example.com", "Unreads Reader")
    @organization = create_organization("Unreads Org")
    @other = create_user("unreads-sender@example.com", "Unreads Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @channels = %w[north-room south-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago, unread_count: 0)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    Message.create!(user: @other, channel: @channels[0], content: "<div>North one</div>")
    Message.create!(user: @other, channel: @channels[0], content: "<div>North two</div>")
    @south = Message.create!(user: @other, channel: @channels[1], content: "<div>South one</div>")
    log_in_as(@user)
  end

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  def channel_link(channel)
    sidebar.find("a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def unreads_link(**options)
    sidebar.find("a[href='#{organization_organization_unreads_path(@organization)}']", **options)
  end

  # Waits for the count: the sidebar shows "Unreads" before its counts load
  def assert_unreads_count(count)
    assert unreads_link(text: /Unreads\s*#{count}/)
  end

  test "lists both channels, Mark as read clears one and its badge" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    assert_unreads_count 3

    unreads_link.click
    assert_current_path organization_organization_unreads_path(@organization)

    north = find("section[data-unreads-group='#{@channels[0].id}']")
    south = find("section[data-unreads-group='#{@channels[1].id}']")
    within(north) do
      assert_text "#north-room"
      assert_text "North one"
      assert_text "North two"
    end
    within(south) { assert_text "South one" }

    within(north) { click_button "Mark as read" }

    assert_no_selector "section[data-unreads-group='#{@channels[0].id}']"
    assert_selector "section[data-unreads-group='#{@channels[1].id}']", text: "South one"
    # Plain unreads make a channel bold, with no number (PCORE-479)
    within(channel_link(@channels[0])) { assert_no_selector "[data-sidebar-unread]" }
    within(channel_link(@channels[1])) { assert_selector "[data-sidebar-unread]", text: "south-room" }
    sidebar.assert_no_selector "a[href='#{organization_organization_channel_path(@organization, @channels[1])}']", text: /south-room\s*1/
    assert_unreads_count 1
    assert_equal [ 0, 1 ], @channels.map { |c| c.channel_memberships.find_by(user: @user).unread_count }

    # A message opens with its message link
    find("section[data-unreads-group='#{@channels[1].id}'] a", text: "South one").click
    assert_current_path organization_organization_channel_path(@organization, @channels[1], message: @south.id)
    assert_selector "[data-message-id='#{@south.id}']", text: "South one"
  end

  # Another member replies in the user's thread and mentions them. The reply puts a
  # badge on the channel and on Unreads, so the page lists it, and it opens
  # in its thread.
  test "a reply in the user's thread is listed under its badge and opens the thread" do
    channel = @channels[0]
    root = Message.create!(user: @user, channel: channel, content: "<div>My question</div>", created_at: 2.hours.ago)
    @channels.each { |c| c.channel_memberships.find_by!(user: @user).update!(last_read_at: Time.current, unread_count: 0) }
    reply = ThreadReplyService.create(message: Message.new(content: "<div>The thread answer <span>@Unreads Reader</span></div>"), user: @other,
                                      channel: channel, root_message: root, organization: @organization).message

    visit organization_organization_home_path(@organization)
    assert_selector "main", style: { transform: "none" }
    assert sidebar.find("a[href='#{organization_organization_channel_path(@organization, channel)}']", text: /north-room\s*1/)
    assert_unreads_count 1

    unreads_link.click
    group = find("section[data-unreads-group='#{channel.id}']")
    within(group) do
      assert_text "The thread answer"
      assert_text "Replied in a thread"
      find("a", text: "The thread answer").click
    end

    assert_current_path "/organizations/#{@organization.id}/channels/#{channel.id}/threads/#{root.id}?message=#{reply.id}"
    assert_selector "[data-message-id='#{reply.id}']", text: "The thread answer"
  end
end
