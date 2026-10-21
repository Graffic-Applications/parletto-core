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
      post users_url, params: { user: { name: "Test User", email: "test@example.com", password: "password123", password_confirmation: "password123" } }
    end
    assert_redirected_to onboarding_organizations_path
  end

  test "should not reveal if email is already taken" do
    existing_email = users(:one).email

    assert_no_difference("User.count") do
      post users_url,
        params: {
          user: {
            name: "Another User",
            email: existing_email,
            password: "password123",
            password_confirmation: "password123"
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
