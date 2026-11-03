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

  # PCORE-278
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
