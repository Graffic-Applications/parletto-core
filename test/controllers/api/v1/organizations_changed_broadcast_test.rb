require "test_helper"

# The requests that change someone's organizations reach their open tabs and
# devices, which refetch the organizations switcher (PCORE-651)
class Api::V1::OrganizationsChangedBroadcastTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("orgs-changed-owner@example.com", "Owner")
    @organization = create_organization("Orgs Changed Org")
    @member = create_user("orgs-changed-member@example.com", "Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  def stream(user)
    NotificationsChannel.broadcasting_for(user)
  end

  test "creating an organization tells the creator's other tabs and devices" do
    log_in_as(@user)
    get api_v1_organizations_path, as: :json

    post api_v1_organizations_path, params: { organization: { name: "Brand New Org" } }, as: :json
    assert_response :success

    created = Organization.find_by!(name: "Brand New Org")
    assert_broadcast_on(stream(@user), type: "organizations_changed", organization_id: created.id)
  end

  test "removing a member tells the member" do
    log_in_as(@user)
    get api_v1_organizations_path, as: :json

    assert_broadcast_on(stream(@member), type: "organizations_changed", organization_id: @organization.id) do
      delete remove_member_api_v1_organization_path(@organization, user_id: @member.id), as: :json
    end
    assert_response :success
  end

  test "uploading an icon tells every member" do
    log_in_as(@user)
    get api_v1_organizations_path, as: :json

    assert_broadcast_on(stream(@member), type: "organizations_changed", organization_id: @organization.id) do
      post icon_api_v1_organization_path(@organization),
        params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    end
    assert_response :success
  end
end
