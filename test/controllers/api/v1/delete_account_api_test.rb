require "test_helper"

# PCORE-168: DELETE /api/v1/users/current anonymizes the account. It needs the
# current password, refuses a sole owner whose organization has other members,
# and keeps the messages the person wrote.
class Api::V1::DeleteAccountApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("leaving@example.com", "Leaving Person")
    @teammate = create_user("staying@example.com", "Staying Person")
    @organization = Organization.create!(name: "Delete Account Org")
    @organization.organization_memberships.create!(user: @teammate, role: "owner")
    @organization.organization_memberships.create!(user: @user, role: "member")
    @channel = @organization.channels.find_by!(name: "General")
    @user.ensure_membership_in(@channel)
    @teammate.ensure_membership_in(@channel)
    @message = @channel.messages.create!(user: @user, content: "<div>Hello from the leaver</div>")
    @reply = @channel.messages.create!(user: @teammate, thread_root: @message, content: "<div>A reply</div>")
    @message.reactions.create!(user: @user, emoji: "👍")
    @other_session = @user.sessions.create!(user_agent: "Other browser", ip_address: "10.0.0.2", last_seen_at: Time.current)
    log_in_as(@user)
  end

  test "is refused without the current password and changes nothing" do
    delete "/api/v1/users/current", as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert_not_deleted
  end

  test "is refused with a wrong current password and changes nothing" do
    delete "/api/v1/users/current", params: { current_password: "wrong-password" }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert_not_deleted
  end

  test "anonymizes the user, signs them out and keeps their messages" do
    pending_invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com")

    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert_equal "/login", response.parsed_body["redirect_url"]
    assert_equal "Your account has been deleted.", flash[:notice]

    @user.reload
    assert @user.deleted?
    assert_equal "Deleted user", @user.name
    assert_equal "deleted-#{@user.id}@parletto.invalid", @user.email
    assert_nil @user.description
    assert_not @user.authenticate("parletto-demo-42")
    assert_empty @user.sessions
    assert_empty @user.organization_memberships
    assert_not @channel.channel_memberships.exists?(user: @user)
    assert_not OrganizationInvitation.exists?(pending_invitation.id)

    assert Message.exists?(@message.id)
    assert Message.exists?(@reply.id)
    assert_equal 1, @message.reactions.where(user: @user).count

    # This session is gone too.
    get "/api/v1/users/current", as: :json
    assert_response :unauthorized
  end

  test "the deleted user's messages render as Deleted user without a photo" do
    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json
    assert_response :success

    log_in_as(@teammate)
    get "/api/v1/channels/#{@channel.id}/messages", as: :json

    assert_response :success
    message = response.parsed_body["messages"].find { |m| m["id"] == @message.id }
    assert_equal "Deleted user", message["user"]["name"]
    assert_nil message["user"]["photo_url"]
  end

  test "a deleted user can no longer sign in" do
    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json
    assert_response :success

    post session_path, params: { session: { email: "leaving@example.com", password: "parletto-demo-42" } }, as: :json
    assert_response :unauthorized
  end

  test "is refused for the sole owner of an organization that has other members" do
    @organization.organization_memberships.find_by!(user: @user).update!(role: "owner")
    @organization.organization_memberships.find_by!(user: @teammate).update!(role: "member")

    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json

    assert_response :unprocessable_entity
    assert_match "You're the only owner of Delete Account Org", response.parsed_body["errors"].first
    assert_match "Make another member an owner or remove the other members first", response.parsed_body["errors"].first
    assert_not_deleted
  end

  test "an owner alongside another owner can delete their account" do
    @organization.organization_memberships.find_by!(user: @user).update!(role: "owner")

    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert @user.reload.deleted?
    assert Organization.exists?(@organization.id)
  end

  test "an organization the user is the only member of is deleted with the account" do
    solo = Organization.create!(name: "Solo Org")
    solo.organization_memberships.create!(user: @user, role: "owner")

    delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json

    assert_response :success
    assert_not Organization.exists?(solo.id)
    assert Organization.exists?(@organization.id)
  end

  private

  def assert_not_deleted
    @user.reload
    assert_not @user.deleted?
    assert_equal "Leaving Person", @user.name
    assert_equal "leaving@example.com", @user.email
    assert @user.authenticate("parletto-demo-42")
    assert Session.exists?(@other_session.id)
    assert @user.member_of?(@organization)
  end
end
