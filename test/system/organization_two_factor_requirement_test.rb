require "application_system_test_case"

# In an organization that requires two-factor sign-in, a member
# without it sees only the setup page, sets it up there and lands back on the
# channel they opened.
class OrganizationTwoFactorRequirementSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("tfa-required-owner@example.com", "Olive Owner")
    @organization = create_organization("Locked Down")
    @organization.update!(require_two_factor: true)
    @member = create_user("tfa-required-member@example.com", "Mia Member")
    @organization.organization_memberships.create!(user: @member, role: "member")
    @channel = create_channel("launch-plans")
    ChannelMembership.create!(user: @member, channel: @channel)
  end

  test "a member without two-factor sign-in sets it up on the interstitial and reaches the channel" do
    log_in_as(@member)
    # Right after signing in, the app's first API call is answered with
    # two_factor_required and lands here; wait for that before visiting
    assert_current_path %r{\A/organizations/#{@organization.id}/two-factor-required}
    assert_text "Set up two-factor sign-in to continue"

    channel_path = organization_organization_channel_path(@organization, @channel)
    visit channel_path
    assert_current_path organization_two_factor_required_path(@organization, return_to: channel_path)
    assert_text "Set up two-factor sign-in to continue"
    assert_text "Locked Down requires two-factor sign-in for all members."
    assert_current_path %r{\A/organizations/#{@organization.id}/two-factor-required}
    # Nothing of the organization's content
    assert_no_text "launch-plans"

    click_button "Set up two-factor sign-in"
    assert_selector "[aria-label='QR code for your authenticator app'] svg"
    fill_in "6-digit code from your app", with: ROTP::TOTP.new(@member.reload.otp_secret).now
    fill_in "two_factor_current_password", with: "parletto-demo-42"
    click_button "Turn on"

    assert_text "Save these recovery codes somewhere safe."
    click_button "I've saved my codes"

    assert_current_path channel_path
    assert_text "launch-plans"
    assert_text "This is the very beginning of the #launch-plans channel"
    assert @member.reload.two_factor_enabled?
  end
end
