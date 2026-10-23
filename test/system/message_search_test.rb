require "application_system_test_case"

# PCORE-124: search from the sidebar, then open a result.
class MessageSearchSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("search-system@example.com", "Search System")
    @organization = create_organization("Search System Org")
    @channel = create_channel("search-system-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Kickoff agenda for the offsite</div>")
    @reply = Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Offsite moved to Thursday</div>")
    log_in_as(@user)
  end

  test "searching lists matches and opening a reply opens its thread" do
    visit organization_organization_root_path(@organization)

    fill_in "Search messages", with: "offsite"

    within("[aria-label='Message search results']") do
      assert_text "Kickoff agenda for the offsite"
      click_on "Offsite moved to Thursday"
    end

    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root, message: @reply.id)
    assert_no_selector "[aria-label='Message search results']"
    assert_text "Offsite moved to Thursday"
  end

  test "opening a top-level message opens its channel" do
    visit organization_organization_root_path(@organization)

    fill_in "Search messages", with: "kickoff"
    within("[aria-label='Message search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("#messages") { assert_text "Kickoff agenda for the offsite" }
  end
end
