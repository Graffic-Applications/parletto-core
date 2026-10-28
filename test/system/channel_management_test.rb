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

    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "launch-plans"
    click_button "Create"
    within("[role=dialog]") { click_button "Skip" }

    assert_current_path %r{\A/organizations/#{@organization.id}/channels/\d+\z}
    channel = @organization.channels.find_by!(name: "launch-plans")
    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.channel_memberships.exists?(user: @user)
  end

  test "user can create a private channel that other members can't find" do
    visit organization_organization_new_channel_path(@organization)

    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "roadmap-secret"
    check "Make this channel private"
    click_button "Create"
    within("[role=dialog]") { click_button "Skip" }

    channel = @organization.channels.find_by!(name: "roadmap-secret")
    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.private_channel?
    assert channel.channel_memberships.exists?(user: @user)
    # Lucide's Lock icon renders as svg.lucide-lock, in the sidebar and header.
    assert_selector "a[href='#{organization_organization_channel_path(@organization, channel)}'] svg.lucide-lock"
    assert_selector "svg.lucide-lock", minimum: 2

    other = create_user("test2-channel-management@example.com", "Test User Two")
    @created_objects << OrganizationMembership.create!(user: other, organization: @organization, role: "member")
    public_channel = Channel.create!(name: "roadmap-open", organization: @organization, kind: :public_channel, created_by: @user)
    @created_objects << public_channel

    Capybara.reset_session!
    log_in_as(other)
    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "roadmap"

    # The public match proves the search ran; the private one is left out.
    assert_text "roadmap-open"
    assert_no_text "roadmap-secret"
  end

  test "user can join channel" do
    channel = Channel.create!(name: "public-room", organization: @organization, kind: :public_channel, created_by: @user)
    channel.channel_memberships.where(user: @user).destroy_all

    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "public-room"
    click_button "Join"

    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.channel_memberships.exists?(user: @user)
  end
end
