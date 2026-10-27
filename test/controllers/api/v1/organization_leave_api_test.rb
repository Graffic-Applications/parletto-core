require "test_helper"

# PCORE-169: any member can leave an organization themselves.
class Api::V1::OrganizationLeaveApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("leave-owner@example.com", "Owner")
    @organization = create_organization("Leave Org")
    @member = create_user("leave-member@example.com", "Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  test "a member leaves and loses the organization and all its channel memberships, DMs included" do
    channel = create_channel("random")
    channel.channel_memberships.create!(user: @member)
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)

    other_org = Organization.create!(name: "Other Org")
    OrganizationMembership.create!(user: @member, organization: other_org, role: "member")

    log_in_as(@member)
    assert_difference -> { @member.channel_memberships.count }, -3 do
      delete leave_api_v1_organization_path(@organization), as: :json
    end

    assert_response :success
    assert_equal "You've left Leave Org.", JSON.parse(response.body)["message"]
    assert_not @member.member_of?(@organization)
    assert_not ChannelMembership.exists?(user: @member, channel: dm)
    assert ChannelMembership.exists?(user: @user, channel: dm), "the other person keeps the DM"
    assert @member.member_of?(other_org)
    assert ChannelMembership.exists?(user: @member, channel: other_org.channels.find_by(name: "General"))
  end

  test "a member who left can no longer open the organization" do
    log_in_as(@member)
    delete leave_api_v1_organization_path(@organization), as: :json
    assert_response :success

    get api_v1_organization_path(@organization), as: :json
    assert_response :not_found
  end

  test "the only owner is refused" do
    log_in_as(@user)
    assert_no_difference -> { OrganizationMembership.count } do
      delete leave_api_v1_organization_path(@organization), as: :json
    end

    assert_response :unprocessable_entity
    assert_equal [ "You are the last owner. Make someone else an owner or delete the organization first." ],
      JSON.parse(response.body)["errors"]
    assert @user.member_of?(@organization)
  end

  test "an owner can leave when there is another owner" do
    @member.organization_membership_for(@organization).update!(role: "owner")

    log_in_as(@user)
    delete leave_api_v1_organization_path(@organization), as: :json

    assert_response :success
    assert_not @user.member_of?(@organization)
    assert @member.owner_of?(@organization)
  end

  test "a non-member gets 404" do
    outsider = create_user("leave-outsider@example.com", "Outsider")
    log_in_as(outsider)

    assert_no_difference -> { OrganizationMembership.count } do
      delete leave_api_v1_organization_path(@organization), as: :json
    end
    assert_response :not_found
  end

  test "leaving requires a login" do
    delete leave_api_v1_organization_path(@organization), as: :json
    assert_response :unauthorized
  end
end
