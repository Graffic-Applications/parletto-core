require "application_system_test_case"

# Slack's Channel Managers (PCORE-980): the creator makes a plain member a
# manager from channel details, and the manager then renames the private
# channel and removes someone from it, which only owners and the creator
# could do before.
class ChannelManagersTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("managers-olive@example.com", "Olive Owner")
    @organization = create_organization("Managers Org")
    @bruno = create_user("managers-bruno@example.com", "Bruno Member")
    @cyd = create_user("managers-cyd@example.com", "Cyd Member")
    [ @bruno, @cyd ].each do |person|
      @created_objects << OrganizationMembership.create!(user: person, organization: @organization, role: "member")
    end
    @channel = Channel.create!(name: "design", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << @channel
    [ @user, @bruno, @cyd ].each { |person| ChannelMembership.create!(user: person, channel: @channel) }
  end

  test "the creator makes a member a manager, who renames the channel and removes a member" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    open_channel_details
    assert_selector "[data-testid='channel-details-managers']", text: "Olive Owner"
    find("button[aria-label='Edit channel managers']").click
    find("button[aria-label='Make Bruno Member channel manager']").click
    assert_text "Bruno Member is now a channel manager"
    assert_selector "button[aria-label='Remove Bruno Member as channel manager']"
    assert @channel.channel_memberships.find_by!(user: @bruno).manager?

    using_session(:bruno) do
      log_in_as(@bruno)
      visit organization_organization_channel_path(@organization, @channel)
      open_channel_details
      assert_selector "[data-testid='channel-details-managers']", text: "Bruno Member, Olive Owner"
      click_button "Rename channel"
      within("[role=dialog]") do
        fill_in "Channel name", with: "design-team"
        click_button "Rename"
      end
      assert_no_selector "[role=dialog]"
      assert_selector "[data-system-message='system_rename']", text: "renamed the channel from #design to #design-team"

      open_channel_details("Members")
      find("button[aria-label='Remove Cyd Member from channel']").click
      within("[role=alertdialog], [role=dialog]", text: "Remove Cyd Member") { click_button "Remove" }
      assert_text "Removed Cyd Member from #design-team"
    end

    assert_equal "design-team", @channel.reload.name
    assert_not @channel.channel_memberships.exists?(user: @cyd)
  end
end
