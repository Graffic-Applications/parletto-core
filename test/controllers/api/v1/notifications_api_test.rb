require "test_helper"

# The notification inbox from the invitee's side: an owner of another
# organization invites them, and they list, read, accept or decline it
# whichever organization they have open.
class Api::V1::NotificationsApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  setup do
    @created_objects = []
    @user = create_user("inbox-api-owner@example.com", "Olive Owner")
    @organization = create_organization("Acme")
    @invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "inbox-api-invitee@example.com")

    # The invitee, in an organization of their own, which is the one open
    @user = create_user("inbox-api-invitee@example.com", "Ivy Invitee")
    @home = create_organization("Home Org")
    @invitee = @user
    @notification = UserNotification.notify_invitation(@invitation)
    log_in_as(@invitee)
  end

  test "lists the pending invitation with its organization and inviter, unread, from another organization" do
    get api_v1_notifications_path, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal 1, body["unread_count"]
    item = body["notifications"].sole
    assert_equal [ @notification.id, "organization_invitation", false ], item.values_at("id", "kind", "read")
    assert_equal({ "id" => @organization.id, "name" => "Acme", "member_count" => 1 }, item.dig("invitation", "organization"))
    assert_equal "Olive Owner", item.dig("invitation", "invited_by_name")
    assert_equal "member", item.dig("invitation", "role")
  end

  test "lists it with no organization at all" do
    OrganizationMembership.where(user: @invitee).delete_all

    get api_v1_notifications_path, as: :json

    assert_response :success
    assert_equal [ @notification.id ], response.parsed_body["notifications"].map { |n| n["id"] }
  end

  test "reading clears the badge and tells the user's other tabs, keeping the order" do
    arrived_at = @notification.updated_at
    assert_broadcasts(NotificationsChannel.broadcasting_for(@invitee), 1) do
      post api_v1_notifications_read_path, as: :json
    end

    assert_response :success
    assert @notification.reload.read?
    assert_equal arrived_at, @notification.updated_at
    get api_v1_notifications_path, as: :json
    assert_equal [ 0, true ], [ response.parsed_body["unread_count"], response.parsed_body["notifications"].sole["read"] ]
  end

  test "accept joins the organization, makes it the current one and empties the inbox" do
    post api_v1_accept_notification_path(@notification), as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal [ true, @organization.id, "/organizations/#{@organization.id}" ],
      [ body["success"], body.dig("organization", "id"), body["redirect_url"] ]
    assert @invitee.member_of?(@organization)
    assert @invitation.reload.accepted?
    assert_equal @organization.id, session[:current_organization_id]
    assert_equal "member_joined", @organization.audit_events.order(:id).last.action

    get api_v1_notifications_path, as: :json
    assert_empty response.parsed_body["notifications"]
  end

  test "decline deletes the invitation so the owner can invite again, and logs who declined" do
    assert_difference "OrganizationInvitation.count", -1 do
      post api_v1_decline_notification_path(@notification), as: :json
    end

    assert_response :success
    assert_not @invitee.member_of?(@organization)
    assert_not UserNotification.exists?(@notification.id)
    event = @organization.audit_events.order(:id).last
    assert_equal [ "member_invitation_declined", @invitee, "inbox-api-invitee@example.com" ],
      [ event.action, event.actor, event.metadata["email"] ]
    get api_v1_notifications_path, as: :json
    assert_empty response.parsed_body["notifications"]
  end

  test "an expired or rescinded invitation, or someone else's, can't be answered" do
    @invitation.update!(expires_at: 1.minute.ago)
    post api_v1_accept_notification_path(@notification), as: :json
    assert_response :not_found
    assert_not @invitee.member_of?(@organization)

    @invitation.update!(expires_at: 1.day.from_now)
    stranger = create_user("inbox-api-stranger@example.com", "Sam Stranger")
    delete session_path
    log_in_as(stranger)
    post api_v1_decline_notification_path(@notification), as: :json
    assert_response :not_found
    assert OrganizationInvitation.exists?(@invitation.id)
  end

  test "the owner rescinding it drops it from the invitee's inbox, live" do
    delete session_path
    log_in_as(@invitation.invited_by)

    assert_broadcasts(NotificationsChannel.broadcasting_for(@invitee), 1) do
      delete rescind_invitation_api_v1_organization_path(@organization, invitation_id: @invitation.id), as: :json
    end

    assert_response :success
    assert_empty UserNotification.listed(@invitee)
  end

  test "signed out is a 401" do
    delete session_path

    get api_v1_notifications_path, as: :json

    assert_response :unauthorized
  end
end
