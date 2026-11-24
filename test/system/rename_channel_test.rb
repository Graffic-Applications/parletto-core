require "application_system_test_case"

# "Rename channel" in the channel actions menu. The renamer's header
# and sidebar update, and so do other members', over their NotificationsChannel
# stream, without a reload.
class RenameChannelTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("rename-olive@example.com", "Olive Owner")
    @bruno = create_user("rename-bruno@example.com", "Bruno Member")
    @organization = create_organization("Rename Org")
    @created_objects << OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = create_channel("release-planning")
    [ @user, @bruno ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    create_channel("Roadmap")
  end

  test "renaming from the menu updates the header and every member's sidebar live" do
    using_session(:bruno) do
      log_in_as(@bruno)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "release-planning"
    end

    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    find("button[aria-label='Channel actions']").click
    click_button "Rename channel"
    within("[role=dialog]") do
      fill_in "Channel name", with: "General"
      click_button "Rename"
      assert_text "Name can't be General"

      fill_in "Channel name", with: "roadmap"
      click_button "Rename"
      assert_text "Name is already used by another channel in this organization"

      fill_in "Channel name", with: "launch-planning"
      click_button "Rename"
    end

    # The old name stays only in the rename line (PCORE-531)
    rename_line = "renamed the channel from #release-planning to #launch-planning"
    assert_no_selector "[role=dialog]"
    assert_text "launch-planning"
    assert_selector "[data-system-message='system_rename']", text: rename_line
    assert_no_text(/release-planning(?! to #launch-planning)/)

    using_session(:bruno) do
      assert_text "launch-planning"
      assert_selector "[data-system-message='system_rename']", text: rename_line
      assert_no_text(/release-planning(?! to #launch-planning)/)
    end
    assert_equal "launch-planning", @channel.reload.name
  end
end
