require "application_system_test_case"

# An admin removes a member on the Members page and sees it in
# Organization Settings → Audit log.
class AuditLogSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("audit-system-owner@example.com", "Audit Admin")
    @member = create_user("audit-system-member@example.com", "Removed Rita")
    @organization = create_organization("Audit System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "an admin removes a member and sees the entry in the audit log" do
    log_in_as(@user)
    visit organization_organization_settings_members_path(@organization)
    assert_text "Removed Rita"
    find("button[aria-label='Actions for Removed Rita']").click
    click_button "Remove Member"
    within("[role='dialog']") { click_button "Remove Member" }
    assert_no_text "Removed Rita"
    assert_not @member.member_of?(@organization)

    visit organization_organization_settings_audit_log_path(@organization)
    assert_text "Who joined, left, was removed or changed role"
    within("ul[aria-label='Audit log']") do
      assert_text "Audit Admin removed Removed Rita"
    end
  end

  test "an admin picks Security and sees only the two-factor and password rows" do
    now = Time.current
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_removed", target: @member, created_at: now - 4.minutes)
    AuditEvent.create!(organization: @organization, actor: @user, action: "two_factor_required", created_at: now - 3.minutes)
    AuditEvent.create!(organization: @organization, actor: @user, action: "message_retention_changed", metadata: { from: nil, to: 30 }, created_at: now - 2.minutes)
    AuditEvent.create!(organization: @organization, actor: @member, action: "password_changed", created_at: now - 1.minute)

    log_in_as(@user)
    visit organization_organization_settings_audit_log_path(@organization)
    within("ul[aria-label='Audit log']") { assert_text "Audit Admin set message retention to 30 days" }

    select "Security", from: "Kind"
    within("ul[aria-label='Audit log']") do
      assert_text "Removed Rita changed their password"
      assert_text "Audit Admin required two-factor sign-in"
      assert_no_text "message retention"
      assert_no_text "removed Removed Rita"
      assert_selector "li", count: 2
    end
    assert_current_path(/kind=security/)

    select "Removed Rita", from: "Member"
    within("ul[aria-label='Audit log']") do
      assert_text "Removed Rita changed their password"
      assert_selector "li", count: 1
    end
    assert_current_path(/kind=security&actor_id=#{@member.id}/)

    select "Channels", from: "Kind"
    assert_text "No events of this kind yet."
  end

  test "an admin narrows the log to a date range" do
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_removed", target: @member, created_at: Time.utc(2026, 10, 1, 12))
    AuditEvent.create!(organization: @organization, actor: @user, action: "two_factor_required", created_at: Time.utc(2026, 10, 2, 12))
    AuditEvent.create!(organization: @organization, actor: @member, action: "password_changed", created_at: Time.utc(2026, 10, 3, 12))

    log_in_as(@user)
    visit organization_organization_settings_audit_log_path(@organization)
    within("ul[aria-label='Audit log']") { assert_selector "li", count: 3 }

    # Typed, as a person would (en-US: mm dd yyyy), so the partial years
    # 0002..0202 on the way to 2026 must not reach the filter. fill_in sets
    # the value by script, which React doesn't see as a change.
    find_field("From").send_keys("10022026")
    within("ul[aria-label='Audit log']") do
      assert_selector "li", count: 2
      assert_no_text "removed Removed Rita"
    end
    assert_current_path(/from=2026-10-02/)

    find_field("To").send_keys("10022026")
    within("ul[aria-label='Audit log']") do
      assert_text "Audit Admin required two-factor sign-in"
      assert_selector "li", count: 1
    end
    assert_current_path(/from=2026-10-02&to=2026-10-02/)
    assert_selector "a[href='/api/v1/audit_events.csv?from=2026-10-02&to=2026-10-02']", text: "Download CSV"

    visit organization_organization_settings_audit_log_path(@organization, from: "2099-01-01")
    assert_text "No events in this range."
  end

  # PCORE-789: the Member select took the width of its longest option and
  # ran off a 360px screen.
  test "the filters fit a 360px phone with a long member name" do
    long = create_user("audit-system-long@example.com", "Maximiliana Wolfeschlegelsteinhausen-Bergerdorff")
    OrganizationMembership.create!(user: long, organization: @organization, role: "member")

    log_in_as(@user)
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 800, deviceScaleFactor: 2, mobile: true)
    visit organization_organization_settings_audit_log_path(@organization)
    assert_selector "#audit-log-member option", text: long.name, visible: :all
    # Measure once the phone slide-in has finished
    assert_selector "main", style: { transform: "none" }

    widths = page.evaluate_script(<<~JS)
      (() => {
        const select = document.getElementById("audit-log-member");
        const content = select.closest(".max-w-6xl").getBoundingClientRect();
        return {
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
          selectRight: select.getBoundingClientRect().right,
          contentRight: content.right,
        };
      })()
    JS
    assert_operator widths["scroll"], :<=, widths["client"], widths.inspect
    # An ancestor clips sideways overflow, so also check the page content
    # and the select stay inside the screen.
    assert_operator widths["contentRight"], :<=, widths["client"], widths.inspect
    assert_operator widths["selectRight"], :<=, widths["contentRight"], widths.inspect
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
