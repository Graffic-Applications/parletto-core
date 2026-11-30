require "test_helper"

# A fresh install: no accounts. Every visitor lands on the sign-up page, which
# then creates the admin account and the first workspace.
class FirstRunTest < ActionDispatch::IntegrationTest
  ADMIN = { name: "Ada Admin", email: "ada@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42" }.freeze

  def set_up_params(workspace: "Acme")
    { user: ADMIN, organization: { name: workspace } }
  end

  test "/, the login page and deep links lead a fresh install to the first-run page" do
    empty_database

    [ "/", new_session_path, login_path, "/channels/123", "/user/settings" ].each do |path|
      get path
      follow_redirect! while response.redirect?

      assert_equal signup_path, request.path, "#{path} should end on the first-run page"
      assert_includes response.body, 'data-first-run="true"'
    end
  end

  test "creates the admin, the workspace with them as owner, and signs them in to it" do
    empty_database

    post users_url, params: set_up_params

    user = User.find_by!(email: "ada@example.com")
    organization = Organization.find_by!(name: "Acme")
    assert_redirected_to organization_organization_home_path(organization)
    assert_equal [ [ user.id, "owner" ] ], organization.organization_memberships.pluck(:user_id, :role)
    assert_equal organization.id, user.reload.last_organization_id
    assert cookies[:session_id]
    assert_includes organization.channels.pluck(:name), "General"
    assert SignupPolicy.can_create_organization?(user)

    follow_redirect!
    assert_response :success
  end

  test "the JSON answer carries only id, name and email of the new admin" do
    empty_database

    post users_url, params: set_up_params, as: :json

    assert_response :success
    user = User.find_by!(email: "ada@example.com")
    organization = Organization.find_by!(name: "Acme")
    body = response.parsed_body
    assert_equal organization_organization_home_path(organization), body["redirect_url"]
    assert_equal({ "id" => user.id, "name" => "Ada Admin", "email" => "ada@example.com" }, body["user"])
    assert_no_match(/password_digest|otp_/, response.body)
  end

  test "an invite-only instance still lets the first account set it up" do
    empty_database

    with_signup("invite_only") do
      get signup_path
      assert_includes response.body, 'data-first-run="true"'
      assert_includes response.body, 'data-signup-invite-only="false"'

      post users_url, params: set_up_params, as: :json
    end

    assert_response :success
    assert_equal "owner", User.find_by!(email: "ada@example.com").organization_memberships.sole.role
  end

  test "an invalid workspace name saves nothing and says which field" do
    empty_database

    assert_no_difference [ "User.count", "Organization.count" ] do
      post users_url, params: set_up_params(workspace: "A"), as: :json
    end

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Workspace name is too short (minimum is 2 characters)"
  end

  test "an invalid account saves no workspace either" do
    empty_database

    assert_no_difference [ "User.count", "Organization.count" ] do
      post users_url, params: set_up_params.deep_merge(user: { password: "short" }), as: :json
    end

    assert_response :unprocessable_entity
  end

  test "a second submit after setup is refused and creates nothing" do
    empty_database
    post users_url, params: set_up_params
    delete session_path

    assert_no_difference [ "User.count", "Organization.count", "OrganizationMembership.count" ] do
      post users_url, params: set_up_params(workspace: "Takeover").deep_merge(user: { email: "eve@example.com" }), as: :json
    end

    assert_response :conflict
    assert_equal [ FirstRun::ALREADY_SET_UP_MESSAGE ], response.parsed_body["errors"]
  end

  test "once an account exists the first-run page is gone and its submit is refused" do
    get signup_path
    refute_includes response.body, "data-first-run"

    get new_session_path
    assert_response :success

    assert_no_difference [ "User.count", "Organization.count" ] do
      post users_url, params: set_up_params.deep_merge(user: { email: "eve@example.com" })
    end
    assert_redirected_to new_session_path
    assert_equal FirstRun::ALREADY_SET_UP_MESSAGE, flash[:alert]
  end

  # The check runs again inside the transaction, so a request whose page
  # loaded before anyone signed up still can't take over.
  test "set_up refuses when an account appears after the page loaded" do
    empty_database
    user = User.new(ADMIN.merge(email: "late@example.com"))
    organization = Organization.new(name: "Late")
    User.create!(ADMIN)

    assert_raises(FirstRun::AlreadySetUp) { FirstRun.set_up(user, organization) }
    assert user.new_record?
    assert organization.new_record?
  end
end
