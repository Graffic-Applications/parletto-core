require "application_system_test_case"

# One click on "Mark all as read" clears every unread badge in the
# sidebar, they stay cleared after a reload, and the channel opened next has
# no "New messages" divider.
class MarkAllReadSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("mark-all-system@example.com", "Mark All")
    @organization = create_organization("Mark All Org")
    @other = create_user("mark-all-sender@example.com", "Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @channels = %w[alpha-room beta-room].map do |name|
      channel = create_channel(name)
      # Read an hour ago, so without mark-all-read the divider would show
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # Unread from another user: two in alpha, one in beta
    [ @channels[0], @channels[0], @channels[1] ].each_with_index do |channel, i|
      message = Message.create!(user: @other, channel: channel, content: "<div>Unread #{i}</div>")
      # Mentioning the user, so the rows have numbers (PCORE-479)
      Mention.create!(message: message, user: @user)
    end
    log_in_as(@user)
  end

  def channel_link_selector(channel)
    "nav a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  def channel_link(channel)
    find(channel_link_selector(channel))
  end

  test "clears both channels' badges, and a reload stays clean" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    # The counts can land after the names (PCORE-658), so wait for them
    assert_selector channel_link_selector(@channels[0]), text: /alpha-room\s*2/
    assert_selector channel_link_selector(@channels[1]), text: /beta-room\s*1/

    click_button "Mark all as read"

    assert_text "All caught up"
    @channels.each do |channel|
      within(channel_link(channel)) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    end
    assert_no_button "Mark all as read"
    assert_equal [ 0, 0 ], @channels.map { |c| c.channel_memberships.find_by(user: @user).unread_count }

    visit organization_organization_home_path(@organization)
    assert_selector "main", style: { transform: "none" }
    @channels.each do |channel|
      within(channel_link(channel)) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    end
    assert_no_button "Mark all as read"

    # The "New messages" divider follows last_read_at, so none shows
    channel_link(@channels[0]).click
    assert_selector "#messages [data-message-id]", text: "Unread 1"
    assert_no_selector "[role='separator'][aria-label='New messages']"
  end
end
