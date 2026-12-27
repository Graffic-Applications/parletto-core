require "test_helper"

# The React layout names the organization the page's load left the session
# in. Opening an organization's page moves the session there, so the page
# doesn't switch it again later: another tab may have moved it since, and
# that choice stands (PCORE-820).
class LayoutSessionOrganizationTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("layout-session-org@example.com", "Layout Org Person")
    @org_a = create_organization("Layout Org A")
    @org_b = create_organization("Layout Org B")
  end

  test "an organization's page names that organization" do
    log_in_as @user
    get organization_organization_channel_path(@org_b, @org_b.channels.find_by!(name: "General"))

    assert_response :success
    assert_select "body[data-session-organization-id=?]", @org_b.id.to_s

    get organization_organization_channel_path(@org_a, @org_a.channels.find_by!(name: "General"))
    assert_select "body[data-session-organization-id=?]", @org_a.id.to_s
  end

  test "a page served without a session names none" do
    get login_path

    assert_select "body[data-session-organization-id]", count: 0
  end
end
