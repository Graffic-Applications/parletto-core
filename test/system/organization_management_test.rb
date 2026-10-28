require "application_system_test_case"

class OrganizationManagementTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization-management@example.com", "Test User One")
  end

  test "user can create organization" do
    log_in_as(@user)

    visit onboarding_organizations_create_path
    fill_in "Organization Name", with: "New Organization"
    click_button "Create Organization"

    assert_current_path %r{\A/organizations/\d+}
    organization = Organization.find_by!(name: "New Organization")
    assert_current_path %r{\A/organizations/#{organization.id}}
    assert organization.organization_memberships.exists?(user: @user, role: "owner")
  end

  test "user can invite members" do
    organization = create_organization("Test Organization")
    log_in_as(@user)

    visit organization_organization_settings_members_path(organization)
    fill_in "email", with: "new@example.com"
    click_button "Send Invitation"

    assert_text "new@example.com"
    assert organization.organization_invitations.exists?(email: "new@example.com")
  end

  # PCORE-160: the notice about an invitation that was not emailed used to be a
  # toast that stayed open over the new row's Copy link and Rescind buttons.
  [ [ 1200, 800, false ], [ 390, 844, true ] ].each do |width, height, mobile|
    test "without email, the new invitation's Copy link works straight away at #{width}px" do
      organization = create_organization("Test Organization")
      log_in_as(@user)
      cdp("Emulation.setDeviceMetricsOverride", width: width, height: height, deviceScaleFactor: 1, mobile: mobile)
      cdp("Browser.grantPermissions", permissions: %w[clipboardReadWrite clipboardSanitizedWrite])

      with_mail_not_configured do
        visit organization_organization_settings_members_path(organization)
        fill_in "email", with: "ben@example.com"
        click_button "Send Invitation"
        assert_text "Email is not configured on this server."
      end

      invitation = organization.organization_invitations.find_by!(email: "ben@example.com")
      signup_url = "#{Capybara.current_session.server.base_url}/signup?invitation_token=#{invitation.token}"
      assert_selector "[role=status]", text: signup_url

      copy_link = find("button[aria-label='Copy invitation link for ben@example.com']")
      rescind = find("button", text: "Rescind", exact_text: true)
      assert_on_top copy_link
      assert_on_top rescind

      copy_link.click
      assert_text "Invitation link copied"
      assert_equal signup_url, page.evaluate_async_script("navigator.clipboard.readText().then(arguments[0])")
    ensure
      cdp("Emulation.clearDeviceMetricsOverride")
    end
  end

  test "user can manage settings" do
    organization = create_organization("Test Organization")
    log_in_as(@user)

    visit organization_organization_settings_details_path(organization)
    fill_in "name", with: "Updated Name"
    click_button "Save Changes"

    assert_text "Organization settings updated successfully!"
    assert_equal "Updated Name", organization.reload.name
  end

  # PCORE-199
  test "an owner sees the Export data section on Details and a member does not" do
    organization = create_organization("Test Organization")
    member = create_user("member-organization-management@example.com", "Test Member")
    @created_objects << OrganizationMembership.create!(user: member, organization: organization, role: "member")

    log_in_as(@user)
    visit organization_organization_settings_details_path(organization)
    assert_selector "main", style: { transform: "none" }
    within("section", text: "Export data") do
      link = find_link("Download export (JSON)")
      assert_equal "#{Capybara.current_session.server.base_url}/organizations/#{organization.id}/settings/export", link[:href]
      assert link[:download]
      assert_text "Includes channels, members and messages you can read as an owner. Uploaded files are linked, not included."
    end

    Capybara.reset_session!
    log_in_as(member)
    visit organization_organization_settings_path(organization)
    assert_current_path organization_organization_settings_membership_path(organization)
    assert_selector "main", style: { transform: "none" }
    assert_text "Leave organization"
    assert_no_text "Export data"
    assert_no_link "Download export (JSON)"

    visit organization_organization_settings_details_path(organization)
    assert_no_current_path organization_organization_settings_details_path(organization)
    assert_no_text "Export data"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  # Nothing, such as a toast, covers the middle of the element.
  def assert_on_top(element)
    covered_by = page.evaluate_script(<<~JS, element)
      ((el) => {
        el.scrollIntoView({ block: "center" });
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return el.contains(hit) ? null : hit && hit.outerHTML.slice(0, 120);
      })(arguments[0])
    JS
    assert_nil covered_by, "#{element.text} is covered"
  end
end
