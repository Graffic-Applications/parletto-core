require "test_helper"

# The invitation email links to /invitations/:token: a signed-in invitee
# accepts there straight away; a signed-out one logs in or signs up and comes
# back; someone signed in as another email is told so (PCORE-596).
class InvitationLinksTest < ActionDispatch::IntegrationTest
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
    @invitee = new_user("invitee")
    @invitation = @organization.organization_invitations.create!(invited_by: @owner, email: @invitee.email)
  end

  def new_user(prefix)
    User.create!(name: prefix.capitalize, email: "#{prefix}-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
  end

  def log_in(user)
    post session_path, params: { session: { email: user.email, password: "parletto-demo-42" } }
  end

  test "a signed-in invitee opening the link gets the accept page, not the login screen" do
    log_in @invitee

    get invitation_path(@invitation.token)
    assert_response :success

    get invitation_path(@invitation.token), as: :json
    assert_response :success
    body = response.parsed_body
    assert_equal true, body["logged_in"]
    assert_equal true, body["email_matches"]
    assert_equal @organization.name, body["organization"]["name"]

    post invitation_path(@invitation.token)
    assert_redirected_to organization_organization_root_path(@organization)
    assert @invitee.member_of?(@organization)
    assert @invitation.reload.accepted?
    assert_equal @organization.id, @invitee.reload.last_organization_id
  end

  test "a signed-out invitee logs in and lands back on the accept page" do
    get invitation_path(@invitation.token)
    assert_response :success

    get invitation_path(@invitation.token), as: :json
    body = response.parsed_body
    assert_equal false, body["logged_in"]
    assert_equal true, body["has_account"]
    assert_not body.key?("current_email")

    # Pending invitations would send them to onboarding; the link they opened wins
    log_in @invitee
    assert_redirected_to invitation_path(@invitation.token)

    get invitation_path(@invitation.token), as: :json
    assert_equal true, response.parsed_body["email_matches"]
  end

  test "a signed-out new invitee is offered sign-up with the invitation, which accepts it" do
    invitation = @organization.organization_invitations.create!(invited_by: @owner, email: "brand-new-#{SecureRandom.hex(4)}@example.com")

    get invitation_path(invitation.token), as: :json
    body = response.parsed_body
    assert_equal false, body["has_account"]
    assert_equal signup_path(invitation_token: invitation.token), body["signup_url"]

    post users_path, params: { invitation_token: invitation.token, user: { name: "New", email: invitation.email, password: "parletto-demo-42", password_confirmation: "parletto-demo-42" } }
    assert invitation.reload.accepted?
  end

  test "signed in as another email: says which, and cannot accept" do
    other = new_user("other")
    log_in other

    get invitation_path(@invitation.token), as: :json
    assert_response :success
    body = response.parsed_body
    assert_equal false, body["email_matches"]
    assert_equal @invitee.email, body["invited_email"]
    assert_equal other.email, body["current_email"]

    post invitation_path(@invitation.token), as: :json
    assert_response :forbidden
    assert_includes response.parsed_body["errors"].first, "This invitation is for #{@invitee.email}, but you're logged in as #{other.email}"
    assert_not other.member_of?(@organization)
    assert_not @invitation.reload.accepted?

    post invitation_path(@invitation.token)
    assert_redirected_to invitation_path(@invitation.token)
    assert_match "This invitation is for #{@invitee.email}", flash[:alert]
  end

  test "a member opening the link lands in the organization" do
    @invitation.accept!(@invitee)
    log_in @invitee

    get invitation_path(@invitation.token)
    assert_redirected_to organization_organization_root_path(@organization)
  end

  test "expired, accepted and unknown invitations are no longer valid" do
    expired = @organization.organization_invitations.create!(invited_by: @owner, email: "late-#{SecureRandom.hex(4)}@example.com", expires_at: 1.minute.ago)
    accepted = @organization.organization_invitations.create!(invited_by: @owner, email: "done-#{SecureRandom.hex(4)}@example.com")
    accepted.update!(accepted_at: Time.current)

    [ expired.token, accepted.token, "nope" ].each do |token|
      get invitation_path(token), as: :json
      assert_response :not_found
      assert_equal [ InvitationsController::INVALID_MESSAGE ], response.parsed_body["errors"]
    end

    log_in @invitee
    post invitation_path(expired.token), as: :json
    assert_response :not_found
  end

  test "accepting needs a signed-in user" do
    post invitation_path(@invitation.token), as: :json
    assert_response :unauthorized
    assert_not @invitation.reload.accepted?
  end

  test "a signed-in user opening /login goes into the app: the invitations when some are pending" do
    log_in @invitee

    get login_path
    assert_redirected_to onboarding_organizations_path
  end
end
