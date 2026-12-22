require "test_helper"

# A host's extra organization settings links (PCORE-710): served in the
# organization JSON, only those for the member's role.
class Api::V1::OrganizationSettingsLinksApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("links-owner@example.com", "Owner")
    @organization = create_organization("Links Org")
    @member = create_user("links-member@example.com", "Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    Rails.configuration.x.organization_settings_links = [
      { label: "Billing", path: "/organizations/:id/billing", roles: %w[owner], web_only: true, icon: "credit-card" },
      { label: "Help", path: "/organizations/:id/help" }
    ]
  end

  def teardown
    Rails.configuration.x.organization_settings_links = nil
  end

  def settings_links
    get api_v1_organization_path(@organization), as: :json
    assert_response :success
    JSON.parse(response.body)["organization"]["settings_links"]
  end

  test "an owner gets every link, with the organization id filled in" do
    log_in_as(@user)
    assert_equal [
      { "label" => "Billing", "path" => "/organizations/#{@organization.id}/billing", "icon" => "credit-card", "web_only" => true },
      { "label" => "Help", "path" => "/organizations/#{@organization.id}/help", "icon" => nil, "web_only" => false }
    ], settings_links
  end

  test "a member gets only the links without roles" do
    log_in_as(@member)
    assert_equal [ "Help" ], settings_links.map { |link| link["label"] }
  end

  test "none when the host sets none" do
    Rails.configuration.x.organization_settings_links = nil
    log_in_as(@user)
    assert_equal [], settings_links
  end
end
