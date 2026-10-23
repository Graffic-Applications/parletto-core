require "application_system_test_case"

class ChannelManagementTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-channel-management@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    log_in_as(@user)
  end

  test "user can create channel" do
    visit organization_organization_new_channel_path(@organization)

    fill_in placeholder: "Search for channels or create a new one…", with: "launch-plans"
    click_button "Create"
    within("[role=dialog]") { click_button "Skip" }

    assert_current_path %r{\A/organizations/#{@organization.id}/channels/\d+\z}
    channel = @organization.channels.find_by!(name: "launch-plans")
    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.channel_memberships.exists?(user: @user)
  end

  test "user can join channel" do
    channel = Channel.create!(name: "public-room", organization: @organization, kind: :public_channel, created_by: @user)
    channel.channel_memberships.where(user: @user).destroy_all

    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search for channels or create a new one…", with: "public-room"
    click_button "Join"

    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.channel_memberships.exists?(user: @user)
  end
end
