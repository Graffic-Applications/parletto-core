require "application_system_test_case"

# PCORE-288: from the two-factor requirement in Settings → Details an owner
# opens Settings → Members narrowed to the members without two-factor
# sign-in; members who have it carry a 2FA badge.
class MemberTwoFactorStatusSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("tfa-status-sys-owner@example.com", "Olive Owner")
    @organization = create_organization("Status Check")
    @member = create_user("tfa-status-sys-member@example.com", "Mia Member")
    @secure = create_user("tfa-status-sys-secure@example.com", "Sam Secure")
    [ @member, @secure ].each { |user| @organization.organization_memberships.create!(user: user, role: "member") }
    @secure.start_two_factor_setup!
    @secure.enable_two_factor!(ROTP::TOTP.new(@secure.reload.otp_secret).now)
  end

  test "an owner follows the requirement's link to the members without two-factor sign-in" do
    log_in_as(@user)
    visit organization_organization_settings_details_path(@organization)
    click_link "See who has not set it up yet"

    assert_current_path "#{organization_organization_settings_members_path(@organization)}?filter=without-two-factor"
    assert_checked_field "Without two-factor sign-in"
    assert_text "2 of 3 without two-factor sign-in."
    assert_selector "h4", text: "Mia Member"
    assert_selector "h4", text: "Olive Owner"
    assert_no_selector "h4", text: "Sam Secure"

    uncheck "Without two-factor sign-in"
    assert_selector "h4", text: "Sam Secure"
    assert_selector "[aria-label='Two-factor sign-in on']", count: 1
    within(find("h4", text: "Sam Secure").find(:xpath, "..")) do
      assert_selector "[aria-label='Two-factor sign-in on']", text: "2FA"
    end
  end
end
