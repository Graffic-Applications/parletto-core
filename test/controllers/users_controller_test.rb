require "test_helper"

class UsersControllerTest < ActionDispatch::IntegrationTest
  test "should get new" do
    get signup_url
    assert_response :success
  end

  test "old sign-up URL permanently redirects to signup" do
    get "/users/new"
    assert_response :moved_permanently
    assert_redirected_to "/signup"
  end

  test "old sign-up URL redirect keeps the query string" do
    get "/users/new?invite=abc"
    assert_response :moved_permanently
    assert_redirected_to "/signup?invite=abc"
  end

  test "should create user" do
    assert_difference("User.count") do
      post users_url, params: { user: { name: "Test User", email: "test@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42" } }
    end
    assert_redirected_to onboarding_organizations_path
  end

  test "sign-up refuses a password shorter than 8 characters or commonly used" do
    [ "seven-7", "12345678", "new.person" ].each do |weak|
      assert_no_difference("User.count") do
        post users_url, params: { user: { name: "Test User", email: "new.person@example.com", password: weak, password_confirmation: weak } }, as: :json
      end

      assert_response :unprocessable_entity
      assert_equal [ "Password must be at least 8 characters and not a commonly used password" ], response.parsed_body["errors"]
    end
  end

  test "sign-up accepts an uncommon 8-character password" do
    assert_difference("User.count") do
      post users_url, params: { user: { name: "Test User", email: "test@example.com", password: "eight-88", password_confirmation: "eight-88" } }, as: :json
    end
    assert_response :success
  end

  test "accepting an invitation refuses a common password and joins with a good one" do
    invitation = OrganizationInvitation.create!(organization: organizations(:one), invited_by: users(:one), email: "invited@example.com")
    params = { invitation_token: invitation.token, user: { name: "Invited Person", email: "invited@example.com" } }

    post users_url, params: params.deep_merge(user: { password: "password1", password_confirmation: "password1" }), as: :json
    assert_response :unprocessable_entity
    assert_equal [ "Password must be at least 8 characters and not a commonly used password" ], response.parsed_body["errors"]
    assert_nil invitation.reload.accepted_at

    post users_url, params: params.deep_merge(user: { password: "eight-88", password_confirmation: "eight-88" }), as: :json
    assert_response :success
    assert organizations(:one).users.exists?(email: "invited@example.com")
  end

  test "the JSON answer to signing up carries only id, name and email" do
    post users_url, params: { user: { name: "Test User", email: "new.person@example.com", password: "eight-88", password_confirmation: "eight-88" } }, as: :json

    assert_response :success
    user = User.find_by!(email: "new.person@example.com")
    body = response.parsed_body
    assert_equal onboarding_organizations_path, body["redirect_url"]
    assert_equal({ "id" => user.id, "name" => "Test User", "email" => "new.person@example.com" }, body["user"])
    assert_no_match(/password_digest|otp_/, response.body)
  end

  test "the JSON answer to accepting an invitation or a join link carries only id, name and email" do
    invitation = OrganizationInvitation.create!(organization: organizations(:one), invited_by: users(:one), email: "invited@example.com")
    post users_url, params: { invitation_token: invitation.token, user: { name: "Invited Person", email: "invited@example.com", password: "eight-88", password_confirmation: "eight-88" } }, as: :json

    assert_response :success
    assert_equal channels_path, response.parsed_body["redirect_url"]
    assert_equal %w[email id name], response.parsed_body["user"].keys.sort
    assert_no_match(/password_digest|otp_/, response.body)

    delete session_url
    link = organizations(:one).join_links.create!(created_by: users(:one), expires_at: 7.days.from_now)
    post users_url, params: { join_token: link.token, user: { name: "Joining Person", email: "joining@example.com", password: "eight-88", password_confirmation: "eight-88" } }, as: :json

    assert_response :success
    assert_equal organization_organization_root_path(organizations(:one)), response.parsed_body["redirect_url"]
    assert_equal %w[email id name], response.parsed_body["user"].keys.sort
    assert_no_match(/password_digest|otp_/, response.body)
  end

  test "should not reveal if email is already taken" do
    existing_email = users(:one).email

    assert_no_difference("User.count") do
      post users_url,
        params: {
          user: {
            name: "Another User",
            email: existing_email,
            password: "parletto-demo-42",
            password_confirmation: "parletto-demo-42"
          }
        },
        as: :json
    end

    assert_response :unprocessable_entity

    body = JSON.parse(@response.body)
    assert_equal false, body["success"]
    assert_includes body["errors"], "email/password combination is unavailable"
    refute_includes body["errors"].join(" "), "already been taken"
    refute_includes body["errors"].join(" "), "already in use"
  end
end
