require "test_helper"
require "minitest/mock"

# PARLETTO_SIGNUP=invite_only closes sign-up to invited people and
# limits who can create organizations. The default, open, changes nothing.
class InviteOnlySignupTest < ActionDispatch::IntegrationTest
  setup do
    @owner = users(:one)
    @organization = organizations(:one)
  end

  def invite(email, **attributes)
    OrganizationInvitation.create!(organization: @organization, invited_by: @owner, email: email, **attributes)
  end

  def sign_up(email, token: nil, as: nil)
    params = { user: { name: "New Person", email: email, password: "parletto-demo-42", password_confirmation: "parletto-demo-42" } }
    params[:invitation_token] = token if token
    post users_path, params: params, as: as
  end

  def assert_invitation_required_html(token: nil)
    assert_redirected_to signup_path(invitation_token: token)
    assert_equal SignupPolicy::INVITATION_REQUIRED_MESSAGE, flash[:alert]
  end

  def member_without_organization_of_their_own
    member = User.create!(name: "Member", email: "member-#{SecureRandom.hex(4)}@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization.organization_memberships.create!(user: member, role: "member")
    member
  end

  # Default: open

  test "sign-up is open by default" do
    assert_equal "open", Rails.configuration.x.signup
    assert_not SignupPolicy.invite_only?
    assert_not SignupPolicy.invitation_required?
  end

  test "open: anyone can sign up without an invitation" do
    assert_difference "User.count", 1 do
      sign_up("stranger@example.com")
    end
    assert_redirected_to onboarding_organizations_path
  end

  test "open: an invitation token for another email creates the account but does not join" do
    invitation = invite("invited@example.com")

    assert_difference "User.count", 1 do
      sign_up("someone-else@example.com", token: invitation.token)
    end
    assert_redirected_to onboarding_organizations_path
    assert_nil invitation.reload.accepted_at
  end

  test "open: a member who owns no organization can create one" do
    log_in_as(member_without_organization_of_their_own)

    assert_difference "Organization.count", 1 do
      post organizations_path, params: { organization: { name: "Their Own" } }
    end
    assert_redirected_to channels_path
  end

  test "open: the sign-up page is not marked invite-only" do
    get signup_path
    assert_select "body[data-signup-invite-only=false]"
  end

  # invite_only: sign-up

  test "invite_only: the first account signs up without an invitation" do
    with_signup("invite_only") do
      User.stub(:exists?, false) do
        assert_difference "User.count", 1 do
          sign_up("first@example.com")
        end
      end
    end
    assert_redirected_to onboarding_organizations_path
  end

  test "invite_only: an invited person signs up and joins the organization" do
    invitation = invite("invited@example.com")

    with_signup("invite_only") do
      assert_difference "User.where(bot: false).count", 1 do
        sign_up("invited@example.com", token: invitation.token)
      end
    end

    assert_redirected_to channels_path
    user = User.find_by!(email: "invited@example.com")
    assert user.member_of?(@organization)
    assert invitation.reload.accepted?
  end

  test "invite_only: the invited email matches regardless of case and spaces" do
    invitation = invite("Invited@Example.com")

    with_signup("invite_only") do
      assert_difference "User.where(bot: false).count", 1 do
        sign_up(" invited@example.com ", token: invitation.token, as: :json)
      end
    end

    assert_response :success
    assert_equal channels_path, response.parsed_body["redirect_url"]
  end

  test "invite_only: sign-up without an invitation is refused (HTML)" do
    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("stranger@example.com")
      end
    end
    assert_invitation_required_html
  end

  test "invite_only: sign-up without an invitation is refused (JSON)" do
    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("stranger@example.com", as: :json)
      end
    end

    assert_response :forbidden
    assert_equal false, response.parsed_body["success"]
    assert_equal [ SignupPolicy::INVITATION_REQUIRED_MESSAGE ], response.parsed_body["errors"]
  end

  test "invite_only: an invitation token used with another email is refused" do
    invitation = invite("invited@example.com")

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("someone-else@example.com", token: invitation.token)
      end
    end
    assert_redirected_to signup_path(invitation_token: invitation.token)
    assert_nil invitation.reload.accepted_at
  end

  test "invite_only: an expired invitation is refused" do
    invitation = invite("invited@example.com", expires_at: 1.day.ago)

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("invited@example.com", token: invitation.token, as: :json)
      end
    end
    assert_response :forbidden
  end

  test "invite_only: an already accepted invitation is refused" do
    invitation = invite("invited@example.com", accepted_at: 1.hour.ago)

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("invited@example.com", token: invitation.token, as: :json)
      end
    end
    assert_response :forbidden
  end

  test "invite_only: an unknown token is refused" do
    invite("invited@example.com")

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("invited@example.com", token: "not-a-real-token", as: :json)
      end
    end
    assert_response :forbidden
  end

  test "invite_only: the sign-up page is marked invite-only once an account exists" do
    with_signup("invite_only") do
      get signup_path
      assert_select "body[data-signup-invite-only=true]"

      User.stub(:exists?, false) do
        get signup_path
      end
      assert_select "body[data-signup-invite-only=false]"
    end
  end

  # An invitation link prefills the invited email and names the
  # organization, and a valid link used with another email says so.

  def mismatch_message
    "This invitation is for invited@example.com and only works with that address. " \
      "Sign up with it to join #{@organization.name}."
  end

  test "the sign-up page from a pending invitation link carries its email and organization" do
    invitation = invite("invited@example.com")

    [ "open", "invite_only" ].each do |mode|
      with_signup(mode) { get signup_path(invitation_token: invitation.token) }
      assert_select "body[data-signup-invitation-email=?]", "invited@example.com"
      assert_select "body[data-signup-invitation-organization=?]", @organization.name
    end
  end

  test "the sign-up page carries no invitation details for an expired, accepted or unknown token" do
    expired = invite("expired@example.com", expires_at: 1.day.ago)
    accepted = invite("accepted@example.com", accepted_at: 1.hour.ago)

    [ expired.token, accepted.token, "not-a-real-token", nil ].each do |token|
      get signup_path(invitation_token: token)
      assert_select "body[data-signup-invitation-email]", false
      assert_select "body[data-signup-invitation-organization]", false
    end
  end

  test "invite_only: a valid invitation used with another email names the invited address (HTML)" do
    invitation = invite("invited@example.com")

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("dan.smith@example.com", token: invitation.token)
      end
    end
    assert_redirected_to signup_path(invitation_token: invitation.token)
    assert_equal mismatch_message, flash[:alert]
  end

  test "invite_only: a valid invitation used with another email names the invited address (JSON)" do
    invitation = invite("invited@example.com")

    with_signup("invite_only") do
      assert_no_difference "User.count" do
        sign_up("dan.smith@example.com", token: invitation.token, as: :json)
      end
    end
    assert_response :forbidden
    assert_equal [ mismatch_message ], response.parsed_body["errors"]
  end

  # invite_only: creating organizations

  test "invite_only: an organization owner can create another organization" do
    log_in_as(@owner)

    with_signup("invite_only") do
      assert_difference "Organization.count", 1 do
        post organizations_path, params: { organization: { name: "Second Org" } }
      end
    end
    assert_redirected_to channels_path
  end

  test "invite_only: the first account can create an organization before owning one" do
    first = User.create!(name: "First", email: "first@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    log_in_as(first)

    with_signup("invite_only") do
      User.stub(:minimum, first.id) do
        assert_difference "Organization.count", 1 do
          post onboarding_organizations_create_path, params: { organization: { name: "First Org" } }, as: :json
        end
      end
    end
    assert_response :success
  end

  test "invite_only: a member who owns no organization cannot create one (HTML)" do
    log_in_as(member_without_organization_of_their_own)

    with_signup("invite_only") do
      assert_no_difference "Organization.count" do
        post organizations_path, params: { organization: { name: "Their Own" } }
      end
    end
    assert_redirected_to onboarding_organizations_path
    assert_equal SignupPolicy::ORGANIZATION_CREATION_CLOSED_MESSAGE, flash[:danger]
  end

  test "invite_only: a member who owns no organization cannot create one (JSON, onboarding, API)" do
    log_in_as(member_without_organization_of_their_own)

    with_signup("invite_only") do
      assert_no_difference "Organization.count" do
        post organizations_path, params: { organization: { name: "Their Own" } }, as: :json
        assert_response :forbidden
        assert_equal [ SignupPolicy::ORGANIZATION_CREATION_CLOSED_MESSAGE ], response.parsed_body["errors"]

        post onboarding_organizations_create_path, params: { organization: { name: "Their Own" } }, as: :json
        assert_response :forbidden

        post "/api/v1/organizations", params: { organization: { name: "Their Own" } }, as: :json
        assert_response :forbidden
      end
    end
  end

  # The current user payload says whether the UI should offer "Create new organization"

  def can_create_organization_flag
    get "/api/v1/users/current", as: :json
    assert_response :success
    response.parsed_body["user"]["can_create_organization"]
  end

  test "open: the current user payload allows creating organizations" do
    log_in_as(member_without_organization_of_their_own)

    assert_equal true, can_create_organization_flag
  end

  test "invite_only: the current user payload refuses a member who owns no organization" do
    log_in_as(member_without_organization_of_their_own)

    with_signup("invite_only") do
      assert_equal false, can_create_organization_flag
    end
  end

  test "invite_only: the current user payload allows an owner" do
    log_in_as(@owner)

    with_signup("invite_only") do
      assert_equal true, can_create_organization_flag
    end
  end

  test "invite_only: the current user payload allows the first account before it owns anything" do
    first = User.create!(name: "First", email: "first@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    log_in_as(first)

    with_signup("invite_only") do
      User.stub(:minimum, first.id) do
        assert_equal true, can_create_organization_flag
      end
    end
  end

  test "invite_only: a member who owns no organization still sees the create page but cannot submit it" do
    log_in_as(member_without_organization_of_their_own)

    with_signup("invite_only") do
      get onboarding_organizations_create_path
      assert_response :success

      assert_no_difference "Organization.count" do
        post onboarding_organizations_create_path, params: { organization: { name: "Their Own" } }, as: :json
      end
      assert_response :forbidden
    end
  end
end
