require "application_system_test_case"

# A host's MembershipPolicy refusing an invitation: the reason stays under
# the invite form until dismissed, on a phone too (PCORE-722).
class MembershipPolicyDeniedTest < ApplicationSystemTestCase
  REASON = "Your plan's 10 seats are all in use. The organization's owner can add seats on parletto.com.".freeze
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("membership-policy@example.com", "Membership Policy")
    @organization = create_organization("Membership Policy Org")
    log_in_as(@user)
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
  end

  test "on an iPhone-width screen a refused invitation's reason stays under the invite form" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    visit "/organizations/#{@organization.id}/settings/members"
    fill_in "Email Address", with: "invitee@example.com"

    with_membership_policy(DenyingPolicy.new(REASON)) do
      assert_no_difference -> { OrganizationInvitation.count } do
        click_button "Send Invitation"
        assert_selector "[data-policy-notice][role=status]", text: REASON
      end
    end
    assert_no_selector "[data-sonner-toast]"

    right = page.evaluate_script(%(document.querySelector("[data-policy-notice]").getBoundingClientRect().right))
    assert_operator right, :<=, IPHONE_WIDTH
    take_screenshot if ENV["SCREENSHOT"]

    find("[data-policy-notice] button[aria-label='Dismiss']").click
    assert_no_selector "[data-policy-notice]"
  end
end
