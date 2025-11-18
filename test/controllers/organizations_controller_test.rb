require "test_helper"

class OrganizationsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-org-controllers@example.com", "Test User One")
    log_in_as(@user)
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should get new" do
    get new_organization_path
    assert_response :success
  end

  test "should create organization" do
    assert_difference "Organization.count", 1 do
      post organizations_path, params: { organization: { name: "New Organization" } }
    end

    assert_redirected_to channels_path
    org = Organization.last
    @created_objects << org
    assert org.organization_memberships.exists?(user: @user, role: "owner")
  end

  test "should create organization via JSON" do
    assert_difference "Organization.count", 1 do
      post organizations_path, params: { organization: { name: "New Organization" }, format: :json }
    end

    org = Organization.last
    @created_objects << org
    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
  end

  test "should not create organization with invalid name" do
    assert_no_difference "Organization.count" do
      post organizations_path, params: { organization: { name: "" } }
    end
  end

  test "should show organization" do
    org = create_organization("Test Organization")
    get organization_path(org)
    assert_redirected_to organization_organization_settings_path(org)
  end

  test "should switch organization" do
    org = create_organization("Test Organization")
    membership = OrganizationMembership.find_or_create_by!(user: @user, organization: org) do |om|
      om.role = "member"
    end
    @created_objects << membership

    patch switch_organization_path(org)
    assert_redirected_to channels_path
    assert_equal org.id, session[:current_organization_id]
  end

  test "should not switch to organization without membership" do
    org2 = Organization.create!(name: name)
    @created_objects << org2

    patch switch_organization_path(org2)
    assert_redirected_to channels_path
    assert_not_equal org2.id, session[:current_organization_id]
  end
end
