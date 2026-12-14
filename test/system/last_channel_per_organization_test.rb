require "application_system_test_case"

# Switching organizations in the rail reopens the channel or DM last opened
# in the organization switched to (PCORE-619)
class LastChannelPerOrganizationSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  SIDEBAR = "nav[aria-label='Channels and direct messages']".freeze

  def setup
    @created_objects = []
    @friend = @user = create_user("last-channel-sys-friend@example.com", "Fay Friend")
    @org_a = create_organization("Alpha Org")
    @user = create_user("last-channel-sys-owner@example.com", "Lia Owner")
    @org_a.organization_memberships.create!(user: @user, role: "member")
    @org_b = create_organization("Beta Org")
    @dm = Channel.find_or_create_dm([ @user.id, @friend.id ], @org_a)
    @organization = @org_b
    @x = create_channel("x-marks")
    ChannelMembership.find_or_create_by!(user: @user, channel: @x)
    @user.update_column(:last_organization_id, @org_a.id)
  end

  test "switching back and forth reopens the DM in one organization and the channel in the other" do
    log_in_as(@user)
    visit organization_organization_channel_path(@org_a, @dm)
    assert_selector COMPOSER
    wait_until_remembered @org_a, @dm

    switch_to @org_b
    assert_selector SIDEBAR
    within(SIDEBAR) { click_link "x-marks" }
    assert_current_path organization_organization_channel_path(@org_b, @x)
    assert_selector COMPOSER
    wait_until_remembered @org_b, @x

    switch_to @org_a
    assert_current_path organization_organization_channel_path(@org_a, @dm)
    assert_selector COMPOSER

    switch_to @org_b
    assert_current_path organization_organization_channel_path(@org_b, @x)
    assert_selector COMPOSER
    assert_no_text "Channel not found"
  end

  test "a remembered channel the user has left opens the organization's home instead" do
    OrganizationMembership.find_by!(user: @user, organization: @org_b).update_column(:last_channel_id, @x.id)
    ChannelMembership.find_by!(user: @user, channel: @x).destroy!
    log_in_as(@user)
    visit organization_organization_root_path(@org_a)
    assert_selector SIDEBAR

    switch_to @org_b
    assert_current_path organization_organization_root_path(@org_b)
    assert_no_text "Channel not found"
  end

  private

  def switch_to(organization)
    find("aside button[title='#{organization.name}']").click
  end

  def wait_until_remembered(organization, channel)
    membership = OrganizationMembership.find_by!(user: @user, organization: organization)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    until membership.reload.last_channel_id == channel.id
      flunk "#{channel.name} was not remembered" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end
end
