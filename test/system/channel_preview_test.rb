require "application_system_test_case"

# PCORE-258: a public channel the user hasn't joined opens as a read-only
# preview from the channel browser, with a Join bar where the composer goes.
# Joining swaps in the composer without a reload.
class ChannelPreviewTest < ApplicationSystemTestCase
  JOIN_BAR = "[role='region'][aria-label='Join channel']".freeze

  def setup
    @created_objects = []
    @user = create_user("channel-preview-author@example.com", "Preview Author")
    @visitor = create_user("channel-preview-visitor@example.com", "Preview Visitor")
    @organization = create_organization("Channel Preview Org")
    OrganizationMembership.create!(user: @visitor, organization: @organization, role: "member")
    @channel = create_channel("preview-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Kickoff notes are up</div>")
    log_in_as(@visitor)
  end

  test "a public channel opens from the browser as a preview, and joining it lets the user post" do
    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "preview-room"
    find("[role='option']", text: "preview-room").click

    assert_current_path organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Kickoff notes are up" }
    within(JOIN_BAR) { assert_text "You're previewing this channel. Join it to post, reply and react." }
    assert_no_selector "trix-editor[aria-label^='Message']"
    assert_not ChannelMembership.exists?(user: @visitor, channel: @channel)

    # The desktop channel pane slides in; click once it is still
    assert_selector "main", style: { transform: "none" }
    within(JOIN_BAR) { click_button "Join channel" }

    composer = find("trix-editor[aria-label^='Message']")
    assert_no_selector JOIN_BAR
    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert ChannelMembership.exists?(user: @visitor, channel: @channel)
    # The sidebar lists it now
    assert_selector "a[href='#{organization_organization_channel_path(@organization, @channel)}']"

    composer.click
    composer.send_keys("Glad to be here", :enter)

    within("#messages") { assert_text "Glad to be here" }
    assert_includes @channel.messages.where(user: @visitor).last.content.to_s, "Glad to be here"
  end
end
